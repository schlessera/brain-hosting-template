# Host build inputs

**This is an extraction foundation.** Keep it offline until the worker,
storage, renderer, share, login and [clean-room checks](decisions/generated-host.md#dependency-order)
have passed on the target host. Compose requires an administrator-prepared
[fixed store](native-store.md) and a host-qualified security profile.

Use Linux x86-64 and Bun 1.4.2 or later. Run `bun install --frozen-lockfile
--ignore-scripts`, `bun run typecheck` and `bun run build` in a fresh host
checkout. Build the image with `docker build -t brain-host .`. Keep the brain
in its own repository with its own frozen install. Never copy a host install
into the brain. Match the content CLI to the host minimum in
`config/host-requirements.ts` and check its SDK from its own importer.

## Files you control

- Copy `.env.example` to `.env` for Compose interpolation. Supply a public
  DNS name you control as `SITE_ADDRESS`. Only Caddy publishes ports.
  Keep the app network private and dedicated to that proxy.
- Store runtime settings in `config/local.env` with private file permissions.
  Use Compose with raw env-file support. Supply literal unquoted values
  for `BRAIN_UI_PASSWORD_HASH` (Argon2id) and a private random `COOKIE_SECRET`.
  Do not pass runtime settings as build arguments. Read the
  [package environment reference](https://github.com/schlessera/brain-kit/blob/main/packages/ui-server/README.md#environment)
  for provider settings. Claude subscription access uses `CLAUDE_CODE_OAUTH_TOKEN`.
  Leave `CLAUDE_CODE_PATH` unset. Keep completion credentials separate.
  For custom Claude or Pi gateways, check the
  [inference relay origins](hosting-requirements.md#inference-relay-origins).
- Optional `branding/name.txt` supplies the public display name at build time.
  It is ignored by git and **included in the build**. Never put secrets there.
  Rebuild after changing it. The kit supplies the icons and default colors.

## Prerequisites for Compose

[Prepare and start the separate manager](native-store.md#start-and-stop-in-order)
as root before the app. Follow
[the launcher check and service instructions](hosting-requirements.md#configure-and-start-the-released-services)
for the matching `brain-native-store` binary. Set `NATIVE_MANAGER_CONTAINER` to its container
name so the app joins its PID namespace. Stop the app before the manager and
recreate the app when replacing the manager.

Mount the same top-level managed Btrfs store at `/store` and the protected
socket directory at `/run/brain-native` in both containers. Set
`STORE_DIRECTORY` and `SOCKET_DIRECTORY` to those host bind sources. Use
`/store/brain`, `/run/brain-native/store.sock` and app UID/GID 10001 in
the manager configuration. Never give the app the block device or manager
privileges. Put `STATE_DIRECTORY` on a [separate filesystem or subvolume](hosting-requirements.md#private-app-state)
from the brain. Supply the directory and its `home` subdirectory,
both owned by 10001:10001 with mode 0700. Persist the whole directory,
including the [UI database and journal files](hosting-requirements.md#ui-database-and-journal-files)
(`DB_PATH.journal.db` with its `-wal` and `-shm` sidecars) and the lease ledger.

For optional managed source and worktrees, provision [a second volume for code](hosting-requirements.md#a-second-volume-for-code) before startup.

Follow the [worker profile checks](worker-probe.md) before supplying the
host-qualified seccomp file as `WORKER_SECCOMP_PROFILE`. Namespace
and fresh procfs setup require real qualification. The Compose option
`systempaths=unconfined` removes Docker's default system-path masks. Do not
use this configuration until worker masks and denied operations have been
verified under [the container checks](https://github.com/schlessera/brain-hosting-template/issues/13).
The app and workers share one non-root UID. See the
[limits and migration requirements](worker-identities.md).

## Optional Google storage

Leave the Google settings unset and use the base Compose file to run without
Google. To connect Gmail, first read the [Google setup and key custody guide](https://github.com/schlessera/brain-kit/blob/1a8615f41f782280889034b5f56a61afe092767d/docs/hosting/google.md#the-host-the-credential-home-and-its-key)
and prepare your [privacy statement](google-privacy.md).

1. Generate a key with `openssl rand -base64 32`. Save it in your secret
   store and add `BRAIN_UI_GOOGLE_TOKEN_KEY` with that literal value (at
   least 32 characters) to the app's private `config/local.env` only. Keep
   it out of Compose interpolation, builds, logs and volume backups.
2. Add `-f compose.google.yaml` after `-f compose.yaml` every time you manage
   the app. Recreate it. Only the app gets the `google-home` named volume
   at `BRAIN_UI_GOOGLE_HOME=/var/lib/brain-google`. A new volume inherits
   owner 10001:10001 and mode 0700 from the image. Verify these with
   `stat -c '%u:%g:%a' /var/lib/brain-google` in the container before
   connecting. Preserve the Compose project name and the volume when
   replacing containers. Never use `down -v` on this project.
3. Follow [Connect](https://github.com/schlessera/brain-kit/blob/1a8615f41f782280889034b5f56a61afe092767d/docs/hosting/google.md#connect)
   as the app user in the app container, with the same home and key.
   Keep the client file private and remove it after connecting.
4. Follow [backup and restore](https://github.com/schlessera/brain-kit/blob/1a8615f41f782280889034b5f56a61afe092767d/docs/hosting/google.md#backups).
   You can omit the volume and reconnect. If you back it up, protect the
   copy as a live grant, recover its matching key separately and never
   restore it over a disconnect. Keep the Google ledger with the UI database.

On a disposable host with the [worker profile](worker-probe.md) set, run
`sh tests/google-home.sh brain-host /path/to/brain-kit` from the host checkout.
The second argument supplies the matching 0.46.0 offline test helpers from
git. The check uses fresh containers, fictional credentials and a test storage
broker for the unconfigured boot. Run the separate native storage checks
before relying on the host.

## Browser assets

The build writes `dist/index.html`, `dist/manifest.webmanifest` and
`dist/service-worker.js`. The [manifest source](../public/manifest.webmanifest)
pairs MIME types and extensions for GPX, KML and GeoJSON alongside images,
PDFs, text, audio and generic JSON. Track intake needs brain-kit 0.40.0 or
later. The [worker entry](../src/service-worker.ts) uses the SDK share
handler. It stores original bytes in IndexedDB and redirects to the app
with a local ID. Review incoming shares before sending them. Sender-supplied
names and types cannot establish that the contents are valid tracks.

The [client](../src/client.tsx) enables the package's durable local recorder.
Cached cold capture requires brain-kit 0.41.0 or later, a secure browser
context with recording and storage support, and a completed online install.
The host pins 0.46.0 across packages. The build precaches the shell and
its assets. The SDK keeps API responses out of Cache Storage and uses
[offline.html](../public/offline.html) as a last resort.

After building, run `bun tests/pwa.ts` with Chrome installed or set
`PUPPETEER_EXECUTABLE_PATH` to a compatible Chromium executable. The test
uses a temporary browser profile, simulated microphone and fictional
account on loopback. It stops the server before exercising offline
recording and sharing. No real account or microphone is needed.

## PDF and PNG rendering

The [image](../Dockerfile) sets `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`
for the renderer. It uses full Debian Chromium so the browser, libraries
and sandbox come from the same distribution. The pinned build supports
the CSS margin boxes used for page numbers. Keep the matching
`@schlessera/brain-render-puppeteer` in the frozen host install. Recheck
the browser and fonts when updating the image.

Leave `BRAIN_UI_CHROME_NO_SANDBOX` and `BRAIN_CHROME_NO_SANDBOX` unset.
Setting either to `1` disables the browser sandbox for the CLI. The
[server](../bin/server.ts) explicitly keeps it enabled. Qualify the
app's seccomp profile for Chromium as well as workers. A profile that
blocks Chromium's sandbox setup can fail at launch with a zygote error.

The build runs `fc-cache -f` for the system fonts. With the image defaults
the browser also writes to `/state/home/.cache/fontconfig`. Keep that
directory private and writable by UID 10001, including after a restore.

After building, export `WORKER_SECCOMP_PROFILE` with the path used for
Compose. On Linux with Docker and GNU coreutils, run this from the
checkout root on a disposable host.

```sh
sheet=$(mktemp --suffix=.png)
sh tests/render.sh brain-host > "$sheet" && printf '%s\n' "$sheet"
```

The [check](../tests/render.sh) runs offline as the image user with no
mounted state. It tests the image's CLI, cache access, font embedding,
invitation pagination and footer, and reports two itinerary render times.
Open the PNG and check for ✘ ✔ ☀ ⚠ → and a blue dolphin with no missing
glyphs. Repeat the check after changing fonts or browser versions.
Check the independently installed content CLI separately.

## Reading attachments in a worker

The image installs Debian's ImageMagick 7 (`magick`) and Poppler
(`pdftotext` and `pdftoppm`). Workers can inspect a staged attachment
locally. Leave the original alone and write derivatives to a fresh directory
in the worker's private `/tmp`. Treat the file and its name as untrusted.
Use fixed local names and discard output after any error.

For a JPEG copied to `ithaca.jpg` there, this enlarges a 24 by 16 pixel
crop to a 48 by 32 PNG. The offset is measured from the upper left.

```sh
timeout -k 2s 20s prlimit --as=805306368 --fsize=16777216 -- \
  magick ithaca.jpg -crop 24x16+36+8 +repage -resize 200% detail.png
```

The [image policy](../config/image-policy.xml) permits JPEG, PNG and WebP
and allows HEIC decoding where supported by the installed codec. It caps
each side at 12,000 pixels, the area at 32 megapixels and the memory cache
at 384 MiB. Disk and memory-mapped pixel caches and external delegates are
disabled. A transformation can run out of cache below the dimension limits.

For PDFs, the [tested shell example](../tests/read-page.sh) takes an
absolute path to a staged regular file and either `text` or `image`. It
rejects inputs over 32 MiB, reads page one and writes `page.txt` or
`page.png` (512 pixels on the long side). Use the commands in the example
inside the worker. The test scripts stay outside the runtime image.

Both examples allow 20 seconds per invocation with a two-second kill grace,
768 MiB of address space and 16 MiB per output file. These limits come from
the commands. Direct Poppler calls need their own bounds. Keep the worker's
resource limits in place.

### Check the built image

On a disposable Linux host with Docker, GNU coreutils and `qpdf` for the
encrypted test fixture, export `WORKER_SECCOMP_PROFILE` with the same
profile path used for Compose. From the checkout root run
`sh tests/worker-intake.sh brain-host` after building the image. This runs
the installed worker launcher offline as 10001:10001 with all capabilities
dropped and no host mounts. It checks the private temporary area, a crop,
format conversion, text and raster output, and refusals. It does not
exercise a provider turn or qualify the rest of the host.
