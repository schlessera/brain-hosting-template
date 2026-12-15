#!/bin/sh
# stdout is the glyph sheet for visual inspection. Keep diagnostics on stderr.
set -eu
image=${1:?Supply the local host image}
profile=${WORKER_SECCOMP_PROFILE:?Select the app seccomp file}
test -f "$profile"
timeout -k 5s 120s docker run --rm --pull never -i --network none --cap-drop ALL \
  --security-opt "seccomp=$profile" --entrypoint python3 "$image" -I -S - <<'PY'
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE).stdout


def report(*args):
    print(*args, file=sys.stderr, flush=True)


assert os.getuid() == 10001
assert not os.getenv("BRAIN_UI_CHROME_NO_SANDBOX") and not os.getenv("BRAIN_CHROME_NO_SANDBOX")
chrome = os.environ["PUPPETEER_EXECUTABLE_PATH"]
report(run(chrome, "--version").decode().strip())
brain = "/opt/host/node_modules/.bin/brain"
os.environ["BRAIN_ROOT"] = tempfile.mkdtemp()
os.chdir(os.environ["BRAIN_ROOT"])
Path("brain.config.json").write_text("{}")
Path("ithaca.md").write_text("Ithaca ✘ ✔ ☀ ⚠ → 🐬\n")
cache = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "fontconfig"


def cache_files():
    return sorted(p.name for p in cache.glob("*.cache-*") if p.stat().st_size)


# Check Chromium's own cache before running any fontconfig utilities.
report(cache, "before", cache_files())
run(brain, "render", "ithaca.md")
report(cache, "after note", cache_files())
assert cache_files(), "Expected Chromium to populate the user font cache"
probe = cache / "ithaca-probe"
with probe.open("xb") as file:
    file.write(b"Ithaca")
assert probe.read_bytes() == b"Ithaca"
probe.unlink()
assert not probe.exists()

for kind in ("invitation", "itinerary"):
    Path(kind + ".html").write_bytes(run(brain, "render", "--kind", kind, "--scaffold"))
for attempt in (1, 2):
    start = time.monotonic()
    run(brain, "render", "itinerary.html", "--out", f"voyage-{attempt}.pdf")
    report("itinerary", attempt, round(1000 * (time.monotonic() - start)), "ms")
    assert Path(f"voyage-{attempt}.pdf").read_bytes().startswith(b"%PDF-")
report(cache, "after itineraries", cache_files())

families = run("fc-list", ":", "family").decode().splitlines()
for name in ("Noto Sans", "Noto Sans Symbols2", "DejaVu Sans", "Liberation Sans", "Noto Color Emoji"):
    assert name in families, name
fonts = run("pdffonts", "ithaca.pdf").decode()
report(fonts)
# pdffonts ends each row with emb, sub, uni and the two object ID fields.
embedded = {row[0].split("+")[-1] for line in fonts.splitlines()[2:]
            if (row := line.split()) and row[-5] == "yes"}
assert {"NotoSansSymbols2-Regular", "NotoColorEmoji"} <= embedded, embedded

run(brain, "render", "invitation.html")
assert re.search(rb"^Pages:\s+2$", run("pdfinfo", "invitation.pdf"), re.M)
cover, programme, end = run("pdftotext", "-layout", "invitation.pdf", "-").split(b"\f")
assert b"shore at Pylos" in cover and b"The day" not in cover and not end.strip()
assert b"The day" in programme and b"The feast" in programme
assert re.search(rb"shore at Pylos\s+2\s*/\s*2\s*$", programme)
report("Invitation cover, programme and footer passed")
run("pdftoppm", "-singlefile", "-r", "180", "-png", "ithaca.pdf", "glyphs")
sys.stdout.buffer.write(Path("glyphs.png").read_bytes())
PY
