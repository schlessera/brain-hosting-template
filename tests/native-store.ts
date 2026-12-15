// Run only against a seeded disposable managed brain. See docs/native-store.md.
import { createApp, resolveServerConfig } from "@schlessera/brain-ui-server";
import { versionRequirements } from "../config/host-requirements.ts";
import type { SystemStatus } from "@schlessera/brain-ui-sdk/protocol";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import {
  createNativeBrainManagerClient, launchAgentWorker, nativeWorkerStartupInput,
  parseNativeBrainDelta, prepareNativeWorkerStartupView, prepareWorkerSandbox,
  requireWorkerHost, retainWorkerStartupView, type WorkerStartupView,
} from "@schlessera/brain-host-runtime/internal";

const brainPath = "/store/brain";
const socketPath = "/run/brain-native/store.sock";
assert.equal(process.getuid!(), 10001);
assert.equal(process.env.BRAIN_PATH, brainPath);
assert.equal(process.env.BRAIN_UI_NATIVE_BRAIN_SOCKET, socketPath);
assert.ok(!existsSync("/dev/brain-store"));
const manager = createNativeBrainManagerClient({ socketPath });
const ready = await manager.ready();
assert.equal(ready.brainPath, brainPath);
assert.ok(ready.reserveAllocatedBytes >= ready.recoveryReserveBytes);
assert.ok(ready.privatePaths.includes("/store/.brain-native"));
assert.ok(ready.privatePaths.includes("/run/brain-native"));
assert.ok(ready.privatePaths.includes("/dev/brain-store"));
const privateFiles = ready.privatePaths.filter(path =>
  path !== "/store/.brain-native" && path !== "/run/brain-native"
);
for (const path of privateFiles) assert.ok(!existsSync(path), path);
assert.ok(!ready.recovery);
console.log("Manager ready", ready.capacityBytes, ready.recoveryReserveBytes);
assert.equal(process.argv[2], "--disposable-store");
assert.equal(process.argv[3], ready.brainUuid, "Confirm the disposable subvolume UUID");
assert.deepEqual(readdirSync(brainPath).sort(), [
  "brain.config.json", "bun.lock", "node_modules", "package.json",
], "Use a fresh fixture with just the independently installed content CLI");
requireWorkerHost(brainPath, { profile: "strict" });
requireWorkerHost(brainPath, { profile: "governed" });

const policy = brainPath + "/context/policies";
const note = brainPath + "/voyage.md";
const rule = policy + "/rule.md";
mkdirSync(policy, { recursive: true });
writeFileSync(rule, "Athena guides Odysseus.\n", { flag: "wx" });
writeFileSync(note, "Ithaca\n", { flag: "wx" });

async function runWorker(profile: "strict" | "governed", view?: WorkerStartupView) {
  const sandbox = prepareWorkerSandbox(brainPath, {
    profile, areas: [], maskPaths: ["/state", ...ready.privatePaths],
  });
  assert.equal(sandbox.profile, profile, sandbox.fallbackReason);
  const worker = launchAgentWorker({
    brainPath, sandbox, env: { PATH: "/usr/bin:/bin", HOME: "/tmp" },
    startupView: view ? retainWorkerStartupView(view) : undefined,
    turnTempBytes: 64 * 1024 * 1024,
    command: ["/usr/bin/python3", "-I", "-S", "-c", `
import errno, os, sys
from pathlib import Path
assert sys.stdin.read() == "Ithaca"
assert not any(Path("/proc/self/fd", fd).is_symlink()
               for fd in os.listdir("/proc/self/fd") if int(fd) > 2)
for path in ("/state/brain-ui.db", "/run/brain-native/store.sock", "/store/.brain-native/checkpoints", *sys.argv[2:]):
    assert not Path(path).exists(), path
def read_only(path):
    try:
        Path(path).write_text("Pylos")
    except OSError as error:
        assert error.errno == errno.EROFS, error
    else:
        raise AssertionError(path)
assert Path("context/policies/rule.md").read_text() == "Athena guides Odysseus.\\n"
read_only("context/policies/rule.md")
read_only("context/policies/new.md")
if sys.argv[1] == "strict":
    assert Path("voyage.md").read_text() == "Ithaca\\n"
    read_only("voyage.md")
    for path in ("link.md", ".brain/scratch/alias.md"):
        assert Path(path).read_text() == "Athena guides Odysseus.\\n"
        read_only(path)
else:
    Path("voyage.md").write_text("Pylos\\n")
draft = Path(os.environ["BRAIN_WORKER_SCRATCH"], "draft.md")
draft.write_text("Penelope")
print(draft.read_text())
print("Athena", file=sys.stderr)
`, profile, ...privateFiles],
  });
  try {
    worker.stdin.end("Ithaca");
    const [exit, out, err] = await Promise.all([worker.exited, text(worker.stdout), text(worker.stderr)]);
    await worker.released();
    assert.equal(exit, 0, err);
    assert.equal(out, "Penelope\n");
    assert.equal(err, "Athena\n");
  } finally {
    worker.turnTemp?.close();
  }
  assert.equal(readFileSync(rule, "utf8"), "Athena guides Odysseus.\n");
  assert.deepEqual(readdirSync(policy), ["rule.md"]);
  console.log(profile, "passed");
}

// Exercise the real boot and state layout. No listener or provider is needed.
const app = await createApp({
  versionRequirements,
  config: resolveServerConfig({
    ...process.env, HOST: "127.0.0.1", AUTH_MODE: "none",
    BRAIN_UI_MODEL_DISCOVERY: "0", BRAIN_UI_PRICING_DISCOVERY: "0",
  }),
});
try {
  const status = await app.fetch(new Request("http://127.0.0.1/api/status"));
  assert.equal(status.status, 200);
  const { runtime } = await status.json() as SystemStatus;
  const governed = runtime?.workerHost?.governed;
  assert.ok(governed);
  if (!governed.available) throw new Error(governed.detail);
  assert.equal(governed.hostExecution, "worker");
  assert.equal(governed.profile, "governed");
  await checkStore();
} finally {
  await app.close();
}

async function checkStore() {
  mkdirSync(brainPath + "/.brain/scratch", { recursive: true });
  const aliases = [brainPath + "/link.md", brainPath + "/.brain/scratch/alias.md"];
  for (const alias of aliases) linkSync(rule, alias);
  const beforeView = await prepareNativeWorkerStartupView(brainPath, manager);
  try {
    const { checkpoint: before } = nativeWorkerStartupInput(beforeView);
    await runWorker("strict", beforeView);
    assert.equal(readFileSync(note, "utf8"), "Ithaca\n");
    for (const alias of aliases) {
      assert.equal(readFileSync(alias, "utf8"), "Athena guides Odysseus.\n");
      unlinkSync(alias); // Governed protection requires an unaliased policy.
    }
    await runWorker("governed");
    assert.equal(readFileSync(note, "utf8"), "Pylos\n");
    assert.equal(readFileSync(before.path + "/voyage.md", "utf8"), "Ithaca\n");
    const after = await manager.checkpoint(randomUUID());
    try {
      const job = await manager.delta(before.id, after.id);
      void job.completed.catch(() => {});
      const paths = new Set<string>();
      for await (const change of parseNativeBrainDelta(job.stream, {
        before: { uuid: before.uuid, transaction: BigInt(before.transaction) },
        after: { uuid: after.uuid, transaction: BigInt(after.transaction) },
      })) {
        for (const path of change.paths) paths.add(path);
      }
      const result = await job.completed;
      assert.equal(result.exitCode, 0);
      assert.ok(paths.has("voyage.md"), JSON.stringify([...paths]));
      console.log("Native delta", result.bytes, "bytes");
    } finally {
      await manager.release(after.id);
    }
    assert.ok(!existsSync(after.path));
  } finally {
    await beforeView.cleanup();
  }
  assert.ok(!existsSync(beforeView.root));
  // Reserve more than half the remaining capacity without filling the disk.
  const space = await manager.ready();
  const allowance = Math.floor((space.availableBytes - space.recoveryReserveBytes) * 0.6 / 4096) * 4096;
  assert.ok(allowance > 0);
  const first = await manager.prepareTurnTree(randomUUID(), allowance);
  try {
    assert.ok(existsSync(first.path));
    await assert.rejects(async () => {
      const unexpected = await manager.prepareTurnTree(randomUUID(), allowance);
      await manager.releaseTurnTree(unexpected.id);
    }, { code: "capacity" });
  } finally {
    await manager.releaseTurnTree(first.id);
  }
  assert.ok(!existsSync(first.path));
  const next = await manager.prepareTurnTree(randomUUID(), allowance);
  await manager.releaseTurnTree(next.id);
  assert.ok(!existsSync(next.path));
  console.log("Capacity refusal and reclamation passed");
}
