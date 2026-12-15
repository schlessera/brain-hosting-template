import { $ } from "bun";
import { lstatSync, readFileSync } from "node:fs";

// Review the complete diff before updating a digest. Pin the exact bytes of
// each runtime/build input, including inline code and lifecycle scripts.
// An import list alone cannot catch a handler added to an approved entry.
const reviewed = new Map<string, string>([
  [".dockerignore", "0985587021b69579b5945ae69999e4656865b5f145969a1ecb8cbb68910bd9f9"],
  [".env.example", "982fabb4dcb99da602ec1c2d2b99c1875776b62fdfc364cef09964e0bb0a1c2d"],
  [".gitignore", "e94148cd59a8d7f6db4e92191a2483e425eec74a3868d876b50e30ebcdf1bfcc"],
  ["Dockerfile", "358b2231a9fc8818cc6cdb85ced2ca9328f2b8056f91cc49d06f551393a48c08"],
  ["bin/entrypoint.sh", "c7133f4a1ba0bd31cdfaceb2f86a2c0fe9f121a69974067404da210c4306654f"],
  ["bin/server.ts", "57256b55231e8cc3306890ade198cba77dd336599c689b6f2c1955e20597e8d2"],
  ["branding/.keep", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["bun.lock", "0acef9c325bdac40665731801bea504e388dbc993cbc63ce72ff82f80d75ec94"],
  ["compose.yaml", "1e939515c086d5579c60ebc74bf8154b59ce3bd687662353d49f0aef66c3f097"],
  ["config/Caddyfile", "0c178185ab27855502765a11a676c1986023bffdd93882ccdcaa8e1867d216c6"],
  ["config/host-requirements.ts", "1949d827edad5e689744d4217a4b122af06e6efec14d16ae623a2ef213b8adc1"],
  ["config/renderer-packs.ts", "b4d698fa2237f5c0d63f72fbacd79ffa460079e56feadb5252d48c42ba592143"],
  ["docs/assets/renderer-packs/dark.png", "80eeadd266a0cb8e6ea5350fca52f0b5bceac0fc7c45f978ce5c779e79e40729"],
  ["docs/assets/renderer-packs/light.png", "64a6e0cb1049169212a0b3aa862d2bdc5ccd271d84dcfec0d8584df739c1ed52"],
  ["docs/assets/renderer-packs/omitted-share.png", "3c67120e8b2c147dbc4d6b997252dc476bc5d13dd2787e78eaac0317b2048421"],
  ["docs/assets/renderer-packs/omitted.png", "0b3c8a9458b0a59fbfe1de5b86d5497550f941f9f9cb650a1209921b14e71a87"],
  ["docs/assets/renderer-packs/print.png", "1b0da1e69b50beba477ab5f37c1e8f0e1aded2f0cf53c74f801244eef6345831"],
  ["docs/assets/renderer-packs/share.png", "9245af727bfe520ffe5b7506cfa1612b73a3db9cb62a7b0a3afd8b4ab4c8546f"],
  ["index.html", "07ed0669bc3edbf0097078300a0b54d1b32719cfebe7e32070850ef784bdfe50"],
  ["package.json", "0b4d29564a6828d4c70cfae7f4329381bfc772d421c5b1750232f1378f4fc258"],
  ["public/manifest.webmanifest", "a830776a0e79180a78532327413f83ed858841c88c79f71552b325032fbcd080"],
  ["public/offline.html", "071c74281edb307ae81dc645528057209e64d40751f151d7f627b7d1ee727e36"],
  ["scripts/build.ts", "aa3a4bd365ddd7c6848c885201769151ed28776a73392ce4575e2d6448e96b87"],
  ["scripts/check-host.ts", "c3f609ea0008b61ee2c528add12d7d72e7146137ebee867e9337618f0b269f60"],
  ["src/client.tsx", "f36f877170fb68773bd907b1b21b0d4356bb87fc7e1dee60a207285cb0287b6e"],
  ["src/service-worker.ts", "7d1ceab0b81dcbeab54dad833d96e439eec32acfcc88a754c11dd43471971f4c"],
  ["src/styles.css", "b347d151fa18c839e13339e87414eaead45f89a0b62dcaf456da300652e191bb"],
  ["tsconfig.json", "eea2d8b8d5f26f29b577bcc8ea4ab2101d6f0ab4165a8c50bb2b5b6f8b0d75ca"],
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
