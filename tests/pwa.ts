// Serve the generated files over loopback. The app itself must install
// and activate the production worker. No account or native store is needed.
import { assertNoCachedApi, checkCapture, checkFallbacks } from "./offline.ts";
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import {
  BRAND_ASSET_SPECIFIER, HTML_ICON_LINKS, WEB_APP_COLORS, WEB_APP_MANIFEST_ICONS,
} from "@schlessera/brain-ui-kit/brand";
import { DEFAULT_SHARE_TARGET_PATH, SHARE_QUERY_PARAM, type StoredShare } from "@schlessera/brain-ui-sdk/share-target";

const files = new Map(Array.from(new Bun.Glob("**/*").scanSync("dist"), path =>
  ["/" + path, Bun.file("dist/" + path)] as const
));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    // A cookie-gated test account exercises authenticated JSON and image
    // requests without any real account, login, provider or private data.
    if (path.startsWith("/api/")) {
      if (request.headers.get("cookie") !== "fixture=ithaca") return new Response(null, { status: 401 });
      if (path === "/api/vpn-check") return Response.json({ accountKey: "odysseus-ithaca" });
      if (path === "/api/files/content") return new Response(files.get("/icon-192.png"));
      return new Response(null, { status: 404 });
    }
    const file = files.get(path === "/" ? "/index.html" : path);
    return file && request.method === "GET" ? new Response(file) : new Response(null, { status: 404 });
  },
});

async function checkIcon(url: URL, name: string) {
  assert.equal(url.origin, server.url.origin);
  const response = await fetch(url);
  assert.equal(response.status, 200, "Missing generated icon " + url.pathname);
  const original = Bun.file(Bun.resolveSync(BRAND_ASSET_SPECIFIER + name, import.meta.dir));
  assert.deepEqual(await response.bytes(), await original.bytes(), "Wrong icon bytes for " + name);
}

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH ??
  Bun.which("google-chrome") ?? Bun.which("chromium");
assert(executablePath, "Set PUPPETEER_EXECUTABLE_PATH to a Chromium browser");
const browser = await puppeteer.launch({
  executablePath,
  args: [
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
try {
  await browser.defaultBrowserContext().setCookie({
    name: "fixture", value: "ithaca", domain: server.url.hostname, path: "/", httpOnly: true,
  });
  const page = await browser.newPage();
  await page.goto(server.url.href);
  const head = await page.evaluate(() => ({
    viewports: Array.from(document.head.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]'),
      meta => meta.content.split(",").map(key => key.trim())),
    manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href,
    links: Array.from(document.head.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]'),
      link => Object.fromEntries(Array.from(link.attributes, attr => [attr.name, attr.value]))),
    themeColors: document.head.querySelectorAll('meta[name="theme-color"]').length,
  }));
  assert.deepEqual(head.viewports, [[
    "width=device-width", "initial-scale=1", "viewport-fit=cover", "interactive-widget=resizes-content",
  ]], "The served viewport must resize content for the keyboard and preserve the existing keys");
  assert(head.manifest);
  const manifestUrl = new URL(head.manifest);
  assert.equal(manifestUrl.origin, server.url.origin);
  const response = await fetch(manifestUrl);
  assert.equal(response.status, 200);
  const manifest = await response.json();
  assert.deepEqual(head.links, HTML_ICON_LINKS.map(link => ({ ...link, href: "/" + link.href })));
  assert.equal(head.themeColors, 0, "HTML theme colors require separate scheme support");
  for (const [i, link] of HTML_ICON_LINKS.entries()) {
    await checkIcon(new URL(head.links[i].href, server.url), link.href);
  }
  for (const [i, icon] of WEB_APP_MANIFEST_ICONS.entries()) {
    await checkIcon(new URL(manifest.icons[i].src, manifestUrl), icon.src);
  }
  assert.deepEqual(manifest.icons, WEB_APP_MANIFEST_ICONS);
  assert.equal(manifest.theme_color, WEB_APP_COLORS.theme_color);
  assert.equal(manifest.background_color, WEB_APP_COLORS.background_color);
  console.log("All HTML and manifest icons match the installed kit");

  const target = manifest.share_target;
  assert.equal(target.action, DEFAULT_SHARE_TARGET_PATH);
  assert.equal(target.method, "POST");
  assert.equal(target.enctype, "multipart/form-data");
  const [field] = target.params.files;
  assert(Array.isArray(field.accept));
  for (const type of [
    "application/gpx+xml", ".gpx", "application/vnd.google-earth.kml+xml", ".kml",
    "application/geo+json", ".geojson", "application/json", ".json",
    "image/*", "application/pdf", "text/plain", "text/markdown", "audio/*",
  ]) assert(field.accept.includes(type), "Missing share accept entry " + type);

  await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 60000 });
  const evidence = await page.evaluate(async () => {
    const probe = await fetch("/api/vpn-check");
    const image = new Image();
    image.src = "/api/files/content?raw=1";
    await image.decode();
    return [(await probe.json()).accountKey, image.naturalWidth];
  });
  assert.deepEqual(evidence, ["odysseus-ithaca", 192]);
  await assertNoCachedApi(page);
  await page.close();
  await server.stop(true);
  await checkCapture(browser, server.url.origin);

  // Submit actual multipart navigations while the origin is unreachable.
  const sharePage = await browser.newPage();
  await sharePage.goto(server.url.href);
  for (const kind of ["track", "mixed", "json"]) {
    const expected = await sharePage.evaluate(async ({ target, kind }) => {
      const { params } = target;
      const gpx = new File([
        '<gpx version="1.1" creator="Odysseus" xmlns="http://www.topografix.com/GPX/1/1">' +
        '<wpt lat="38.4" lon="20.7"><name>Ithaca</name></wpt></gpx>',
      ], "ithaca.gpx", { type: "application/gpx+xml" });
      const json = new File(['{"voyage":"2026-07-12"}'], "ledger.json", { type: "application/json" });
      const form = document.createElement("form");
      form.action = target.action;
      form.method = target.method;
      form.enctype = target.enctype;
      function add(name: string, value: string) {
        const input = document.createElement("input");
        input.name = name;
        input.value = value;
        form.append(input);
      }
      const transfer = new DataTransfer();
      if (kind === "mixed") {
        add(params.title, "Odysseus");
        add(params.text, "Arrival at Ithaca");
        const png = await new Promise<Blob | null>(resolve => document.createElement("canvas").toBlob(resolve));
        if (!png) throw new Error("Cannot create the test image");
        transfer.items.add(new File([png], "sail.png", { type: "image/png" }));
      }
      if (kind !== "json") transfer.items.add(gpx);
      if (kind !== "track") transfer.items.add(json);
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.name = params.files[0].name;
      input.files = transfer.files;
      form.append(input);
      form.id = "test-share";
      document.body.append(form);
      return Promise.all(Array.from(transfer.files, async file => ({
        name: file.name, type: file.type, bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      })));
    }, { target, kind });
    const [landing] = await Promise.all([
      sharePage.waitForNavigation({ waitUntil: "domcontentloaded" }),
      sharePage.evaluate(() => document.querySelector<HTMLFormElement>("#test-share")!.submit()),
    ]);
    assert(landing && landing.ok() && landing.fromServiceWorker(), "Expected the cached app");
    const post = landing.request().redirectChain()[0];
    assert.equal(post.method(), "POST");
    assert.equal(post.url(), new URL(target.action, manifestUrl).href);
    assert.equal(post.response()?.status(), 303);
    assert(post.response()?.fromServiceWorker());
    const url = new URL(sharePage.url());
    assert.equal(url.origin, server.url.origin);
    assert.equal(url.pathname, "/");
    const id = url.searchParams.get(SHARE_QUERY_PARAM);
    assert(id, "Missing share id in worker redirect");
    const share = await sharePage.evaluate(async id => {
      const record = await new Promise<StoredShare | undefined>((resolve, reject) => {
        const open = indexedDB.open("brain-ui-shares");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          try {
            if (!db.objectStoreNames.contains("shares")) return resolve(undefined);
            const read = db.transaction("shares").objectStore("shares").get(id);
            read.onsuccess = () => resolve(read.result);
            read.onerror = () => reject(read.error);
          } finally {
            db.close();
          }
        };
      });
      if (!record) return null;
      const files = await Promise.all(record.files.map(async file => ({
        name: file.name, type: file.type, bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      })));
      return { ...record, files };
    }, id);
    assert(share, "Missing IndexedDB share for the redirected id");
    assert.equal(expected.length, kind === "mixed" ? 3 : 1);
    assert(expected.every(file => file.bytes.length > 0));
    const extra = kind === "mixed" ? { title: "Odysseus", text: "Arrival at Ithaca" } : {};
    assert(Number.isFinite(share.receivedAt));
    assert.deepEqual(share, { id, receivedAt: share.receivedAt, files: expected, ...extra });
    console.log("Offline multipart share retained original names, types and bytes", kind);
  }
  await assertNoCachedApi(sharePage);
  await checkFallbacks(browser, sharePage, server.url.origin);
} finally {
  await browser.close();
  await server.stop(true);
}
