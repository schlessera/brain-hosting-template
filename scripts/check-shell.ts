import { $ } from "bun";
import { lstatSync, readFileSync } from "node:fs";

// Review the complete diff before updating a digest. Pin the exact bytes of
// each runtime/build input, including inline code and lifecycle scripts.
// An import list alone cannot catch a handler added to an approved entry.
const reviewed = new Map<string, string>([
  [".dockerignore", "6e7b5519044677740bb51afb2ff388257bc2330b8f30772b5ee7f12241f95c92"],
  [".env.example", "f34acab11e30acb2498b7203800250ff12c4509536b9c9969f0ab314160ae915"],
  [".gitignore", "e94148cd59a8d7f6db4e92191a2483e425eec74a3868d876b50e30ebcdf1bfcc"],
  ["Dockerfile", "2fc17e1170dce601f3f01fd7ed3ea89a4d04a4f70dd6b826f6cc7bbbeb263c23"],
  ["bin/boot-report.ts", "9ef2b5f690dad440d2483fdcb1db1c9acd3c12ffc3e96b913b44b2dd871025c1"],
  ["bin/entrypoint.sh", "7d7188c1d0332bd0ee5e1a9d05c34b1744a26641c44129575c501b401a8095ae"],
  ["bin/server.ts", "9b6081ce46f0003638f468456d83cf1958fb5b6b931f9f276cf590075344bf73"],
  ["branding/.keep", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["bun.lock", "1cddd97d3740ec73a67ede8c423469cb237717f5ac1aa868089a60c996ff23de"],
  ["compose.identity.yaml", "19f14884651ba4bef8891a435fbdda98e0cce92b14e48d7c491efa9f57ce94dd"],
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
  ["identity/entry.c", "38be85764758492949e707a02e4e812814f32648da815cbf4dabe14d3030964d"],
  ["identity/entrypoint.sh", "994c5a97536561d4a66385c6fefadeeab365ebb825deb734e658c2b013392de7"],
  ["identity/helper.py", "c2f23a174505ef14a9be6f786d69bc9ed2de53aa1cd183d1f1161dc6af6d4a2e"],
  ["identity/migrate.py", "e717de8f2fca256fadb0e3b722af9d6934853012afa063c65026633efa3d7fdc"],
  ["index.html", "e719e5f435594203f3bed21e98a366ffb0c46ad762756e88e61ad7fd9aefbe96"],
  ["package.json", "8604b1bdeaf604ac153278ca1ca45f655b4defadb0ecbe0731d84c623c94ec5b"],
  ["public/manifest.webmanifest", "a830776a0e79180a78532327413f83ed858841c88c79f71552b325032fbcd080"],
  ["public/offline.html", "071c74281edb307ae81dc645528057209e64d40751f151d7f627b7d1ee727e36"],
  ["scripts/build-worker.ts", "eb5791907636d2725442f61ba21b7572a4fb95e2f8fdf472de8cb0139526bf52"],
  ["scripts/build.ts", "897dee1cfbd79d806994a62b440872bf7874e7082718736899e7ab0e5a094e65"],
  ["scripts/check-host.ts", "c3f609ea0008b61ee2c528add12d7d72e7146137ebee867e9337618f0b269f60"],
  ["scripts/worker-profile.sh", "a42ef7bf53a53f5027aff32305c4cb695a5489390674e7422242c164095c42ca"],
  ["src/client.tsx", "046905d8477999d84041134cdc13ccd1bbecbc771247df72cbb675f396231567"],
  ["src/service-worker.ts", "7d1ceab0b81dcbeab54dad833d96e439eec32acfcc88a754c11dd43471971f4c"],
  ["src/styles.css", "b347d151fa18c839e13339e87414eaead45f89a0b62dcaf456da300652e191bb"],
  ["tests/boot-report.sh", "81f04919828b983f8a64a1fcd72f4f2f113dcb8858d1d80193640e0cb8d35138"],
  ["tests/build-worker.ts", "f232fcfe62a78312b8eb404248da5919d5fc001bf23653d50c379a10fa48a7f1"],
  ["tests/identity-bootstrap.sh", "d95a2d248400d230315b82fe0714027a72f89b547d8dfcf9ac96a6ab172346e4"],
  ["tests/identity-migration.sh", "dfe44b6d334d4203122618c6fda344f388bcf337e80f25e07220d6c0d0c34179"],
  ["tests/identity-protocol.py", "f4719e8dcb8eb8c6a0930c2deb4f0908cf5e43a24a978a049b95ca7baec865ec"],
  ["tests/identity-view-faults.py", "21ed99431cd3934a16a2bad11e58c2fdcbd2e108d90ee41888143037b99f4da0"],
  ["tests/identity-view.sh", "47607baf1b8ef4fd34dac2a147f71d1c7a9b73ae1bf9206c5ee7ce8849d549ae"],
  ["tests/identity-view.ts", "97bcff8530358262c729d012c1fa119593606f31347f26778f15d44b07b307f7"],
  ["tests/identity.sh", "cfeb1b72c9874e672002dc7a81375d2a0b6faef9745ee3df871a0e2c98d663fc"],
  ["tests/identity.ts", "16ce17fad5a2d41f3088c38647a4aedfb087d3999ad8d85ac32342b5e6a93b76"],
  ["tests/native-store.ts", "d5bb6deec5c5d548851e78e284cbfbb85d8a592018320930ce340764d0ffd63b"],
  ["tests/offline.ts", "9c496eaa92b8fb146b1701e0c35ec488da3bf1700ef736f9ff586e49432ddd7c"],
  ["tests/pwa.ts", "82b72066c8d10797e74c6f3bee12f44414ebd9e2732f747e5881b174b57a735d"],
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
