#!/bin/sh
set -eu
# An env-file must never turn a separate-identity launch into a shared one.
test "${BRAIN_UI_WORKER_IDENTITY_HELPER:-}" = /usr/local/bin/brain-worker-identity
for path in /state /state/home; do
  test "$(stat -c '%u:%g:%a' "$path")" = 10001:10001:700
done
# This target depends on Docker dropping the app's active capability sets.
if grep -Eq '^Cap(Inh|Prm|Eff|Amb):[[:space:]]+.*[1-9a-fA-F]' /proc/self/status; then
  echo 'Refusing privileged app' >&2
  exit 125
fi
test "$(id -u):$(id -g)" = 10001:10001
if [ -z "${BRAIN_UI_BUILD_REVISION:-}" ]; then
  read -r BRAIN_UI_BUILD_REVISION < /opt/host/source-revision
  export BRAIN_UI_BUILD_REVISION
fi
umask 002
exec "$@"
