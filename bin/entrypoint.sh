#!/bin/sh
set -eu
[ "$(id -u)" = 10001 ] && [ "$(id -g)" = 10001 ] || exit 1
umask 077
exec bun --no-env-file bin/server.ts
