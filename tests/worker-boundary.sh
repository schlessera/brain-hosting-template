#!/bin/sh
# A fresh Docker volume inherits the image's private state directory owner.
# Reattach it at /store so the test uses the image's actual BRAIN_PATH.
set -eu
image=${1:?Supply the local host image}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
test -f "$profile"
docker info --format '{{.ServerVersion}} {{.KernelVersion}} {{.Architecture}} {{.SecurityOptions}}'
docker image inspect "$image" --format '{{.Id}} {{.Config.User}}'
test "$(docker image inspect "$image" --format '{{.Config.User}}')" = 10001:10001
tmp=$(mktemp -d)
volume=$(docker volume create)
trap 'docker volume rm "$volume" >/dev/null && rm -rf "$tmp"' EXIT

# Remove just the pivot_root permission for the negative control.
jq -e '(.syscalls[] | select(.action == "SCMP_ACT_ALLOW").names) -= ["pivot_root"]' "$profile" > "$tmp/no-pivot.json"

container() {
  timeout -k 5s 120s docker run --rm --pull never --network none --cap-drop ALL -i "$@"
}
container -v "$volume:/state" --entrypoint sh "$image" -eu <<'SH'
test "$(id -u)" = 10001
bwrap --version
nsenter --version
mkfifo --version > /tmp/fifo-version
head -1 /tmp/fifo-version
mkdir /state/brain
stat -f -c 'fixture filesystem %t' /state/brain
SH

check() {
  mode=$1
  shift
  echo "Testing $mode"
  container -v "$volume:/store" "$@" --entrypoint bun "$image" --no-env-file - "$mode" < tests/worker-boundary.ts
}
check positive --security-opt "seccomp=$profile" --security-opt systempaths=unconfined
check default --security-opt systempaths=unconfined
check pivot --security-opt "seccomp=$tmp/no-pivot.json" --security-opt systempaths=unconfined
check masked --security-opt "seccomp=$profile"
