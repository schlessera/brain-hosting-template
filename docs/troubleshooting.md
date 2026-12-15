# Build and startup checks

- If the frozen install or version check fails, compare the entry's resolved
  package with the manifest, override and lockfile. Check the content install
  separately. Do not force a source export condition.
- If the manager refuses readiness, verify the existing store, device,
  absolute paths, PID namespace, socket permissions and persistent lease
  ledger against [storage requirements](hosting-requirements.md). Never
  recreate a store to clear a startup failure.
- If workers refuse startup, verify the [identity and namespace requirements](worker-identities.md).
  A configured helper failure must refuse execution. Never retry under the
  shared UID or run the app as root to clear a warning.
- For rendering, the image pins Debian Chromium and sets
  `PUPPETEER_EXECUTABLE_PATH` to its launcher. This keeps the browser and
  fonts in the same distribution. Check its sandbox and the app user's
  writable font cache. The host keeps the sandbox enabled and does not
  honor `BRAIN_UI_CHROME_NO_SANDBOX`.

## Private state refused at startup

If the app exits with code 1, check `docker compose logs app` for a JSON
line with `bootRefusal`, `detail` and `page`. The app has no authenticated
listener at this point. A separate process writes a static HTML report
inside the stopped app container. Only the diagnostic text and reason
go to that process. It starts no server. Keep the report and logs private.

Before removing or recreating the container, copy the report to a private
directory on the Docker host. Set `page` to the exact path in the latest
refusal for that container, of the form `/tmp/brain-boot-…/index.html`.
If `page` is null, the report could not be written. Use the same diagnostic
in the log. Include any [pool override](hosting-requirements.md#a-second-volume-for-code)
on the Compose commands.

```sh
umask 077
app=$(docker compose ps --all --quiet app)
report=$(mktemp -d)
docker cp "${app:?Find the stopped app container}:${page:?Set the logged report path}" "$report/index.html"
```

Open the copied file locally. Keep writers stopped and preserve a
[stopped backup](hosting-requirements.md#before-changing-an-existing-installation)
before repairs.

| Reason | What to check |
| --- | --- |
| `database_in_brain` | Move the database and [all companion files](hosting-requirements.md#ui-database-and-journal-files) together to private app state outside the brain. Check `DB_PATH` and remove aliases from the brain. |
| `private_state_in_brain` | Correct the private location named in the detail, including aliases into the brain. Check the poke token, journal and lease paths. |
| `private_state_unverified` | Resolve the reported path, permission, filesystem or concurrent-change problem. Verification could not finish. Preserve the data and worker masks. |

After repair, [start the services in order](native-store.md#start-and-stop-in-order).
Recreate the app if configuration or mounts changed. Confirm healthy startup
and worker status before enabling writers. The stopped app never retries
admission by itself.

## Attachment reads

If a worker cannot find `magick`, `pdftotext` or `pdftoppm`, check the
running image against the reviewed Dockerfile and repeat the
[worker test](setup.md#check-the-built-image). Update Debian package pins
and the image policy through a reviewed copied-file upgrade. Rebuild and
retest the image. Never install tools from a turn.

A width, height or cache error means the image exceeded the
[processing budget](setup.md#reading-attachments-in-a-worker). Request a
smaller export or a single JPEG or PNG if the codec cannot read the photo.
For a malformed, password-protected or oversized PDF, ask for a valid,
unlocked copy of just the pages needed. An empty text result can mean a
scan. Inspect one bounded page with `pdftoppm`. Neither tool performs OCR.
If a command times out or leaves partial output, discard it.
