import { $ } from "bun";
import { lstatSync, readFileSync } from "node:fs";

// Review the complete diff before updating a digest. Pin the exact bytes of
// each runtime/build input, including inline code and lifecycle scripts.
// An import list alone cannot catch a handler added to an approved entry.
const reviewed = new Map<string, string>([
  [".dockerignore", "958aa7688bb0e03846391e56288be0f436724e2e4ce2f0974eb3dd8544242615"],
  [".env.example", "f34acab11e30acb2498b7203800250ff12c4509536b9c9969f0ab314160ae915"],
  [".gitignore", "e94148cd59a8d7f6db4e92191a2483e425eec74a3868d876b50e30ebcdf1bfcc"],
  ["Dockerfile", "a38a33a678cd5c74cb0b894ae186d875de623f5b2b9f71cc61bead74d7dd15da"],
  ["bin/entrypoint.sh", "7d7188c1d0332bd0ee5e1a9d05c34b1744a26641c44129575c501b401a8095ae"],
  ["bin/server.ts", "57256b55231e8cc3306890ade198cba77dd336599c689b6f2c1955e20597e8d2"],
  ["branding/.keep", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["bun.lock", "1cddd97d3740ec73a67ede8c423469cb237717f5ac1aa868089a60c996ff23de"],
  ["compose.loop.yaml", "1dd27617c2e32bd5c86113b97a41b49feb1151b09c2b2e6774cae4ec34953f6a"],
  ["compose.manager.yaml", "a6cfb084f94d7b54046a0701f4a089eb4676ba8d6e965cf2c134ab46fec6c743"],
  ["compose.pool.loop.yaml", "ebd68e002148310293bde819438f90017210e34c39f11ca009fe7837fc0074a1"],
  ["compose.pool.manager.yaml", "860699bf468eb37a68b581f34afd1544737010aaac9da63fe83bfbfb256408c6"],
  ["compose.pool.yaml", "cfe5460ff864397e9f84050b26adce1e780b673c861161276995059eb5e59974"],
  ["compose.yaml", "f0241c9ab6e0e2c0cdaf9d31743494b55ea03ad0d447fcf41417e7645c8c897a"],
  ["config/Caddyfile", "0c178185ab27855502765a11a676c1986023bffdd93882ccdcaa8e1867d216c6"],
  ["config/host-requirements.ts", "1949d827edad5e689744d4217a4b122af06e6efec14d16ae623a2ef213b8adc1"],
  ["config/image-policy.xml", "0e9e579b8f2b1ee5fe2f0262d1afa7a3633fd56d6a17755545e157a78a863207"],
  ["config/native-store.example.json", "83c1a74aa0798bfc96cedfae10e8684c7fb82c66b7c3a9f80b3941bad3ca3dd4"],
  ["config/renderer-packs.ts", "b4d698fa2237f5c0d63f72fbacd79ffa460079e56feadb5252d48c42ba592143"],
  ["index.html", "b470afcc4fdae1a8fa03f4c606baa83240b556e4ee4a88f424087718698a5432"],
  ["package.json", "8604b1bdeaf604ac153278ca1ca45f655b4defadb0ecbe0731d84c623c94ec5b"],
  ["public/manifest.webmanifest", "a830776a0e79180a78532327413f83ed858841c88c79f71552b325032fbcd080"],
  ["public/offline.html", "071c74281edb307ae81dc645528057209e64d40751f151d7f627b7d1ee727e36"],
  ["scripts/build.ts", "1798e7b764158281d85562bca9bedf023b46745bdeed46372a45cdfc84fdc115"],
  ["scripts/check-host.ts", "c3f609ea0008b61ee2c528add12d7d72e7146137ebee867e9337618f0b269f60"],
  ["scripts/worker-profile.sh", "a42ef7bf53a53f5027aff32305c4cb695a5489390674e7422242c164095c42ca"],
  ["src/client.tsx", "046905d8477999d84041134cdc13ccd1bbecbc771247df72cbb675f396231567"],
  ["src/service-worker.ts", "7d1ceab0b81dcbeab54dad833d96e439eec32acfcc88a754c11dd43471971f4c"],
  ["src/styles.css", "b347d151fa18c839e13339e87414eaead45f89a0b62dcaf456da300652e191bb"],
  ["tests/native-store.ts", "3225634343b67232ccf841e9ed18046476300b30d0c99612ff454fd8e762d94f"],
  ["tests/offline.ts", "9c496eaa92b8fb146b1701e0c35ec488da3bf1700ef736f9ff586e49432ddd7c"],
  ["tests/pwa.ts", "37689c724f3862f6c0565c946234ba1449691589c48c1930af96892827025a63"],
  ["tests/read-page.sh", "f4b3c1e018fdc53f1acc49920f002f5434a5a43197e1f7d30ab5a02454a29383"],
  ["tests/render.sh", "34f2c8dbeb9e4b4bd39ba6f156623edcd2133aa628c71eb1b072f3c399670a4c"],
  ["tests/worker-boundary.sh", "6ae17d88f407e3eb5966f7208387c8f679730e30b138374d24e4e8bb233f190b"],
  ["tests/worker-boundary.ts", "73b67d4a26b0607677ca5f0b4f8f74ce61d5840d31cd6bfb19468ea7fe7ad88d"],
  ["tests/worker-intake.py", "773fe8aa4f25bb455593ae2ea679189a52a12fdb65eed6ecfe2edb0131397326"],
  ["tests/worker-intake.sh", "58a8be18d2e933a4f73f32a817ed479617d2eda1d2513799ff979a094bd0c25f"],
  ["tsconfig.json", "cde9ab29420f51e1e0cb8e6a4ce59f32f659c669f9f448391cefa115d956588d"],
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
