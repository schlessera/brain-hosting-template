// Run only against a seeded disposable managed brain. See docs/native-store.md.
import { createApp, resolveServerConfig } from "@schlessera/brain-ui-server";
import { versionRequirements } from "../config/host-requirements.ts";
import type { ServerMessage, SystemStatus } from "@schlessera/brain-ui-sdk/protocol";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, lstatSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import {
  createNativeBrainManagerClient, launchAgentWorker, nativeWorkerStartupInput,
  parseNativeBrainDelta, prepareNativeWorkerStartupView, prepareWorkerSandbox,
  requireWorkerHost, retainWorkerStartupView, type WorkerStartupView,
} from "@schlessera/brain-host-runtime/internal";

const brainPath = "/store/brain";
const socketPath = "/run/brain-native/store.sock";
assert.equal(process.getuid!(), 10001);
process.umask(0o077); // Match bin/entrypoint.sh when running Bun directly.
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
assert.equal(process.env.DB_PATH, "/state/brain-ui.db");
for (const path of ["/state", "/state/home"]) {
  const stat = lstatSync(path);
  assert.ok(stat.isDirectory());
  assert.equal(stat.uid, 10001);
  assert.equal(stat.gid, 10001);
  assert.equal(stat.mode & 0o777, 0o700);
}
assert.deepEqual(readdirSync("/state"), ["home"], "Use a fresh disposable state mount");
assert.deepEqual(readdirSync("/state/home"), []);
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

// One real Pi turn through the installed relay. Only the model response is fictional.
const prompt = "Odysseus asks for the voyage record on 2026-07-12.";
const model = "claude-sonnet-4-6";
let received = false;
const fixture = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  async fetch(request) {
    if (new URL(request.url).pathname !== "/v1/messages" || !(await request.text()).includes(prompt))
      return new Response("Unexpected fixture request", { status: 400 });
    received = true;
    const events = [
      { type: "message_start", message: {
        id: "ithaca", model, role: "assistant", type: "message", content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 },
      } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Ithaca." } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ];
    return new Response(events.map(event =>
      `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
    ).join(""), { headers: { "content-type": "text/event-stream" } });
  },
});
try {
  const dir = "/state/home/pi";
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(dir + "/models.json", JSON.stringify({
    providers: { anthropic: { baseUrl: fixture.url.origin, apiKey: "fictional-ithaca" } },
  }), { flag: "wx" });
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.BRAIN_UI_PI_CREDENTIAL_ORIGINS = "anthropic=" + fixture.url.origin;
  const app = await createApp({
    versionRequirements,
    config: resolveServerConfig({
      ...process.env, HOST: "127.0.0.1", AUTH_MODE: "none",
      BRAIN_UI_MODEL_DISCOVERY: "0", BRAIN_UI_PRICING_DISCOVERY: "0",
      BRAIN_UI_PI_PROFILES: JSON.stringify([{ id: "ithaca", label: "Ithaca", vendor: "anthropic", model }]),
    }),
  });
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 180, fetch: app.fetch, websocket: app.websocket,
  });
  try {
    await governedTurn(server.url.origin);
    assert.ok(received, "The loopback model never received the turn");
    const status = await app.fetch(new Request("http://127.0.0.1/api/status"));
    assert.equal(status.status, 200);
    const { runtime } = await status.json() as SystemStatus;
    const governed = runtime?.workerHost?.governed;
    assert.ok(governed);
    if (!governed.available) throw new Error(governed.detail);
    assert.equal(governed.hostExecution, "worker");
    assert.equal(governed.profile, "governed");
    const proof = governed.stateBoundary;
    assert.ok(proof?.checkedAt, "Missing state check after first governed turn");
    assert.equal(proof.mode, "boundary", proof.reason);
    for (const suffix of ["", ".journal.db", ".journal"]) {
      const file = lstatSync("/state/brain-ui.db" + suffix);
      assert.equal(file.uid, 10001);
      assert.equal(file.mode & 0o777, suffix === ".journal" ? 0o700 : 0o600);
    }
    console.log("First governed turn passed", proof.mode);
    await checkStore();
  } finally {
    await server.stop(true);
    await app.close();
  }
} finally {
  await fixture.stop(true);
}

async function governedTurn(origin: string) {
  // With DOM types loaded the global constructor omits Bun's headers overload.
  const Client = WebSocket as typeof WebSocket & {
    new(url: string, options: Bun.WebSocketOptions): WebSocket;
  };
  const ws = new Client(origin.replace("http:", "ws:") + "/ws", { headers: { origin } });
  const requestId = randomUUID();
  const watchdog = AbortSignal.timeout(120_000);
  try {
    await new Promise<void>((resolve, reject) => {
      watchdog.onabort = () => reject(watchdog.reason);
      let session: string | undefined;
      let completed = false;
      let journaled = false;
      ws.onclose = () => {
        if (completed && journaled) resolve();
        else reject(new Error("Socket closed before turn completion"));
      };
      ws.onmessage = event => {
        try {
          const frame = JSON.parse(String(event.data)) as ServerMessage;
          if (frame.type === "server_hello") {
            ws.send(JSON.stringify({ type: "client_hello", protocolRev: 3, capabilities: { followUpQueue: true } }));
            ws.send(JSON.stringify({ type: "chat_message", text: prompt, providerId: "ithaca", requestId, draftId: requestId }));
          }
          if (frame.type === "error") throw new Error(frame.message);
          if (frame.type === "session_info" && frame.requestId === requestId) {
            assert.equal(frame.workerProfile?.actualProfile, "governed");
            session = frame.sessionId;
          }
          if (!session || !("sessionId" in frame) || frame.sessionId !== session) return;
          if (frame.type === "result") {
            assert.equal(frame.outcome, "success");
            completed = true;
          }
          if (frame.type === "turn_journal" && frame.journal.state === "complete") {
            assert.equal(frame.journal.profile, "governed");
            journaled = true;
          }
          if (completed && journaled) ws.close(1000);
        } catch (error) {
          reject(error);
        }
      };
    });
  } finally {
    watchdog.onabort = null;
    ws.close();
  }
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
