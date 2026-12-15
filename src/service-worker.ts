/// <reference lib="webworker" />
import { registerDefaultRoutes, type PrecacheEntry } from "@schlessera/brain-ui-sdk/sw-policy";
import { registerShareTarget } from "@schlessera/brain-ui-sdk/share-target";
import { registerPushHandlers } from "@schlessera/brain-ui-sdk/push-handlers";
import { CacheExpiration, ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst, NetworkOnly } from "workbox-strategies";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] };
registerShareTarget();
registerPushHandlers(self as unknown as Parameters<typeof registerPushHandlers>[0]);
registerDefaultRoutes({
  scope: self as unknown as Parameters<typeof registerDefaultRoutes>[0]["scope"],
  manifest: self.__WB_MANIFEST,
  CacheExpiration, ExpirationPlugin, CacheFirst, NetworkOnly,
  cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute, registerRoute,
});
