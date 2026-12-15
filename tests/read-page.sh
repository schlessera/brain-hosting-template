#!/bin/sh
# Example for one staged regular file in a worker. Use a fresh output directory.
set -eu
input=${1:?Supply the absolute path to the staged PDF}
case "$input" in /*) ;; *) echo "Use an absolute input path" >&2; exit 1 ;; esac
test -f "$input" && test ! -L "$input" || { echo "Expected a regular PDF" >&2; exit 1; }
bytes=$(stat -c %s -- "$input")
if [ "$bytes" -gt 33554432 ]; then
  echo "PDF exceeds the 32 MiB input budget" >&2
  exit 1
fi

bounded() {
  timeout -k 2s 20s prlimit --as=805306368 --fsize=16777216 -- "$@"
}
case "${2:?Choose text or image}" in
  text) bounded pdftotext -f 1 -l 1 "$input" page.txt ;;
  image) bounded pdftoppm -f 1 -l 1 -singlefile -scale-to 512 -png "$input" page ;;
  *) echo "Choose text or image" >&2; exit 1 ;;
esac
