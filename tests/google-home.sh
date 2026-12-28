#!/bin/sh
# Exercise only disposable app containers, without a network or real credentials.
set -eu
image=${1:?Supply the local host image}
kit=${2:?Supply the brain-kit repository with the matching release tag}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
dir=$(mktemp -d)
volume=$(docker volume create)
trap 'docker volume rm "$volume" >/dev/null; rm -rf "$dir"' EXIT
mkdir "$dir/config"
cp compose.yaml "$dir/"
: > "$dir/config/local.env"
compose() {
  SITE_ADDRESS=ithaca.example NATIVE_MANAGER_CONTAINER=ithaca WORKER_SECCOMP_PROFILE="$profile" \
    STORE_DIRECTORY=/store SOCKET_DIRECTORY=/run/brain-native STATE_DIRECTORY=/state \
    docker compose --env-file /dev/null --project-directory "$dir" -f "$dir/compose.yaml" "$@" config --format json
}
compose > "$dir/default.json"
jq -e '(.services.app.environment | has("BRAIN_UI_GOOGLE_HOME") or has("BRAIN_UI_GOOGLE_TOKEN_KEY") | not)
  and (.services.app.volumes | all(.source != "google-home"))' "$dir/default.json" >/dev/null
echo 'BRAIN_UI_GOOGLE_TOKEN_KEY=fictional-ithaca-key-for-offline-checks' > "$dir/config/local.env"
cp compose.google.yaml "$dir/"
compose -f "$dir/compose.google.yaml" > "$dir/google.json"
home=$(jq -er '.services.app.environment.BRAIN_UI_GOOGLE_HOME' "$dir/google.json")
test "$home" = /var/lib/brain-google
jq -e --arg home "$home" '
  (.services.app.environment.BRAIN_UI_GOOGLE_TOKEN_KEY | length >= 32) and
  (.services.app.volumes | any(.type == "volume" and .source == "google-home" and .target == $home)) and
  (.services | del(.app) | all(.volumes | all(.source != "google-home"))) and
  (.services | del(.app) | all(.environment | has("BRAIN_UI_GOOGLE_TOKEN_KEY") | not))' "$dir/google.json" >/dev/null
container() {
  timeout -k 5s 120s docker run --rm --pull never --network none --cap-drop ALL -i \
    --security-opt "seccomp=$profile" --security-opt systempaths=unconfined "$@"
}
container -v "$volume:$home" -e "BRAIN_UI_GOOGLE_HOME=$home" "$image" sh -eu <<'SH'
test "$(stat -c '%u:%g:%a' "$BRAIN_UI_GOOGLE_HOME")" = "$(id -u):$(id -g):700"
echo Ithaca > "$BRAIN_UI_GOOGLE_HOME/token.enc"
SH
# Use the release's test-only storage broker with the installed application.
# Mount fixture sources only in this offline container. No Btrfs qualification.
release=1a8615f41f782280889034b5f56a61afe092767d
for file in ui-server/fake-brain-cli ui-server/native-app-fixture ui-server/native-journal-fixture ui-server/fixture-native-startup \
    host-runtime/worker-startup-view-fixture host-runtime/worker-copy-output; do
  mkdir -p "$dir/${file%/*}/helpers"
  git -C "$kit" show "$release:packages/${file%/*}/tests/helpers/${file#*/}.ts" > "$dir/${file%/*}/helpers/${file#*/}.ts"
done
# The installed sibling package has its published name instead of its workspace directory.
sed -i 's|\.\./\.\./\.\./host-runtime/|../../../brain-host-runtime/|g' "$dir/ui-server/helpers/"*.ts
chmod -R a+rX "$dir/ui-server" "$dir/host-runtime"
packages=/opt/host/node_modules/@schlessera
container --tmpfs /store:uid=10001,gid=10001,mode=700 \
  -v "$dir/host-runtime:$packages/brain-host-runtime/tests:ro" \
  -v "$volume:$home" -e "BRAIN_UI_GOOGLE_HOME=$home" --env-file "$dir/config/local.env" \
  "$image" bun --no-env-file - < tests/google-workers.ts

# The offline broker's output stager invokes mount with an empty environment.
# Use the mount(2) syscall the reviewed worker profile allows, without adding
# the new mount API to that profile. This shim never enters the app image.
printf '%s\n' '#!/bin/sh' 'LIBMOUNT_FORCE_MOUNT2=always exec /usr/bin/mount "$@"' > "$dir/mount"
chmod 0555 "$dir/mount"
container --tmpfs /store:uid=10001,gid=10001,mode=700 \
  -v "$dir/mount:/usr/local/bin/mount:ro" \
  -v "$dir/ui-server:$packages/brain-ui-server/tests:ro" \
  -v "$dir/host-runtime:$packages/brain-host-runtime/tests:ro" \
  "$image" bun --no-env-file - <<'TS'
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolveServerConfig } from "@schlessera/brain-ui-server";
import { createFixtureApp } from "./node_modules/@schlessera/brain-ui-server/tests/helpers/native-app-fixture.ts";
import { installFakeBrain, FAKE_INDEX_SOURCE } from "./node_modules/@schlessera/brain-ui-server/tests/helpers/fake-brain-cli.ts";
import { versionRequirements } from "./config/host-requirements.ts";
assert.equal(process.env.BRAIN_UI_GOOGLE_HOME, undefined);
assert.equal(process.env.BRAIN_UI_GOOGLE_TOKEN_KEY, undefined);
mkdirSync(process.env.BRAIN_PATH);
installFakeBrain(process.env.BRAIN_PATH, {
  version: "0.46.0",
  body: 'if (args[0] === "module") console.log(JSON.stringify({enabled:[],available:[]})); else ' + FAKE_INDEX_SOURCE,
});
const password = crypto.randomUUID();
const app = await createFixtureApp({
  versionRequirements,
  config: resolveServerConfig({
    ...process.env, HOST: "127.0.0.1", AUTH_MODE: "password", BRAIN_UI_NATIVE_BRAIN_SOCKET: "",
    BRAIN_UI_PASSWORD_HASH: await Bun.password.hash(password), COOKIE_SECRET: crypto.randomUUID(),
    BRAIN_UI_MODEL_DISCOVERY: "0", BRAIN_UI_PRICING_DISCOVERY: "0",
  }),
});
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch, websocket: app.websocket });
try {
  const origin = server.url.origin;
  const login = await fetch(origin + "/api/auth/login", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const status = await fetch(origin + "/api/google/status", { headers: { origin, cookie } });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).account.reason, "home_unset");
  console.log("Offline app boot without Google passed");
} finally {
  await server.stop(true);
  await app.close();
}
TS
