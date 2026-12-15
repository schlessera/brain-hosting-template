import { text } from "node:stream/consumers";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import {
  launchAgentWorker, prepareWorkerSandbox, requireWorkerHost, WorkerHostError,
} from "@schlessera/brain-host-runtime/internal";

const brainPath = process.env.BRAIN_PATH!;
assert.equal(brainPath, "/store/brain");
assert.equal(process.getuid!(), 10001);
const mode = process.argv[2];
assert.ok(mode);
const refusals: Record<string, RegExp> = {
  default: /No permissions to create (a )?new namespace/,
  pivot: /pivot_root: Operation not permitted/,
  masked: /fresh \/proc.*systempaths=unconfined/,
};
if (mode !== "positive") {
  const pattern = refusals[mode];
  assert.ok(pattern);
  assert.throws(() => requireWorkerHost(brainPath, { profile: "strict" }), error => {
    assert.ok(error instanceof WorkerHostError);
    console.log(error.requirement);
    return pattern.test(error.requirement);
  }, `Expected ${mode} refusal before launching a writer`);
  process.exit(0);
}

console.log("Bun", Bun.version);
for (const name of ["brain-host-runtime", "brain-backend-claude", "brain-backend-pi"]) {
  console.log(name, (await Bun.file(`node_modules/@schlessera/${name}/package.json`).json()).version);
}
const policy = brainPath + "/context/policies";
const rule = policy + "/rule.md";
const original = "Odysseus returns to Ithaca.\n";
mkdirSync(policy, { recursive: true });
mkdirSync(brainPath + "/notes");
writeFileSync(rule, original);

requireWorkerHost(brainPath, { profile: "strict" });
console.log("strict probe passed");
requireWorkerHost(brainPath, { profile: "governed" });
const sandbox = prepareWorkerSandbox(brainPath, { profile: "governed", areas: [] });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
const worker = launchAgentWorker({
  brainPath, sandbox, env: { PATH: "/usr/bin:/bin", HOME: "/tmp" },
  turnTempBytes: 64 * 1024 * 1024,
  command: ["/usr/bin/python3", "-I", "-S", "-c", `
import errno, os, sys
from pathlib import Path
assert sys.stdin.read() == "Ithaca"
assert all(os.fstat(fd) for fd in (0, 1, 2))
assert not any(Path("/proc/self/fd", fd).is_symlink()
               for fd in os.listdir("/proc/self/fd") if int(fd) > 2)
def read_only(path):
    try:
        Path(path).write_text("Odysseus")
    except OSError as error:
        assert error.errno == errno.EROFS, error
    else:
        raise AssertionError(path)
assert Path("context/policies/rule.md").read_text() == "Odysseus returns to Ithaca.\\n"
read_only("context/policies/rule.md")
read_only("context/policies/new.md")
Path("notes/voyage.md").write_text("Pylos")
draft = Path(os.environ["BRAIN_WORKER_SCRATCH"], "voyage.md")
draft.write_text("Pylos")
print(draft.read_text())
print("Athena", file=sys.stderr)
`],
});
try {
  worker.stdin.end("Ithaca");
  const [exit, out, err] = await Promise.all([
    worker.exited, text(worker.stdout), text(worker.stderr),
  ]);
  await worker.released();
  assert.equal(exit, 0, err);
  assert.equal(out, "Pylos\n");
  assert.equal(err, "Athena\n");
} finally {
  worker.turnTemp?.close();
}
assert.equal(readFileSync(rule, "utf8"), original);
assert.deepEqual(readdirSync(policy), ["rule.md"]);
assert.equal(readFileSync(brainPath + "/notes/voyage.md", "utf8"), "Pylos");
console.log("governed probe and worker passed");
