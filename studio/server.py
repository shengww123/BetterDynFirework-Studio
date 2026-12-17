# -*- coding: utf-8 -*-
"""Local HTTP server for BetterDynFirework Studio (stdlib only)."""
from __future__ import annotations

import json
import mimetypes
import os
import re
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List

from . import generator as GEN
from . import templates as T

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
DATA_DIR = ROOT / "data"
OUTPUT_DIR = ROOT / "output"
CUSTOM_TEMPLATES_FILE = DATA_DIR / "templates.json"
LIBRARY_FILE = DATA_DIR / "library.json"
RESERVED_CATEGORIES = {"全部", "基础球形", "特殊形态", "射线扫射", "名场面花形", "自定义模板", "组合模板"}


def configure_paths(web_dir=None, data_dir=None, output_dir=None):
    """Point the server at custom web/data/output directories (used by the desktop wrapper)."""
    global WEB_DIR, DATA_DIR, OUTPUT_DIR, CUSTOM_TEMPLATES_FILE, LIBRARY_FILE
    if web_dir is not None:
        WEB_DIR = Path(web_dir).resolve()
    if data_dir is not None:
        DATA_DIR = Path(data_dir).resolve()
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        CUSTOM_TEMPLATES_FILE = DATA_DIR / "templates.json"
        LIBRARY_FILE = DATA_DIR / "library.json"
    if output_dir is not None:
        OUTPUT_DIR = Path(output_dir).resolve()
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


# --------------------------------------------------------------------------- custom template persistence

def load_custom_templates() -> List[Dict[str, Any]]:
    try:
        if CUSTOM_TEMPLATES_FILE.exists():
            data = json.loads(CUSTOM_TEMPLATES_FILE.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return [t for t in data if isinstance(t, dict) and t.get("id")]
    except Exception as e:  # corrupted file: ignore rather than crash
        print(f"[warn] failed to load custom templates: {e}")
    return []


def save_custom_templates(templates: List[Dict[str, Any]]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CUSTOM_TEMPLATES_FILE.write_text(
        json.dumps(templates, ensure_ascii=False, indent=2), encoding="utf-8")


def default_library() -> Dict[str, Any]:
    return {"hidden": [], "categories": [], "template_categories": {}}


def _clean_category_name(value: Any) -> str:
    name = str(value or "").strip()
    name = re.sub(r"[\x00-\x1f]+", "", name)
    return name[:24]


def _sanitize_library(lib: Any) -> Dict[str, Any]:
    out = default_library()
    if not isinstance(lib, dict):
        return out
    seen_h = set()
    for tid in lib.get("hidden") or []:
        t = str(tid or "").strip()
        if t and t not in seen_h:
            seen_h.add(t)
            out["hidden"].append(t)
    seen_c = set()
    for cat in lib.get("categories") or []:
        c = _clean_category_name(cat)
        if not c or c in RESERVED_CATEGORIES or c in seen_c:
            continue
        seen_c.add(c)
        out["categories"].append(c)
    cats = lib.get("template_categories")
    if isinstance(cats, dict):
        for tid, cat in cats.items():
            t = str(tid or "").strip()
            c = _clean_category_name(cat)
            if t and c and c != "全部":
                out["template_categories"][t] = c
    return out


def load_library() -> Dict[str, Any]:
    try:
        if LIBRARY_FILE.exists():
            return _sanitize_library(json.loads(LIBRARY_FILE.read_text(encoding="utf-8")))
    except Exception as e:
        print(f"[warn] failed to load library config: {e}")
    return default_library()


def save_library(lib: Any) -> Dict[str, Any]:
    clean = _sanitize_library(lib)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    LIBRARY_FILE.write_text(json.dumps(clean, ensure_ascii=False, indent=2), encoding="utf-8")
    return clean


def _sanitize_custom_template(tpl: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(tpl, dict):
        raise ValueError("模板数据格式错误")
    atomic_ids = {t["id"] for t in T.BUILTIN_TEMPLATES}
    steps_in = tpl.get("steps")
    if not isinstance(steps_in, list) or not steps_in:
        raise ValueError("组合模板至少需要一个步骤")
    steps = []
    for st in steps_in:
        if not isinstance(st, dict):
            raise ValueError("步骤格式错误")
        tid = str(st.get("template") or "")
        if tid not in atomic_ids:
            raise ValueError(f"未知的基础模板: {tid}")
        base_fields = {f["key"] for f in T.ATOMIC_FIELDS.get(tid, [])}
        params = st.get("params") if isinstance(st.get("params"), dict) else {}
        # normalize params through the atomic template schema
        atomic_tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == tid)
        params_norm = T.normalize_params(atomic_tpl, {k: v for k, v in params.items() if k in base_fields})
        offset = st.get("offset") or [0, 0, 0]
        try:
            offset = [float(offset[0]), float(offset[1]), float(offset[2])]
        except Exception:
            offset = [0.0, 0.0, 0.0]
        steps.append({
            "template": tid,
            "delay": max(0.0, float(st.get("delay", 0.0) or 0.0)),
            "offset": offset,
            "use_event_colors": bool(st.get("use_event_colors", False)),
            "params": params_norm,
        })
    tid = str(tpl.get("id") or "").strip()
    if not tid or not tid.startswith("custom_"):
        tid = "custom_" + str(int(time.time() * 1000))
    tid = re.sub(r"[^a-zA-Z0-9_\-]", "_", tid)
    name = str(tpl.get("name") or "自定义烟花").strip()[:60] or "自定义烟花"
    uses_colors = any(s["use_event_colors"] for s in steps)
    fields = [
        {"key": "color1", "label": "事件主色 1（传递给步骤）", "type": "color", "default": "#FF3B30", "group": ""},
        {"key": "color2", "label": "事件主色 2（传递给步骤）", "type": "color", "default": "#FFFFFF", "group": ""},
    ] if uses_colors else []
    category = _clean_category_name(tpl.get("category")) or "自定义模板"
    if category == "全部":
        category = "自定义模板"
    return {
        "id": tid,
        "name": name,
        "category": category,
        "icon": str(tpl.get("icon") or "✦")[:4],
        "description": str(tpl.get("description") or "自定义组合烟花模板")[:200],
        "kind": "composite",
        "builtin": False,
        "color": str(tpl.get("color") or "#FF6B9D"),
        "params": fields,
        "steps": steps,
    }


# --------------------------------------------------------------------------- HTTP handler

class StudioHandler(BaseHTTPRequestHandler):
    server_version = "BetterDynFireworkStudio/1.0"

    def log_message(self, fmt, *args):  # reduce noise
        if "/api/" in str(args[0] if args else ""):
            super().log_message(fmt, *args)

    # ---- helpers
    def _send_json(self, obj: Any, status: int = 200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Any:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length <= 0:
            return None
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_file(self, path: Path):
        if not path.is_file():
            self._send_json({"ok": False, "error": "not found"}, 404)
            return
        data = path.read_bytes()
        ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    # ---- GET
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            self._serve_file(WEB_DIR / "index.html")
            return
        if path.startswith("/static/"):
            rel = path[len("/static/"):]
            target = (WEB_DIR / rel).resolve()
            try:
                target.relative_to(WEB_DIR.resolve())
            except ValueError:
                self._send_json({"ok": False, "error": "forbidden"}, 403)
                return
            self._serve_file(target)
            return
        if path == "/api/meta":
            self._send_json({"ok": True, **GEN.meta_payload(load_custom_templates()), "library": load_library()})
            return
        if path == "/api/templates":
            self._send_json({"ok": True, "templates": load_custom_templates()})
            return
        if path == "/api/library":
            self._send_json({"ok": True, **load_library()})
            return
        if path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        self._send_json({"ok": False, "error": "not found"}, 404)

    # ---- POST
    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            if path == "/api/resolve":
                body = self._read_json() or {}
                project = body.get("project") if isinstance(body, dict) and "project" in body else body
                resolved = GEN.resolve_project(project)
                self._send_json(resolved)
                return

            if path == "/api/export":
                body = self._read_json() or {}
                project = body.get("project") if isinstance(body, dict) and "project" in body else body
                if not isinstance(project, dict):
                    raise ValueError("project 数据格式错误")
                resolved = GEN.resolve_project(project)
                data, filename, stats = GEN.export_datapack(project, resolved)
                OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
                safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", filename) or "datapack.zip"
                target = OUTPUT_DIR / safe
                counter = 1
                while target.exists():
                    stem, dot, ext = safe.rpartition(".")
                    if not dot:
                        stem, ext = safe, ""
                    target = OUTPUT_DIR / f"{stem}_{counter}{'.' + ext if ext else ''}"
                    counter += 1
                target.write_bytes(data)
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Length", str(len(data)))
                enc = urllib.parse.quote(safe)
                self.send_header("Content-Disposition", f"attachment; filename=\"datapack.zip\"; filename*=UTF-8''{enc}")
                self.send_header("X-Export-Path", urllib.parse.quote(str(target.resolve())))
                self.send_header("X-Export-Stats", urllib.parse.quote(json.dumps(stats, ensure_ascii=False)))
                self.end_headers()
                self.wfile.write(data)
                return

            if path == "/api/library":
                body = self._read_json() or {}
                lib_in = body.get("library") if isinstance(body, dict) and "library" in body else body
                if not isinstance(lib_in, dict):
                    raise ValueError("模板库配置格式错误")
                saved = save_library(lib_in)
                self._send_json({"ok": True, "library": saved})
                return

            if path == "/api/templates":
                body = self._read_json() or {}
                action = body.get("action", "save") if isinstance(body, dict) else "save"
                current = load_custom_templates()
                if action == "save":
                    cleaned = _sanitize_custom_template(body.get("template") or {})
                    replaced = False
                    for i, existing in enumerate(current):
                        if existing.get("id") == cleaned["id"]:
                            current[i] = cleaned
                            replaced = True
                            break
                    if not replaced:
                        current.append(cleaned)
                    save_custom_templates(current)
                    self._send_json({"ok": True, "template": cleaned, "templates": current})
                    return
                if action == "delete":
                    tid = str(body.get("id") or "")
                    current = [t for t in current if t.get("id") != tid]
                    save_custom_templates(current)
                    lib = load_library()
                    lib["hidden"] = [x for x in lib["hidden"] if x != tid]
                    lib["template_categories"].pop(tid, None)
                    save_library(lib)
                    self._send_json({"ok": True, "templates": current, "library": lib})
                    return
                if action == "list":
                    self._send_json({"ok": True, "templates": current})
                    return
                raise ValueError("未知 action")
            self._send_json({"ok": False, "error": "not found"}, 404)
        except ValueError as e:
            self._send_json({"ok": False, "error": str(e)}, 400)
        except Exception as e:  # pragma: no cover
            import traceback
            traceback.print_exc()
            self._send_json({"ok": False, "error": f"服务器内部错误: {e}"}, 500)


class StudioServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def pick_port(preferred: int) -> int:
    for port in range(preferred, preferred + 30):
        try:
            import socket
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.bind(("127.0.0.1", port))
            return port
        except OSError:
            continue
    raise RuntimeError("no free port found")


def create_server(port: int = 8765):
    """Create a bound StudioServer without entering serve_forever; returns (httpd, url)."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    actual = pick_port(port)
    httpd = StudioServer(("127.0.0.1", actual), StudioHandler)
    return httpd, f"http://127.0.0.1:{actual}/"


def run(port: int = 8765, open_browser: bool = True, output_dir: str | None = None):
    global OUTPUT_DIR
    if output_dir:
        OUTPUT_DIR = Path(output_dir).resolve()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    port = pick_port(port)
    httpd = StudioServer(("127.0.0.1", port), StudioHandler)
    url = f"http://127.0.0.1:{port}/"
    print("=" * 64)
    print("  BetterDynFirework Studio - Minecraft 烟花演出编辑器")
    print(f"  界面地址: {url}")
    print(f"  导出目录: {OUTPUT_DIR}")
    print(f"  自定义模板: {CUSTOM_TEMPLATES_FILE}")
    print("  按 Ctrl+C 停止服务器")
    print("=" * 64)
    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n正在停止...")
    finally:
        httpd.server_close()
