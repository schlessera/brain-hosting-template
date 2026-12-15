import assert from "node:assert/strict";
import type { Browser, Page } from "puppeteer-core";

const screen = "[data-local-capture-screen]";
const explanation = "Brain needs to load once while online before it can work offline on this device.";

export async function assertNoCachedApi(page: Page) {
  const keys = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const key of await cache.keys()) urls.push(new URL(key.url).pathname);
    }
    return urls;
  });
  assert(keys.includes("/index.html"), "Missing app precache");
  assert.deepEqual(keys.filter(path => path.startsWith("/api")), [], "Cached API response");
}

// Read keys only. A saved recording must belong to the unassigned partition.
async function recordingOwners(page: Page) {
  return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open("brain-ui-local");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const keys = db.transaction("records").objectStore("records").getAllKeys();
      keys.onerror = () => reject(keys.error);
      keys.onsuccess = () => resolve(keys.result.flatMap(key =>
        Array.isArray(key) && String(key[1]).startsWith("recording:index:") ? [String(key[0])] : []
      ));
      db.close();
    };
  }));
}

export async function checkCapture(browser: Browser, origin: string) {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  const api: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api") || (url.protocol.startsWith("http") && url.origin !== origin))
      api.push(url.href);
  });
  await page.goto(origin);
  await page.waitForSelector(screen, { visible: true }).catch(cause => {
    throw new Error("Offline cold launch did not render local capture", { cause });
  });
  assert.equal(await page.$("textarea"), null, "Protected composer visible offline");
  const button = (label: string) => page.locator('[role="button"][aria-label^="' + label + '"]');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role="button"]'))
    .some(el => el.textContent === "Record on this device" && !el.hasAttribute("aria-disabled")));
  await page.locator("aria/Record on this device").click();
  await page.waitForFunction(() => {
    const timer = document.querySelector("[data-local-recording-sheet] span")?.textContent;
    return timer && timer !== "0:00";
  });
  await page.locator("aria/Stop and save").click();
  const play = '[role="button"][aria-label^="Play recording"]';
  await page.waitForSelector(play);
  // A new document must recover the saved recording without account access.
  await page.reload();
  await page.waitForSelector(screen);
  await button("Play recording").click();
  assert.deepEqual(await recordingOwners(page), ["unassigned"]);
  await page.waitForFunction(() => (document.querySelector("audio")?.currentTime ?? 0) > 0);
  const actions = await page.evaluate(() => Array.from(
    document.querySelectorAll('[role="button"], button'), button => button.textContent?.trim()
  ));
  assert(!actions.some(label => label?.includes("Transcribe") || label?.includes("Add to my account")));
  await button("Discard recording").click();
  await button("Delete recording").click();
  await page.waitForSelector(play, { hidden: true });
  assert.deepEqual(await recordingOwners(page), []);
  const probe = origin + "/api/vpn-check";
  assert(api.includes(probe));
  assert.deepEqual(api.filter(url => url !== probe), [], "Unexpected offline request");
  await assertNoCachedApi(page);
  await page.close();
  console.log("Offline capture, recovery, playback and discard passed");
}

export async function checkFallbacks(browser: Browser, page: Page, origin: string) {
  for (const keepFallback of [true, false]) {
    await page.evaluate(async keep => {
      for (const name of await caches.keys()) {
        if (!keep || name !== "offline-fallback") await caches.delete(name);
      }
    }, keepFallback);
    const response = await page.goto(origin + (keepFallback ? "/missing-shell" : "/missing-both"));
    assert(response && response.fromServiceWorker());
    assert.equal(response.status(), keepFallback ? 200 : 503);
    assert.equal(await page.evaluate(() => document.body.textContent?.trim()), explanation);
    assert.equal(await page.$(screen), null);
  }
  const fresh = await browser.createBrowserContext();
  try {
    const first = await fresh.newPage();
    await assert.rejects(first.goto(origin), /ERR_CONNECTION_REFUSED/);
    assert.equal(await first.$(screen), null);
  } finally {
    await fresh.close();
  }
  console.log("Missing shell, missing fallback and first offline visit passed");
}
