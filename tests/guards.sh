#!/bin/sh
# Exercise real commands against a disposable repository, never a user's files.
set -eu
root=$PWD
policy=$(realpath "$1")
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
git init -q
mkdir -p docs/assets bin
printf '%s%s\n' 'wyv' 'ern' > docs/assets/probe.txt
if bun "$root/scripts/check-leakage.ts" "$policy" >result 2>&1; then exit 1; fi
grep -F 'Personal string in public tree at docs/assets/probe.txt:1' result
rm docs/assets/probe.txt result
bun "$root/scripts/check-leakage.ts" "$policy"
printf '%s\n' 'app.get("/ithaca", () => "Odysseus")' > bin/server.ts
if bun "$root/scripts/check-shell.ts" >result 2>&1; then exit 1; fi
grep -F 'Application route in host shell: bin/server.ts' result
rm bin/server.ts result
cd "$root"
bun scripts/check-shell.ts
