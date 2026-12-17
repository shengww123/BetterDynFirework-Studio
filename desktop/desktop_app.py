# -*- coding: utf-8 -*-
"""BetterDynFirework Studio Desktop — pywebview desktop shell for the local Studio app.

Reuses the BetterDynFirework Studio Python backend and web frontend; adds a
native window, persistent WebView2 storage, AppData data/output folders, native
save dialogs and a small menu bar.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path
from typing import Any, Callable, Dict, Optional

APP_TITLE = "BetterDynFirework Studio"
APP_ID = "BetterDynFireworkStudio"
LEGACY_APP_ID = "DynFireworkStudio"
DESKTOP_PORT = 18765
PANEL_TITLES = {
    "library": "模板与发射点",
    "preview": "预览监视器",
    "inspector": "属性检查器",
    "timeline": "演出时间轴",
}
HERE = Path(__file__).resolve().parent


# --------------------------------------------------------------------------- paths / bootstrap

def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def bundle_root() -> Path:
    if is_frozen():
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    return HERE.parent


def ensure_studio_importable() -> None:
    if is_frozen():
        base = bundle_root()
        if str(base) not in sys.path:
            sys.path.insert(0, str(base))
        return
    studio_src = HERE.parent
    if (studio_src / "studio").is_dir() and str(studio_src) not in sys.path:
        sys.path.insert(0, str(studio_src))


def resolve_web_dir() -> Path:
    candidates = []
    if is_frozen():
        base = bundle_root()
        exe_dir = Path(sys.executable).resolve().parent
        candidates += [base / "web", base / "_internal" / "web", exe_dir / "web", exe_dir / "_internal" / "web"]
    else:
        candidates += [HERE.parent / "web", HERE / "web"]
    for c in candidates:
        if (c / "index.html").is_file():
            return c.resolve()
    raise RuntimeError("找不到 Studio 前端资源（web/index.html）")


def resolve_asset(name: str) -> Optional[Path]:
    candidates = []
    if is_frozen():
        base = bundle_root()
        exe_dir = Path(sys.executable).resolve().parent
        candidates += [base / "assets" / name, base / "_internal" / "assets" / name,
                       exe_dir / "assets" / name, exe_dir / "_internal" / "assets" / name]
    else:
        candidates += [HERE / "assets" / name]
    for c in candidates:
        if c.is_file():
            return c.resolve()
    return None


def app_user_dir(app_id: str) -> Path:
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(base) / app_id
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / app_id
    return Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / app_id


def default_user_dir() -> Path:
    return app_user_dir(APP_ID)


def migrate_legacy_user_dir(data_dir: Path) -> None:
    """First-run migration from the legacy %APPDATA%/DynFireworkStudio folder (if present)."""
    legacy = app_user_dir(LEGACY_APP_ID)
    if legacy == data_dir or not legacy.is_dir():
        return
    try:
        if not data_dir.exists():
            shutil.copytree(
                legacy, data_dir, dirs_exist_ok=True,
                ignore=shutil.ignore_patterns("server.log", "desktop.log"),
            )
            return
        # New folder already exists: only fill missing template/library files and WebView data.
        legacy_data = legacy / "data"
        new_data = data_dir / "data"
        if legacy_data.is_dir():
            new_data.mkdir(parents=True, exist_ok=True)
            for name in ("templates.json", "library.json"):
                src = legacy_data / name
                dst = new_data / name
                if src.is_file() and not dst.exists():
                    shutil.copy2(src, dst)
        legacy_webview = legacy / "webview"
        if legacy_webview.is_dir() and not (data_dir / "webview").exists():
            shutil.copytree(legacy_webview, data_dir / "webview", dirs_exist_ok=True)
    except Exception:
        pass


def seed_user_data(data_dir: Path) -> None:
    """First-run seed of custom templates from the workspace Studio copy (if present)."""
    data_root = data_dir / "data"
    data_root.mkdir(parents=True, exist_ok=True)
    target = data_root / "templates.json"
    if target.exists():
        return
    candidates = []
    if is_frozen():
        exe_dir = Path(sys.executable).resolve().parent
        for up in (exe_dir, exe_dir.parent, exe_dir.parent.parent, exe_dir.parent.parent.parent):
            candidates.append(up / "data" / "templates.json")
            candidates.append(up / "BetterDynFirework-Studio" / "data" / "templates.json")
    else:
        candidates.append(HERE.parent / "data" / "templates.json")
        candidates.append(HERE.parent / "BetterDynFirework-Studio" / "data" / "templates.json")
    candidates.append(Path.cwd() / "data" / "templates.json")
    candidates.append(Path.cwd() / "BetterDynFirework-Studio" / "data" / "templates.json")
    candidates.append(Path.cwd() / "DynFireworkStudio" / "data" / "templates.json")
    for c in candidates:
        try:
            if c.is_file():
                shutil.copy2(c, target)
                return
        except Exception:
            pass
    try:
        target.write_text("[]", encoding="utf-8")
    except Exception:
        pass


def sanitize_filename(name: str, fallback: str = "show") -> str:
    import re
    s = str(name or "").strip().replace("\\", "_").replace("/", "_")
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", s)
    s = re.sub(r"\s+", "_", s).strip(" .")
    return (s or fallback)[:100]


def open_folder(path: Path) -> bool:
    path.mkdir(parents=True, exist_ok=True)
    try:
        if sys.platform.startswith("win"):
            os.startfile(str(path))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(path)])
        else:
            subprocess.Popen(["xdg-open", str(path)])
        return True
    except Exception:
        return False


def ensure_stdio(data_dir: Path) -> None:
    """Windowed exe has no console: give http.server a valid stdout/stderr (otherwise its
    BaseHTTPRequestHandler.log_message raises and drops every HTTP response)."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    try:
        log_path = data_dir / "server.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        stream = open(log_path, "a", encoding="utf-8", buffering=1)
    except Exception:
        stream = open(os.devnull, "w", encoding="utf-8")
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


def message_box(title: str, text: str) -> None:
    if sys.platform.startswith("win"):
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, text, title, 0x10)
            return
        except Exception:
            pass
    try:
        print(f"[{title}] {text}", file=sys.stderr)
    except Exception:
        pass


# --------------------------------------------------------------------------- desktop JS API

class PanelBridge:
    """JS API for a detached panel window."""

    def __init__(self, api: "DesktopApi", panel: str):
        self._api = api
        self._panel = panel
        self._window: Any = None

    def set_window(self, window: Any) -> None:
        self._window = window

    def request_dock(self) -> bool:
        return self._api.request_dock_from_window(self._panel)

    def close_self(self) -> bool:
        win = self._window
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        return True

    def get_paths(self) -> Dict[str, str]:
        return self._api.get_paths()

    def open_external(self, url: str) -> bool:
        return self._api.open_external(url)

    def open_output_dir(self) -> bool:
        return self._api.open_output_dir()


class DesktopApi:
    def __init__(self, data_dir: Path, output_dir: Path):
        self.data_dir = Path(data_dir)
        self.output_dir = Path(output_dir)
        self._window: Any = None
        self.base_url: str = ""
        self.panel_windows: Dict[str, Any] = {}
        self._closing = False

    def set_window(self, window: Any) -> None:
        self._window = window

    def set_base_url(self, url: str) -> None:
        self.base_url = str(url or "")

    def _notify_main(self, script: str) -> None:
        win = self._window
        if win is None:
            return
        try:
            win.evaluate_js(script)
        except Exception:
            pass

    def open_panel_window(self, panel: str, url: str, x: Any = None, y: Any = None,
                          width: Any = 800, height: Any = 600, hidden: bool = False) -> Dict[str, Any]:
        """Create (or focus) a real OS window for a Studio panel so it can be moved to another monitor."""
        panel = str(panel or "")
        url = str(url or "")
        if panel not in PANEL_TITLES:
            return {"ok": False, "error": "无效的面板名称"}
        base = self.base_url.rstrip("/") + "/" if self.base_url else ""
        if not base or not url.startswith(base):
            return {"ok": False, "error": "无效的本地面板地址"}
        existing = self.panel_windows.get(panel)
        if existing is not None:
            try:
                existing.restore()
            except Exception:
                pass
            return {"ok": True, "existing": True}
        try:
            import webview
        except Exception as e:
            return {"ok": False, "error": f"pywebview 不可用: {e}"}
        try:
            w = int(max(380, min(1800, float(width or 800))))
            h = int(max(260, min(1300, float(height or 600))))
            px = int(x) if x is not None and str(x) != "" else None
            py = int(y) if y is not None and str(y) != "" else None
        except Exception:
            w, h, px, py = 800, 600, None, None
        bridge = PanelBridge(self, panel)
        try:
            win = webview.create_window(
                f"{APP_TITLE} — {PANEL_TITLES[panel]}",
                url=url,
                js_api=bridge,
                width=w,
                height=h,
                x=px,
                y=py,
                min_size=(380, 260),
                hidden=bool(hidden),
                background_color="#0b0e17",
                text_select=True,
                zoomable=True,
            )
        except Exception as e:
            return {"ok": False, "error": f"创建独立面板窗口失败: {e}"}
        if win is None:
            return {"ok": False, "error": "无法创建独立面板窗口"}
        bridge.set_window(win)
        self.panel_windows[panel] = win

        def _on_closed(*_args: Any, _panel: str = panel, _win: Any = win) -> None:
            if self.panel_windows.get(_panel) is _win:
                self.panel_windows.pop(_panel, None)
            if not self._closing:
                self._notify_main(
                    f"window.__onDetachedPanelClosed && window.__onDetachedPanelClosed({json.dumps(_panel)})"
                )

        try:
            win.events.closed += _on_closed
        except Exception:
            pass
        return {"ok": True}

    def request_dock_from_window(self, panel: str) -> bool:
        panel = str(panel or "")
        if panel not in PANEL_TITLES:
            return False
        self._notify_main(
            f"window.__dockPanelFromWindow && window.__dockPanelFromWindow({json.dumps(panel)})"
        )
        win = self.panel_windows.pop(panel, None)
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        return True

    def close_panel_window(self, panel: str) -> Dict[str, Any]:
        panel = str(panel or "")
        win = self.panel_windows.pop(panel, None)
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        return {"ok": True}

    def close_all_panel_windows(self) -> bool:
        for panel, win in list(self.panel_windows.items()):
            try:
                win.destroy()
            except Exception:
                pass
        self.panel_windows.clear()
        return True

    # -- info / folders
    def get_paths(self) -> Dict[str, str]:
        return {"data_dir": str(self.data_dir), "output_dir": str(self.output_dir)}

    def open_output_dir(self) -> bool:
        return open_folder(self.output_dir)

    def open_data_dir(self) -> bool:
        return open_folder(self.data_dir)

    def open_external(self, url: str) -> bool:
        """Open a local Studio panel URL in the system browser (multi-window fallback)."""
        u = str(url or "")
        if not (u.startswith("http://127.0.0.1:") or u.startswith("http://localhost:")):
            return False
        try:
            webbrowser.open(u)
            return True
        except Exception:
            return False

    # -- native save dialogs
    @staticmethod
    def _dialog_type(import_webview: Any) -> Any:
        fd = getattr(import_webview, "FileDialog", None)
        if fd is not None:
            return fd.SAVE
        return import_webview.SAVE_DIALOG

    def save_project(self, filename: str, content: str) -> Dict[str, Any]:
        win = self._window
        if win is None:
            return {"ok": False, "error": "窗口尚未就绪"}
        try:
            import webview
            result = win.create_file_dialog(
                self._dialog_type(webview),
                save_filename=sanitize_filename(filename, "show.dfshow.json"),
                file_types=("JSON 项目文件 (*.json)", "所有文件 (*.*)"),
            )
        except Exception as e:
            return {"ok": False, "error": str(e)}
        if not result:
            return {"ok": False, "cancelled": True}
        target = Path(result[0] if isinstance(result, (list, tuple)) else result)
        if not target.suffix:
            target = target.with_suffix(".json")
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(str(content), encoding="utf-8")
            return {"ok": True, "path": str(target)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def save_export_copy(self, filename: str, src_path: str) -> Dict[str, Any]:
        win = self._window
        if win is None:
            return {"ok": False, "error": "窗口尚未就绪"}
        try:
            src = Path(src_path).resolve()
            out_dir = self.output_dir.resolve()
            src.relative_to(out_dir)  # security: only allow copying files from our export dir
            if not src.is_file():
                return {"ok": False, "error": "导出文件不存在"}
        except Exception:
            return {"ok": False, "error": "无效的导出文件路径"}
        try:
            import webview
            result = win.create_file_dialog(
                self._dialog_type(webview),
                save_filename=sanitize_filename(filename, "datapack.zip"),
                file_types=("ZIP 数据包 (*.zip)", "所有文件 (*.*)"),
            )
        except Exception as e:
            return {"ok": False, "error": str(e)}
        if not result:
            return {"ok": False, "cancelled": True}
        target = Path(result[0] if isinstance(result, (list, tuple)) else result)
        if not target.suffix:
            target = target.with_suffix(".zip")
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, target)
            return {"ok": True, "path": str(target)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def quit_app(self) -> bool:
        self._closing = True
        self.close_all_panel_windows()
        win = self._window
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        return True


# --------------------------------------------------------------------------- server lifecycle

def start_local_server(port: int, data_dir: Path, output_dir: Path, web_dir: Path):
    ensure_studio_importable()
    import studio.server as studio_server
    studio_server.configure_paths(web_dir=web_dir, data_dir=data_dir / "data", output_dir=output_dir)
    httpd, url = studio_server.create_server(port)
    thread = threading.Thread(target=httpd.serve_forever, name="betterdynfirework-http", daemon=True)
    thread.start()
    return httpd, url


def run_smoke_test(httpd: Any, url: str, data_dir: Path, output_dir: Path, web_dir: Path, smoke_out: Optional[str]) -> int:
    info: Dict[str, Any] = {"url": url, "data_dir": str(data_dir), "output_dir": str(output_dir), "web_dir": str(web_dir)}
    ok = False
    try:
        with urllib.request.urlopen(url + "api/meta", timeout=8) as r:
            meta = json.loads(r.read().decode("utf-8"))
        with urllib.request.urlopen(url, timeout=8) as r:
            html = r.read(512).decode("utf-8", "replace")
        info.update({
            "meta_ok": bool(meta.get("ok")),
            "atomic": len(meta.get("atomic", [])),
            "composites": len(meta.get("composites", [])),
            "custom": len(meta.get("custom", [])),
            "index_ok": "<!DOCTYPE html>" in html,
        })
        # resolve + export round trip using bundled backend
        minimal = {
            "name": "smoke_show", "mc_version": "26.4", "namespace": "smoke", "seed": 1,
            "defaults": {"start": [0.0, 64.0, 0.0], "end": [0.0, 110.0, 0.0]},
            "events": [{
                "id": "smoke_evt", "name": "smoke", "enabled": True, "time": 0.0,
                "template": "single_layer", "start": [0.0, 64.0, 0.0], "end": [0.0, 110.0, 0.0],
                "flight_mode": "launch", "flight": meta.get("default_flight") or {},
                "burst_params": {}, "burst_delay": 0.0,
                "random": meta.get("default_random") or {},
                "sounds": {"launch": False, "burst": False, "radius": 100.0},
            }],
            "custom_templates": [],
        }
        body = json.dumps({"project": minimal}).encode("utf-8")
        req = urllib.request.Request(url + "api/resolve", data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=12) as r:
            resolved = json.loads(r.read().decode("utf-8"))
        resolve_ok = bool(resolved.get("ok") and len(resolved.get("events", [])) == 1 and len(resolved.get("actions", [])) >= 1)
        req = urllib.request.Request(url + "api/export", data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=12) as r:
            payload = r.read()
            export_path = urllib.parse.unquote(r.headers.get("X-Export-Path") or "")
        export_file_ok = bool(export_path and Path(export_path).is_file())
        export_ok = bool(payload[:2] == b"PK" and len(payload) > 200 and export_file_ok)
        info.update({
            "resolve_ok": resolve_ok,
            "export_ok": export_ok,
            "export_bytes": len(payload),
            "export_path": export_path,
        })
        ok = bool(info["meta_ok"] and info["index_ok"] and resolve_ok and export_ok)
    except Exception as e:
        info["error"] = repr(e)
    finally:
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
    info["ok"] = ok
    if smoke_out:
        try:
            Path(smoke_out).write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
    else:
        try:
            print(json.dumps(info, ensure_ascii=False, indent=2))
        except Exception:
            pass
    return 0 if ok else 1


# --------------------------------------------------------------------------- GUI

def build_menu(api: DesktopApi, holder: Dict[str, Any], url: str):
    import webview.menu as wm

    def js_click(selector: str) -> Callable[[], Any]:
        def _cb():
            win = holder.get("window")
            if win is not None:
                try:
                    win.evaluate_js(f"document.querySelector({json.dumps(selector)})?.click()")
                except Exception:
                    pass
        return _cb

    def reload_page() -> None:
        win = holder.get("window")
        if win is not None:
            try:
                win.load_url(url)
            except Exception:
                pass

    def about() -> None:
        message_box(APP_TITLE, "BetterDynFirework Studio 桌面版\n\n配套 BetterDynFirework 插件（MC 1.21.11 / 26.4）的烟花演出编辑器。\n\n数据目录：" + str(api.data_dir) + "\n导出目录：" + str(api.output_dir))

    return [
        wm.Menu("文件", [
            wm.MenuAction("保存项目", js_click("#btn-save")),
            wm.MenuAction("导出数据包", js_click("#btn-export")),
            wm.MenuSeparator(),
            wm.MenuAction("打开导出目录", lambda: api.open_output_dir()),
            wm.MenuAction("打开数据目录", lambda: api.open_data_dir()),
            wm.MenuSeparator(),
            wm.MenuAction("退出", lambda: api.quit_app()),
        ]),
        wm.Menu("视图", [
            wm.MenuAction("刷新页面", reload_page),
        ]),
        wm.Menu("帮助", [
            wm.MenuAction("关于", about),
        ]),
    ]


def run_gui(url: str, httpd: Any, data_dir: Path, output_dir: Path, icon_path: Optional[Path],
            debug: bool = False, gui_smoke_out: Optional[str] = None) -> int:
    import webview

    api = DesktopApi(data_dir, output_dir)
    holder: Dict[str, Any] = {"window": None}
    try:
        menu = build_menu(api, holder, url)
    except Exception:
        menu = []
    hidden = bool(gui_smoke_out)
    win = webview.create_window(
        APP_TITLE,
        url=url,
        js_api=api,
        width=1520,
        height=960,
        min_size=(1120, 700),
        background_color="#0b0e17",
        text_select=True,
        zoomable=True,
        hidden=hidden,
        menu=menu,
    )
    api.set_window(win)
    api.set_base_url(url)
    holder["window"] = win
    storage_path = data_dir / "webview"
    storage_path.mkdir(parents=True, exist_ok=True)
    start_kwargs: Dict[str, Any] = {
        "private_mode": False,
        "storage_path": str(storage_path),
        "debug": bool(debug),
    }
    if icon_path is not None:
        start_kwargs["icon"] = str(icon_path)

    def _gui_smoke(win_obj: Any, out_path: str, api_obj: DesktopApi) -> None:
        res: Dict[str, Any] = {}
        try:
            deadline = time.time() + 30
            last = None
            while time.time() < deadline:
                try:
                    last = win_obj.evaluate_js(
                        "({ready: typeof state !== 'undefined' && !!state.resolved,"
                        " events: typeof state !== 'undefined' ? state.project.events.length : -1,"
                        " pads: typeof state !== 'undefined' ? (state.project.launch_points || []).length : -1,"
                        " bridge: !!(window.pywebview && window.pywebview.api),"
                        " saveFn: !!(window.pywebview && window.pywebview.api && window.pywebview.api.save_project),"
                        " openOutputFn: !!(window.pywebview && window.pywebview.api && window.pywebview.api.open_output_dir),"
                        " panelWindowFn: !!(window.pywebview && window.pywebview.api && window.pywebview.api.open_panel_window),"
                        " title: document.title})"
                    )
                    if isinstance(last, dict) and last.get("ready") and last.get("bridge"):
                        res.update(last)
                        break
                except Exception as e:
                    res["last_error"] = repr(e)
                time.sleep(0.5)
            if "ready" not in res and isinstance(last, dict):
                res.update(last)
            res["api_paths"] = api_obj.get_paths()
            res["output_dir_exists"] = Path(api_obj.output_dir).is_dir()
            res["ok"] = bool(res.get("ready") and res.get("bridge") and res.get("saveFn") and res.get("openOutputFn") and res.get("panelWindowFn"))
        except Exception as e:
            res["error"] = repr(e)
            res["ok"] = False
        try:
            Path(out_path).write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        try:
            win_obj.destroy()
        except Exception:
            pass

    try:
        if gui_smoke_out:
            webview.start(func=_gui_smoke, args=(win, gui_smoke_out, api), **start_kwargs)
        else:
            webview.start(**start_kwargs)
    finally:
        api._closing = True
        api.close_all_panel_windows()
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
    return 0


# --------------------------------------------------------------------------- entry point

def parse_args(argv=None):
    p = argparse.ArgumentParser(description="BetterDynFirework Studio 桌面版")
    p.add_argument("--port", type=int, default=DESKTOP_PORT, help=f"本地服务端口（默认 {DESKTOP_PORT}）")
    p.add_argument("--data-dir", default=None, help="数据目录（默认 %%APPDATA%%/BetterDynFireworkStudio）")
    p.add_argument("--output-dir", default=None, help="导出目录（默认 <数据目录>/output）")
    p.add_argument("--debug", action="store_true", help="开启 WebView 调试模式")
    p.add_argument("--smoke-test", action="store_true", help="只启动本地服务并自检，不打开窗口")
    p.add_argument("--gui-smoke-test", action="store_true", help="隐藏窗口启动 GUI 自检并自动关闭")
    p.add_argument("--smoke-out", default=None, help="自检结果输出 JSON 路径")
    return p.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    ensure_studio_importable()
    if args.data_dir:
        data_dir = Path(args.data_dir).expanduser().resolve()
    else:
        data_dir = default_user_dir()
        migrate_legacy_user_dir(data_dir)
    output_dir = Path(args.output_dir).expanduser().resolve() if args.output_dir else data_dir / "output"
    data_dir.mkdir(parents=True, exist_ok=True)
    output_dir.mkdir(parents=True, exist_ok=True)
    ensure_stdio(data_dir)
    seed_user_data(data_dir)
    try:
        web_dir = resolve_web_dir()
        httpd, url = start_local_server(args.port, data_dir, output_dir, web_dir)
    except Exception as e:
        detail = traceback.format_exc()
        try:
            (data_dir / "desktop.log").write_text(detail, encoding="utf-8")
        except Exception:
            pass
        if not args.smoke_test:
            message_box(APP_TITLE + " 启动失败", f"无法启动本地服务：{e}")
            return 1
        if args.smoke_out:
            try:
                Path(args.smoke_out).write_text(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception:
                pass
        return 1
    if args.smoke_test:
        return run_smoke_test(httpd, url, data_dir, output_dir, web_dir, args.smoke_out)
    icon_path = resolve_asset("app.ico")
    try:
        return run_gui(url, httpd, data_dir, output_dir, icon_path, debug=args.debug,
                       gui_smoke_out=args.smoke_out if args.gui_smoke_test else None)
    except Exception as e:
        detail = traceback.format_exc()
        try:
            (data_dir / "desktop.log").write_text(detail, encoding="utf-8")
        except Exception:
            pass
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
        if args.gui_smoke_test:
            if args.smoke_out:
                try:
                    Path(args.smoke_out).write_text(json.dumps({"ok": False, "error": str(e), "trace": detail}, ensure_ascii=False, indent=2), encoding="utf-8")
                except Exception:
                    pass
            return 1
        message_box(APP_TITLE + " 运行失败", f"{e}\n\n详细信息已写入：{data_dir / 'desktop.log'}\n（如提示缺少 WebView2，请安装 Microsoft Edge WebView2 Runtime，Windows 11 一般已内置）")
        return 1


if __name__ == "__main__":
    sys.exit(main())
