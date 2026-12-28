import assert from "node:assert/strict";
import { readFileSync, mkdirSync, statSync } from "node:fs";
import { text } from "node:stream/consumers";
import { filterSubprocessEnv } from "@schlessera/brain-ui-sdk/server";
import {
  launchAgentWorker, prepareWorkerSandbox, runMaintenanceWorkerSync,
} from "@schlessera/brain-host-runtime/internal";

const home = process.env.BRAIN_UI_GOOGLE_HOME!;
assert.equal(home, "/var/lib/brain-google");
assert.equal(statSync(home).mode & 0o777, 0o700);
assert.equal(statSync(home).uid, process.getuid!());
assert.equal(readFileSync(home + "/token.enc", "utf8"), "Ithaca\n");
assert.ok(process.env.BRAIN_UI_GOOGLE_TOKEN_KEY!.length >= 32);
const brainPath = process.env.BRAIN_PATH!;
mkdirSync(brainPath);
const vars = {
  BRAIN_UI_GOOGLE_HOME: home,
  BRAIN_UI_GOOGLE_TOKEN_KEY: process.env.BRAIN_UI_GOOGLE_TOKEN_KEY,
  BRAIN_GOOGLE_LEDGER: "/state/brain-ui.db.google-ledger.sqlite",
};
for (const audience of ["agent", "brainCli", "cron"] as const) {
  assert.deepEqual(filterSubprocessEnv(vars, audience, Object.keys(vars)), {});
}
// Only the disposable container gets the upstream test helper mount.
const fixture = "./node_modules/@schlessera/brain-host-runtime/tests/helpers/worker-startup-view-fixture.ts";
const { createFixtureWorkerStartupView } = await import(fixture);
const placement = "./node_modules/@schlessera/brain-ui-server/src/google/home.ts";
const { googleHostLayout, checkGoogleHome, googleHomeAreas, googleWorkerMasks } = await import(placement);
const layout = googleHostLayout({ brainPath, dbPath: process.env.DB_PATH, serverHome: process.env.HOME });
const masks = googleWorkerMasks(home, layout, { hold: true });
assert.ok(masks.paths.includes(home));
const checked = checkGoogleHome(home, googleHomeAreas(layout), { mask: masks.home });
assert.equal(checked.ok, true, checked.reason);
const command = ["/usr/bin/python3", "-I", "-S", "-c", `
import os
from pathlib import Path
assert not any(k.startswith(("BRAIN_UI_GOOGLE_", "BRAIN_GOOGLE_")) for k in os.environ)
# The launcher covers /var on its read-only host root. Check the visible
# filesystem, including through every process root in the worker namespace.
for root in [Path("/"), *Path("/proc").glob("[0-9]*/root")]:
    home = root / "var/lib/brain-google"
    assert not home.exists() or not list(home.iterdir())
    assert not (home / "token.enc").exists()
print("isolated")
`];
const sandbox = prepareWorkerSandbox(brainPath, { profile: "governed", areas: [], maskPaths: masks.paths });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
const worker = launchAgentWorker({
  brainPath, sandbox, command, turnTempBytes: 64 * 1024 * 1024,
  env: { PATH: "/usr/bin:/bin", HOME: "/tmp", ...filterSubprocessEnv(vars, "agent", Object.keys(vars)) },
});
try {
  worker.stdin.end();
  const [code, out, err] = await Promise.all([worker.exited, text(worker.stdout), text(worker.stderr)]);
  await worker.released();
  assert.equal(code, 0, err);
  assert.equal(out, "isolated\n");
} finally {
  worker.turnTemp?.close();
}
const startupView = createFixtureWorkerStartupView(brainPath);
try {
  const result = runMaintenanceWorkerSync({
    startupView, maskPaths: masks.serverPaths, serverMaskPaths: masks.serverPaths,
    brainPath, command, credentials: true, network: false, home: process.env.HOME,
    env: { PATH: "/usr/bin:/bin", ...vars }, timeoutMs: 30000,
  });
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.stdout, "isolated\n");
} finally {
  startupView.cleanup();
  masks.close();
}
console.log("Persistent Google home, worker and maintenance isolation passed");
