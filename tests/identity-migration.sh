#!/bin/sh
# Use only disposable, initialized Docker volumes or temporary bind mounts.
set -eu
image=${1:?Supply the local worker-identity target}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
test -f "$profile"
tmp=$(mktemp -d)
brain=$(docker volume create)
state=$(docker volume create)
trap 'docker volume rm "$brain" "$state" >/dev/null; rmdir "$tmp/brain" "$tmp/state" "$tmp"' EXIT
mkdir "$tmp/brain" "$tmp/state"
run() {
  timeout -k 5s 120s docker run --rm --pull never --network none --cap-drop ALL \
    -v "$content:/store/brain" -v "$private:/state" "$@"
}
migrate() {
  run --user 10001:10001 --entrypoint python3 "$image" -I -S /usr/local/lib/brain-identity/migrate.py "$@"
}
# Recreate the container for each turn. The installed coordinator and
# setuid helper must use the migrated directories through the real sandbox.
turn() {
  run --init -i --cap-add SETUID --cap-add SETGID --cap-add KILL \
    --security-opt "seccomp=$profile" --security-opt systempaths=unconfined \
    "$image" bun --no-env-file - "$@" <<'TS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launchAgentWorker, prepareWorkerSandbox, WORKER_STATE } from "@schlessera/brain-host-runtime/internal";

const brainPath = "/store/brain";
const [before, after] = process.argv.slice(2);
assert.equal(process.getuid(), 10001);
assert.equal(readFileSync("/state/home/credential", "utf8"), "Athena");
assert.equal(readFileSync("/state/brain-ui.db", "utf8"), "Ithaca");
assert.equal(readFileSync(brainPath + "/note", "utf8"), before);
const sandbox = prepareWorkerSandbox(brainPath, { profile: "governed", areas: [] });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
const worker = launchAgentWorker({
  brainPath, sandbox, stateBytes: 4194304, turnTempBytes: 4194304,
  env: { HOME: WORKER_STATE },
  command: ["/usr/bin/python3", "-I", "-S", "-c", `
import os, sys
assert os.getuid() == 10002
assert not os.access("/state/home/credential", os.R_OK)
assert not os.access("/state/brain-ui.db", os.R_OK)
assert not os.access("private", os.R_OK)
assert not os.access("private/note", os.R_OK)
with open("note") as f: assert f.read() == sys.argv[1]
with open("note", "a") as f: f.write(sys.argv[2])
`, before, after],
});
worker.stdin.end();
worker.stdout.resume();
worker.stderr.pipe(process.stderr);
try {
  assert.equal(await worker.exited, 0);
} finally {
  worker.state?.close();
  worker.turnTemp?.close();
}
assert.equal(readFileSync(brainPath + "/note", "utf8"), before + after);
TS
}
for kind in named bind; do
  content=$brain private=$state
  if [ "$kind" = bind ]; then content=$tmp/brain private=$tmp/state; fi
  run --user 0:0 --cap-add CHOWN --entrypoint sh "$image" -ec '
    chown 10001:10001 /store/brain /state'
  run --entrypoint sh "$image" -ec '
    mkdir -p /state/home /store/brain/context/policies
    printf "Athena" >/state/home/credential
    printf "Ithaca" >/state/brain-ui.db
    printf "Pylos" >/store/brain/note
    chmod 755 /store/brain
    chmod 644 /store/brain/note
    mkdir -m 700 /store/brain/private
    printf "Circe" >/store/brain/private/note
    chmod 600 /store/brain/private/note'
  # An existing stage-1 installation has already populated the protected
  # paths. Use the actual resolver, including its set of Git directories.
  run -i --entrypoint bun "$image" --no-env-file - <<'TS'
import assert from "node:assert/strict";
import { prepareWorkerSandbox } from "@schlessera/brain-host-runtime/internal";

const sandbox = prepareWorkerSandbox("/store/brain", { profile: "governed", areas: [] });
assert.equal(sandbox.profile, "governed", sandbox.fallbackReason);
TS
  run --entrypoint ln "$image" -s /state /store/brain/unexpected
  if migrate plan >"$tmp/refusal" 2>&1; then exit 1; fi
  grep -F 'unexpected symlink' "$tmp/refusal"
  rm "$tmp/refusal"
  run --entrypoint rm "$image" /store/brain/unexpected
  run --user 10002:10002 --group-add 10001 --entrypoint sh "$image" -ec '
    test ! -w /store/brain/note'
  plan=$(migrate plan)
  digest=$(printf '%s\n' "$plan" | tail -1)
  if migrate apply invalid >"$tmp/refusal" 2>&1; then exit 1; fi
  grep -F 'layout changed since plan' "$tmp/refusal"
  rm "$tmp/refusal"
  migrate apply "$digest"
  migrate plan | grep -F 'Already migrated'
  run --entrypoint sh "$image" -ec '
    test "$(stat -c %a /store/brain/private)" = 700
    test "$(stat -c %a /store/brain/private/note)" = 600'
  turn Pylos Odysseus
  turn PylosOdysseus Telemachus
  migrate plan | grep -F 'Already migrated'
  echo "$kind volume migration and two separate-UID turns passed"
  if [ "$kind" = bind ]; then
    run --entrypoint sh "$image" -ec '
      find /store/brain /state -xdev -mindepth 1 -delete'
    run --user 0:0 --cap-add CHOWN --entrypoint chown "$image" 0:0 /store/brain /state
  fi
done
