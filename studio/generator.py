# -*- coding: utf-8 -*-
"""Project resolution (randomisation) and datapack export for BetterDynFirework Studio."""
from __future__ import annotations

import io
import json
import math
import random
import re
import time
import zipfile
from typing import Any, Dict, List, Optional, Tuple

from . import templates as T
from .templates import fmt, norm_color, rgb_str, bool_str

G = 9.8

MC_VERSIONS = {
    "26.4": {"label": "Minecraft 26.4 / Paper 26.4", "pack": [129, 0]},
    "1.21.11": {"label": "Minecraft 1.21.11 / Paper 1.21.11", "pack": [94, 1]},
}

DEFAULT_FLIGHT = {
    "duration": 2.0, "k": 1.2, "m0": 2.0, "lifetime": 1.0, "rho": 3.0,
    "particle_count": 30, "spiral_radius": 3.0, "spiral_speed": 8.0, "shrink_exponent": 1.0,
    "color1": "#FFFFFF", "color2": "#FFFFFF",
    "add_shell": True, "shell_color": "#FFFFFF", "shell_size": 0.5,
}

DEFAULT_RANDOM = {
    "time_jitter": 0.0, "flight_jitter": 0.0, "burst_jitter": 0.0,
    "start_jitter": [0.0, 0.0, 0.0],
    "end_mode": "offset",            # fixed | offset | region
    "end_offset": [0.0, 0.0, 0.0],   # +-blocks per axis (Y = flight height)
    "end_region": [0.0, 0.0, 0.0],   # +-blocks box around base endpoint (region mode)
    "height_jitter": 0.0,            # extra +- random on endpoint Y
    "unique_endpoint": False,
}

DEFAULT_SOUNDS = {"launch": True, "burst": True, "radius": 200.0}



def default_event(template_id: str = "single_layer", templates_map: Optional[Dict[str, Dict[str, Any]]] = None) -> Dict[str, Any]:
    templates_map = templates_map or all_templates({})
    tpl = templates_map.get(template_id) or templates_map.get("single_layer")
    return {
        "id": "evt",
        "name": tpl["name"] if tpl else "",
        "enabled": True,
        "time": 0.0,
        "template": tpl["id"] if tpl else template_id,
        "start": [0.0, 64.0, 0.0],
        "end": [0.0, 110.0, 0.0],
        "flight_mode": "launch",     # none | launch | spiral | launchspark
        "flight": dict(DEFAULT_FLIGHT),
        "burst_params": T.default_params(tpl) if tpl else {},
        "burst_delay": 0.0,
        "random": {**DEFAULT_RANDOM, "start_jitter": [0.0, 0.0, 0.0],
                   "end_offset": [0.0, 0.0, 0.0], "end_region": [0.0, 0.0, 0.0]},
        "sounds": dict(DEFAULT_SOUNDS),
    }


def default_project() -> Dict[str, Any]:
    return {
        "name": "my_show",
        "mc_version": "26.4",
        "namespace": "firework",
        "seed": 20261216,
        "events": [],
        "custom_templates": [],
    }


def all_templates(project: Optional[Dict[str, Any]] = None) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    for tpl in T.BUILTIN_TEMPLATES:
        out[tpl["id"]] = tpl
    for tpl in T.BUILTIN_COMPOSITES:
        out[tpl["id"]] = tpl
    if project:
        for tpl in project.get("custom_templates") or []:
            if isinstance(tpl, dict) and tpl.get("id") and tpl.get("kind", "composite") == "composite":
                out[str(tpl["id"])] = tpl
    return out


def meta_payload(custom_templates: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    return {
        "atomic": T.BUILTIN_TEMPLATES,
        "composites": T.BUILTIN_COMPOSITES,
        "custom": custom_templates or [],
        "mc_versions": MC_VERSIONS,
        "default_project": default_project(),
        "default_event": default_event(),
        "default_flight": DEFAULT_FLIGHT,
        "default_random": DEFAULT_RANDOM,
        "default_sounds": DEFAULT_SOUNDS,
    }


# --------------------------------------------------------------------------- helpers

def _event_rng(seed: Any, event_id: str) -> random.Random:
    return random.Random(f"{seed}::{event_id}")


def _u3(rng: random.Random, amp: List[float]) -> List[float]:
    return [rng.uniform(-abs(float(a)), abs(float(a))) for a in amp]


def _vec3(v: Any, default=(0.0, 0.0, 0.0)) -> List[float]:
    try:
        if isinstance(v, (list, tuple)) and len(v) >= 3:
            return [float(v[0]), float(v[1]), float(v[2])]
    except (TypeError, ValueError):
        pass
    return [float(default[0]), float(default[1]), float(default[2])]


def _clean_id(s: Any) -> str:
    return re.sub(r"[^a-zA-Z0-9_\-]", "_", str(s or "event"))[:64] or "event"


def sanitize_namespace(ns: Any) -> str:
    s = re.sub(r"[^a-z0-9_.-]", "_", str(ns or "").lower())
    return s or "firework"


# --------------------------------------------------------------------------- resolve

def resolve_project(project: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(project, dict):
        raise ValueError("project must be an object")
    tmap = all_templates(project)
    seed = project.get("seed", 0)
    events = project.get("events") or []
    global_warnings: List[str] = []
    resolved_events: List[Dict[str, Any]] = []
    all_actions: List[Dict[str, Any]] = []
    used_endpoints: List[Tuple[float, float, float]] = []

    def _too_close(p: Tuple[float, float, float]) -> bool:
        for q in used_endpoints:
            if abs(q[0] - p[0]) < 1e-3 and abs(q[1] - p[1]) < 1e-3 and abs(q[2] - p[2]) < 1e-3:
                return True
        return False

    for idx, ev in enumerate(events):
        if not isinstance(ev, dict):
            continue
        eid = str(ev.get("id") or f"evt_{idx}")
        if ev.get("enabled", True) is False:
            continue
        tpl_id = str(ev.get("template") or "single_layer")
        tpl = tmap.get(tpl_id)
        if tpl is None:
            raise ValueError(f"事件 {ev.get('name') or eid} 使用了未知模板: {tpl_id}")
        rng = _event_rng(seed, eid)
        rnd = {**DEFAULT_RANDOM, **(ev.get("random") or {})}
        flight = {**DEFAULT_FLIGHT, **(ev.get("flight") or {})}
        sounds = {**DEFAULT_SOUNDS, **(ev.get("sounds") or {})}
        ev_warnings: List[str] = []

        t_jit = abs(float(rnd.get("time_jitter", 0.0) or 0.0))
        f_jit = abs(float(rnd.get("flight_jitter", 0.0) or 0.0))
        b_jit = abs(float(rnd.get("burst_jitter", 0.0) or 0.0))
        time_base = float(ev.get("time", 0.0) or 0.0)
        launch_time = max(0.0, time_base + rng.uniform(-t_jit, t_jit))
        launch_tick = max(0, int(round(launch_time * 20.0)))

        # start point
        base_start = _vec3(ev.get("start"), (0, 64, 0))
        start_off = _u3(rng, _vec3(rnd.get("start_jitter"), (0, 0, 0)))
        start = [base_start[i] + start_off[i] for i in range(3)]

        # end point (burst position)
        base_end = _vec3(ev.get("end"), (0, 110, 0))
        mode = str(rnd.get("end_mode", "offset") or "offset")
        unique = bool(rnd.get("unique_endpoint", False))
        height_jit = abs(float(rnd.get("height_jitter", 0.0) or 0.0))
        if mode not in ("fixed", "offset", "region"):
            mode = "offset"
        end_off = [0.0, 0.0, 0.0]
        attempts = 0
        while True:
            attempts += 1
            if mode == "region":
                amp = [abs(float(x)) for x in _vec3(rnd.get("end_region"), (0, 0, 0))]
                off = _u3(rng, amp)
            elif mode == "offset":
                off = _u3(rng, _vec3(rnd.get("end_offset"), (0, 0, 0)))
            else:
                off = [0.0, 0.0, 0.0]
            if height_jit:
                off[1] += rng.uniform(-height_jit, height_jit)
            cand = [base_end[i] + off[i] for i in range(3)]
            if not unique or attempts >= 200 or not _too_close(tuple(cand)):
                break
        if unique and _too_close(tuple(cand)):
            # extremely unlikely fallback: nudge slightly to keep endpoints unique
            cand[0] += 0.01 * (len(used_endpoints) + 1)
        end_off = [cand[i] - base_end[i] for i in range(3)]
        end = cand
        if unique:
            used_endpoints.append(tuple(end))
        else:
            used_endpoints.append(tuple(end))

        # flight / timing
        flight_mode = str(ev.get("flight_mode", "launch") or "launch")
        if flight_mode not in ("none", "launch", "spiral", "launchspark"):
            flight_mode = "launch"
        duration_base = max(0.05, float(flight.get("duration", 2.0) or 2.0))
        duration = max(0.05, duration_base + rng.uniform(-f_jit, f_jit))
        flight_ticks = int(round(duration * 20.0)) if flight_mode != "none" else 0
        burst_delay_base = float(ev.get("burst_delay", 0.0) or 0.0)
        burst_delay = burst_delay_base + rng.uniform(-b_jit, b_jit)
        delay_ticks = max(0, int(round(burst_delay * 20.0)))
        burst_tick = launch_tick + flight_ticks + delay_ticks

        k = max(0.01, float(flight.get("k", 1.2) or 1.2))
        m0 = max(0.01, float(flight.get("m0", 2.0) or 2.0))
        lifetime_f = max(0.05, float(flight.get("lifetime", 1.0) or 1.0))
        flight_resolved = {
            "duration": duration, "k": k, "m0": m0, "lifetime": lifetime_f,
            "rho": max(0.1, float(flight.get("rho", 3.0) or 3.0)),
            "particle_count": max(1, int(round(float(flight.get("particle_count", 30) or 30)))),
            "spiral_radius": max(0.1, float(flight.get("spiral_radius", 3.0) or 3.0)),
            "spiral_speed": max(0.0, float(flight.get("spiral_speed", 8.0) or 8.0)),
            "shrink_exponent": max(0.0, float(flight.get("shrink_exponent", 1.0) or 1.0)),
            "color1": norm_color(flight.get("color1", "#FFFFFF")),
            "color2": norm_color(flight.get("color2", "#FFFFFF")),
            "add_shell": bool(flight.get("add_shell", True)),
            "shell_color": norm_color(flight.get("shell_color", "#FFFFFF")),
            "shell_size": min(10.0, max(0.1, float(flight.get("shell_size", 0.5) or 0.5))),
        }

        # feasibility check for launch trajectories
        if flight_mode != "none":
            dx, dy, dz = end[0] - start[0], end[1] - start[1], end[2] - start[2]
            try:
                expf = math.exp(-k * duration / m0)
                fac = (m0 / k) * (1.0 - expf)
                if fac <= 1e-6:
                    raise ZeroDivisionError
                vx = dx / fac
                vz = dz / fac
                vy = (dy + m0 * G * duration / k) / fac - m0 * G / k
                if vy < -0.5:
                    ev_warnings.append(
                        f"轨迹不可达：终点不高于起点（需要垂直初速度 {vy:.1f} m/s，插件二分法只向上发射 vy>=0），请抬高终点或直接设飞行模式为“无轨迹”")
                elif vy > 199 or abs(vx) > 199 or abs(vz) > 199:
                    ev_warnings.append(
                        f"轨迹可能达不到终点：所需初速度 ({vx:.0f}, {vy:.0f}, {vz:.0f}) 超出插件 ±200 求解范围，建议增大飞行时长或减小距离")
                if abs(dx) < 1e-6 and abs(dy) < 1e-6 and abs(dz) < 1e-6:
                    ev_warnings.append("起点与终点相同，发射轨迹将原地升空")
            except (OverflowError, ZeroDivisionError):
                ev_warnings.append("飞行物理参数无效（无法求解初速度）")

        # burst expansion
        burst_params = ev.get("burst_params") or {}
        action_list: List[Dict[str, Any]] = []
        if flight_mode != "none":
            action_list.append({
                "type": "launch", "tick": launch_tick, "mode": flight_mode,
                "start": [round(x, 4) for x in start], "end": [round(x, 4) for x in end],
                "params": flight_resolved, "event_id": eid, "event_name": ev.get("name") or (tpl["name"]),
                "color1": flight_resolved["color1"], "color2": flight_resolved["color2"],
            })

        _expand_template(
            tpl, burst_params, [round(x, 4) for x in end], burst_tick, eid,
            ev.get("name") or tpl["name"], tmap, action_list, 0,
            ev.get("step_overrides") if isinstance(ev.get("step_overrides"), dict) else {}, "",
        )

        result_ev = {
            "id": eid,
            "name": ev.get("name") or tpl["name"],
            "template": tpl_id,
            "template_name": tpl.get("name", tpl_id),
            "enabled": True,
            "launch_tick": launch_tick,
            "burst_tick": burst_tick,
            "flight_ticks": flight_ticks,
            "burst_delay_ticks": delay_ticks,
            "flight_duration": duration,
            "start": [round(x, 4) for x in start],
            "end": [round(x, 4) for x in end],
            "base_start": [round(x, 4) for x in base_start],
            "base_end": [round(x, 4) for x in base_end],
            "random_offset": {"start": [round(x, 4) for x in start_off], "end": [round(x, 4) for x in end_off]},
            "flight_mode": flight_mode,
            "flight": flight_resolved,
            "burst_params": _normalized_burst_params(tpl, burst_params),
            "step_overrides": ev.get("step_overrides") if isinstance(ev.get("step_overrides"), dict) else {},
            "sounds": {"launch": bool(sounds.get("launch", True)), "burst": bool(sounds.get("burst", True)),
                       "radius": max(1.0, float(sounds.get("radius", 200.0) or 200.0))},
            "warnings": ev_warnings,
            "actions": action_list,
        }
        resolved_events.append(result_ev)
        all_actions.extend(action_list)

    max_tick = 0
    for a in all_actions:
        max_tick = max(max_tick, int(a["tick"]))
    for ev in resolved_events:
        max_tick = max(max_tick, int(ev["burst_tick"]), int(ev["launch_tick"]))
    return {
        "ok": True,
        "events": resolved_events,
        "actions": all_actions,
        "warnings": global_warnings,
        "max_tick": max_tick,
        "duration": round(max_tick / 20.0, 2),
    }


def _normalized_burst_params(tpl: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, Any]:
    return T.normalize_params(tpl, params)


def _expand_template(tpl, params, pos, tick, eid, ev_name, tmap, out, depth, overrides=None, prefix=""):
    if depth > 8:
        raise ValueError("组合模板嵌套层级过深（可能存在循环引用）")
    if not isinstance(overrides, dict):
        overrides = {}
    kind = tpl.get("kind", "atomic")
    if kind == "sweep":
        norm = T.normalize_params(tpl, params)
        for a in T.expand_sweep(tpl, norm, pos, tick, tmap.get("beam")):
            a["event_id"] = eid
            a["event_name"] = ev_name
            a["category"] = tpl.get("category", "")
            a["color"] = tpl.get("color", "#00E5FF")
            out.append(a)
        return
    if kind == "atomic":
        norm = T.normalize_params(tpl, params)
        out.append({
            "type": "burst", "tick": int(max(0, tick)), "template": tpl["id"],
            "params": norm, "pos": [round(float(pos[0]), 4), round(float(pos[1]), 4), round(float(pos[2]), 4)],
            "event_id": eid, "event_name": ev_name, "preview": tpl.get("preview", {}),
            "category": tpl.get("category", ""), "color": tpl.get("color", "#FFFFFF"),
        })
        return
    # composite
    event_colors = {}
    if isinstance(params, dict):
        if "color1" in params:
            event_colors["color1"] = norm_color(params.get("color1"), "#FF3B30")
        if "color2" in params:
            event_colors["color2"] = norm_color(params.get("color2"), "#FFFFFF")
    steps = tpl.get("steps") or []
    for si, step in enumerate(steps):
        if not isinstance(step, dict):
            continue
        st_id = str(step.get("template") or "")
        st_tpl = tmap.get(st_id)
        if st_tpl is None:
            raise ValueError(f"组合模板 {tpl.get('name', tpl.get('id'))} 引用了未知模板: {st_id}")
        if st_tpl.get("kind") == "atomic" and st_id not in T.ATOMIC_BUILDERS:
            st_tpl = tmap.get(st_id)
        step_key = f"{prefix}{si}"
        ov = overrides.get(step_key)
        if not isinstance(ov, dict):
            ov = {}
        try:
            delay = max(0.0, float(ov.get("delay", step.get("delay", 0.0)) or 0.0))
        except (TypeError, ValueError):
            delay = max(0.0, float(step.get("delay", 0.0) or 0.0))
        offset = _vec3(step.get("offset"), (0, 0, 0))
        if ov.get("offset") is not None:
            offset = _vec3(ov.get("offset"), tuple(offset))
        step_params = dict(step.get("params") or {})
        ov_params = ov.get("params")
        if isinstance(ov_params, dict):
            step_params.update(ov_params)
        use_event_colors = bool(ov["use_event_colors"]) if "use_event_colors" in ov else bool(step.get("use_event_colors"))
        if use_event_colors:
            for k, v in event_colors.items():
                step_params[k] = v
        step_pos = [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]]
        step_tick = int(tick) + int(round(delay * 20.0))
        _expand_template(st_tpl, step_params, step_pos, step_tick, eid, ev_name, tmap, out, depth + 1, overrides, step_key + ".")


# --------------------------------------------------------------------------- command building

def _build_launch_command(action: Dict[str, Any]) -> str:
    p = action["params"]
    x0, y0, z0 = action["start"]
    x1, y1, z1 = action["end"]
    mode = action["mode"]
    c1, c2 = rgb_str(p.get("color1")), rgb_str(p.get("color2"))
    add_shell = bool_str(p.get("add_shell", True))
    shell = f"{rgb_str(p.get('shell_color'))} {fmt(p.get('shell_size', 0.5))}"
    if mode == "launch":
        return (f"df launch {fmt(x0)} {fmt(y0)} {fmt(z0)} {fmt(x1)} {fmt(y1)} {fmt(z1)} "
                f"{c1} {c2} {fmt(p['duration'])} {fmt(p['k'])} {fmt(p['m0'])} {fmt(p['lifetime'])} "
                f"{fmt(p['rho'])} {add_shell} {shell}")
    if mode == "spiral":
        return (f"df spiral {fmt(x0)} {fmt(y0)} {fmt(z0)} {fmt(x1)} {fmt(y1)} {fmt(z1)} "
                f"{fmt(p['duration'])} {fmt(p['k'])} {fmt(p['m0'])} {fmt(p['lifetime'])} "
                f"{fmt(p['spiral_radius'])} {fmt(p['spiral_speed'])} {fmt(p['shrink_exponent'])} "
                f"{int(p['particle_count'])} {add_shell} {shell}")
    if mode == "launchspark":
        return (f"df launchspark {fmt(x0)} {fmt(y0)} {fmt(z0)} {fmt(x1)} {fmt(y1)} {fmt(z1)} "
                f"{fmt(p['duration'])} {fmt(p['k'])} {fmt(p['m0'])} {int(p['particle_count'])} "
                f"{add_shell} {shell}")
    raise ValueError(f"unknown flight mode: {mode}")


def _playsound(kind: str, pos, radius: float) -> str:
    sound = "minecraft:entity.firework_rocket.launch" if kind == "launch" else "minecraft:entity.firework_rocket.large_blast"
    pitch = 1 if kind == "launch" else 2
    x, y, z = fmt(pos[0]), fmt(pos[1]), fmt(pos[2])
    r = fmt(radius)
    return (f"playsound {sound} master @a[x={x},y={y},z={z},distance=..{r}] "
            f"{x} {y} {z} 200 {pitch}")


def build_commands_by_tick(project: Dict[str, Any], resolved: Dict[str, Any]) -> Dict[int, List[str]]:
    tmap = all_templates(project)
    by_tick: Dict[int, List[str]] = {}

    def add(tick: int, cmd: str):
        by_tick.setdefault(int(max(0, tick)), []).append(cmd)

    # sounds first (per event)
    for ev in resolved["events"]:
        snd = ev.get("sounds") or {}
        if ev.get("flight_mode") != "none" and snd.get("launch", True):
            add(ev["launch_tick"], _playsound("launch", ev["start"], float(snd.get("radius", 200.0))))
        if snd.get("burst", True):
            add(ev["burst_tick"], _playsound("burst", ev["end"], float(snd.get("radius", 200.0))))

    for action in resolved["actions"]:
        if action["type"] == "launch":
            add(action["tick"], _build_launch_command(action))
        elif action["type"] == "burst":
            tpl = tmap.get(action["template"])
            if tpl is None:
                raise ValueError(f"unknown template {action['template']}")
            cmds = T.build_atomic_command(tpl["id"], action["params"], tuple(action["pos"]))
            for c in cmds:
                add(action["tick"], c)
    return by_tick


def build_functions(project: Dict[str, Any], resolved: Dict[str, Any]) -> Tuple[Dict[int, List[str]], str, List[str]]:
    """Build sparse tick functions with schedule chain. Returns (files, namespace, warnings)."""
    namespace = sanitize_namespace(project.get("namespace", "firework"))
    by_tick = build_commands_by_tick(project, resolved)
    ticks = sorted(t for t, cmds in by_tick.items() if cmds)
    files: Dict[int, List[str]] = {}
    if not ticks:
        files[0] = ["# BetterDynFirework Studio: empty show (no events)"]
        return files, namespace, []
    chain = ticks if ticks[0] == 0 else [0] + ticks
    for i, t in enumerate(chain):
        lines = list(by_tick.get(t, []))
        if i + 1 < len(chain):
            nxt = chain[i + 1]
            lines.append(f"schedule function {namespace}:{nxt} {nxt - t}t")
        files[t] = lines
    return files, namespace, []


def export_datapack(project: Dict[str, Any], resolved: Optional[Dict[str, Any]] = None) -> Tuple[bytes, str, Dict[str, Any]]:
    if resolved is None:
        resolved = resolve_project(project)
    mc = str(project.get("mc_version", "26.4"))
    if mc not in MC_VERSIONS:
        raise ValueError(f"不支持的 Minecraft 版本: {mc}（可选: {', '.join(MC_VERSIONS)}）")
    major, minor = MC_VERSIONS[mc]["pack"]
    name = str(project.get("name", "firework_show")).strip() or "firework_show"
    files, namespace, warnings = build_functions(project, resolved)

    pack = {
        "pack": {
            "description": f"BetterDynFirework Studio show: {name}",
            "min_format": [major, minor],
            "max_format": [major, minor],
        }
    }
    total_commands = 0
    for lines in files.values():
        total_commands += len(lines)

    readme = "\n".join([
        f"BetterDynFirework Studio 生成的烟花演出数据包",
        f"项目名称: {name}",
        f"目标版本: Minecraft {mc} (数据包格式 {major}.{minor})",
        f"命名空间: {namespace}",
        f"演出时长: 约 {resolved['duration']} 秒（{resolved['max_tick']} tick）",
        f"烟花事件: {len(resolved['events'])} 个，函数文件: {len(files)} 个，命令: {total_commands} 条",
        "",
        "使用方法:",
        f"1. 将本数据包(zip 或解压后的文件夹)放入服务端 world/datapacks/（解压时注意文件夹内直接包含 pack.mcmeta）",
        "2. 启动/刷新服务器: /reload 或重启（服务端需安装 BetterDynFirework 2.2.0+ 插件；客户端需安装对应 MC 版本的 better-dynfirework-client 伴侣 Mod 才能看到自定义粒子，未安装 Mod 的客户端仍能听到原版音效）",
        f"3. 在游戏内执行 /function {namespace}:0 开始演出（需要 OP 权限；请先站到观看位置再执行，开场提示只发给当时在线的玩家）",
        "4. 插件建议配置 broadcast.radius: 0.0（不限距离）或站到特效附近；可用 /betterdynfirework status 查看已握手的伴侣客户端数量",
        "",
        "注意: 请确保 world/datapacks 中没有其它占用同一命名空间的数据包。",
    ])

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("pack.mcmeta", json.dumps(pack, ensure_ascii=False, indent=2) + "\n")
        z.writestr("README.txt", readme)
        for t in sorted(files):
            content = "\n".join(files[t]) + "\n"
            z.writestr(f"data/{namespace}/function/{t}.mcfunction", content)
    data = buf.getvalue()
    stats = {
        "name": name, "mc_version": mc, "namespace": namespace,
        "events": len(resolved["events"]), "functions": len(files), "commands": total_commands,
        "max_tick": resolved["max_tick"], "duration": resolved["duration"],
        "zip_bytes": len(data),
    }
    return data, f"{_clean_id(name)}-{mc}-datapack.zip", stats
