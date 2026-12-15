// Use the same reviewed policy in CI and locally. Supply a checkout of the
// pinned brain-kit revision in ci.yml. No dependency on it in the host build.
import { readFileSync, lstatSync } from "node:fs";
import { resolve } from "node:path";
import { $ } from "bun";

const policy = resolve(process.argv[2] ?? "", "scripts/checks/check-leakage.ts");
const digest = new Bun.CryptoHasher("sha256").update(readFileSync(policy)).digest("hex");
if (digest !== "b08c21c52d394c532b30409c594b8287672d5e20cf64e78153a39d9e970d2c5d") {
  throw new Error("Expected the reviewed brain-kit leakage policy pinned in ci.yml");
}
const { scanText } = await import(policy);

// Include tracked files even under ignored build paths, plus proposed files.
// Never follow an input symlink or print potentially sensitive matching text.
const files = await $`git ls-files -z --cached --others --exclude-standard`.text();
for (const path of files.split("\0").filter(Boolean)) {
  if (!lstatSync(path).isFile()) throw new Error("Only regular files may ship");
  if (scanText(path, path).length) throw new Error("Personal string in file name");
  if (path === "LICENSE") continue;
  const [hit] = scanText(path, readFileSync(path, "utf8"));
  if (hit) throw new Error(`Personal string in public tree at ${path}:${hit.line}`);
}
console.log("Whole-tree leakage check passed");
