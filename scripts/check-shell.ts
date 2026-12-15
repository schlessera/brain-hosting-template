import { $ } from "bun";
import { lstatSync, readFileSync } from "node:fs";

// Review the complete diff before updating a digest. Pin the exact bytes of
// each runtime/build input, including inline code and lifecycle scripts.
// An import list alone cannot catch a handler added to an approved entry.
const reviewed = new Map<string, string>([
  [".dockerignore", "7aaf704d37a525a7a667c49c7a773acc3b7be6f7758053859bee778d6d42968b"],
  [".env.example", "982fabb4dcb99da602ec1c2d2b99c1875776b62fdfc364cef09964e0bb0a1c2d"],
  [".gitignore", "e94148cd59a8d7f6db4e92191a2483e425eec74a3868d876b50e30ebcdf1bfcc"],
  ["Dockerfile", "4c486a62bb7e1d90119ccfb4916d4740be4e9d4a4f53497d7aa54661aa88edad"],
  ["bin/entrypoint.sh", "c7133f4a1ba0bd31cdfaceb2f86a2c0fe9f121a69974067404da210c4306654f"],
  ["bin/server.ts", "b568df69a1b5a929ba6230da395c075e6bd09d433000f5ead0fe5099fe2f5dd3"],
  ["branding/.keep", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["bun.lock", "c9495aa3a839f811cd3b92fdd9c77c79c9e830b798bb8dd6ccb2143e93efc06b"],
  ["compose.yaml", "1e939515c086d5579c60ebc74bf8154b59ce3bd687662353d49f0aef66c3f097"],
  ["config/Caddyfile", "0c178185ab27855502765a11a676c1986023bffdd93882ccdcaa8e1867d216c6"],
  ["config/host-requirements.ts", "1949d827edad5e689744d4217a4b122af06e6efec14d16ae623a2ef213b8adc1"],
  ["index.html", "07ed0669bc3edbf0097078300a0b54d1b32719cfebe7e32070850ef784bdfe50"],
  ["package.json", "ab285d6a28e71d5b99f4c1dab6bb253cb7b86f4264f23575acc30cce7c3920ce"],
  ["public/manifest.webmanifest", "a830776a0e79180a78532327413f83ed858841c88c79f71552b325032fbcd080"],
  ["public/offline.html", "071c74281edb307ae81dc645528057209e64d40751f151d7f627b7d1ee727e36"],
  ["scripts/build.ts", "513e1d195d7ebb0f99c9c3c9c9f76e12f5bf5ce07b363a1e8603e62419c82e73"],
  ["scripts/check-host.ts", "c3f609ea0008b61ee2c528add12d7d72e7146137ebee867e9337618f0b269f60"],
  ["src/client.tsx", "84b4a74ede4dce2593a53b0aee57732c26763093687d50b39ddd793bf0ebf5a8"],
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
