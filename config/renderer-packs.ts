import type { ContentRendererPack } from "@schlessera/brain-ui-sdk/client";
import type { StaticRendererPack } from "@schlessera/brain-ui-sdk/render";
import diagrams from "@schlessera/brain-module-diagrams/package.json";

// Only these literal imports select code. The brain declares active modules.
export const rendererPacks: readonly {
  name: string;
  version: string;
  client: () => Promise<ContentRendererPack>;
  print: () => Promise<StaticRendererPack>;
}[] = [
  {
    name: "diagrams",
    version: diagrams.version,
    client: async () => (await import("@schlessera/brain-module-diagrams/ui")).diagramsContentPack,
    print: async () => (await import("@schlessera/brain-module-diagrams/render")).diagramsStaticPack,
  },
];
