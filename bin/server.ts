import { createApp, MAX_ARCHIVE_BYTES, resolveServerConfig } from "@schlessera/brain-ui-server";
import { createRenderer } from "@schlessera/brain-render-puppeteer";
import { SHARE_MAX_TOTAL_BYTES } from "@schlessera/brain-ui-sdk/protocol";
import { MAX_CLIENT_FRAME_BYTES } from "@schlessera/brain-ui-sdk/schemas";
import { versionRequirements } from "../config/host-requirements.ts";
import { registerStaticRenderers } from "@schlessera/brain-ui-sdk/render";
import { rendererPacks } from "../config/renderer-packs.ts";

for (const pack of rendererPacks) registerStaticRenderers(await pack.print());

const renderer = createRenderer({ noSandbox: false });
const app = await createApp({
  config: resolveServerConfig(),
  appName: (await Bun.file("dist/manifest.webmanifest").json()).name,
  versionRequirements,
  staticRoot: "dist",
  staticImmutablePrefix: "/assets/",
  renderer,
});

const server = Bun.serve({
  hostname: process.env.HOST,
  port: Number(process.env.PORT ?? 3000),
  idleTimeout: 255,
  // Account for multipart framing and WebSocket framing above package limits.
  maxRequestBodySize: Math.max(MAX_ARCHIVE_BYTES, SHARE_MAX_TOTAL_BYTES) + 1_000_000,
  fetch: app.fetch,
  websocket: { ...app.websocket, maxPayloadLength: MAX_CLIENT_FRAME_BYTES + 65536 },
});

async function shutdown() {
  const stopped = server.stop();
  if (app.cancelActiveTurns()) await Bun.sleep(2000);
  await renderer.shutdown();
  await app.close();
  await server.stop(true);
  await stopped;
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
