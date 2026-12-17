# -*- coding: utf-8 -*-
"""Build BetterDynFireworkStudio.exe with PyInstaller and run a packaged smoke test."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STUDIO = HERE.parent


def build(onefile: bool = True, clean: bool = True, name: str = "BetterDynFireworkStudio") -> int:
    if not (STUDIO / "studio" / "server.py").is_file():
        print(f"[error] 找不到 Studio 源码目录: {STUDIO}")
        return 1
    if not (STUDIO / "web" / "index.html").is_file():
        print(f"[error] 找不到 Studio 前端目录: {STUDIO / 'web'}")
        return 1
    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--windowed",
        "--onefile" if onefile else "--onedir",
        "--name", name,
        "--icon", str(HERE / "assets" / "app.ico"),
        "--paths", str(STUDIO),
        "--add-data", f"{STUDIO / 'web'}{os.pathsep}web",
        "--add-data", f"{HERE / 'assets'}{os.pathsep}assets",
        "--hidden-import", "studio.server",
        "--hidden-import", "studio.generator",
        "--hidden-import", "studio.templates",
        str(HERE / "desktop_app.py"),
    ]
    if clean:
        cmd.insert(3, "--clean")
    print("[build]", " ".join(cmd))
    proc = subprocess.run(cmd, cwd=str(HERE))
    if proc.returncode != 0:
        print("[error] PyInstaller failed:", proc.returncode)
        return proc.returncode
    return 0


def find_exe(onefile: bool, name: str = "BetterDynFireworkStudio") -> Path:
    if onefile:
        return HERE / "dist" / f"{name}.exe"
    return HERE / "dist" / name / f"{name}.exe"


def smoke_test(exe: Path) -> int:
    if not exe.is_file():
        print(f"[error] exe not found: {exe}")
        return 1
    tmp = Path(tempfile.mkdtemp(prefix="bdfstudio_smoke_"))
    out = tmp / "smoke.json"
    data_dir = tmp / "data"
    try:
        cmd = [str(exe), "--smoke-test", "--port", "18769", "--data-dir", str(data_dir), "--smoke-out", str(out)]
        print("[smoke]", " ".join(cmd))
        proc = subprocess.run(cmd, cwd=str(tmp), timeout=120)
        if not out.is_file():
            print(f"[error] smoke test produced no result (exit {proc.returncode})")
            return 1
        info = json.loads(out.read_text(encoding="utf-8"))
        print("[smoke result]", json.dumps(info, ensure_ascii=False))
        if proc.returncode != 0 or not info.get("ok"):
            return 1
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="构建 BetterDynFirework Studio 桌面版 exe")
    ap.add_argument("--onedir", action="store_true", help="构建目录版（默认单文件 onefile）")
    ap.add_argument("--name", default="BetterDynFireworkStudio", help="exe 名称（默认 BetterDynFireworkStudio）")
    ap.add_argument("--skip-smoke", action="store_true", help="跳过打包后自检")
    ap.add_argument("--smoke-only", action="store_true", help="只对已有 exe 运行自检")
    args = ap.parse_args(argv)
    onefile = not args.onedir
    if not args.smoke_only:
        rc = build(onefile=onefile, name=args.name)
        if rc != 0:
            return rc
    if args.skip_smoke:
        return 0
    return smoke_test(find_exe(onefile, args.name))


if __name__ == "__main__":
    sys.exit(main())
