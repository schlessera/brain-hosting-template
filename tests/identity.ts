// Feed to Bun on stdin in the isolated candidate container only.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import {
  hostOutputStagingLimits, launchAgentWorker, prepareWorkerSandbox, probeWorkerHost,
  processStateLedger, recoveredWorkerFile, WORKER_STATE,
} from "@schlessera/brain-host-runtime/internal";

const brainPath = "/store/brain";
const helper = "/usr/local/bin/brain-worker-identity";
assert.equal(process.getuid!(), 10001);
assert.ok(["ordinary", "nested"].includes(process.argv[2]));
assert.equal(process.env.BRAIN_UI_WORKER_IDENTITY_HELPER, helper, "separate identity must be configured");
const status = () => readFileSync("/proc/self/status", "utf8");
for (const name of ["Inh", "Eff", "Prm", "Amb"])
  assert.match(status(), new RegExp("^Cap" + name + ":\\s+0+$", "m"));
assert.equal(statSync(helper).uid, 0);
assert.equal(statSync(helper).mode & 0o7777, 0o4750);
process.umask(0o002);
const bytes = 4 * 1024 * 1024;
for (const profile of ["strict", "governed"] as const) {
  const result = probeWorkerHost(brainPath, { profile, stateBytes: bytes, turnTempBytes: bytes });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.identity, "separate_uid");
  assert.equal(result.workerUid, 10002);
  console.log(profile, result);
}
mkdirSync(brainPath + "/context/policies", { recursive: true });
const sandbox = prepareWorkerSandbox(brainPath, { profile: "governed", areas: [] });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
function launch(program: string, populateState?: (path: string) => void) {
  const worker = launchAgentWorker({
    brainPath, sandbox, stateBytes: bytes, turnTempBytes: bytes, populateState,
    env: { PATH: "/usr/bin:/bin", HOME: WORKER_STATE },
    command: ["/usr/bin/python3", "-I", "-S", "-c", program],
  });
  worker.stdin.end();
  const output = Promise.all([text(worker.stdout), text(worker.stderr)]);
  return { worker, output };
}
const sentinel = "/state/home/sentinel";
writeFileSync(sentinel, "Ithaca", { mode: 0o600 });
assert.equal(readFileSync(sentinel, "utf8"), "Ithaca");
const ledger = processStateLedger();
const baseline = ledger.outputStagingHeld;
const { worker, output } = launch(`
import os, re, pathlib
P = pathlib.Path
assert os.getuid() == 10002
assert re.search(r"^CapEff:\\s+0+$", P("/proc/self/status").read_text(), re.M)
assert re.search(r"^NoNewPrivs:\\s+1$", P("/proc/self/status").read_text(), re.M)
assert not any(P("/proc/self/fd", n).is_symlink() for n in os.listdir("/proc/self/fd") if int(n) > 2)
assert not os.access("/state", os.R_OK)
assert not os.access("/run/brain-identity", os.R_OK)
assert "BRAIN_UI_WORKER_IDENTITY_HELPER" not in os.environ
try: P("/state/home/sentinel").read_text()
except PermissionError: pass
else: raise AssertionError("private sentinel was readable")
assert P(os.environ["HOME"], "seed").read_text() == "Athena"
P("voyage").write_text("Pylos")
P("/tmp/result").write_text("Ithaca")
private = P(os.environ["HOME"], "private")
private.mkdir(mode=0o700)
(private/"result").write_text("Odysseus")
(private/"result").chmod(0o600)
(private/"link").symlink_to("/state/home/sentinel")
(private/"source").write_text("Circe")
os.link(private/"source", private/"alias")
os.mkfifo(private/"fifo", 0o600)
print("Odysseus")
`, root => writeFileSync(root + "/seed", "Athena", { mode: 0o660 }));
try {
  const code = await worker.exited;
  assert.equal(code, 0, "governed payload did not complete");
  assert.equal(readFileSync(brainPath + "/voyage", "utf8"), "Pylos");
  assert.equal(worker.state!.space().total, bytes);
  assert.equal(worker.turnTemp!.space().total, bytes);
  const path = worker.state!.root + "/private/result";
  assert.throws(() => readFileSync(path), { code: "EACCES" });
  const { budgetBytes } = hostOutputStagingLimits();
  const busy = ledger.reserve(undefined, undefined, { allowanceBytes: budgetBytes - baseline, budgetBytes });
  try {
    assert.throws(() => recoveredWorkerFile(path, 100), /worker_identity_recovery_capacity_unavailable/);
  } finally {
    busy.release();
  }
  assert.equal(recoveredWorkerFile(path, 100)?.toString(), "Odysseus");
  assert.equal(ledger.outputStagingHeld, baseline + bytes);
  for (const name of ["link", "source", "alias", "fifo"])
    assert.throws(() => recoveredWorkerFile(worker.state!.root + "/private/" + name, 100));
  assert.equal(recoveredWorkerFile(sentinel, 100), undefined);
  assert.throws(() => recoveredWorkerFile(path, 2));
  assert.equal(recoveredWorkerFile(worker.turnTemp!.root + "/result", 100)?.toString(), "Ithaca");
  assert.equal(ledger.outputStagingHeld, baseline + 2 * bytes);
  console.log("private denial, writes, descriptors, bounded post-exit recovery and budgets passed");
} finally {
  worker.state?.close();
  worker.turnTemp?.close();
}
assert.equal(ledger.outputStagingHeld, baseline);
const [out, err] = await output;
assert.equal(err, "");
assert.equal(out, "Odysseus\n");

function liveWorkers() {
  return readdirSync("/proc").filter(name => {
    if (!/^\d+$/.test(name)) return false;
    try {
      const row = readFileSync("/proc/" + name + "/status", "utf8");
      return /^Uid:\s+10002\s/m.test(row) && !/^State:\s+Z/m.test(row);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  });
}
async function until(check: () => boolean, message: string) {
  const end = performance.now() + 15000;
  while (!check()) {
    assert.ok(performance.now() < end, message);
    await Bun.sleep(20);
  }
}

assert.throws(() => launch('open("not-started","w")', () => { throw Error("cancel setup"); }), /cancel setup/);
await until(() => !liveWorkers().length, "setup cancellation left a worker");
assert.ok(!existsSync(brainPath + "/not-started"));

const nestedPid = process.argv[2] === "nested";
if (!nestedPid) {
  const pulse = brainPath + "/live";
  const { worker: live, output } = launch(`
import os, time
path = os.environ["HOME"] + "/voyage"
with open(path, "w") as f: f.write("Ithaca")
os.chmod(path, 0o600)
with open("${pulse}", "w") as f: f.write("ready")
while True: time.sleep(.02)`);
  const outcome = live.exited.then(code => "code " + code, error => String(error));
  try {
    await until(() => existsSync(pulse), "live writer did not start");
    const path = live.state!.root + "/voyage";
    assert.throws(() => recoveredWorkerFile(path, 100));
    assert.match(await outcome, /recovery_before_termination/);
    await until(() => !liveWorkers().length, "recovery left a writer");
    assert.equal(recoveredWorkerFile(path, 100)?.toString(), "Ithaca");
  } finally {
    live.state?.close();
    live.turnTemp?.close();
  }
  assert.equal((await output)[1], "");
  assert.equal(ledger.outputStagingHeld, baseline);
  console.log("Recovery refused with a live writer and succeeded only after termination");
}
for (const mode of ["freeze", "supervisor", "disconnect", "server", "setup"] as const) {
  if (mode === "setup" && nestedPid) continue;
  const pulse = brainPath + "/" + mode + (nestedPid ? "-nested" : "");
  const nested = `import time
with open('${pulse}', 'a') as f:
 while True: f.write('x'); f.flush(); time.sleep(.02)`;
  const program = nestedPid ? `import subprocess
child=subprocess.Popen(['/usr/bin/unshare','--user','--map-root-user','--pid','--fork','--mount-proc','/usr/bin/python3','-I','-S','-c',${JSON.stringify(nested)}])
raise SystemExit(child.wait())` : nested;
  const size = () => existsSync(pulse) ? statSync(pulse).size : 0;
  if (mode === "server" || mode === "setup") {
    const duringSetup = mode === "setup";
    const command = duringSetup ? 'open("not-started","w")' : program;
    const server = Bun.spawn([process.execPath, "--no-env-file", "-e", `
      import { launchAgentWorker, WORKER_STATE } from "@schlessera/brain-host-runtime/internal";
      const worker = launchAgentWorker({
        brainPath: ${JSON.stringify(brainPath)}, sandbox: ${JSON.stringify(sandbox)},
        env: { HOME: WORKER_STATE }, stateBytes: ${bytes}, turnTempBytes: ${bytes},
        ${duringSetup ? `populateState() {
          require("node:fs").writeFileSync(${JSON.stringify(pulse)}, "setup-ready");
          Bun.sleepSync(30000);
        },` : ""}
        command: ["/usr/bin/python3","-I","-S","-c",${JSON.stringify(command)}],
      });
      worker.stdin.end();
      worker.stdout.resume();
      worker.stderr.pipe(process.stderr);
      await worker.exited;
    `], { stdin: "ignore", stdout: "ignore", stderr: "inherit" });
    try {
      await until(() => size() > 2, "server child never started writing");
    } finally {
      server.kill("SIGKILL");
      assert.equal(await server.exited, 137);
    }
  } else {
    const { worker: running, output } = launch(program);
    const outcome = running.exited.then(code => "code " + code, error => String(error));
    let finished = false;
    void outcome.then(() => { finished = true; });
    try {
      await until(() => size() > 2 || finished, "nested child never started writing");
      assert.equal(finished, false, "nested writer exited early");
      if (mode === "freeze") {
        assert.notEqual(running.freeze(), false);
        const frozen = size();
        await Bun.sleep(160);
        assert.equal(size(), frozen);
        assert.notEqual(running.resume(), false);
        await until(() => size() > frozen, "nested worker did not resume");
        running.kill("SIGKILL");
        assert.notEqual(await outcome, "code 0");
      } else {
        const config = JSON.parse(readFileSync("/proc/" + running.pid + "/cmdline", "utf8").split("\0").at(-2)!);
        if (mode === "supervisor") process.kill(running.pid, "SIGKILL");
        else unlinkSync(config.socket);
        assert.match(await outcome, /supervisor|control|supervision/);
      }
    } finally {
      running.state?.close();
      running.turnTemp?.close();
      const [, stderr] = await output;
      if (stderr) console.error(stderr);
    }
  }
  await until(() => !liveWorkers().length, "live worker after " + mode);
  const stopped = size();
  await Bun.sleep(160);
  assert.equal(size(), stopped, "surviving nested writer");
  assert.ok(!existsSync(brainPath + "/not-started"));
  console.log(mode, nestedPid ? "terminated the nested writer" : "terminated the writer");
}
