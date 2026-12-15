import { build } from "vite";
import { getManifest } from "workbox-build";
import { BRAND_ASSET_SPECIFIER, HTML_ICON_LINKS, WEB_APP_MANIFEST_ICONS, WEB_APP_COLORS } from "@schlessera/brain-ui-kit/brand";

const manifest = await Bun.file("public/manifest.webmanifest").json();
const branding = Bun.file("branding/name.txt");
if (await branding.exists()) {
  const name = (await branding.text()).trim();
  if (!name || /[<>&]/.test(name)) throw new Error("Provide a plain-text app name");
  manifest.name = manifest.short_name = name;
}
await build({
  configFile: false,
  envFile: false,
  define: { __APP_NAME__: JSON.stringify(manifest.name) },
  build: { target: "es2022" },
  plugins: [{
    name: "host-brand",
    transformIndexHtml: html => ({
      html: html.replace("<title>Brain</title>", () => `<title>${manifest.name}</title>`),
      tags: HTML_ICON_LINKS.map(link => ({
        tag: "link",
        attrs: { ...link, href: "/" + link.href },
        injectTo: "head",
      })),
    }),
  }],
});
await Bun.write("dist/manifest.webmanifest", JSON.stringify({
  ...manifest, ...WEB_APP_COLORS, icons: WEB_APP_MANIFEST_ICONS,
}));
for (const file of [...HTML_ICON_LINKS.map(link => link.href), ...WEB_APP_MANIFEST_ICONS.map(icon => icon.src)]) {
  await Bun.write(`dist/${file}`, Bun.file(Bun.resolveSync(BRAND_ASSET_SPECIFIER + file, import.meta.dir)));
}

const { manifestEntries, warnings } = await getManifest({
  globDirectory: "dist",
  globPatterns: ["**/*"],
  maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
});
if (warnings.length) throw new Error(warnings.join("\n"));
await build({
  configFile: false,
  envFile: false,
  publicDir: false,
  // Vite library builds leave Workbox's environment check for a Node
  // consumer. The browser worker has no process global.
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "self.__WB_MANIFEST": JSON.stringify(manifestEntries),
  },
  build: {
    emptyOutDir: false,
    lib: { entry: "src/service-worker.ts", formats: ["iife"], name: "Worker", fileName: () => "service-worker.js" },
  },
});
if ((await Bun.file("dist/service-worker.js").text()).includes("process.env.NODE_ENV")) {
  throw new Error("Workbox refers to a Node global in the browser worker");
}
