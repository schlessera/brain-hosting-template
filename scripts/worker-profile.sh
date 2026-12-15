#!/bin/sh
# Input is the unmodified Moby seccomp v0.3.0 default used by Docker 29.10.1.
set -eu
source_file=${1:?Supply the upstream default.json}
expected=6416b47770785a41ac59073cdc77d9fe98517df2799dc83ef207e622de3053f6
if [ "$(sha256sum < "$source_file")" != "$expected  -" ]; then
  echo 'Expected the reviewed Moby seccomp v0.3.0 default' >&2
  exit 1
fi
# The first six calls support the worker. Chromium also needs chroot when
# Docker drops all capabilities. Keep the upstream clone3 errno rule.
jq '.syscalls += [{"names":["clone","mount","umount2","setns","unshare","pivot_root","chroot"],"action":"SCMP_ACT_ALLOW"}]' "$source_file"
