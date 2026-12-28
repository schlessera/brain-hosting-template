#!/bin/sh
# The app has no active capabilities. Only the helper's three capabilities
# may be available at a privileged exec inside this candidate container.
set -eu
image=${1:?Supply the local worker-identity target}
run() {
  docker run --rm --pull never --network none --cap-drop ALL \
    --cap-add SETUID --cap-add SETGID --cap-add KILL "$@" "$image" echo started
}
test "$(run)" = started
for option in --cap-add=CHOWN --env=BRAIN_UI_WORKER_IDENTITY_HELPER= --user=0:0; do
  if output=$(run "$option" 2>&1); then
    echo "Unexpected startup with $option" >&2
    exit 1
  else
    test "$?" -eq 125
  fi
  case "$output" in
    "Refusing unexpected capability sets"|"Refusing unexpected identity configuration") ;;
    *) echo "$output" >&2; exit 1 ;;
  esac
done
echo "App refused an extra capability, missing helper and wrong UID"
