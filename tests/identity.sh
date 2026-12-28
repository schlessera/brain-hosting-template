#!/bin/sh
# A private, networkless PID namespace, with no host data or manager.
set -eu
image=${1:?Supply the local worker-identity target}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
test -f "$profile"
sh tests/identity-bootstrap.sh "$image"
sh tests/identity-view.sh "$image"
test "$(docker image inspect "$image" --format '{{.Config.User}}')" = 10001:10001
container=$(docker run -d --init --pull never --network none \
  --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add KILL \
  --security-opt "seccomp=$profile" --security-opt systempaths=unconfined \
  --tmpfs /store:uid=10001,gid=10001,mode=2775 "$image" sleep 300)
trap 'docker rm -f "$container" >/dev/null' EXIT
docker exec "$container" mkdir -m 2775 /store/brain
# The protocol test needs a genuine same-UID server ancestor.
docker exec -i "$container" sh -ec 'python3 -I -S -; echo "Protocol controls passed"' < tests/identity-protocol.py
for mode in ordinary nested; do
  timeout -k 5s 120s docker exec -i "$container" bun --no-env-file - "$mode" < tests/identity.ts
  docker exec -u 0:0 "$container" sh -ec '
    test -z "$(ls -A /run/brain-identity)"
    test -z "$(ls -A /run/brain-identity-mounts)"'
  echo "$mode left no outstanding launch records or mountpoints"
done
