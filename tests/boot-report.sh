#!/bin/sh
# Linux, from the checkout root. Trace the isolated reporter, not createApp's layout check.
set -eu
umask 077
report=
fixture=$(mktemp -d)
cleanup_report() {
  if [ -n "${report:-}" ]; then
    rm -f "$report"
    rmdir "${report%/*}"
    report=
  fi
}
trap 'cleanup_report; rm -rf "$fixture"' EXIT
mkdir "$fixture/brain"
touch "$fixture/state.db"
for reason in database_in_brain private_state_in_brain private_state_unverified; do
  page=$(printf '{"reason":"%s","detail":"Ithaca & <Pylos>"}\n' "$reason" |
    BRAIN_PATH="$fixture/brain" DB_PATH="$fixture/state.db" \
    strace -f -qq -s 4096 -e trace=%file,bind,listen,connect -o "$fixture/trace" \
      bun --no-env-file bin/boot-report.ts)
  printf '%s\n' "$page" | grep -Eq '^/tmp/brain-boot-[a-zA-Z0-9]+/index\.html$'
  report=$page
  grep -Fq "$page" "$fixture/trace"
  if grep -F -e "$fixture/brain" -e "$fixture/state.db" -e '"/store/' -e '"/state/' \
      -e 'bind(' -e 'listen(' -e 'connect(' "$fixture/trace"; then
    echo "Unexpected state or network access" >&2
    exit 1
  fi
  test "$(stat -c %a "$page")" = 600
  test "$(stat -c %a "${page%/*}")" = 700
  grep -Fq "<code>$reason</code>" "$page"
  grep -Fq 'Ithaca &amp; &lt;Pylos&gt;' "$page"
  cleanup_report
  echo "Isolated report passed: $reason"
done
