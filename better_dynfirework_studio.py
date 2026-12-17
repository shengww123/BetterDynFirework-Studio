#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
BetterDynFirework Studio — 配套 BetterDynFirework 插件的图形化烟花演出生成工具

用法:
    python better_dynfirework_studio.py                 # 启动本地编辑器并自动打开浏览器
    python better_dynfirework_studio.py --port 8765 --no-browser
    python better_dynfirework_studio.py --output-dir D:\\shows
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from studio import server as studio_server  # noqa: E402


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="BetterDynFirework Studio - 图形化烟花演出生成工具")
    parser.add_argument("--port", type=int, default=8765, help="本地服务端口（默认 8765）")
    parser.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    parser.add_argument("--output-dir", default=None, help="导出数据包的保存目录（默认 ./output）")
    args = parser.parse_args(argv)
    studio_server.run(port=args.port, open_browser=not args.no_browser, output_dir=args.output_dir)


if __name__ == "__main__":
    main()
