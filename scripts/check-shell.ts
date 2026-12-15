import { $ } from "bun";
import { lstatSync, readFileSync } from "node:fs";

// Review the complete diff before updating a digest. Pin the exact bytes of
// each runtime/build input, including inline code and lifecycle scripts.
// An import list alone cannot catch a handler added to an approved entry.
const reviewed = new Map<string, string>([
]);

const files = await $`git ls-files -z --cached --others --exclude-standard`.text();
for (const path of files.split("\0").filter(Boolean)) {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`Unexpected shell input: ${path}`);
  if (!(stat.mode & 0o111) && (
    path === "README.md" || path === "LICENSE" ||
    /^docs\/.+\.md$/.test(path) || /^\.github\/brand\/lockup-on-(dark|paper)\.svg$/.test(path) ||
    path === ".agents/skills/host-uid-migration/SKILL.md" ||
    path === ".github/workflows/ci.yml" ||
    /^scripts\/check-(leakage|shell)\.ts$/.test(path) ||
    path === "tests/guards.sh"
  )) continue;

  const source = readFileSync(path);
  if (/\.[cm]?[jt]sx?$/.test(path) &&
      /\b(?:app|router)\s*\.\s*(?:get|post|put|delete|patch|all|route|use)\s*\(/i.test(source.toString())) {
    throw new Error(`Application route in host shell: ${path}`);
  }
  if (reviewed.get(path) !== new Bun.CryptoHasher("sha256").update(source).digest("hex")) {
    throw new Error(`Unreviewed host input: ${path}`);
  }
  reviewed.delete(path);
}
if (reviewed.size) throw new Error(`Missing host inputs: ${[...reviewed.keys()]}`);
console.log("Reviewed shell inputs only");
