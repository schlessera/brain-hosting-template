#!/bin/sh
set -eu
# An env-file must never turn a separate-identity launch into a shared one.
if [ "${BRAIN_UI_WORKER_IDENTITY_HELPER:-}" != /usr/local/bin/brain-worker-identity ] ||
   [ "$(id -u):$(id -g)" != 10001:10001 ]; then
  echo 'Refusing unexpected identity configuration' >&2
  exit 125
fi
for path in /state /state/home; do
  test "$(stat -c '%u:%g:%a' "$path")" = 10001:10001:700
done
# Require a complete receipt from the entrypoint process itself. The only
# bounding bits are KILL (5), SETGID (6) and SETUID (7).
if ! awk '
  /^Cap(Inh|Prm|Eff|Amb):/ && $2 ~ /^0+$/ { empty[$1] = 1 }
  /^CapBnd:/ && $2 ~ /^0*e0$/ { bounded = 1 }
  END { exit !(bounded && length(empty) == 4) }
' "/proc/$$/status"; then
  echo 'Refusing unexpected capability sets' >&2
  exit 125
fi
if [ -z "${BRAIN_UI_BUILD_REVISION:-}" ]; then
  read -r BRAIN_UI_BUILD_REVISION < /opt/host/source-revision
  export BRAIN_UI_BUILD_REVISION
fi
umask 002
exec "$@"
