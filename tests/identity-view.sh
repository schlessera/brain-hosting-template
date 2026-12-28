#!/bin/sh
# Each invalid input gets its own container, including a fresh /store.
set -eu
image=${1:?Supply the local worker-identity target}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
test -f "$profile"
for fault in unbound missing different extra valid; do
  container=$(docker run -d --init --pull never --network none \
    --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add KILL \
    --security-opt "seccomp=$profile" --security-opt systempaths=unconfined \
    --tmpfs /store:uid=10001,gid=10001,mode=2775 "$image" sleep 180)
  trap 'docker rm -f "$container" >/dev/null' EXIT
  docker exec "$container" mkdir -m 2775 /store/brain
  if [ "$fault" = valid ]; then
    timeout -k 5s 90s docker exec -i "$container" bun --no-env-file - <tests/identity-view.ts
  else
    docker exec -i -u 0:0 "$container" python3 -I -S - "$fault" <tests/identity-view-faults.py
    if detail=$(timeout -k 5s 90s docker exec -i "$container" bun --no-env-file - <tests/identity-view.ts 2>&1); then
      echo "Invalid worker view accepted for $fault" >&2
      exit 1
    else
      test "$?" -eq 1 || { echo "$detail" >&2; exit 1; }
    fi
    case "$fault" in
      unbound) reason='launch: unauthorized_view' ;;
      extra) reason='view: inspector_handles' ;;
      *) reason='view: unauthorized_view' ;;
    esac
    case "$detail" in *"$reason"*) ;; *) echo "$detail" >&2; exit 1 ;; esac
    docker exec "$container" test ! -e /store/brain/qualified
    echo "$fault rejected before payload start ($reason)"
  fi
  docker exec -u 0:0 "$container" sh -ec '
    test -z "$(ls -A /run/brain-identity)"
    test -z "$(ls -A /run/brain-identity-mounts)"'
  docker rm -f "$container" >/dev/null
  trap - EXIT
done
