import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { dependencies, overrides } from "../package.json";

function check(name: string, version: string, importer: string) {
  const entry = Bun.resolveSync(name, resolve(importer));
  for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
    const file = join(dir, "package.json");
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    if (!pkg.name) continue;
    if (pkg.name !== name || pkg.version !== version) {
      throw new Error(`Expected ${name}@${version}, found ${pkg.name}@${pkg.version}`);
    }
    console.log(`${name}@${version}`);
    return entry;
  }
  throw new Error(`Missing package identity for ${name}`);
}

for (const [name, version] of Object.entries(dependencies)) {
  if (!name.startsWith("@schlessera/")) continue;
  const entry = check(name, version, name.endsWith("-react") ? "src" : "bin");
  if (name.endsWith("-claude")) {
    const sdk = "@anthropic-ai/claude-agent-sdk";
    check(sdk, overrides[sdk], dirname(entry));
  }
}
