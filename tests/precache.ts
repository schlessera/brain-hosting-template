import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getManifest, type ManifestEntry } from "workbox-build";
import { buildWorker } from "../scripts/build-worker.ts";

const dir = await mkdtemp(join(tmpdir(), "precache-"));
async function collect() {
  const { manifestEntries, warnings } = await getManifest({
    globDirectory: dir, globPatterns: ["*.txt"],
  });
  assert.deepEqual(warnings, []);
  assert.equal(manifestEntries.length, 2);
  const ithaca = manifestEntries.find(entry => entry.url === "Ithaca.txt");
  const voyage = manifestEntries.find(entry => entry.url === "voyage.txt");
  assert(ithaca && voyage);
  // Exercise an optional Workbox field as well as URL and revision.
  ithaca.integrity = "sha256-" + new Bun.CryptoHasher("sha256").update("Ithaca").digest("base64");
  return [ithaca, voyage];
}

async function worker(entries: ManifestEntry[]) {
  await buildWorker(entries, dir);
  const bytes = await Bun.file(join(dir, "service-worker.js")).bytes();
  const source = new TextDecoder().decode(bytes);
  for (const { url, revision, integrity } of entries) {
    assert(source.includes(url), `Missing precache URL for ${url}`);
    assert(revision && source.includes(revision), `Missing revision for ${url}`);
    if (integrity) assert(source.includes(integrity), `Missing integrity for ${url}`);
  }
  return bytes;
}

try {
  await Bun.write(join(dir, "Ithaca.txt"), "Ithaca");
  await Bun.write(join(dir, "voyage.txt"), "Departing");
  const entries = await collect();
  const original = await worker(entries);
  const reversed = await worker(entries.toReversed());
  assert(Bun.deepEquals(original, reversed), "Precache enumeration changed worker bytes");

  await Bun.write(join(dir, "voyage.txt"), "Returning");
  const changed = await collect();
  assert.deepEqual(changed[0], entries[0]);
  assert.notEqual(changed[1].revision, entries[1].revision);
  const updated = await worker(changed);
  assert(!Bun.deepEquals(original, updated), "Asset edit did not change worker bytes");
} finally {
  await rm(dir, { recursive: true, force: true });
}
