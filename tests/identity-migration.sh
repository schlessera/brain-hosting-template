#!/bin/sh
# Use only disposable, initialized Docker volumes or temporary bind mounts.
set -eu
image=${1:?Supply the local worker-identity target}
tmp=$(mktemp -d)
brain=$(docker volume create)
state=$(docker volume create)
trap 'docker volume rm "$brain" "$state" >/dev/null; rmdir "$tmp/brain" "$tmp/state" "$tmp"' EXIT
mkdir "$tmp/brain" "$tmp/state"
run() {
  docker run --rm --pull never --network none --cap-drop ALL \
    -v "$content:/store/brain" -v "$private:/state" "$@"
}
migrate() {
  run --user 10001:10001 --entrypoint python3 "$image" -I -S /usr/local/lib/brain-identity/migrate.py "$@"
}
for kind in named bind; do
  content=$brain private=$state
  if [ "$kind" = bind ]; then content=$tmp/brain private=$tmp/state; fi
  run --user 0:0 --cap-add CHOWN --entrypoint sh "$image" -ec '
    chown 10001:10001 /store/brain /state'
  run --entrypoint sh "$image" -ec '
    mkdir -p /state/home
    printf "Athena" >/state/home/credential
    printf "Ithaca" >/state/brain-ui.db
    printf "Pylos" >/store/brain/note
    chmod 755 /store/brain
    chmod 644 /store/brain/note
    ln -s /state /store/brain/unexpected'
  if migrate plan >"$tmp/refusal" 2>&1; then exit 1; fi
  grep -F 'unexpected symlink' "$tmp/refusal"
  rm "$tmp/refusal"
  run --entrypoint rm "$image" /store/brain/unexpected
  plan=$(migrate plan)
  digest=$(printf '%s\n' "$plan" | tail -1)
  if migrate apply invalid >"$tmp/refusal" 2>&1; then exit 1; fi
  grep -F 'layout changed since plan' "$tmp/refusal"
  rm "$tmp/refusal"
  migrate apply "$digest"
  migrate plan | grep -F 'Already migrated'
  run --user 10002:10002 --group-add 10001 --entrypoint sh "$image" -ec '
    test ! -r /state/home/credential
    test ! -r /state/brain-ui.db
    test "$(cat /store/brain/note)" = Pylos
    printf "Odysseus" >>/store/brain/note'
  run --entrypoint sh "$image" -ec '
    test "$(cat /store/brain/note)" = PylosOdysseus
    test "$(cat /state/home/credential)" = Athena
    test "$(cat /state/brain-ui.db)" = Ithaca'
  echo "$kind volume migration and second check passed"
  if [ "$kind" = bind ]; then
    run --entrypoint sh "$image" -ec '
      rm /store/brain/note /state/home/credential /state/brain-ui.db /state/.worker-identity-v1
      rmdir /state/home'
    run --user 0:0 --cap-add CHOWN --entrypoint chown "$image" 0:0 /store/brain /state
  fi
done
