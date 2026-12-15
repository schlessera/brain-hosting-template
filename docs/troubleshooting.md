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
