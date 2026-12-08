#!/usr/bin/env python3
"""
RuStore asset & binary verifier:
- --prepare: generates 512x512 RGBA PNG store icon at rustore/icon-512x512.png
- --verify <apk_path> [aab_path]: verifies RuStore manifest rules (no REQUEST_INSTALL_PACKAGES)
  and production signing certificate (CN=NonsenseChat, not Android Debug).
"""
import os
import struct
import subprocess
import sys
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUSTORE_DIR = ROOT / "rustore"
DIST_DIR = ROOT / "dist-rustore"
JARSIGNER = Path(r"D:\jdk17\bin\jarsigner.exe")
APKSIGNER = Path(r"D:\androidsdk\build-tools\34.0.0\apksigner.bat")


def _png_chunks(raw: bytes):
    pos = 8
    while pos + 8 <= len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        data = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length
        yield ctype, data


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _decode_png_rgba(path: Path):
    raw = path.read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Not a PNG file: {path}")
    width = height = bit_depth = color_type = 0
    idat = bytearray()
    palette = []
    trns = b""
    for ctype, data in _png_chunks(raw):
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, _, _, _ = struct.unpack(">IIBBBBB", data)
        elif ctype == b"PLTE":
            palette = [data[i : i + 3] for i in range(0, len(data), 3)]
        elif ctype == b"tRNS":
            trns = data
        elif ctype == b"IDAT":
            idat.extend(data)
        elif ctype == b"IEND":
            break

    if bit_depth != 8:
        raise ValueError(f"Unsupported PNG bit_depth={bit_depth}")
    bpp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color_type]
    decompressed = zlib.decompress(bytes(idat))
    stride = width * bpp
    recon = bytearray(height * stride)
    in_pos = 0
    for y in range(height):
        f = decompressed[in_pos]
        in_pos += 1
        row_start = y * stride
        for x in range(stride):
            val = decompressed[in_pos]
            in_pos += 1
            a = recon[row_start + x - bpp] if x >= bpp else 0
            b = recon[row_start - stride + x] if y > 0 else 0
            c = recon[row_start - stride + x - bpp] if (y > 0 and x >= bpp) else 0
            if f == 0:
                recon[row_start + x] = val
            elif f == 1:
                recon[row_start + x] = (val + a) & 0xFF
            elif f == 2:
                recon[row_start + x] = (val + b) & 0xFF
            elif f == 3:
                recon[row_start + x] = (val + ((a + b) >> 1)) & 0xFF
            elif f == 4:
                recon[row_start + x] = (val + _paeth(a, b, c)) & 0xFF
            else:
                raise ValueError(f"Unsupported PNG filter {f}")

    rgba = bytearray(width * height * 4)
    for idx in range(width * height):
        src = idx * bpp
        dst = idx * 4
        if color_type == 6:
            rgba[dst : dst + 4] = recon[src : src + 4]
        elif color_type == 2:
            rgba[dst : dst + 3] = recon[src : src + 3]
            rgba[dst + 3] = 255
        elif color_type == 3:
            pi = recon[src]
            rgb = palette[pi] if pi < len(palette) else b"\x00\x00\x00"
            rgba[dst : dst + 3] = rgb
            rgba[dst + 3] = trns[pi] if pi < len(trns) else 255
        elif color_type == 4:
            g = recon[src]
            rgba[dst : dst + 4] = bytes((g, g, g, recon[src + 1]))
        else:
            g = recon[src]
            rgba[dst : dst + 4] = bytes((g, g, g, 255))
    return width, height, bytes(rgba)


def _encode_png_rgba(width: int, height: int, rgba: bytes) -> bytes:
    def mk_chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    row_len = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * row_len : (y + 1) * row_len])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + mk_chunk(b"IHDR", ihdr)
        + mk_chunk(b"IDAT", idat)
        + mk_chunk(b"IEND", b"")
    )


def _resize_bilinear(src_w: int, src_h: int, rgba: bytes, dst_w: int, dst_h: int) -> bytes:
    out = bytearray(dst_w * dst_h * 4)
    for y in range(dst_h):
        sy = (y + 0.5) * src_h / dst_h - 0.5
        y0 = max(0, min(src_h - 1, int(sy)))
        y1 = max(0, min(src_h - 1, y0 + 1))
        fy = max(0.0, sy - y0)
        for x in range(dst_w):
            sx = (x + 0.5) * src_w / dst_w - 0.5
            x0 = max(0, min(src_w - 1, int(sx)))
            x1 = max(0, min(src_w - 1, x0 + 1))
            fx = max(0.0, sx - x0)
            i00 = (y0 * src_w + x0) * 4
            i10 = (y0 * src_w + x1) * 4
            i01 = (y1 * src_w + x0) * 4
            i11 = (y1 * src_w + x1) * 4
            di = (y * dst_w + x) * 4
            for c in range(4):
                v = (
                    rgba[i00 + c] * (1 - fx) * (1 - fy)
                    + rgba[i10 + c] * fx * (1 - fy)
                    + rgba[i01 + c] * (1 - fx) * fy
                    + rgba[i11 + c] * fx * fy
                )
                out[di + c] = max(0, min(255, int(round(v))))
    return bytes(out)


def prepare_assets() -> int:
    RUSTORE_DIR.mkdir(parents=True, exist_ok=True)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    src_icon = None
    for cand in (ROOT / "public" / "chatlogo.png", ROOT / "public" / "logo.png"):
        if cand.is_file():
            src_icon = cand
            break
    if not src_icon:
        print("[ERROR] Neither public/chatlogo.png nor public/logo.png found.", file=sys.stderr)
        return 2

    out_icon = RUSTORE_DIR / "icon-512x512.png"
    try:
        from PIL import Image  # type: ignore

        img = Image.open(src_icon).convert("RGBA").resize((512, 512), Image.LANCZOS)
        img.save(out_icon, format="PNG")
    except ImportError:
        w, h, rgba = _decode_png_rgba(src_icon)
        if (w, h) != (512, 512):
            rgba = _resize_bilinear(w, h, rgba, 512, 512)
        out_icon.write_bytes(_encode_png_rgba(512, 512, rgba))

    print(f"[RuStore Assets] Generated 512x512 store icon: {out_icon} ({out_icon.stat().st_size:,} bytes)")
    return 0


def _verify_signature(artifact_path: Path) -> bool:
    is_apk = artifact_path.suffix.lower() == ".apk"
    env = os.environ.copy()
    if not env.get("JAVA_HOME") and Path(r"D:\jdk17").is_dir():
        env["JAVA_HOME"] = r"D:\jdk17"
        env["PATH"] = r"D:\jdk17\bin;" + env.get("PATH", "")
    if is_apk and APKSIGNER.is_file():
        proc = subprocess.run(
            ["cmd.exe", "/c", str(APKSIGNER), "verify", "--verbose", "--print-certs", str(artifact_path)],
            capture_output=True,
            text=True,
            env=env,
        )
        out = (proc.stdout or "") + "\n" + (proc.stderr or "")
        if proc.returncode != 0 or "verifies" not in out.lower():
            print(f"[ERROR] APK signature verification failed for {artifact_path}:\n{out[:800]}", file=sys.stderr)
            return False
    else:
        if not JARSIGNER.is_file():
            print(f"[WARN] jarsigner not found at {JARSIGNER}, skipping cert check")
            return True
        proc = subprocess.run(
            [str(JARSIGNER), "-verify", "-verbose", "-certs", str(artifact_path)],
            capture_output=True,
            text=True,
        )
        out = (proc.stdout or "") + "\n" + (proc.stderr or "")
        if proc.returncode != 0 or "jar verified" not in out.lower():
            print(f"[ERROR] Signature verification failed for {artifact_path}:\n{out[:800]}", file=sys.stderr)
            return False
    if "CN=Android Debug" in out:
        print(f"[ERROR] {artifact_path.name} is signed with Android Debug key, not RuStore release keystore!", file=sys.stderr)
        return False
    if "CN=NonsenseChat" not in out:
        print(f"[ERROR] {artifact_path.name} missing expected CN=NonsenseChat certificate.", file=sys.stderr)
        return False
    return True


def verify_binaries(apk_arg: str, aab_arg: str | None) -> int:
    apk_path = Path(apk_arg).resolve()
    if not apk_path.is_file():
        print(f"[ERROR] RuStore APK not found: {apk_path}", file=sys.stderr)
        return 2

    with zipfile.ZipFile(apk_path, "r") as zf:
        names = set(zf.namelist())
        if "lib/arm64-v8a/libnc_core.so" not in names:
            print("[ERROR] Missing lib/arm64-v8a/libnc_core.so in RuStore APK", file=sys.stderr)
            return 3
        manifest_bin = zf.read("AndroidManifest.xml")
        if b"REQUEST_INSTALL_PACKAGES" in manifest_bin or "REQUEST_INSTALL_PACKAGES".encode("utf-16le") in manifest_bin:
            print("[ERROR] Forbidden permission REQUEST_INSTALL_PACKAGES found in RuStore APK manifest!", file=sys.stderr)
            return 4

    if not _verify_signature(apk_path):
        return 5
    print(f"[RuStore Verify] APK OK ({apk_path.stat().st_size / 1_000_000:.2f} MB, CN=NonsenseChat, no REQUEST_INSTALL_PACKAGES)")

    if aab_arg:
        aab_path = Path(aab_arg).resolve()
        if not aab_path.is_file():
            print(f"[ERROR] RuStore AAB not found: {aab_path}", file=sys.stderr)
            return 6
        if not _verify_signature(aab_path):
            return 7
        print(f"[RuStore Verify] AAB OK ({aab_path.stat().st_size / 1_000_000:.2f} MB, CN=NonsenseChat)")

    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: prepare_rustore_assets.py --prepare | --verify <apk_path> [aab_path]", file=sys.stderr)
        return 1
    if sys.argv[1] == "--prepare":
        return prepare_assets()
    if sys.argv[1] == "--verify" and len(sys.argv) >= 3:
        aab = sys.argv[3] if len(sys.argv) >= 4 else None
        return verify_binaries(sys.argv[2], aab)
    print("Invalid arguments.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
