"""Offline checks inside the image's ordinary governed worker."""
import os
from pathlib import Path
import shutil
import struct
import subprocess
import zlib

assert os.getuid() == os.getgid() == 10001
status = Path("/proc/self/status").read_text().splitlines()
for name in ("CapEff", "CapPrm", "CapBnd"):
    assert int(next(row.split()[1] for row in status if row.startswith(name + ":")), 16) == 0
assert not Path("/tmp/server-only").exists(), "server temp visible"
assert not os.access("/opt/host", os.W_OK), "host install writable"
reader = Path("read-page.sh").resolve()
locked = Path("locked.pdf").resolve()
assert locked.read_bytes().startswith(b"%PDF-")
missing = [tool for tool in ("magick", "pdftotext", "pdftoppm") if not shutil.which(tool)]
assert not missing, f"worker missing intake tools: {missing}"
os.chdir("/tmp")


def run(*args, refusal=None):
    command = list(args)
    if args[0] == "magick":
        command = ["timeout", "-k", "2s", "20s", "prlimit", "--as=805306368",
                   "--fsize=16777216", "--", *args]
    result = subprocess.run(command, capture_output=True, text=True, timeout=30)
    if refusal:
        assert result.returncode != 0 and refusal in result.stderr, result
        print("Rejected", args[-1] if args[0] == "sh" else args[1], refusal)
    else:
        assert result.returncode == 0, result
    return result.stdout.strip()


def dimensions(file):
    header = Path(file).read_bytes()[:24]
    assert header.startswith(b"\x89PNG\r\n\x1a\n")
    return struct.unpack(">II", header[16:24])


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def banner(width):
    # The Ithaca banner has a white left half and a blue right half.
    row = b"\0" + b"\xff\xff\xff" * (width // 2) + b"\0\0\xff" * (width // 2)
    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR", struct.pack(">IIBBBBB", width, 32, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(row * 32)) + chunk(b"IEND", b""))


Path("ithaca.png").write_bytes(banner(64))
run("magick", "ithaca.png", "ithaca.jpg")
run("magick", "ithaca.jpg", "-crop", "24x16+36+8", "+repage", "-resize", "200%", "detail.png")
assert dimensions("detail.png") == (48, 32)
assert run("magick", "identify", "-format", "%[fx:b>0.9&&r<0.1]", "detail.png") == "1"
run("magick", "detail.png", "detail.webp")
run("magick", "detail.webp", "roundtrip.png")
assert dimensions("roundtrip.png") == (48, 32)
Path("wide.png").write_bytes(banner(16000))
run("magick", "wide.png", "wide-out.png", refusal="width exceeds user limit")
Path("broken.jpg").write_bytes(b"\xff\xd8")
run("magick", "broken.jpg", "broken.png", refusal="insufficient image data")
print("Ithaca JPEG crop, PNG pixels and WebP round trip passed")


def ledger():
    # One page with a known aspect ratio and one line of selectable text.
    stream = b"BT /F1 14 Tf 12 60 Td (Odysseus - 2026-07-12) Tj ET\n"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 120] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"endstream",
    ]
    pdf = b"%PDF-1.4\n"
    xref = b"xref\n0 6\n0000000000 65535 f \n"
    for index, obj in enumerate(objects, 1):
        xref += b"%010d 00000 n \n" % len(pdf)
        pdf += b"%d 0 obj\n" % index + obj + b"\nendobj\n"
    return pdf + xref + b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % len(pdf)


Path("ledger.pdf").write_bytes(ledger())
Path("broken.pdf").write_bytes(b"%PDF-1.4\n")
with open("large.pdf", "wb") as file:
    file.write(ledger())
    file.truncate(32 * 1024 * 1024 + 1)

for mode in ("text", "image"):
    run("sh", reader, Path("ledger.pdf").resolve(), mode)
    run("sh", reader, Path("broken.pdf").resolve(), mode, refusal="Syntax Error")
    run("sh", reader, locked, mode, refusal="Incorrect password")
    run("sh", reader, Path("large.pdf").resolve(), mode, refusal="exceeds the 32 MiB")
assert Path("page.txt").read_text().strip() == "Odysseus - 2026-07-12"
assert dimensions("page.png") == (512, 256)
print("Odysseus PDF text and bounded page passed")
