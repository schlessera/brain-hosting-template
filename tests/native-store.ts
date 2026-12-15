// Run only against a seeded disposable managed brain. See docs/native-store.md.
import { createApp, resolveServerConfig } from "@schlessera/brain-ui-server";
import { versionRequirements } from "../config/host-requirements.ts";
import type { ServerMessage, SystemStatus } from "@schlessera/brain-ui-sdk/protocol";
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, lstatSync, readFileSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import {
  createNativeBrainManagerClient, launchAgentWorker, nativeWorkerStartupInput,
  parseNativeBrainDelta, prepareNativeWorkerStartupView, prepareWorkerSandbox,
  requireWorkerHost, retainWorkerStartupView, type WorkerStartupView,
} from "@schlessera/brain-host-runtime/internal";

const brainPath = "/store/brain";
const socketPath = "/run/brain-native/store.sock";
assert.equal(process.getuid!(), 10001);
assert.equal(process.umask(), 0o077);
const revision = process.env.BRAIN_UI_BUILD_REVISION;
assert.ok(revision && /^[A-Za-z0-9._+-]{1,64}$/.test(revision), "Missing or invalid host build revision");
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
assert.ok(!ready.recovery);
console.log("Manager ready", ready.capacityBytes, ready.recoveryReserveBytes);
assert.equal(process.argv[2], "--disposable-store");
assert.equal(process.argv[3], ready.brainUuid, "Confirm the disposable subvolume UUID");
const pool = process.argv[4] === "--disposable-pool";
const poolDirs = [".reference-native", "roots", "views", "access"].map(name => "/reference-pool/" + name);
if (pool) {
  const status = await manager.poolStatus();
  assert.equal(process.argv[5], status.fsid, "Confirm the disposable pool filesystem UUID");
  assert.equal(status.qualified, true);
  assert.equal(status.refusal, null);
  assert.equal(status.identities, 0, "Use a fresh disposable pool");
  for (const path of poolDirs) {
    assert.ok(ready.privatePaths.includes(path));
    assert.ok(lstatSync(path).isDirectory());
  }
  console.log("Reference pool qualified", status.accounting?.availableBytes);
} else {
  await assert.rejects(manager.poolStatus(), /No reference pool volume is configured/);
}
const privateFiles = ready.privatePaths.filter(path =>
  path !== "/store/.brain-native" && path !== "/run/brain-native" && !(pool && poolDirs.includes(path))
);
for (const path of privateFiles) assert.ok(!existsSync(path), path);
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

const expectRefusal = process.argv[4] === "--expect-refusal";
const masked = expectRefusal && process.argv[5] === "masked";
if (expectRefusal && !masked) {
  // Managed maintenance runs the CLI version check before the app opens its database.
  const mode = process.argv[5];
  const refusals: Record<string, RegExp> = {
    default: /nsenter: reassociate to namespaces failed: Operation not permitted/,
    pivot: /bwrap: pivot_root: Operation not permitted/,
  };
  assert.ok(Object.hasOwn(refusals, mode), "Choose default, pivot or masked");
  await assert.rejects(async () => {
    const app = await createApp({
      versionRequirements,
      config: resolveServerConfig({
        ...process.env, HOST: "127.0.0.1", AUTH_MODE: "none",
        BRAIN_UI_MODEL_DISCOVERY: "0", BRAIN_UI_PRICING_DISCOVERY: "0",
      }),
    });
    await app.close();
  }, error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Version is unknown for brain CLI during startup.*version probe exited 1/);
    assert.match(error.message, refusals[mode]);
    return true;
  }, "Expected " + mode + " refusal at startup");
  // Maintenance and native lease ledgers can already exist at this point.
  for (const suffix of ["", ".journal.db", ".journal"])
    assert.ok(!existsSync("/state/brain-ui.db" + suffix), "App state opened during refused boot");
  console.log("Managed startup refused before app database creation", mode);
  process.exit(0);
}

async function checkBootRefusals() {
  const loop = "/tmp/ithaca-" + randomUUID();
  symlinkSync(loop, loop);
  try {
    for (const [reason, setting, env] of [
      ["database_in_brain", "DB_PATH", { DB_PATH: brainPath + "/ithaca.db" }],
      ["private_state_in_brain", "BRAIN_UI_INBOX_POKE_TOKEN_FILE", { BRAIN_UI_INBOX_POKE_TOKEN_FILE: brainPath + "/poke" }],
      ["private_state_unverified", "too many symbolic links", { BRAIN_UI_INBOX_POKE_TOKEN_FILE: loop }],
    ] as const) {
      const result = Bun.spawnSync([process.execPath, "--no-env-file", "bin/server.ts"], {
        cwd: "/opt/host", env: { ...process.env, ...env }, timeout: 120_000,
      });
      const log = result.stderr.toString();
      assert.equal(result.exitCode, 1, log);
      const line = log.split("\n").find(line => line.startsWith('{"bootRefusal":'));
      assert.ok(line, "Missing owner diagnostic for " + reason + "\n" + log);
      const report = JSON.parse(line);
      assert.equal(report.bootRefusal, reason);
      assert.ok(report.detail.includes(setting), report.detail);
      assert.match(report.page, /^\/tmp\/brain-boot-[a-zA-Z0-9]+\/index\.html$/);
      const file = lstatSync(report.page);
      assert.equal(file.mode & 0o777, 0o600);
      assert.equal(file.uid, 10001);
      const html = readFileSync(report.page, "utf8");
      assert.ok(html.includes(reason));
      assert.ok(html.includes(Bun.escapeHTML(report.detail)));
      assert.ok(!existsSync(brainPath + "/ithaca.db"));
      assert.deepEqual(readdirSync("/state"), ["home"]);
      console.log("Boot refusal passed", reason);
    }
  } finally {
    unlinkSync(loop);
  }
}
if (!masked) {
  await checkBootRefusals();
  requireWorkerHost(brainPath, { profile: "strict" });
  requireWorkerHost(brainPath, { profile: "governed" });
}

const policy = brainPath + "/context/policies";
const note = brainPath + "/voyage.md";
const rule = policy + "/rule.md";
mkdirSync(policy, { recursive: true });
writeFileSync(rule, "Athena guides Odysseus.\n", { flag: "wx" });
writeFileSync(note, "Ithaca\n", { flag: "wx" });

async function runWorker(profile: "strict" | "governed", view?: WorkerStartupView) {
  // Check real managed views, since a masked directory itself can still exist.
  const views = pool ? readdirSync("/reference-pool/views").map(id => "/reference-pool/views/" + id) : [];
  if (pool) assert.ok(views.length > 0);
  const sandbox = prepareWorkerSandbox(brainPath, {
    profile, areas: [], maskPaths: ["/state", ...ready.privatePaths],
  });
  assert.equal(sandbox.profile, profile, sandbox.fallbackReason);
  const worker = launchAgentWorker({
    brainPath, sandbox, env: { PATH: "/usr/bin:/bin", HOME: "/tmp" },
    startupView: view ? retainWorkerStartupView(view) : undefined,
    turnTempBytes: 64 * 1024 * 1024,
    command: ["/usr/bin/python3", "-I", "-S", "-c", `
import errno, json, os, sys
from pathlib import Path
request = json.load(sys.stdin)
assert request["text"] == "Ithaca"
assert not any(Path("/proc/self/fd", fd).is_symlink()
               for fd in os.listdir("/proc/self/fd") if int(fd) > 2)
for path in ("/state/brain-ui.db", "/run/brain-native/store.sock", "/store/.brain-native/checkpoints", *request["hidden"]):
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
`, profile],
  });
  try {
    // Absolute command arguments can be inferred as required runtime inputs.
    worker.stdin.end(JSON.stringify({ text: "Ithaca", hidden: [...privateFiles, ...views] }));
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

// Only the optional pool run gets a private, empty /ithaca tmpfs.
const repository = "file:///ithaca/odyssey.git";
function seedRepository() {
  assert.deepEqual(readdirSync("/ithaca"), []);
  function git(...args: string[]) {
    const date = "2026-07-12T12:00:00Z";
    const run = Bun.spawnSync(["git", "-c", "user.name=Odysseus", "-c",
      "user.email=odysseus@ithaca.invalid", ...args], {
      cwd: "/ithaca", env: { PATH: "/usr/bin:/bin", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    assert.equal(run.exitCode, 0, run.stderr.toString());
    return run.stdout.toString().trim();
  }
  git("init", "-b", "main");
  writeFileSync("/ithaca/voyage.md", "Ithaca", { flag: "wx" });
  git("add", "voyage.md");
  git("commit", "-m", "Record the voyage");
  git("clone", "--bare", ".", "odyssey.git");
  return git("rev-parse", "HEAD");
}
const commit = pool ? seedRepository() : undefined;
const password = randomUUID();
let toolResult: string | undefined;

// One real Pi turn through the installed relay. Only the model response is fictional.
const prompt = "Odysseus asks for the voyage record on 2026-07-12.";
const model = "claude-sonnet-4-6";
let received = false;
let requests = 0;
const fixture = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  async fetch(request) {
    requests++;
    const raw = await request.text();
    if (new URL(request.url).pathname !== "/v1/messages" || !raw.includes(prompt))
      return new Response("Unexpected fixture request", { status: 400 });
    const acquire = pool && !received;
    if (pool && received && !toolResult) {
      const blocks = JSON.parse(raw).messages.at(-1)?.content;
      const result = Array.isArray(blocks) && blocks.find(block => block.tool_use_id === "toolu_ithaca");
      toolResult = typeof result?.content === "string" ? result.content : result?.content[0]?.text;
    }
    received = true;
    const events = [
      { type: "message_start", message: {
        id: "ithaca", model, role: "assistant", type: "message", content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 },
      } },
      { type: "content_block_start", index: 0, content_block: acquire
        ? { type: "tool_use", id: "toolu_ithaca", name: "reference_source", input: {} }
        : { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: acquire
        ? { type: "input_json_delta", partial_json: JSON.stringify({ repository, revision: "main" }) }
        : { type: "text_delta", text: "Ithaca." } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: acquire ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ];
    return new Response(events.map(event =>
      `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
    ).join(""), { headers: { "content-type": "text/event-stream" } });
  },
});
try {
  await checkServer();
} finally {
  await fixture.stop(true);
}

async function checkServer() {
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
      ...process.env, HOST: "127.0.0.1", AUTH_MODE: "password",
      BRAIN_UI_PASSWORD_HASH: await Bun.password.hash(password), COOKIE_SECRET: randomUUID(),
      BRAIN_UI_MODEL_DISCOVERY: "0", BRAIN_UI_PRICING_DISCOVERY: "0",
      BRAIN_UI_PI_PROFILES: JSON.stringify([{ id: "ithaca", label: "Ithaca", vendor: "anthropic", model }]),
    }),
  });
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 180, fetch: app.fetch, websocket: app.websocket,
  });
  try {
    const origin = server.url.origin;
    const headers: Record<string, string> = { origin };
    const login = await fetch(origin + "/api/auth/login", {
      method: "POST", headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    assert.equal(login.status, 200);
    headers.cookie = login.headers.get("set-cookie")!.split(";")[0];
    if (pool) {
      const owners = await fetch(origin + "/api/auth/principals", { headers });
      assert.equal(owners.status, 200);
      const { principals } = await owners.json() as { principals: { id: string; is_own: boolean }[] };
      const owner = principals.find(p => p.is_own)!;
      const grant = await fetch(origin + "/api/auth/principals/" + owner.id + "/reference-grants", {
        method: "POST", headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ repositoryPrefix: "file:///ithaca" }),
      });
      assert.equal(grant.status, 201, await grant.text());
    }
    await checkRefusedTurn(app, origin, headers);
    if (masked) return; // A real container restriction persists for the life of this app.
    await governedTurn(origin, headers);
    if (pool) {
      assert.ok(toolResult, "No reference source result");
      const result = JSON.parse(toolResult);
      assert.equal(result.ok, true, toolResult);
      assert.equal(result.source.repository, repository);
      assert.equal(result.source.commit, commit);
      assert.equal(result.source.freshness, "fresh");
      assert.ok((await manager.poolStatus()).counts.sealed > 0);
      console.log("Sealed reference source acquired", commit);
    }
    assert.ok(received, "The loopback model never received the turn");
    const status = await fetch(origin + "/api/status", { headers });
    assert.equal(status.status, 200);
    const { runtime } = await status.json() as SystemStatus;
    const ordinary = runtime?.workerHost?.ordinary;
    assert.ok(ordinary?.available && ordinary.trigger === "turn", "Worker status did not recover");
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
    const timing = await fetch(origin + "/api/activity/turn-timings/summary?limit=1", { headers });
    assert.equal(timing.status, 200);
    const { groups } = await timing.json() as { groups: { turns: number; buildRevision: string | null }[] };
    assert.equal(groups.length, 1);
    assert.equal(groups[0].turns, 1);
    assert.equal(groups[0].buildRevision, revision);
    console.log("Turn timing revision", revision);
    await checkStore();
  } finally {
    await server.stop(true);
    await app.close();
  }
}

async function checkRefusedTurn(
  app: Awaited<ReturnType<typeof createApp>>, origin: string, headers: Record<string, string>,
) {
  const host = app.wsHost;
  const backend = await host.registry.getBackendForProfile("ithaca");
  assert.ok(backend?.id === "pi" && host.catalog.recordMessageSource);
  const starts = spyOn(backend, "startTurn");
  const history = spyOn(backend, "getHistory");
  const sources = spyOn(host.catalog, "recordMessageSource");
  try {
    const expected = masked ? /fresh \/proc.*systempaths=unconfined/ : /bubblewrap is missing/;
    if (masked) {
      // Maintenance can boot even though the ordinary worker cannot mount procfs.
      const response = await fetch(origin + "/api/status", { headers });
      assert.equal(response.status, 200);
      const { runtime } = await response.json() as SystemStatus;
      const boot = runtime?.workerHost?.ordinary;
      assert.ok(boot && !boot.available, "Expected masked procfs refusal at boot");
      assert.equal(boot.trigger, "boot");
      assert.match(boot.requirement, expected);
      const governed = runtime?.workerHost?.governed;
      assert.ok(governed && !governed.available);
      assert.equal(governed.reason, "worker_host_unavailable");
      console.log("Managed worker refused at boot", boot.requirement);
      await governedTurn(origin, headers, expected);
    } else {
      // Only the positive container simulates losing the executable after boot.
      const which = Bun.which;
      const lookup = spyOn(Bun, "which").mockImplementation((name, options) =>
        name === "bwrap" ? null : which(name, options));
      try {
        await governedTurn(origin, headers, expected);
      } finally {
        lookup.mockRestore();
      }
    }
    await host.historySettled();
    assert.equal(starts.mock.calls.length, 0, "A backend writer started");
    assert.equal(history.mock.calls.length, 0, "Transcript opened");
    assert.equal(sources.mock.calls.length, 0, "Message source recorded");
    assert.equal(requests, 0, "The model received a request");
    assert.equal(host.coordinator.running.size, 0);
    assert.deepEqual(app.db.query("SELECT count(*) AS n FROM sessions").get(), { n: 0 });
    // Boot maintenance can run concurrently with the chat request.
    assert.deepEqual(app.db.query("SELECT name FROM activity_spans WHERE origin = 'session' OR kind = 'turn'").all(), []);
    const response = await fetch(origin + "/api/status", { headers });
    assert.equal(response.status, 200);
    const { runtime } = await response.json() as SystemStatus;
    const check = runtime?.workerHost?.ordinary;
    assert.ok(check && !check.available);
    assert.equal(check.trigger, "turn");
    assert.match(check.requirement, expected);
    console.log("Turn refused before initialization", check.requirement);
  } finally {
    sources.mockRestore();
    history.mockRestore();
    starts.mockRestore();
  }
}

async function governedTurn(origin: string, headers: Record<string, string>, expected?: RegExp) {
  // With DOM types loaded the global constructor omits Bun's headers overload.
  const Client = WebSocket as typeof WebSocket & {
    new(url: string, options: Bun.WebSocketOptions): WebSocket;
  };
  const ws = new Client(origin.replace("http:", "ws:") + "/ws", { headers });
  const requestId = randomUUID();
  const watchdog = AbortSignal.timeout(120_000);
  try {
    await new Promise<void>((resolve, reject) => {
      watchdog.onabort = () => reject(watchdog.reason);
      let session: string | undefined;
      let refused = false;
      let completed = false;
      let journaled = false;
      ws.onclose = () => {
        if (expected ? refused : completed && journaled) resolve();
        else reject(new Error("Socket closed before turn completion"));
      };
      ws.onmessage = event => {
        try {
          const frame = JSON.parse(String(event.data)) as ServerMessage;
          if (frame.type === "server_hello") {
            ws.send(JSON.stringify({ type: "client_hello", protocolRev: 3, capabilities: { followUpQueue: true } }));
            ws.send(JSON.stringify({ type: "chat_message", text: prompt, providerId: "ithaca", requestId, draftId: requestId }));
          }
          if (frame.type === "error") {
            if (!expected) throw new Error(frame.message);
            assert.equal(frame.code, "BACKEND_REQUEST_ERROR", frame.message);
            assert.equal(frame.requestId, requestId, frame.message);
            assert.equal(frame.failure?.errorClass, "worker_host_unsupported");
            assert.match(frame.message, expected);
            refused = true;
            ws.close(1000);
            return;
          }
          if (expected) assert.ok(frame.type !== "session_info" && frame.type !== "result", "Turn was admitted");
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
