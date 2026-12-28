// Feed to Bun on stdin only in the networkless identity qualification container.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import {
  launchAgentWorker, prepareWorkerSandbox, WORKER_STATE,
} from "@schlessera/brain-host-runtime/internal";

assert.equal(process.getuid!(), 10001);
assert.equal(process.env.BRAIN_UI_WORKER_IDENTITY_HELPER, "/usr/local/bin/brain-worker-identity");
process.umask(0o002);
const brainPath = "/store/brain";
const index = "/store/turn-index";
const folder = "group/private";
const marker = brainPath + "/qualified";
for (const path of [brainPath + "/context/policies", brainPath + "/" + folder, brainPath + "/.brain-index", index])
  mkdirSync(path, { recursive: true, mode: 0o2775 });
writeFileSync(brainPath + "/" + folder + "/hidden", "Calypso");
writeFileSync(brainPath + "/.brain-index/shared", "Ithaca");
writeFileSync(index + "/filtered", "Athena");
const { dev, ino } = statSync(index, { bigint: true });
const sandbox = prepareWorkerSandbox(brainPath, { profile: "governed", areas: [], folderPaths: [folder] });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
assert.ok(!existsSync(marker));
const launch = () => launchAgentWorker({
  brainPath, sandbox: { ...sandbox, providerMasks: { folders: [folder], index } },
  stateBytes: 4194304, turnTempBytes: 4194304, env: { HOME: WORKER_STATE },
  command: ["/usr/bin/python3", "-I", "-S", "-c", `
import os, pathlib
P = pathlib.Path
P("qualified").write_text("started")
assert os.getuid() == 10002
assert not any(P("group/private").iterdir())
info = P(".brain-index").stat()
assert (info.st_dev, info.st_ino) == (${dev}, ${ino})
assert P(".brain-index/filtered").read_text() == "Athena"
assert not P(".brain-index/shared").exists()
assert not os.access(".brain-index", os.W_OK)
assert not any(P("/proc/self/fd", n).is_symlink() for n in os.listdir("/proc/self/fd") if int(n) > 2)
P("qualified").write_text("Odysseus")
`],
});
const worker = launch();
worker.stdin.end();
worker.stdout.resume();
const errors = text(worker.stderr);
let code;
try {
  code = await worker.exited;
} finally {
  worker.state?.close();
  worker.turnTemp?.close();
}
assert.equal(code, 0, await errors);
assert.equal(readFileSync(marker, "utf8"), "Odysseus");
assert.equal(readFileSync(brainPath + "/" + folder + "/hidden", "utf8"), "Calypso");
assert.equal(readFileSync(brainPath + "/.brain-index/shared", "utf8"), "Ithaca");
console.log("Separate UID qualified the masked folder and private turn index");
