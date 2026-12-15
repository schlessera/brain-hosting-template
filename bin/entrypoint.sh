#!/bin/sh
set -eu
[ "$(id -u)" = 10001 ] && [ "$(id -g)" = 10001 ] || exit 1
umask 077
if [ -z "${BRAIN_UI_BUILD_REVISION:-}" ]; then
  read -r BRAIN_UI_BUILD_REVISION < /opt/host/source-revision
  export BRAIN_UI_BUILD_REVISION
fi
exec "$@"
