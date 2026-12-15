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
