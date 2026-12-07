#!/usr/bin/env python3
import os
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RN_DIR = ROOT / "react-native-android"
ASSETS_PUBLIC = RN_DIR / "android" / "app" / "src" / "main" / "assets" / "public"
GEN_ASSETS = RN_DIR / "android" / "app" / "build" / "generated" / "assets"

FORBIDDEN_FONTS = {
    "AntDesign.ttf",
    "Entypo.ttf",
    "EvilIcons.ttf",
    "Feather.ttf",
    "FontAwesome.ttf",
    "FontAwesome5_Brands.ttf",
    "FontAwesome5_Regular.ttf",
    "FontAwesome5_Solid.ttf",
    "FontAwesome6_Brands.ttf",
    "FontAwesome6_Regular.ttf",
    "FontAwesome6_Solid.ttf",
    "Fontisto.ttf",
    "Foundation.ttf",
    "MaterialCommunityIcons.ttf",
    "MaterialIcons.ttf",
    "Octicons.ttf",
    "SimpleLineIcons.ttf",
    "Zocial.ttf",
}

PREVIOUS_APK_BYTES = 24_033_049


def run_pre() -> int:
    print("[Python Optimizer] --pre checks starting...")
    if ASSETS_PUBLIC.exists():
        shutil.rmtree(ASSETS_PUBLIC, ignore_errors=True)
        print(f"[Python Optimizer] Purged dead web asset dump: {ASSETS_PUBLIC}")

    if GEN_ASSETS.exists():
        shutil.rmtree(GEN_ASSETS, ignore_errors=True)
        print(f"[Python Optimizer] Cleared stale generated assets: {GEN_ASSETS}")

    for asset_name in ("logo.png", "pirozhok.png"):
        p = RN_DIR / "src" / "assets" / asset_name
        if not p.is_file():
            print(f"[ERROR] Missing required icon asset: {p}", file=sys.stderr)
            return 2

    bad_refs = []
    for ts_file in [RN_DIR / "App.tsx", *RN_DIR.glob("src/**/*.ts"), *RN_DIR.glob("src/**/*.tsx")]:
        if not ts_file.is_file():
            continue
        txt = ts_file.read_text(encoding="utf-8", errors="ignore")
        if "assets/public" in txt:
            bad_refs.append(str(ts_file))

    if bad_refs:
        print(f"[ERROR] Found forbidden assets/public references in: {bad_refs}", file=sys.stderr)
        return 3

    print("[Python Optimizer] --pre checks passed! Clean asset tree ready for Release build.")
    return 0


def run_post(apk_arg: str) -> int:
    apk_path = Path(apk_arg).resolve()
    if not apk_path.is_file():
        print(f"[ERROR] APK not found at: {apk_path}", file=sys.stderr)
        return 2

    size_bytes = apk_path.stat().st_size
    size_mb = size_bytes / 1_000_000
    size_mib = size_bytes / (1024 * 1024)
    saved_bytes = PREVIOUS_APK_BYTES - size_bytes
    saved_pct = (saved_bytes / PREVIOUS_APK_BYTES) * 100.0

    print(f"\n[Python APK Auditor] Inspecting: {apk_path}")
    print(
        f"[Python APK Auditor] Size: {size_bytes:,} bytes "
        f"({size_mb:.2f} MB / {size_mib:.2f} MiB) | "
        f"Saved vs 24.03 MB debug: {saved_bytes / 1_000_000:.2f} MB ({saved_pct:.1f}%)"
    )

    has_nc_core = False
    has_ionicons = False
    bad_armeabi = []
    bad_public = []
    bad_fonts = []

    categories = {
        "native (.so)": 0,
        "JS / Hermes bundle": 0,
        "DEX": 0,
        "resources / fonts": 0,
        "other": 0,
    }

    with zipfile.ZipFile(apk_path, "r") as zf:
        infos = zf.infolist()
        for info in infos:
            fn = info.filename
            cs = info.compress_size
            if fn == "lib/arm64-v8a/libnc_core.so":
                has_nc_core = True
            if fn.endswith("/Ionicons.ttf") or fn == "assets/fonts/Ionicons.ttf":
                has_ionicons = True
            if fn.startswith("lib/armeabi-v7a/"):
                bad_armeabi.append(fn)
            if fn.startswith("assets/public/"):
                bad_public.append(fn)
            base = os.path.basename(fn)
            if base in FORBIDDEN_FONTS:
                bad_fonts.append(fn)

            if fn.endswith(".so"):
                categories["native (.so)"] += cs
            elif "index.android.bundle" in fn:
                categories["JS / Hermes bundle"] += cs
            elif fn.endswith(".dex"):
                categories["DEX"] += cs
            elif fn.startswith("res/") or fn == "resources.arsc" or fn.endswith(".ttf"):
                categories["resources / fonts"] += cs
            else:
                categories["other"] += cs

        print("\n[Python APK Auditor] Compressed breakdown:")
        for k, v in categories.items():
            print(f"  - {k:20s}: {v / (1024 * 1024):6.2f} MiB ({v:,} B)")

        top10 = sorted(infos, key=lambda i: i.compress_size, reverse=True)[:10]
        print("\n[Python APK Auditor] Top 10 largest compressed entries:")
        for idx, i in enumerate(top10, 1):
            print(f"  {idx:2d}. {i.compress_size / 1024:8.1f} KB  {i.filename}")

    errors = []
    if not has_nc_core:
        errors.append("Missing lib/arm64-v8a/libnc_core.so")
    if not has_ionicons:
        errors.append("Missing Ionicons.ttf")
    if bad_armeabi:
        errors.append(f"Unexpected armeabi-v7a entries ({len(bad_armeabi)}): {bad_armeabi[:3]}")
    if bad_public:
        errors.append(f"Unexpected assets/public entries ({len(bad_public)}): {bad_public[:3]}")
    if bad_fonts:
        errors.append(f"Unexpected unused fonts ({len(bad_fonts)}): {bad_fonts[:5]}")

    if errors:
        for err in errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        return 4

    print("\n[Python APK Auditor] ALL AUDIT CHECKS PASSED (libnc_core.so OK, arm64-only OK, fonts pruned OK, assets/public 0).")
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: optimize_mobile_build.py --pre | --post <apk_path>", file=sys.stderr)
        return 1
    mode = sys.argv[1]
    if mode == "--pre":
        return run_pre()
    if mode == "--post" and len(sys.argv) >= 3:
        return run_post(sys.argv[2])
    print("Invalid arguments.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
