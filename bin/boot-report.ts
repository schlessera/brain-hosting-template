// Standalone, short-lived reporter. No app imports, configuration or listener.
import { mkdtempSync, writeFileSync } from "node:fs";

const { reason, detail } = await Bun.stdin.json();
const page = mkdtempSync("/tmp/brain-boot-") + "/index.html";
writeFileSync(page, `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
  <title>Brain startup refused</title>
</head>
<body>
  <h1>Brain startup refused</h1>
  <p><code>${Bun.escapeHTML(reason)}</code></p>
  <p>${Bun.escapeHTML(detail)}</p>
  <p>Keep writers stopped. Correct the private state layout or verification failure, then restart the app.</p>
</body>
</html>
`, { flag: "wx", mode: 0o600 });
console.log(page);
