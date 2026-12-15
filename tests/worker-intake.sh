#!/bin/sh
# Run from the checkout root. The host provides qpdf only to create a locked
# synthetic fixture. No host mounts, credentials or runtime installs are needed.
set -eu
image=${1:?Supply the local host image}
profile=${WORKER_SECCOMP_PROFILE:?Select the worker seccomp file}
test -f "$profile"
locked=$(qpdf --empty --encrypt voyage ithaca 256 -- - | base64 -w0)
reader=$(cat tests/read-page.sh)
test -n "$locked"
docker run --rm --pull never -i --network none --cap-drop ALL \
  --security-opt "seccomp=$profile" --security-opt systempaths=unconfined \
  --env "LOCKED_PDF=$locked" --env "READER=$reader" --entrypoint bun "$image" --no-env-file -e '
import { launchAgentWorker, prepareWorkerSandbox } from "@schlessera/brain-host-runtime/internal";
import { mkdirSync, writeFileSync } from "node:fs";

const brainPath = "/tmp/brain";
mkdirSync(brainPath);
writeFileSync("/tmp/server-only", "Odysseus");
writeFileSync(brainPath + "/read-page.sh", process.env.READER);
writeFileSync(brainPath + "/locked.pdf", Buffer.from(process.env.LOCKED_PDF, "base64"));

const worker = launchAgentWorker({
  brainPath,
  sandbox: prepareWorkerSandbox(brainPath, { profile: "governed", areas: [] }),
  env: { PATH: "/usr/bin:/bin", HOME: "/tmp", LC_ALL: "C" },
  turnTempBytes: 64 * 1024 * 1024,
  command: ["/usr/bin/python3", "-I", "-S", "-c", await Bun.stdin.text()],
});
worker.stdin.end();
try {
  worker.stdout.pipe(process.stdout);
  worker.stderr.pipe(process.stderr);
  process.exitCode = await worker.exited;
  await worker.released();
} finally {
  worker.turnTemp?.close();
}
' < tests/worker-intake.py
