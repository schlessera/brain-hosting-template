import { join } from "node:path";
import { build } from "vite";
import type { ManifestEntry } from "workbox-build";

export async function buildWorker(manifestEntries: readonly ManifestEntry[], outDir: string) {
  // Workbox emits one entry per file in filesystem order. Compare URLs
  // by code unit so neither the filesystem nor the build locale matters.
  const ordered = manifestEntries.toSorted((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
  await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    // Vite library builds leave Workbox's environment check for a Node
    // consumer. The browser worker has no process global.
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      "self.__WB_MANIFEST": JSON.stringify(ordered),
    },
    build: {
      outDir,
      emptyOutDir: false,
      lib: { entry: "src/service-worker.ts", formats: ["iife"], name: "Worker", fileName: () => "service-worker.js" },
    },
  });
  if ((await Bun.file(join(outDir, "service-worker.js")).text()).includes("process.env.NODE_ENV")) {
    throw new Error("Workbox refers to a Node global in the browser worker");
  }
}
