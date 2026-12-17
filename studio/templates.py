# -*- coding: utf-8 -*-
"""Built-in firework templates for BetterDynFirework Studio.

Every atomic template maps to BetterDynFirework plugin commands (`df ...` / `dfp ...` / `dfpbatch ...`).
Templates are also exposed as JSON metadata to the web GUI (fields, defaults, preview hints).
"""
from __future__ import annotations

import math
import re
from typing import Any, Callable, Dict, List, Tuple

# --------------------------------------------------------------------------- field helpers


def f_num(key, label, default, mn=None, mx=None, step=0.1, unit="", group=""):
    return {"key": key, "label": label, "type": "number", "default": default,
            "min": mn, "max": mx, "step": step, "unit": unit, "group": group}


def f_int(key, label, default, mn=None, mx=None, step=1, unit="", group=""):
    return {"key": key, "label": label, "type": "int", "default": default,
            "min": mn, "max": mx, "step": step, "unit": unit, "group": group}


def f_color(key, label, default, group=""):
    return {"key": key, "label": label, "type": "color", "default": default, "group": group}


def f_bool(key, label, default, group=""):
    return {"key": key, "label": label, "type": "bool", "default": default, "group": group}


def f_select(key, label, default, options, group=""):
    return {"key": key, "label": label, "type": "select", "default": default,
            "options": options, "group": group}


def f_text(key, label, default="", group=""):
    return {"key": key, "label": label, "type": "text", "default": default, "group": group}


# --------------------------------------------------------------------------- formatting helpers

_HEX_RE = re.compile(r"^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$")


def fmt(v: float) -> str:
    """Format a float for Minecraft commands (4 decimals max, no exponent, no trailing zeros)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        f = 0.0
    if not math.isfinite(f):
        f = 0.0
    s = f"{f:.4f}".rstrip("0").rstrip(".")
    if s in ("", "-0"):
        s = "0"
    return s


def hex_to_rgb(value: Any) -> Tuple[int, int, int]:
    s = str(value or "").strip()
    m = _HEX_RE.match(s)
    if not m:
        return (255, 255, 255)
    h = m.group(1)
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def rgb_str(value: Any) -> str:
    r, g, b = hex_to_rgb(value)
    return f"{r} {g} {b}"


def norm_color(value: Any, default: str = "#FFFFFF") -> str:
    s = str(value or "").strip()
    if not _HEX_RE.match(s):
        s = default
    s = s.lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    return "#" + s.upper()


def bool_str(v: Any) -> str:
    return "true" if bool(v) else "false"


def _xf(params: Dict[str, Any], key: str, default: float = 0.0) -> float:
    try:
        return float(params.get(key, default))
    except (TypeError, ValueError):
        return float(default)


def _xi(params: Dict[str, Any], key: str, default: int = 1) -> int:
    try:
        return int(round(float(params.get(key, default))))
    except (TypeError, ValueError):
        return int(default)


def _p(pos: Tuple[float, float, float]) -> str:
    return f"{fmt(pos[0])} {fmt(pos[1])} {fmt(pos[2])}"


# --------------------------------------------------------------------------- shapes (point clouds)

def _shape_heart(size: float, count: int) -> List[Tuple[float, float, float]]:
    s = size / 32.0
    rings = [1.0, 0.82, 0.62, 0.4, 0.2]
    weights = [0.30, 0.18, 0.18, 0.17, 0.17]
    n = max(4, int(count))
    pts: List[Tuple[float, float, float]] = []
    idx = 0
    for ring, weight in zip(rings, weights):
        m = max(1, int(round(n * weight)))
        for i in range(m):
            t = 2.0 * math.pi * (i + 0.5) / m
            hx = 16.0 * (math.sin(t) ** 3)
            hy = 13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)
            px = ring * hx * s
            py = ring * hy * s
            # tiny deterministic depth jitter so the shape is not perfectly flat
            pz = math.sin(idx * 1.7 + ring * 3.1) * 0.05 * size
            pts.append((px, py, pz))
            idx += 1
    return pts


def _shape_star(size: float, count: int) -> List[Tuple[float, float, float]]:
    R = size / 2.0
    r = R * 0.42
    verts: List[Tuple[float, float]] = []
    for k in range(10):
        ang = math.pi / 2.0 + k * math.pi / 5.0
        rad = R if k % 2 == 0 else r
        verts.append((rad * math.cos(ang), rad * math.sin(ang)))
    n = max(10, int(count))
    pts: List[Tuple[float, float, float]] = []
    # outline
    n_out = max(10, int(n * 0.4))
    for i in range(n_out):
        edge = i % 10
        t = (i // 10 + 0.5) / max(1, (n_out + 9) // 10)
        x0, y0 = verts[edge]
        x1, y1 = verts[(edge + 1) % 10]
        pts.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0.0))
    # interior: 10 triangles (center, v_k, v_{k+1})
    n_in = max(0, n - len(pts))
    per_tri = max(1, n_in // 10)
    for k in range(10):
        x1, y1 = verts[k]
        x2, y2 = verts[(k + 1) % 10]
        for i in range(per_tri):
            u = (i + 0.5) / per_tri
            v = ((i * 0.61803398875) % 1.0) * (1.0 - u)
            w = 1.0 - u - v
            px = x1 * u + x2 * v
            py = y1 * u + y2 * v
            pz = math.sin(i * 2.3 + k) * 0.04 * size
            pts.append((px, py, pz))
    return pts


def _shape_ring(size: float, count: int) -> List[Tuple[float, float, float]]:
    radius = size / 2.0
    n = max(3, int(count))
    pts = []
    for i in range(n):
        ang = 2.0 * math.pi * i / n
        pts.append((radius * math.cos(ang), radius * math.sin(ang), 0.0))
    return pts


def _shape_sphere(size: float, count: int) -> List[Tuple[float, float, float]]:
    radius = size / 2.0
    n = max(3, int(count))
    golden = math.pi * (3.0 - math.sqrt(5.0))
    pts = []
    for i in range(n):
        if n == 1:
            y = 0.0
        else:
            y = 1.0 - (i / (n - 1)) * 2.0
        rad = math.sqrt(max(0.0, 1.0 - y * y))
        theta = i * golden
        pts.append((math.cos(theta) * rad * radius, y * radius, math.sin(theta) * rad * radius))
    return pts


def _plane_to_world(points: List[Tuple[float, float, float]], pos: Tuple[float, float, float], plane: str):
    out = []
    px, py, pz = pos
    for x, y, z in points:
        if plane == "xz":  # horizontal plane: local y -> world z, local z -> world y
            out.append((px + x, py + z, pz + y))
        else:  # vertical plane facing +/-Z
            out.append((px + x, py + y, pz + z))
    return out


def _shape_template_fields(size_default, count_default, lifetime_default=1.5, plane_default="xy"):
    return [
        f_color("color1", "起始颜色", "#FF4D6D", "颜色"),
        f_color("color2", "结束颜色", "#FFE066", "颜色"),
        f_num("size", "图案尺寸", size_default, 1.0, 40.0, 0.5, "格", "形状"),
        f_int("particle_count", "粒子数量", count_default, 8, 600, 10, "个", "形状"),
        f_num("lifetime", "存活时间", lifetime_default, 0.2, 10.0, 0.1, "秒", "形状"),
        f_select("plane", "朝向", plane_default,
                 [{"value": "xy", "label": "竖立 (XY 平面)"}, {"value": "xz", "label": "水平 (XZ 平面)"}], "形状"),
    ]


def _shape_builder(points_fn: Callable[[float, int], List[Tuple[float, float, float]]]):
    def _build(params: Dict[str, Any], pos: Tuple[float, float, float]) -> List[str]:
        size = _xf(params, "size", 6.0)
        count = max(1, _xi(params, "particle_count", 100))
        life = max(1, int(round(_xf(params, "lifetime", 1.5) * 20)))
        plane = params.get("plane", "xy")
        if plane not in ("xy", "xz"):
            plane = "xy"
        pts = _plane_to_world(points_fn(size, count), pos, plane)
        r1, g1, b1 = hex_to_rgb(params.get("color1"))
        r2, g2, b2 = hex_to_rgb(params.get("color2"))
        entries = [
            f"[{fmt(x)},{fmt(y)},{fmt(z)},{r1},{g1},{b1},{r2},{g2},{b2},0,0,0,{life},0]"
            for x, y, z in pts
        ]
        cmds = []
        chunk = 250
        for i in range(0, len(entries), chunk):
            cmds.append("dfpbatch [" + ",".join(entries[i:i + chunk]) + "]")
        return cmds
    return _build


# --------------------------------------------------------------------------- atomic template builders

def _build_single_layer(p, pos):
    return [f"df singlelayer {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('speed'))} {_xi(p, 'particle_count', 80)} {fmt(p.get('duration'))} "
            f"{fmt(p.get('lifetime'))} {bool_str(p.get('enable_tail_flicker', True))}"]


def _build_double_layer(p, pos):
    inner = f"{rgb_str(p.get('inner_color1'))} {rgb_str(p.get('inner_color2'))}"
    outer = f"{rgb_str(p.get('outer_color1'))} {rgb_str(p.get('outer_color2'))}"
    return [f"df doublelayer {_p(pos)} {inner} {outer} "
            f"{fmt(p.get('inner_speed'))} {fmt(p.get('outer_speed'))} "
            f"{_xi(p, 'inner_particle_count', 40)} {_xi(p, 'outer_particle_count', 80)} "
            f"{fmt(p.get('duration'))} {fmt(p.get('lifetime'))} "
            f"{bool_str(p.get('enable_tail_flicker', True))}"]


def _build_clustered(p, pos):
    return [f"df clustered {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('speed'))} {_xi(p, 'direction_count', 12)} {_xi(p, 'track_count', 6)} "
            f"{fmt(p.get('spread'))} {fmt(p.get('duration'))} {fmt(p.get('lifetime'))} "
            f"{bool_str(p.get('enable_tail_flicker', True))}"]


def _build_directional(p, pos):
    return [f"df directional {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('speed'))} {fmt(p.get('direction_h_angle'))} {fmt(p.get('direction_v_angle'))} "
            f"{fmt(p.get('spread_angle'))} {_xi(p, 'track_count', 30)} "
            f"{fmt(p.get('duration'))} {fmt(p.get('lifetime'))} "
            f"{bool_str(p.get('enable_tail_flicker', True))}"]


def _build_expanding(p, pos):
    return [f"df expanding {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('radius'))} {_xi(p, 'particle_count', 100)} {fmt(p.get('radial_speed'))} "
            f"{fmt(p.get('lifetime'))} {bool_str(p.get('enable_tail_flicker', True))}"]


def _build_nebula(p, pos):
    return [f"df nebula {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{_xi(p, 'particle_count', 100)} {fmt(p.get('expansion_speed'))} "
            f"{fmt(p.get('lifetime'))} {fmt(p.get('density_falloff'))}"]


def _build_rotatingring(p, pos):
    return [f"df rotatingring {_p(pos)} {fmt(p.get('ring_radius'))} {fmt(p.get('tube_radius'))} "
            f"{fmt(p.get('rotation_speed'))} {_xi(p, 'particle_density', 4)} {fmt(p.get('radial_velocity'))} "
            f"{fmt(p.get('lifetime'))} {_xi(p, 'duration_ticks', 60)} "
            f"{rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))}"]


def _build_doublehelix(p, pos):
    # command order: center_x center_z base_y ...
    cx, cy, cz = pos
    return [f"df doublehelix {fmt(cx)} {fmt(cz)} {fmt(cy)} {fmt(p.get('helix_radius'))} "
            f"{fmt(p.get('rise_speed'))} {fmt(p.get('rotation_speed'))} {_xi(p, 'particle_density', 4)} "
            f"{fmt(p.get('min_vy'))} {fmt(p.get('max_vy'))} {fmt(p.get('lifetime'))} "
            f"{_xi(p, 'duration_ticks', 60)} "
            f"{rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{rgb_str(p.get('color3'))} {rgb_str(p.get('color4'))}"]


def _build_beam(p, pos):
    return [f"df beam {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('minSpeed'))} {fmt(p.get('maxSpeed'))} {fmt(p.get('horizontalAngle'))} "
            f"{fmt(p.get('verticalAngle'))} {fmt(p.get('spreadAngle'))} {_xi(p, 'beamCount', 4)} "
            f"{_xi(p, 'particlesPerBeam', 10)} {fmt(p.get('lifetime'))}"]


def _build_spray(p, pos):
    return [f"df spray {_p(pos)} {rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('minSpeed'))} {fmt(p.get('maxSpeed'))} {fmt(p.get('horizontalAngle'))} "
            f"{fmt(p.get('verticalAngle'))} {fmt(p.get('coneAngle'))} {_xi(p, 'sprayDuration', 40)} "
            f"{_xi(p, 'particlesPerTick', 5)} {_xi(p, 'particleLifetime', 20)}"]


def _build_secondary_type1(p, pos):
    return [f"df secondaryexplosion singlelayer {_p(pos)} "
            f"{rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('main_speed'))} {_xi(p, 'main_particle_count', 80)} "
            f"{fmt(p.get('main_duration'))} {fmt(p.get('main_lifetime'))} "
            f"{bool_str(p.get('main_enable_tail_flicker', True))} expanding "
            f"{fmt(p.get('secondary_radius'))} {_xi(p, 'secondary_particle_count', 20)} "
            f"{fmt(p.get('secondary_radial_speed'))} {fmt(p.get('secondary_lifetime'))}"]


def _build_secondary_type2(p, pos):
    return [f"df secondaryexplosion singlelayer {_p(pos)} "
            f"{rgb_str(p.get('color1'))} {rgb_str(p.get('color2'))} "
            f"{fmt(p.get('main_speed'))} {_xi(p, 'main_particle_count', 80)} "
            f"{fmt(p.get('main_duration'))} {fmt(p.get('main_lifetime'))} "
            f"{bool_str(p.get('main_enable_tail_flicker', True))} singlelayer "
            f"{rgb_str(p.get('secondary_color1'))} {rgb_str(p.get('secondary_color2'))} "
            f"{fmt(p.get('secondary_speed'))} {_xi(p, 'secondary_particle_count', 40)} "
            f"{fmt(p.get('secondary_duration'))} {fmt(p.get('secondary_lifetime'))}"]


def _build_combo_ec(p, pos):
    return [f"df combo_ec {_p(pos)} "
            f"{rgb_str(p.get('clustered_color1'))} {rgb_str(p.get('clustered_color2'))} "
            f"{fmt(p.get('clusteredSpeed'))} {_xi(p, 'direction_count', 12)} {_xi(p, 'track_count', 6)} "
            f"{fmt(p.get('spread'))} {fmt(p.get('duration'))} {fmt(p.get('particle_lifetime'))} "
            f"{rgb_str(p.get('sphere_color1'))} {rgb_str(p.get('sphere_color2'))} "
            f"{_xi(p, 'sphere_particle_count', 60)} "
            f"{bool_str(p.get('enable_tail_flicker', True))}"]


def _c(key, label_or_default, default=None, group="颜色"):
    if default is None:
        label, default = key, label_or_default
    else:
        label = label_or_default
    return f_color(key, label, default, group)


# --------------------------------------------------------------------------- template definitions

def build_builtin_templates() -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []

    def add(tid, name, category, icon, description, fields, preview, builder, color="#FFB347"):
        out.append({
            "id": tid, "name": name, "category": category, "icon": icon,
            "description": description, "kind": "atomic", "builtin": True,
            "color": color, "params": fields, "preview": preview,
        })
        ATOMIC_BUILDERS[tid] = builder
        ATOMIC_FIELDS[tid] = fields

    # ---------------- 基础球形烟花 ----------------
    add("single_layer", "单层球形烟花", "基础球形", "✺",
        "经典的球形爆开烟花（移植自 DynFirework basic_single_layer_firework），支持拖尾闪烁。",
        [_c("color1", "起始颜色", "#FF3B30"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("speed", "爆炸初速度", 20, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "粒子数量", 80, 5, 600, 5, "个", "运动"),
         f_num("duration", "持续时间", 3.0, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#FF6B6B")

    add("double_layer", "双层球形烟花", "基础球形", "❂",
        "内层+外层两种颜色与速度的经典双层烟花（移植自 DynFirework basic_double_layer_firework）。",
        [_c("inner_color1", "内层起始色", "#FFFFFF"), _c("inner_color2", "#FFE066"),
         _c("outer_color1", "外层起始色", "#FF3B30"), _c("outer_color2", "外层结束色", "#FFFFFF"),
         f_num("inner_speed", "内层初速度", 40, 1, 200, 1, "m/s", "运动"),
         f_num("outer_speed", "外层初速度", 60, 1, 200, 1, "m/s", "运动"),
         f_int("inner_particle_count", "内层粒子数", 40, 5, 400, 5, "个", "运动"),
         f_int("outer_particle_count", "外层粒子数", 80, 5, 600, 5, "个", "运动"),
         f_num("duration", "持续时间", 3.0, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "double_sphere", "count_keys": ["inner_particle_count", "outer_particle_count"],
         "speed_keys": ["inner_speed", "outer_speed"], "color_keys": [("inner_color1", "inner_color2"), ("outer_color1", "outer_color2")],
         "duration_key": "duration"},
        _build_double_layer, "#FF9F43")

    add("clustered", "集束爆炸烟花", "基础球形", "✹",
        "多条轨迹呈集束状向外爆开（移植自 DynFirework clustered_firework）。",
        [_c("color1", "起始颜色", "#FFD700"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("speed", "初速度", 20, 1, 200, 1, "m/s", "运动"),
         f_int("direction_count", "方向数", 12, 1, 120, 1, "个", "运动"),
         f_int("track_count", "每方向轨迹数", 6, 1, 60, 1, "条", "运动"),
         f_num("spread", "发散度", 0.3, 0, 5, 0.05, "", "运动"),
         f_num("duration", "持续时间", 1.5, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "clustered", "speed_key": "speed"},
        _build_clustered, "#FDCB6E")

    add("directional", "定向喷射烟花", "基础球形", "➤",
        "朝指定方向呈扇形喷射的烟花（移植自 DynFirework directional_firework）。",
        [_c("color1", "起始颜色", "#00E5FF"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("speed", "初速度", 20, 1, 200, 1, "m/s", "运动"),
         f_num("direction_h_angle", "水平方向角", 0, -180, 180, 5, "°", "方向"),
         f_num("direction_v_angle", "垂直方向角", 45, -90, 90, 5, "°", "方向"),
         f_num("spread_angle", "扩散角", 10, 0, 180, 1, "°", "方向"),
         f_int("track_count", "轨迹数量", 30, 1, 300, 1, "条", "运动"),
         f_num("duration", "持续时间", 1.5, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "directional", "speed_key": "speed", "h_key": "direction_h_angle", "v_key": "direction_v_angle"},
        _build_directional, "#00D2D3")

    add("expanding", "扩散球面烟花", "基础球形", "◎",
        "均匀分布的扩散球面（移植自 DynFirework expanding_sphere_firework），适合做底色或光环。",
        [_c("color1", "起始颜色", "#5F27CD"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("radius", "半径", 1.5, 0.1, 30, 0.1, "格", "形状"),
         f_int("particle_count", "粒子数量", 100, 5, 600, 5, "个", "形状"),
         f_num("radial_speed", "扩散速度", 1.5, 0.1, 50, 0.1, "m/s", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "radial_speed", "duration_key": "lifetime"},
        _build_expanding, "#A29BFE")

    add("nebula", "星云烟花", "基础球形", "◌",
        "柔和扩散的星云状烟团（移植自 DynFirework nebula_firework）。",
        [_c("color1", "起始颜色", "#B266FF"), _c("color2", "结束颜色", "#00E5FF"),
         f_int("particle_count", "粒子数量", 100, 10, 600, 10, "个", "形状"),
         f_num("expansion_speed", "扩散速度", 1.5, 0.1, 30, 0.1, "m/s", "运动"),
         f_num("lifetime", "存活时间", 2.0, 0.2, 8, 0.1, "秒", "运动"),
         f_num("density_falloff", "密度衰减", 0.8, 0, 5, 0.1, "", "运动")],
        {"type": "nebula", "count_key": "particle_count", "speed_key": "expansion_speed"},
        _build_nebula, "#B388FF")

    # ---------------- 特殊形态 ----------------
    add("rotatingring", "旋转光环", "特殊形态", "◯",
        "水平旋转的发光圆环（移植自 DynFirework rotating_ring_with_dispersion）。",
        [_c("color1", "起始颜色", "#00E5FF"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("ring_radius", "光环半径", 5, 0.5, 40, 0.5, "格", "形状"),
         f_num("tube_radius", "管半径", 0.5, 0.05, 5, 0.05, "格", "形状"),
         f_num("rotation_speed", "旋转速度", 1.0, -10, 10, 0.1, "", "运动"),
         f_int("particle_density", "粒子密度", 4, 1, 40, 1, "", "运动"),
         f_num("radial_velocity", "扩散速度", 0.2, 0, 10, 0.1, "m/s", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_int("duration_ticks", "持续 tick", 60, 1, 600, 5, "t", "运动")],
        {"type": "ring", "radius_key": "ring_radius", "color_keys": [("color1", "color2")]},
        _build_rotatingring, "#48DBFB")

    add("doublehelix", "双螺旋烟花", "特殊形态", "§",
        "两条彩色螺旋线盘旋上升（移植自 DynFirework double_helix_spiral）。",
        [_c("color1", "螺旋A起始色", "#FF3B30"), _c("color2", "螺旋A结束色", "#FFFFFF"),
         _c("color3", "螺旋B起始色", "#00E5FF"), _c("color4", "螺旋B结束色", "#FFFFFF"),
         f_num("helix_radius", "螺旋半径", 6, 0.5, 30, 0.5, "格", "形状"),
         f_num("rise_speed", "上升速度", 1.5, 0.1, 20, 0.1, "格/tick", "运动"),
         f_num("rotation_speed", "旋转速度", 0.4, -10, 10, 0.05, "", "运动"),
         f_int("particle_density", "粒子密度", 4, 1, 30, 1, "", "运动"),
         f_num("min_vy", "最小垂直速度", 0.5, -10, 20, 0.1, "", "运动"),
         f_num("max_vy", "最大垂直速度", 2.0, -10, 20, 0.1, "", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动"),
         f_int("duration_ticks", "持续 tick", 60, 1, 600, 5, "t", "运动")],
        {"type": "helix", "color_keys": [("color1", "color2"), ("color3", "color4")]},
        _build_doublehelix, "#FD79A8")

    add("beam", "直线光束", "特殊形态", "⋮",
        "成束的直线光束射向天空（移植自 DynFirework beam_firework）。",
        [_c("color1", "起始颜色", "#FFFFFF"), _c("color2", "结束颜色", "#00E5FF"),
         f_num("minSpeed", "最小速度", 5, 0.1, 1000, 0.5, "m/s", "运动"),
         f_num("maxSpeed", "最大速度", 10, 0.1, 1000, 0.5, "m/s", "运动"),
         f_num("horizontalAngle", "水平角", 0, -180, 180, 5, "°", "方向"),
         f_num("verticalAngle", "垂直角", 90, -90, 90, 5, "°", "方向"),
         f_num("spreadAngle", "扩散角", 15, 0, 180, 1, "°", "方向"),
         f_int("beamCount", "光束数量", 4, 1, 60, 1, "条", "运动"),
         f_int("particlesPerBeam", "每束粒子数", 10, 1, 200, 1, "个", "运动"),
         f_num("lifetime", "粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "运动")],
        {"type": "beam"},
        _build_beam, "#74B9FF")

    add("spray", "持续喷射", "特殊形态", "∿",
        "持续向上喷射的喷泉状烟花（移植自 DynFirework continuous_spray_firework）。",
        [_c("color1", "起始颜色", "#FFD700"), _c("color2", "结束颜色", "#FF3B30"),
         f_num("minSpeed", "最小速度", 5, 0.1, 100, 0.5, "m/s", "运动"),
         f_num("maxSpeed", "最大速度", 10, 0.1, 100, 0.5, "m/s", "运动"),
         f_num("horizontalAngle", "水平角", 0, -180, 180, 5, "°", "方向"),
         f_num("verticalAngle", "垂直角", 90, -90, 90, 5, "°", "方向"),
         f_num("coneAngle", "锥角", 15, 0, 180, 1, "°", "方向"),
         f_int("sprayDuration", "喷射 tick", 40, 1, 600, 5, "t", "运动"),
         f_int("particlesPerTick", "每 tick 粒子数", 5, 1, 60, 1, "个", "运动"),
         f_int("particleLifetime", "粒子寿命 tick", 20, 1, 400, 5, "t", "运动")],
        {"type": "spray"},
        _build_spray, "#FAB1A0")

    add("secondary_type1", "二次爆炸·菊+扩散球面", "特殊形态", "✺",
        "先单层菊花爆炸，随后产生白色扩散球面二次爆炸（移植自 DynFirework secondary explosion）。",
        [_c("color1", "主起始颜色", "#FF3B30"), _c("color2", "主结束颜色", "#FFE066"),
         f_num("main_speed", "主初速度", 20, 1, 200, 1, "m/s", "主爆炸"),
         f_int("main_particle_count", "主粒子数", 80, 5, 500, 5, "个", "主爆炸"),
         f_num("main_duration", "主持续时间", 3.0, 0.5, 10, 0.1, "秒", "主爆炸"),
         f_num("main_lifetime", "主粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "主爆炸"),
         f_bool("main_enable_tail_flicker", "主末梢闪烁", True, "主爆炸"),
         f_num("secondary_radius", "二次半径", 5, 0.5, 30, 0.5, "格", "二次爆炸"),
         f_int("secondary_particle_count", "二次粒子数", 20, 5, 400, 5, "个", "二次爆炸"),
         f_num("secondary_radial_speed", "二次扩散速度", 1.0, 0.1, 30, 0.1, "m/s", "二次爆炸"),
         f_num("secondary_lifetime", "二次寿命", 1.0, 0.1, 5, 0.1, "秒", "二次爆炸")],
        {"type": "secondary"},
        _build_secondary_type1, "#FF7675")

    add("secondary_type2", "二次爆炸·菊+小单层", "特殊形态", "❋",
        "先单层菊花爆炸，随后产生小单层二次爆炸。",
        [_c("color1", "主起始颜色", "#FF3B30"), _c("color2", "主结束颜色", "#FFE066"),
         f_num("main_speed", "主初速度", 20, 1, 200, 1, "m/s", "主爆炸"),
         f_int("main_particle_count", "主粒子数", 80, 5, 500, 5, "个", "主爆炸"),
         f_num("main_duration", "主持续时间", 3.0, 0.5, 10, 0.1, "秒", "主爆炸"),
         f_num("main_lifetime", "主粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "主爆炸"),
         f_bool("main_enable_tail_flicker", "主末梢闪烁", True, "主爆炸"),
         _c("secondary_color1", "二次起始颜色", "#FFFFFF"), _c("secondary_color2", "二次结束颜色", "#FFD700"),
         f_num("secondary_speed", "二次初速度", 15, 1, 200, 1, "m/s", "二次爆炸"),
         f_int("secondary_particle_count", "二次粒子数", 40, 5, 400, 5, "个", "二次爆炸"),
         f_num("secondary_duration", "二次持续时间", 1.5, 0.5, 10, 0.1, "秒", "二次爆炸"),
         f_num("secondary_lifetime", "二次寿命", 1.0, 0.1, 5, 0.1, "秒", "二次爆炸")],
        {"type": "secondary"},
        _build_secondary_type2, "#E17055")

    add("combo_ec", "球面+集束组合烟花", "特殊形态", "✺",
        "扩散球面与集束爆炸同时绽放的组合烟花（移植自 DynFirework combo_expanding_clustered）。",
        [_c("clustered_color1", "集束起始色", "#FFD700"), _c("clustered_color2", "集束结束色", "#FFFFFF"),
         f_num("clusteredSpeed", "集束速度", 20, 1, 200, 1, "m/s", "集束"),
         f_int("direction_count", "方向数", 12, 1, 120, 1, "个", "集束"),
         f_int("track_count", "每方向轨迹数", 6, 1, 60, 1, "条", "集束"),
         f_num("spread", "发散度", 0.3, 0, 5, 0.05, "", "集束"),
         f_num("duration", "集束持续时间", 1.5, 0.5, 10, 0.1, "秒", "集束"),
         f_num("particle_lifetime", "集束粒子寿命", 1.0, 0.1, 5, 0.1, "秒", "集束"),
         _c("sphere_color1", "球面起始色", "#00E5FF"), _c("sphere_color2", "球面结束色", "#FFFFFF"),
         f_int("sphere_particle_count", "球面粒子数", 60, 5, 400, 5, "个", "球面"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "球面")],
        {"type": "combo"},
        _build_combo_ec, "#FDCB6E")

    # ---------------- 点阵形状（新增） ----------------
    add("shape_heart", "爱心点阵", "点阵形状", "♥",
        "用静态渐变粒子点阵拼出的立体爱心（新增模板，基于 dfpbatch 精确粒子坐标）。",
        _shape_template_fields(8.0, 120, 1.5, "xy"),
        {"type": "shape_heart", "size_key": "size"},
        _shape_builder(_shape_heart), "#FF4D6D")

    add("shape_star", "五角星点阵", "点阵形状", "★",
        "用静态渐变粒子点阵拼出的五角星（新增模板）。",
        _shape_template_fields(8.0, 120, 1.5, "xy"),
        {"type": "shape_star", "size_key": "size"},
        _shape_builder(_shape_star), "#FFD93D")

    add("shape_ring", "圆形点阵", "点阵形状", "◌",
        "用静态粒子点阵拼出的圆环（新增模板），可竖立或水平放置。",
        _shape_template_fields(7.0, 90, 1.5, "xz"),
        {"type": "shape_ring", "size_key": "size"},
        _shape_builder(_shape_ring), "#4D96FF")

    add("shape_sphere", "球壳点阵", "点阵形状", "●",
        "Fibonacci 球壳均匀点阵（新增模板），可作为立体光球/星球。",
        _shape_template_fields(8.0, 140, 1.5, "xy"),
        {"type": "shape_sphere", "size_key": "size"},
        _shape_builder(_shape_sphere), "#6BCB77")


    # ---------------- 名场面花形（参考真实大型烟花秀新增，专为海面/远景大球设计） ----------------
    add("giant_peony", "巨型牡丹", "名场面花形", "✿",
        "仿传统牡丹礼花弹（Peony）：无拖尾彩色星体组成饱满大球。参考 12 寸礼花弹，爆炸直径约 90 格（速度 72、持续 3.4 秒）。",
        [_c("color1", "起始颜色", "#FF4D6D"), _c("color2", "结束颜色", "#FFE066"),
         f_num("speed", "爆炸初速度", 72, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "轨迹数量", 64, 5, 600, 2, "条", "运动"),
         f_num("duration", "持续时间", 3.4, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.15, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", False, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#FF5A6E")

    add("giant_chrysanthemum", "巨型菊花", "名场面花形", "✽",
        "仿菊花礼花弹（Chrysanthemum）：星体带尾迹与闪烁末端向外放射，金色大球约 90 格。与牡丹的区别是保留末梢闪烁拖尾。",
        [_c("color1", "起始颜色", "#FFE066"), _c("color2", "结束颜色", "#FF7A00"),
         f_num("speed", "爆炸初速度", 70, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "轨迹数量", 64, 5, 600, 2, "条", "运动"),
         f_num("duration", "持续时间", 3.6, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.2, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#FFB347")

    add("giant_dahlia", "巨型大丽花", "名场面花形", "❁",
        "仿大丽花礼花弹（Dahlia）：星体少而大、飞得更远。全模板中直径最大（初速 80、持续 3.8 秒，直径约 105 格），适合做压轴巨球。",
        [_c("color1", "起始颜色", "#FFFFFF"), _c("color2", "结束颜色", "#FF9FF3"),
         f_num("speed", "爆炸初速度", 80, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "轨迹数量", 40, 5, 600, 1, "条", "运动"),
         f_num("duration", "持续时间", 3.8, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.3, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", False, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#FF9FF3")

    add("giant_willow", "金柳垂落", "名场面花形", "⌇",
        "仿柳/锦冠类礼花弹（Willow / Kamuro）：金红色长寿命星体缓慢下坠，形成直径约 75 格的垂柳穹顶。适合中低速抒情段落与终章。",
        [_c("color1", "起始颜色", "#FFE9A8"), _c("color2", "结束颜色", "#FF9A2E"),
         f_num("speed", "爆炸初速度", 58, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "轨迹数量", 52, 5, 600, 2, "条", "运动"),
         f_num("duration", "持续时间", 4.2, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 2.2, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#FFC069")

    add("giant_double_peony", "巨型双层牡丹", "名场面花形", "❃",
        "双层巨型球：外球直径约 100 格、内球约 50 格，冷暖双色套叠，参考大型礼花弹中的双层/变色牡丹。",
        [_c("inner_color1", "内层起始色", "#4FC3F7"), _c("inner_color2", "内层结束色", "#FFFFFF"),
         _c("outer_color1", "外层起始色", "#FF3B30"), _c("outer_color2", "外层结束色", "#FFE066"),
         f_num("inner_speed", "内层初速度", 40, 1, 200, 1, "m/s", "运动"),
         f_num("outer_speed", "外层初速度", 78, 1, 200, 1, "m/s", "运动"),
         f_int("inner_particle_count", "内层轨迹数", 32, 5, 400, 2, "条", "运动"),
         f_int("outer_particle_count", "外层轨迹数", 44, 5, 600, 2, "条", "运动"),
         f_num("duration", "持续时间", 3.8, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.2, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "double_sphere", "count_keys": ["inner_particle_count", "outer_particle_count"],
         "speed_keys": ["inner_speed", "outer_speed"],
         "color_keys": [("inner_color1", "inner_color2"), ("outer_color1", "outer_color2")],
         "duration_key": "duration"},
        _build_double_layer, "#FF8A65")

    add("golden_palm", "金色棕榈", "名场面花形", "♆",
        "仿棕榈礼花弹（Palm）：少量粗壮的金色彗尾向上伸展后弯垂，7 个方向 × 9 条粗轨迹，展开约 80 格宽。",
        [_c("color1", "起始颜色", "#FFE066"), _c("color2", "结束颜色", "#FF8A00"),
         f_num("speed", "初速度", 60, 1, 200, 1, "m/s", "运动"),
         f_int("direction_count", "方向数", 7, 1, 120, 1, "个", "运动"),
         f_int("track_count", "每方向轨迹数", 9, 1, 60, 1, "条", "运动"),
         f_num("spread", "发散度", 0.12, 0, 5, 0.02, "", "运动"),
         f_num("duration", "持续时间", 3.6, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 1.4, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "clustered", "speed_key": "speed"},
        _build_clustered, "#FFB84D")

    add("silver_strobe", "银闪星雷", "名场面花形", "✧",
        "仿银冠/闪烁弹（Silver Strobe）：白色冷光星体密集闪烁，直径约 60 格；适合做礼炮齐射、闪白过渡与节奏点缀。",
        [_c("color1", "起始颜色", "#EAF4FF"), _c("color2", "结束颜色", "#FFFFFF"),
         f_num("speed", "爆炸初速度", 46, 1, 200, 1, "m/s", "运动"),
         f_int("particle_count", "轨迹数量", 64, 5, 600, 2, "条", "运动"),
         f_num("duration", "持续时间", 2.4, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 0.85, 0.1, 5, 0.05, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "sphere", "count_key": "particle_count", "speed_key": "speed", "duration_key": "duration"},
        _build_single_layer, "#DCEBFF")

    add("sea_waterfall", "海上瀑布", "名场面花形", "≋",
        "仿瀑布类礼花弹（Waterfall / Niagara）：从爆点向下呈 45° 圆锥倾泻蓝白星雨，约 32 格高、60 格宽的垂落光幕。",
        [_c("color1", "起始颜色", "#DFF6FF"), _c("color2", "结束颜色", "#3FA9FF"),
         f_num("speed", "初速度", 14, 1, 200, 1, "m/s", "运动"),
         f_num("direction_h_angle", "水平方向角", 0, -180, 180, 5, "°", "方向"),
         f_num("direction_v_angle", "垂直方向角", -90, -90, 90, 5, "°", "方向"),
         f_num("spread_angle", "扩散角", 45, 0, 180, 1, "°", "方向"),
         f_int("track_count", "轨迹数量", 70, 1, 300, 2, "条", "运动"),
         f_num("duration", "持续时间", 4.2, 0.5, 10, 0.1, "秒", "运动"),
         f_num("lifetime", "粒子寿命", 2.4, 0.1, 5, 0.1, "秒", "运动"),
         f_bool("enable_tail_flicker", "末梢闪烁", True, "运动")],
        {"type": "directional", "speed_key": "speed", "h_key": "direction_h_angle", "v_key": "direction_v_angle"},
        _build_directional, "#4FC3F7")

    # ---------------- 射线扫射 / 平行射线（动态时序模板 kind=sweep） ----------------
    # 1) 平行射线（原“射线扫射”保留并简化：单轮、可选 X/Z 轴向与左右方向）
    parallel_fields = [
        _c("color1", "起始颜色", "#00E5FF"), _c("color2", "结束颜色", "#FFFFFF"),
        f_select("sweep_axis", "扫射轴向", "x",
                 [{"value": "x", "label": "X 轴（横向排开）"},
                  {"value": "z", "label": "Z 轴（纵向排开）"}], "方向"),
        f_select("sweep_mode", "扫射方向", "ltr",
                 [{"value": "ltr", "label": "从左往右"},
                  {"value": "rtl", "label": "从右往左"}], "方向"),
        f_int("rays_per_round", "射线数量", 9, 1, 30, 1, "道", "排列"),
        f_num("ray_interval", "相邻射线间隔", 0.10, 0.05, 1.0, 0.05, "秒", "排列"),
        f_num("sweep_width", "排列宽度", 96, 1, 300, 2, "格", "排列"),
        f_num("ray_length", "射线长度", 48, 5, 200, 1, "格", "射线"),
        f_num("ray_v_angle", "射线仰角（90=竖直向上）", 68, -90, 90, 5, "°", "射线"),
        f_num("ray_spread", "射线扩散角", 1.0, 0, 30, 0.5, "°", "射线"),
        f_int("ray_particles", "每道射线粒子数", 72, 10, 200, 5, "个", "射线"),
        f_num("ray_lifetime", "射线存活时间", 1.2, 0.3, 3.0, 0.05, "秒", "射线"),
    ]
    out.append({
        "id": "ray_sweep", "name": "平行射线", "category": "射线扫射", "icon": "↯",
        "description": "多道平行射线沿同一轴向排开并依次发射（仅一轮）：可选 X 轴横向或 Z 轴纵向排列，可选从左往右 / 从右往左顺序；每道射线方向平行（由轴向与仰角决定），由单束 df beam 构成。",
        "kind": "sweep", "sweep_type": "parallel", "builtin": True, "color": "#00E5FF",
        "params": parallel_fields,
        "preview": {"type": "beam"},
    })
    ATOMIC_FIELDS["ray_sweep"] = parallel_fields

    # 2) 射线扫射（新）：多道射线从同一个发射点依次发出，张开成向上扇形
    fan_fields = [
        _c("color1", "起始颜色", "#FF7AD9"), _c("color2", "结束颜色", "#FFFFFF"),
        f_select("sweep_axis", "扇形方向轴", "x",
                 [{"value": "x", "label": "X 轴（X-Y 扇形平面）"},
                  {"value": "z", "label": "Z 轴（Z-Y 扇形平面）"}], "方向"),
        f_select("sweep_mode", "扫射顺序", "ltr",
                 [{"value": "ltr", "label": "从左往右"},
                  {"value": "rtl", "label": "从右往左"}], "方向"),
        f_int("rays", "射线数量", 9, 1, 30, 1, "道", "扇形"),
        f_num("ray_interval", "相邻射线间隔", 0.08, 0.05, 1.0, 0.05, "秒", "扇形"),
        f_num("fan_angle", "扇形张角", 90, 5, 170, 5, "°", "扇形"),
        f_num("ray_length", "射线长度", 36, 5, 200, 1, "格", "射线"),
        f_num("ray_spread", "射线扩散角", 1.0, 0, 30, 0.5, "°", "射线"),
        f_int("ray_particles", "每道射线粒子数", 72, 10, 200, 5, "个", "射线"),
        f_num("ray_lifetime", "射线存活时间", 1.2, 0.3, 3.0, 0.05, "秒", "射线"),
    ]
    out.append({
        "id": "ray_fan", "name": "射线扫射", "category": "射线扫射", "icon": "✳",
        "description": "多道射线从同一个发射点按间隔依次发射，向上张开成扇形：可选 X 轴（X-Y 扇形平面）或 Z 轴（Z-Y 扇形平面），可选从左往右 / 从右往左依次扫过；每道射线由单束 df beam 粒子构成。",
        "kind": "sweep", "sweep_type": "fan", "builtin": True, "color": "#FF7AD9",
        "params": fan_fields,
        "preview": {"type": "beam"},
    })
    ATOMIC_FIELDS["ray_fan"] = fan_fields

    return out


ATOMIC_BUILDERS: Dict[str, Callable[[Dict[str, Any], Tuple[float, float, float]], List[str]]] = {}
ATOMIC_FIELDS: Dict[str, List[Dict[str, Any]]] = {}
BUILTIN_TEMPLATES: List[Dict[str, Any]] = build_builtin_templates()


# --------------------------------------------------------------------------- built-in composites

def _step(template, delay=0.0, offset=(0, 0, 0), params=None, use_event_colors=False):
    return {"template": template, "delay": delay, "offset": list(offset),
            "params": dict(params or {}), "use_event_colors": use_event_colors}


def build_builtin_composites() -> List[Dict[str, Any]]:
    return [
        {
            "id": "comp_willow", "name": "金色垂柳", "category": "组合模板", "icon": "🌿",
            "description": "金色烟花在高空炸开后如柳枝般垂落，中心带白色花芯。",
            "kind": "composite", "builtin": True, "color": "#FFB84D", "params": [],
            "steps": [
                _step("expanding", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFE9A8", "radius": 1.2, "particle_count": 30,
                       "radial_speed": 1.2, "lifetime": 0.7, "enable_tail_flicker": False}),
                _step("single_layer", 0.03, (0, 0, 0),
                      {"color1": "#FFD27A", "color2": "#FF7A00", "speed": 34, "particle_count": 70,
                       "duration": 2.4, "lifetime": 1.5, "enable_tail_flicker": False}),
                _step("directional", 0.2, (0, -1, 0),
                      {"color1": "#FFE9A8", "color2": "#FF7A00", "speed": 12,
                       "direction_h_angle": 0, "direction_v_angle": -90, "spread_angle": 180,
                       "track_count": 48, "duration": 2.0, "lifetime": 1.3, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_galaxy", "name": "星系旋涡", "category": "组合模板", "icon": "🌌",
            "description": "紫色星云打底，青色光环旋转，中心白色星体闪烁。",
            "kind": "composite", "builtin": True, "color": "#9B7BFF", "params": [],
            "steps": [
                _step("nebula", 0.0, (0, 0, 0),
                      {"color1": "#7B2FF7", "color2": "#00E5FF", "particle_count": 110,
                       "expansion_speed": 1.6, "lifetime": 2.2, "density_falloff": 0.8}),
                _step("rotatingring", 0.08, (0, 0, 0),
                      {"color1": "#00E5FF", "color2": "#FFFFFF", "ring_radius": 6.5, "tube_radius": 0.4,
                       "rotation_speed": 1.2, "particle_density": 5, "radial_velocity": 0.25,
                       "lifetime": 1.3, "duration_ticks": 70}),
                _step("single_layer", 0.25, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#B266FF", "speed": 16, "particle_count": 36,
                       "duration": 2.0, "lifetime": 1.0, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_peony_ring", "name": "牡丹伴光环", "category": "组合模板", "icon": "💮",
            "description": "红金牡丹绽放，底部环绕一圈缓缓扩散的青色光环。",
            "kind": "composite", "builtin": True, "color": "#FF6B6B", "params": [],
            "steps": [
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#FF3B30", "color2": "#FFE066", "speed": 26, "particle_count": 90,
                       "duration": 2.8, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("rotatingring", 0.15, (0, -2, 0),
                      {"color1": "#00E5FF", "color2": "#FFFFFF", "ring_radius": 8, "tube_radius": 0.35,
                       "rotation_speed": 0.9, "particle_density": 4, "radial_velocity": 0.5,
                       "lifetime": 1.2, "duration_ticks": 60}),
            ],
        },
        {
            "id": "comp_finale", "name": "终章礼花", "category": "名场面花形", "icon": "❖",
            "description": "双层大烟花 + 扩散球面集束 + 二次爆炸的压轴组合。",
            "kind": "composite", "builtin": True, "color": "#FFD93D", "params": [],
            "steps": [
                _step("double_layer", 0.0, (0, 0, 0),
                      {"inner_color1": "#FFFFFF", "inner_color2": "#FFE066",
                       "outer_color1": "#FF3B30", "outer_color2": "#FFFFFF",
                       "inner_speed": 40, "outer_speed": 62, "inner_particle_count": 50,
                       "outer_particle_count": 90, "duration": 3.2, "lifetime": 1.1,
                       "enable_tail_flicker": True}),
                _step("combo_ec", 0.35, (0, 1.5, 0),
                      {"clustered_color1": "#FFD700", "clustered_color2": "#FFFFFF",
                       "clusteredSpeed": 22, "direction_count": 14, "track_count": 6,
                       "spread": 0.35, "duration": 1.6, "particle_lifetime": 1.0,
                       "sphere_color1": "#00E5FF", "sphere_color2": "#FFFFFF",
                       "sphere_particle_count": 60, "enable_tail_flicker": True}),
                _step("secondary_type1", 0.8, (0, 2.5, 0),
                      {"color1": "#FF6BFF", "color2": "#FFFFFF", "main_speed": 22,
                       "main_particle_count": 60, "main_duration": 2.4, "main_lifetime": 1.0,
                       "main_enable_tail_flicker": True, "secondary_radius": 4.5,
                       "secondary_particle_count": 24, "secondary_radial_speed": 1.1,
                       "secondary_lifetime": 1.0}),
            ],
        },
        {
            "id": "comp_heart_star", "name": "爱心与星", "category": "组合模板", "icon": "💖",
            "description": "点阵爱心亮起，随后伴随白色闪光和金色五角星。",
            "kind": "composite", "builtin": True, "color": "#FF6B9D", "params": [],
            "steps": [
                _step("expanding", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFC0CB", "radius": 1.0, "particle_count": 24,
                       "radial_speed": 1.0, "lifetime": 0.6, "enable_tail_flicker": False}),
                _step("shape_heart", 0.05, (0, 0, 0),
                      {"color1": "#FF4D6D", "color2": "#FFE066", "size": 9.0,
                       "particle_count": 130, "lifetime": 1.8, "plane": "xy"}),
                _step("shape_star", 0.45, (0, 0.5, 0),
                      {"color1": "#FFF176", "color2": "#FFFFFF", "size": 4.5,
                       "particle_count": 60, "lifetime": 1.4, "plane": "xy"}),
            ],
        },
        {
            "id": "comp_cascade", "name": "双层瀑布", "category": "组合模板", "icon": "🌊",
            "description": "双层烟花在高空爆开后，向下连续喷射金色与青色粒子流。",
            "kind": "composite", "builtin": True, "color": "#4FC3F7", "params": [],
            "steps": [
                _step("double_layer", 0.0, (0, 0, 0),
                      {"inner_color1": "#4FC3F7", "inner_color2": "#FFFFFF",
                       "outer_color1": "#FFD700", "outer_color2": "#FF9800",
                       "inner_speed": 36, "outer_speed": 54, "inner_particle_count": 40,
                       "outer_particle_count": 70, "duration": 2.6, "lifetime": 1.0,
                       "enable_tail_flicker": True}),
                _step("spray", 0.15, (0, -1, 0),
                      {"color1": "#FFD700", "color2": "#4FC3F7", "minSpeed": 4, "maxSpeed": 9,
                       "horizontalAngle": 0, "verticalAngle": -90, "coneAngle": 65,
                       "sprayDuration": 50, "particlesPerTick": 4, "particleLifetime": 24}),
                _step("spray", 0.45, (0, 1, 0),
                      {"color1": "#FFFFFF", "color2": "#4FC3F7", "minSpeed": 3, "maxSpeed": 8,
                       "horizontalAngle": 0, "verticalAngle": -90, "coneAngle": 50,
                       "sprayDuration": 40, "particlesPerTick": 3, "particleLifetime": 20}),
            ],
        },
        # ================= 名场面花形（参考真实烟花秀编排新增） =================
        {
            "id": "comp_peacock", "name": "孔雀开屏", "category": "名场面花形", "icon": "❈",
            "description": "仿孔雀开屏/扇形礼花：青、绿、金、橙、粉五束定向射线对称展开成扇形，中心白花芯。",
            "kind": "composite", "builtin": True, "color": "#00D2D3", "params": [],
            "steps": [
                _step("directional", 0.0, (0, 0, 0),
                      {"color1": "#00E5FF", "color2": "#FFFFFF", "speed": 56,
                       "direction_h_angle": 0, "direction_v_angle": 42, "spread_angle": 18,
                       "track_count": 14, "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("directional", 0.0, (0, 0, 0),
                      {"color1": "#6BCB77", "color2": "#DFFFD6", "speed": 58,
                       "direction_h_angle": 0, "direction_v_angle": 64, "spread_angle": 14,
                       "track_count": 12, "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("directional", 0.0, (0, 0, 0),
                      {"color1": "#FF9F43", "color2": "#FFE0B2", "speed": 56,
                       "direction_h_angle": 180, "direction_v_angle": 42, "spread_angle": 18,
                       "track_count": 14, "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("directional", 0.0, (0, 0, 0),
                      {"color1": "#FF6B9D", "color2": "#FFE3EC", "speed": 58,
                       "direction_h_angle": 180, "direction_v_angle": 64, "spread_angle": 14,
                       "track_count": 12, "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("directional", 0.0, (0, 0, 0),
                      {"color1": "#FFE066", "color2": "#FFFFFF", "speed": 58,
                       "direction_h_angle": 0, "direction_v_angle": 86, "spread_angle": 12,
                       "track_count": 12, "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
                _step("single_layer", 0.05, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFE066", "speed": 30, "particle_count": 24,
                       "duration": 2.2, "lifetime": 1.0, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_diadem", "name": "千轮锦冠·带芯牡丹", "category": "名场面花形", "icon": "♛",
            "description": "仿带芯牡丹/千轮冠（Diadem）：蓝色大牡丹中心包一朵金色小花芯，0.12 秒错峰点亮。",
            "kind": "composite", "builtin": True, "color": "#5AA9FF", "params": [],
            "steps": [
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#00C2FF", "color2": "#D6F4FF", "speed": 70, "particle_count": 54,
                       "duration": 3.6, "lifetime": 1.2, "enable_tail_flicker": True}),
                _step("single_layer", 0.12, (0, 0, 0),
                      {"color1": "#FFE066", "color2": "#FFFFFF", "speed": 36, "particle_count": 28,
                       "duration": 2.4, "lifetime": 1.1, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_palm_coconut", "name": "棕榈椰果", "category": "名场面花形", "icon": "◉",
            "description": "仿棕榈礼花弹（Palm & Coconut）：六臂金棕榈展开，中心同时绽放“椰果”白金色小爆（已按自定义副本效果更新）。",
            "kind": "composite", "builtin": True, "color": "#FFAB40", "params": [],
            "steps": [
                _step("clustered", 0.0, (0, 0, 0),
                      {"color1": "#FFD166", "color2": "#FF7A00", "speed": 58, "direction_count": 6,
                       "track_count": 8, "spread": 0.12, "duration": 3.6, "lifetime": 1.4,
                       "enable_tail_flicker": True}),
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFE066", "speed": 34, "particle_count": 34,
                       "duration": 2.2, "lifetime": 1.0, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_saturn", "name": "土星光环", "category": "名场面花形", "icon": "🪐",
            "description": "仿土星造型：竖立金色圆环点阵包围中央蓝白光球，另有水平旋转光环缓慢转动。",
            "kind": "composite", "builtin": True, "color": "#FFE082", "params": [],
            "steps": [
                _step("shape_ring", 0.0, (0, 0, 0),
                      {"color1": "#FFE066", "color2": "#FFF3C4", "size": 32.0, "particle_count": 180,
                       "lifetime": 2.4, "plane": "xy"}),
                _step("rotatingring", 0.05, (0, 0, 0),
                      {"color1": "#FFF3C4", "color2": "#FFFFFF", "ring_radius": 16, "tube_radius": 1.0,
                       "rotation_speed": 0.6, "particle_density": 6, "radial_velocity": 0.3,
                       "lifetime": 2.0, "duration_ticks": 60}),
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#EAF4FF", "color2": "#8FD3FF", "speed": 40, "particle_count": 36,
                       "duration": 2.8, "lifetime": 1.1, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_milky_waterfall", "name": "星河瀑布", "category": "名场面花形", "icon": "≈",
            "description": "爆点上方紫蓝星云展开，0.05 秒后中心绽放白蓝色花芯（已按自定义副本效果更新）。",
            "kind": "composite", "builtin": True, "color": "#4FC3F7", "params": [],
            "steps": [
                _step("nebula", 0.0, (0, 0, 0),
                      {"color1": "#3A7BD5", "color2": "#B388FF", "particle_count": 140,
                       "expansion_speed": 14.0, "lifetime": 2.2, "density_falloff": 0.9}),
                _step("single_layer", 0.05, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#9BD7FF", "speed": 40.0, "particle_count": 32,
                       "duration": 2.4, "lifetime": 1.0, "enable_tail_flicker": True}),
            ],
        },
        {
            "id": "comp_heart_halo", "name": "爱心光环", "category": "名场面花形", "icon": "💗",
            "description": "仿大型红心烟花：20 格大爱心点阵亮起，外圈金色竖立光环随后包围，适合作为“爱心篇”主角。",
            "kind": "composite", "builtin": True, "color": "#FF5C8A", "params": [],
            "steps": [
                _step("expanding", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFB3C6", "radius": 2.0, "particle_count": 40,
                       "radial_speed": 1.5, "lifetime": 1.2, "enable_tail_flicker": False}),
                _step("shape_heart", 0.05, (0, 0, 0),
                      {"color1": "#FF3B6B", "color2": "#FFE066", "size": 20.0, "particle_count": 240,
                       "lifetime": 2.4, "plane": "xy"}),
                _step("shape_ring", 0.15, (0, 0, 0),
                      {"color1": "#FFE066", "color2": "#FFFFFF", "size": 30.0, "particle_count": 180,
                       "lifetime": 2.4, "plane": "xy"}),
            ],
        },
        {
            "id": "comp_sea_moon", "name": "海上明月", "category": "名场面花形", "icon": "🌕",
            "description": "仿明月/星球造型：18 格金白球壳点阵如满月悬空，外围 22 格水平光环缓缓旋转，中心柔光扩散。",
            "kind": "composite", "builtin": True, "color": "#FFE082", "params": [],
            "steps": [
                _step("expanding", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFE9A8", "radius": 2.5, "particle_count": 50,
                       "radial_speed": 1.2, "lifetime": 2.0, "enable_tail_flicker": False}),
                _step("shape_sphere", 0.0, (0, 0, 0),
                      {"color1": "#FFF7D6", "color2": "#FFD166", "size": 18.0, "particle_count": 260,
                       "lifetime": 2.6, "plane": "xy"}),
                _step("rotatingring", 0.05, (0, 0, 0),
                      {"color1": "#FFF3C4", "color2": "#FFFFFF", "ring_radius": 22, "tube_radius": 1.0,
                       "rotation_speed": 0.5, "particle_density": 6, "radial_velocity": 0.2,
                       "lifetime": 2.2, "duration_ticks": 60}),
            ],
        },
        {
            "id": "comp_brocade_curtain", "name": "锦冠垂幕", "category": "名场面花形", "icon": "✶",
            "description": "仿锦冠/锦冠瀑布（Brocade Kamuro）：高空金色大球绽放，白金星雨与金色柳丝同时向下垂落成幕，是大型海上焰火终章的常见压轴效果。",
            "kind": "composite", "builtin": True, "color": "#FFC069", "params": [],
            "steps": [
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFE066", "speed": 34, "particle_count": 24,
                       "duration": 2.0, "lifetime": 0.9, "enable_tail_flicker": False}),
                _step("single_layer", 0.0, (0, 0, 0),
                      {"color1": "#FFF0B3", "color2": "#FF8C00", "speed": 56, "particle_count": 48,
                       "duration": 4.4, "lifetime": 2.4, "enable_tail_flicker": True}),
                _step("directional", 0.1, (0, 0, 0),
                      {"color1": "#FFFFFF", "color2": "#FFD166", "speed": 12,
                       "direction_h_angle": 0, "direction_v_angle": -90, "spread_angle": 55,
                       "track_count": 40, "duration": 4.0, "lifetime": 2.2, "enable_tail_flicker": True}),
            ],
        },
    ]


BUILTIN_COMPOSITES: List[Dict[str, Any]] = build_builtin_composites()

# 点阵形状及其组合模板保留给旧项目解析/导出兼容，但在 Studio 模板库与新建下拉中隐藏（用户要求删除）
HIDDEN_TEMPLATE_IDS = {
    "shape_heart", "shape_star", "shape_ring", "shape_sphere",
    "comp_willow", "comp_galaxy", "comp_peony_ring", "comp_cascade",
    "comp_heart_star", "comp_saturn", "comp_heart_halo", "comp_sea_moon",
    # 名场面花形仅保留：巨型牡丹 / 巨型双层牡丹 / 金色棕榈 / 终章礼花 / 星河瀑布 / 棕榈椰果
    "giant_chrysanthemum", "giant_dahlia", "giant_willow", "silver_strobe", "sea_waterfall",
    "comp_peacock", "comp_diadem", "comp_brocade_curtain",
}
for _tpl in BUILTIN_TEMPLATES + BUILTIN_COMPOSITES:
    if _tpl.get("id") in HIDDEN_TEMPLATE_IDS:
        _tpl["hidden"] = True


# --------------------------------------------------------------------------- param helpers

def template_fields(template: Dict[str, Any]) -> List[Dict[str, Any]]:
    if template.get("kind") in ("atomic", "sweep"):
        return template.get("params", [])
    # composite: collect exposed color fields when any step uses event colors
    steps = template.get("steps", [])
    if any(s.get("use_event_colors") for s in steps):
        return [
            {"key": "color1", "label": "事件主色 1（传递给步骤）", "type": "color", "default": "#FF3B30", "group": ""},
            {"key": "color2", "label": "事件主色 2（传递给步骤）", "type": "color", "default": "#FFFFFF", "group": ""},
        ]
    return []


def default_params(template: Dict[str, Any]) -> Dict[str, Any]:
    out = {}
    for fld in template_fields(template):
        out[fld["key"]] = fld.get("default")
    return out


def normalize_params(template: Dict[str, Any], params: Dict[str, Any] | None) -> Dict[str, Any]:
    params = params or {}
    out = {}
    for fld in template_fields(template):
        key = fld["key"]
        val = params.get(key, fld.get("default"))
        t = fld["type"]
        if t == "number":
            try:
                v = float(val)
            except (TypeError, ValueError):
                v = float(fld.get("default", 0.0))
            if fld.get("min") is not None:
                v = max(float(fld["min"]), v)
            if fld.get("max") is not None:
                v = min(float(fld["max"]), v)
            out[key] = v
        elif t == "int":
            try:
                v = int(round(float(val)))
            except (TypeError, ValueError):
                v = int(fld.get("default", 0))
            if fld.get("min") is not None:
                v = max(int(fld["min"]), v)
            if fld.get("max") is not None:
                v = min(int(fld["max"]), v)
            out[key] = v
        elif t == "bool":
            out[key] = bool(val)
        elif t == "color":
            out[key] = norm_color(val, fld.get("default", "#FFFFFF"))
        elif t == "select":
            opts = [o["value"] for o in fld.get("options", [])]
            out[key] = val if val in opts else fld.get("default")
        else:
            out[key] = str(val) if val is not None else ""
    return out


def expand_sweep(template: Dict[str, Any], params: Dict[str, Any] | None,
                 pos: Tuple[float, float, float], tick: int,
                 beam_tpl: Dict[str, Any] | None = None) -> List[Dict[str, Any]]:
    """Expand a kind='sweep' template into timed atomic 'beam' actions.

    Two styles are supported:
    * parallel ("ray_sweep" / 平行射线): one round of parallel rays laid out along X or Z axis,
      fired one after another left->right or right->left;
    * fan ("ray_fan" / 射线扫射): multiple rays emitted from the SAME origin point at successive
      ticks, fanning upward in the X-Y or Z-Y plane left->right or right->left.
    """
    p = normalize_params(template, params)
    c1, c2 = p["color1"], p["color2"]
    axis = str(p.get("sweep_axis", "x") or "x").lower()
    if axis not in ("x", "z"):
        axis = "x"
    mode = str(p.get("sweep_mode", "ltr") or "ltr").lower()
    left_to_right = mode != "rtl"
    length = max(5.0, float(p["ray_length"]))
    spread = max(0.0, float(p["ray_spread"]))
    particles = max(10, int(p["ray_particles"]))
    life = max(0.3, float(p["ray_lifetime"]))
    interval_ticks = max(1, int(round(float(p["ray_interval"]) * 20.0)))

    # Beam particles: mass 2.0, drag 2.5 (terminal factor 0.8), so by age=life the
    # farthest particle has travelled 0.8 * (1 - exp(-1.25*life)) * speed blocks.
    reach_factor = 0.8 * (1.0 - math.exp(-1.25 * life))
    max_speed = max(1.0, min(1000.0, length / max(0.05, reach_factor)))
    min_speed = max(0.5, min(max_speed * 0.5, max_speed * 0.04))

    def _beam_params(h_deg: float, v_deg: float) -> Dict[str, Any]:
        bp = {
            "color1": c1, "color2": c2,
            "minSpeed": round(min_speed, 3), "maxSpeed": round(max_speed, 3),
            "horizontalAngle": round(h_deg, 4), "verticalAngle": round(v_deg, 4),
            "spreadAngle": spread, "beamCount": 1, "particlesPerBeam": particles,
            "lifetime": life,
        }
        if beam_tpl is not None:
            bp = normalize_params(beam_tpl, bp)
        return bp

    out: List[Dict[str, Any]] = []
    is_fan = template.get("sweep_type") == "fan" or template.get("id") == "ray_fan"
    if is_fan:
        rays = max(1, int(p.get("rays", 9)))
        fan_angle = max(5.0, min(170.0, float(p.get("fan_angle", 90))))
        base_tick = max(0, int(tick))
        for i in range(rays):
            frac = 0.5 if rays == 1 else i / (rays - 1.0)
            if not left_to_right:
                frac = 1.0 - frac
            theta_deg = -fan_angle / 2.0 + frac * fan_angle
            theta = math.radians(theta_deg)
            if axis == "x":
                dx, dy, dz = math.sin(theta), math.cos(theta), 0.0
                h_deg = 0.0 if dx >= 0 else 180.0
            else:
                dx, dy, dz = 0.0, math.cos(theta), math.sin(theta)
                h_deg = 90.0 if dz >= 0 else -90.0
            v_deg = 90.0 - abs(theta_deg)
            ray_tick = base_tick + i * interval_ticks
            out.append({
                "type": "burst", "tick": max(0, int(ray_tick)), "template": "beam",
                "params": _beam_params(h_deg, v_deg),
                "pos": [round(float(pos[0]), 4), round(float(pos[1]), 4), round(float(pos[2]), 4)],
                "preview": {"type": "beam"},
            })
        return out

    # parallel rays ("ray_sweep"): single round only
    rays = max(1, int(p.get("rays_per_round", 9)))
    width = max(1.0, float(p.get("sweep_width", 96)))
    v_angle = float(p.get("ray_v_angle", 68))
    if axis == "x":
        h_angle = 0.0 if left_to_right else 180.0
    else:
        h_angle = 90.0 if left_to_right else -90.0
    base_tick = max(0, int(tick))
    for i in range(rays):
        frac = 0.5 if rays == 1 else i / (rays - 1.0)
        if not left_to_right:
            frac = 1.0 - frac
        off = -width / 2.0 + frac * width
        ray_tick = base_tick + i * interval_ticks
        px, py, pz = float(pos[0]), float(pos[1]), float(pos[2])
        if axis == "z":
            pz += off
        else:
            px += off
        out.append({
            "type": "burst", "tick": max(0, int(ray_tick)), "template": "beam",
            "params": _beam_params(h_angle, v_angle),
            "pos": [round(px, 4), round(py, 4), round(pz, 4)],
            "preview": {"type": "beam"},
        })
    return out


def build_atomic_command(template_id: str, params: Dict[str, Any], pos: Tuple[float, float, float]) -> List[str]:
    if template_id not in ATOMIC_BUILDERS:
        raise KeyError(f"unknown atomic template: {template_id}")
    return ATOMIC_BUILDERS[template_id](params, pos)
