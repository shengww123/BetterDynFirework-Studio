# -*- coding: utf-8 -*-
import io
import json
import re
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from studio import generator as GEN  # noqa: E402
from studio import templates as T  # noqa: E402


def mk_event(eid="e1", template="single_layer", t=0.0, start=(0, 64, 0), end=(0, 110, 0), **kw):
    ev = GEN.default_event(template)
    ev.update({"id": eid, "time": t, "start": list(start), "end": list(end), "template": template})
    for k, v in kw.items():
        ev[k] = v
    return ev


class TemplateTests(unittest.TestCase):
    def test_all_atomic_templates_build_valid_command(self):
        for tpl in T.BUILTIN_TEMPLATES:
            if tpl.get("kind") != "atomic":
                continue  # sweep templates expand into timed beam actions (tested in RaySweepTests)
            with self.subTest(template=tpl["id"]):
                params = T.normalize_params(tpl, {})
                cmds = T.build_atomic_command(tpl["id"], params, (10.0, 80.0, -5.5))
                self.assertTrue(cmds, "no commands generated")
                for c in cmds:
                    self.assertFalse(c.startswith("/"), "mcfunction commands must not start with /")
                    self.assertTrue(c.startswith("df ") or c.startswith("dfpbatch "), c[:40])
                if tpl["preview"]["type"].startswith("shape"):
                    self.assertEqual(len(cmds), 1)
                    payload = json.loads(cmds[0][len("dfpbatch "):])
                    self.assertTrue(8 <= len(payload) <= 600)
                    for p in payload:
                        self.assertEqual(len(p), 14)
                        self.assertEqual(p[9:12], [0, 0, 0])
                else:
                    self.assertEqual(len(cmds), 1)

    def test_command_argument_orders(self):
        tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == "double_layer")
        cmds = T.build_atomic_command("double_layer", T.normalize_params(tpl, {
            "inner_color1": "#FF0000", "inner_color2": "#FFFFFF",
            "outer_color1": "#00FF00", "outer_color2": "#FFFFFF"}), (1, 2, 3))
        self.assertTrue(cmds[0].startswith("df doublelayer 1 2 3 255 0 0 255 255 255 0 255 0 255 255 255"))
        tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == "doublehelix")
        cmds = T.build_atomic_command("doublehelix", T.normalize_params(tpl, {}), (1, 2, 3))
        # center_x center_z base_y -> 1 3 2
        self.assertTrue(cmds[0].startswith("df doublehelix 1 3 2 "))
        tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == "secondary_type2")
        cmds = T.build_atomic_command("secondary_type2", T.normalize_params(tpl, {}), (1, 2, 3))
        self.assertIn(" singlelayer ", cmds[0])
        self.assertEqual(cmds[0].count("singlelayer"), 2)
        tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == "shape_ring")
        cmds = T.build_atomic_command("shape_ring", T.normalize_params(tpl, {"particle_count": 24, "plane": "xy"}), (0, 0, 0))
        arr = json.loads(cmds[0][len("dfpbatch "):])
        self.assertEqual(len(arr), 24)

    def test_param_clamping_and_colors(self):
        tpl = next(t for t in T.BUILTIN_TEMPLATES if t["id"] == "single_layer")
        p = T.normalize_params(tpl, {"particle_count": 99999, "speed": -5, "color1": "zzz", "lifetime": 100})
        self.assertEqual(p["particle_count"], 600)
        self.assertEqual(p["speed"], 1)
        self.assertEqual(p["color1"], "#FF3B30")  # falls back to default
        self.assertEqual(p["lifetime"], 5)


class ShowStyleTemplateTests(unittest.TestCase):
    NEW_ATOMIC = ["giant_peony", "giant_chrysanthemum", "giant_dahlia", "giant_willow",
                  "giant_double_peony", "golden_palm", "silver_strobe", "sea_waterfall"]
    NEW_COMPOSITE = ["comp_peacock", "comp_diadem", "comp_palm_coconut", "comp_saturn",
                     "comp_milky_waterfall", "comp_heart_halo", "comp_sea_moon", "comp_brocade_curtain"]

    def test_new_templates_registered_and_build_commands(self):
        atomic = {t["id"]: t for t in T.BUILTIN_TEMPLATES}
        for tid in self.NEW_ATOMIC:
            with self.subTest(atomic=tid):
                tpl = atomic[tid]
                self.assertEqual(tpl["category"], "名场面花形")
                params = T.normalize_params(tpl, {})
                cmds = T.build_atomic_command(tid, params, (0.0, 150.0, 0.0))
                self.assertTrue(cmds)
                for c in cmds:
                    self.assertFalse(c.startswith("/"))
                    self.assertTrue(c.startswith(("df ", "dfpbatch ")))
                self.assertIn(tpl["preview"]["type"],
                              ("sphere", "double_sphere", "clustered", "directional", "ring", "helix", "beam", "spray"))
        comps = {t["id"]: t for t in T.BUILTIN_COMPOSITES}
        for cid in self.NEW_COMPOSITE:
            with self.subTest(composite=cid):
                tpl = comps[cid]
                self.assertEqual(tpl["category"], "名场面花形")
                self.assertEqual(tpl["kind"], "composite")
                self.assertTrue(tpl["steps"])
                for st in tpl["steps"]:
                    self.assertIn(st["template"], T.ATOMIC_BUILDERS)
                    self.assertGreaterEqual(st["delay"], 0.0)

    def test_new_templates_resolve_and_export_cleanly(self):
        proj = GEN.default_project()
        proj["name"] = "show_style_check"
        proj["seed"] = 99
        evs = []
        for i, tid in enumerate(self.NEW_ATOMIC + self.NEW_COMPOSITE):
            ev = mk_event(f"n{i}", template=tid, t=0.5 * i, start=(0, 64, 0), end=(0, 140, 0))
            evs.append(ev)
        proj["events"] = evs
        res = GEN.resolve_project(proj)
        self.assertEqual(len(res["events"]), 16)
        for ev in res["events"]:
            self.assertEqual(ev["warnings"], [], ev["template"])
        data, _, stats = GEN.export_datapack(proj, res)
        z = zipfile.ZipFile(io.BytesIO(data))
        self.assertIsNone(z.testzip())
        text = "\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".mcfunction"))
        for needle in ("df singlelayer", "df doublelayer", "df clustered", "df directional",
                       "df nebula", "df rotatingring", "dfpbatch"):
            self.assertIn(needle, text)
        self.assertGreater(stats["commands"], 30)


class RaySweepTests(unittest.TestCase):
    def _tpl(self, tid="ray_sweep"):
        return next(t for t in T.BUILTIN_TEMPLATES if t["id"] == tid)

    def _project(self, tid="ray_sweep", axis="x", mode="ltr", rays=5, **over):
        proj = GEN.default_project()
        ev = mk_event("r1", template=tid, t=0.0, start=(0, 64, 0), end=(10, 100, -5))
        ev["flight_mode"] = "none"
        bp = T.default_params(self._tpl(tid))
        if tid == "ray_fan":
            bp.update({"sweep_axis": axis, "sweep_mode": mode, "rays": rays,
                       "ray_interval": 0.10, "fan_angle": 90.0, "ray_length": 36.0,
                       "ray_spread": 1.0, "ray_particles": 72, "ray_lifetime": 1.2})
        else:
            bp.update({"sweep_axis": axis, "sweep_mode": mode, "rays_per_round": rays,
                       "ray_interval": 0.10, "sweep_width": 40.0,
                       "ray_length": 48.0, "ray_v_angle": 68.0,
                       "ray_spread": 1.0, "ray_particles": 72, "ray_lifetime": 1.2})
        bp.update(over)
        ev["burst_params"] = bp
        proj["events"] = [ev]
        return proj

    def test_parallel_ray_sweep_single_round_axis_and_direction(self):
        import math as _m
        tpl = self._tpl("ray_sweep")
        self.assertEqual(tpl["name"], "平行射线")
        self.assertEqual(tpl["kind"], "sweep")
        self.assertEqual(tpl["category"], "射线扫射")
        keys = {f["key"] for f in T.template_fields(tpl)}
        for k in ("sweep_axis", "sweep_mode", "rays_per_round", "ray_interval",
                  "sweep_width", "ray_length", "ray_v_angle", "ray_spread",
                  "ray_particles", "ray_lifetime", "color1", "color2"):
            self.assertIn(k, keys)
        self.assertNotIn("rounds", keys)
        self.assertNotIn("round_pause", keys)
        # old rounds=3 param is ignored: exactly one round of 5 rays
        proj = self._project("ray_sweep", axis="x", mode="ltr", rays=5, rounds=3)
        res = GEN.resolve_project(proj)
        bursts = [a for a in res["actions"] if a["type"] == "burst"]
        self.assertEqual(len(bursts), 5)
        self.assertTrue(all(a["template"] == "beam" for a in bursts))
        self.assertEqual([a["tick"] for a in bursts], [0, 2, 4, 6, 8])
        xs = [a["pos"][0] for a in bursts]
        self.assertEqual(xs, [-10.0, 0.0, 10.0, 20.0, 30.0])
        self.assertTrue(all(a["pos"][1] == 100.0 and a["pos"][2] == -5.0 for a in bursts))
        bp = bursts[0]["params"]
        self.assertEqual(bp["beamCount"], 1)
        self.assertEqual(bp["particlesPerBeam"], 72)
        self.assertEqual(bp["horizontalAngle"], 0.0)
        self.assertEqual(bp["verticalAngle"], 68.0)
        self.assertLess(bp["minSpeed"], bp["maxSpeed"])
        reach = 0.8 * (1 - _m.exp(-1.25 * 1.2)) * bp["maxSpeed"]
        self.assertAlmostEqual(reach, 48.0, delta=0.2)

        # right -> left reverses order
        b_rtl = [a for a in GEN.resolve_project(self._project("ray_sweep", axis="x", mode="rtl", rays=5))["actions"] if a["type"] == "burst"]
        self.assertEqual([a["pos"][0] for a in b_rtl], [30.0, 20.0, 10.0, 0.0, -10.0])
        self.assertEqual([a["tick"] for a in b_rtl], [0, 2, 4, 6, 8])
        # RTL rays must also shoot right-to-left (horizontalAngle flips to 180)
        self.assertTrue(all(a["params"]["horizontalAngle"] == 180.0 for a in b_rtl))

        # Z axis: positions move along Z, beams point +Z (horizontalAngle 90)
        b_z = [a for a in GEN.resolve_project(self._project("ray_sweep", axis="z", mode="ltr", rays=5))["actions"] if a["type"] == "burst"]
        self.assertEqual([a["pos"][2] for a in b_z], [-25.0, -15.0, -5.0, 5.0, 15.0])
        self.assertTrue(all(a["pos"][0] == 10.0 for a in b_z))
        self.assertTrue(all(a["params"]["horizontalAngle"] == 90.0 for a in b_z))
        b_zr = [a for a in GEN.resolve_project(self._project("ray_sweep", axis="z", mode="rtl", rays=3))["actions"] if a["type"] == "burst"]
        self.assertEqual([a["pos"][2] for a in b_zr], [15.0, -5.0, -25.0])
        self.assertTrue(all(a["params"]["horizontalAngle"] == -90.0 for a in b_zr))

        # long ray / short lifetime speed remains above old 100 cap
        res_far = GEN.resolve_project(self._project("ray_sweep", rays=1, ray_length=100.0, ray_lifetime=0.3))
        b_far = [a for a in res_far["actions"] if a["type"] == "burst"][0]
        exp_speed = 100.0 / (0.8 * (1 - _m.exp(-1.25 * 0.3)))
        self.assertGreater(b_far["params"]["maxSpeed"], 100.0)
        self.assertAlmostEqual(b_far["params"]["maxSpeed"], exp_speed, delta=0.5)

        # export produces df beam commands for one round
        proj = self._project("ray_sweep", axis="x", mode="ltr", rays=4)
        res = GEN.resolve_project(proj)
        data, _, stats = GEN.export_datapack(proj, res)
        z = zipfile.ZipFile(io.BytesIO(data))
        self.assertIsNone(z.testzip())
        text = "\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".mcfunction"))
        self.assertEqual(text.count("df beam "), 4)

    def test_fan_ray_sweep_same_origin_sequential_fan_and_composite_step(self):
        import math as _m
        tpl = self._tpl("ray_fan")
        self.assertEqual(tpl["name"], "射线扫射")
        self.assertEqual(tpl["kind"], "sweep")
        self.assertEqual(tpl["category"], "射线扫射")
        keys = {f["key"] for f in T.template_fields(tpl)}
        for k in ("sweep_axis", "sweep_mode", "rays", "ray_interval", "fan_angle",
                  "ray_length", "ray_spread", "ray_particles", "ray_lifetime", "color1", "color2"):
            self.assertIn(k, keys)

        # X axis fan: same origin, ticks sequential, rays fan out in X-Y from -X to +X
        res = GEN.resolve_project(self._project("ray_fan", axis="x", mode="ltr", rays=5))
        bursts = [a for a in res["actions"] if a["type"] == "burst"]
        self.assertEqual(len(bursts), 5)
        self.assertTrue(all(a["template"] == "beam" for a in bursts))
        self.assertTrue(all(a["pos"] == [10.0, 100.0, -5.0] for a in bursts))
        self.assertEqual([a["tick"] for a in bursts], [0, 2, 4, 6, 8])
        dirs = []
        for a in bursts:
            h = _m.radians(a["params"]["horizontalAngle"]); v = _m.radians(a["params"]["verticalAngle"])
            dirs.append((_m.cos(v) * _m.cos(h), _m.sin(v), _m.cos(v) * _m.sin(h)))
        xs = [d[0] for d in dirs]
        ys = [d[1] for d in dirs]
        zs = [d[2] for d in dirs]
        self.assertEqual(xs, sorted(xs))
        self.assertLess(xs[0], -0.6); self.assertGreater(xs[-1], 0.6)
        self.assertTrue(all(y > 0 for y in ys))
        self.assertTrue(all(abs(z) < 1e-6 for z in zs))
        self.assertEqual([round(a["params"]["verticalAngle"], 2) for a in bursts], [45.0, 67.5, 90.0, 67.5, 45.0])
        self.assertEqual([a["params"]["horizontalAngle"] for a in bursts], [180.0, 180.0, 0.0, 0.0, 0.0])

        # RTL reverses angular order
        res_r = GEN.resolve_project(self._project("ray_fan", axis="x", mode="rtl", rays=5))
        br = [a for a in res_r["actions"] if a["type"] == "burst"]
        self.assertEqual([a["params"]["horizontalAngle"] for a in br], [0.0, 0.0, 0.0, 180.0, 180.0])
        self.assertEqual([a["tick"] for a in br], [0, 2, 4, 6, 8])

        # Z axis fan: directions fan in Z-Y plane; same origin; ltr z increases
        res_z = GEN.resolve_project(self._project("ray_fan", axis="z", mode="ltr", rays=5))
        bz = [a for a in res_z["actions"] if a["type"] == "burst"]
        zs2 = []
        for a in bz:
            h = _m.radians(a["params"]["horizontalAngle"]); v = _m.radians(a["params"]["verticalAngle"])
            zs2.append((_m.cos(v) * _m.cos(h), _m.cos(v) * _m.sin(h)))
        self.assertTrue(all(a["pos"] == [10.0, 100.0, -5.0] for a in bz))
        self.assertAlmostEqual(zs2[0][0], 0.0, places=6)
        # horizontalAngle is +/-90 -> cos(h)~0, sin(h)=+/-1
        sin_h = [round(_m.sin(_m.radians(a["params"]["horizontalAngle"])), 3) for a in bz]
        self.assertEqual(sin_h, [-1.0, -1.0, 1.0, 1.0, 1.0])
        self.assertEqual([round(a["params"]["verticalAngle"], 2) for a in bz], [45.0, 67.5, 90.0, 67.5, 45.0])

        # export fan commands
        proj = self._project("ray_fan", axis="x", mode="ltr", rays=4)
        res2 = GEN.resolve_project(proj)
        data, _, _ = GEN.export_datapack(proj, res2)
        z = zipfile.ZipFile(io.BytesIO(data))
        text = "\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".mcfunction"))
        self.assertEqual(text.count("df beam "), 4)

        # both sweep templates accepted as custom composite steps
        from studio.server import _sanitize_custom_template
        custom = _sanitize_custom_template({
            "id": "custom_sweep_test", "name": "扫射组合", "icon": "T",
            "steps": [
                {"template": "ray_sweep", "delay": 0.0, "offset": [0, 0, 0], "use_event_colors": False,
                 "params": T.normalize_params(self._tpl("ray_sweep"), {"sweep_axis": "x", "sweep_mode": "ltr", "rays_per_round": 3})},
                {"template": "ray_fan", "delay": 0.5, "offset": [0, 1, 0], "use_event_colors": False,
                 "params": T.normalize_params(self._tpl("ray_fan"), {"sweep_axis": "z", "sweep_mode": "rtl", "rays": 4})},
            ],
        })
        proj = GEN.default_project()
        ev = mk_event("c1", template="custom_sweep_test", t=0.0, start=(0, 64, 0), end=(0, 100, 0))
        ev["flight_mode"] = "none"
        ev["burst_params"] = {}
        proj["events"] = [ev]
        proj["custom_templates"] = [custom]
        r = GEN.resolve_project(proj)
        bs = [a for a in r["actions"] if a["type"] == "burst"]
        self.assertEqual(len([a for a in bs if a["template"] == "beam"]), 7)


class ResolveTests(unittest.TestCase):
    def test_resolve_deterministic_and_bounded(self):
        proj = GEN.default_project()
        proj["seed"] = 123
        ev = mk_event("a")
        ev["start"] = [100, 64, 100]
        ev["end"] = [100, 120, 100]
        ev["time"] = 2.0
        ev["flight"]["duration"] = 2.0
        ev["random"] = {**GEN.DEFAULT_RANDOM, "time_jitter": 0.5, "flight_jitter": 0.2,
                        "burst_jitter": 0.1, "start_jitter": [1, 2, 3],
                        "end_mode": "region", "end_region": [5, 6, 7], "unique_endpoint": True,
                        "height_jitter": 2}
        ev["random"]["end_offset"] = [0, 0, 0]
        proj["events"] = [ev]
        r1 = GEN.resolve_project(proj)
        r2 = GEN.resolve_project(proj)
        self.assertEqual(r1["events"][0]["end"], r2["events"][0]["end"])
        self.assertEqual(r1["events"][0]["launch_tick"], r2["events"][0]["launch_tick"])
        out = r1["events"][0]
        for i in range(3):
            self.assertLessEqual(abs(out["end"][i] - [100, 120, 100][i]), [5, 8, 7][i] + 1e-6)
            self.assertLessEqual(abs(out["start"][i] - [100, 64, 100][i]), [1, 2, 3][i] + 1e-6)
        self.assertLessEqual(abs(out["launch_tick"] - 40), 10)
        self.assertLessEqual(abs(out["flight_duration"] - 2.0), 0.2 + 1e-9)
        self.assertEqual(out["flight_mode"], "launch")
        self.assertEqual(len([a for a in out["actions"] if a["type"] == "burst"]), 1)
        self.assertEqual(len([a for a in out["actions"] if a["type"] == "launch"]), 1)

    def test_unique_endpoints(self):
        proj = GEN.default_project()
        proj["seed"] = 7
        evs = []
        for i in range(8):
            ev = mk_event(f"e{i}", time=float(i))
            ev["end"] = [0, 100, 0]
            ev["start"] = [0, 60, 0]
            ev["random"] = {**GEN.DEFAULT_RANDOM, "end_mode": "region", "end_region": [10, 2, 10],
                            "end_offset": [0, 0, 0], "unique_endpoint": True}
            evs.append(ev)
        proj["events"] = evs
        res = GEN.resolve_project(proj)
        pts = [tuple(e["end"]) for e in res["events"]]
        self.assertEqual(len(pts), len(set(pts)))
        # without unique, same seed produces collisions only by chance; just ensure unique flag changed sampling

    def test_composite_and_custom_template(self):
        proj = GEN.default_project()
        ev = mk_event("c1", template="comp_finale", time=1.0)
        proj["events"] = [ev]
        res = GEN.resolve_project(proj)
        bursts = [a for a in res["events"][0]["actions"] if a["type"] == "burst"]
        self.assertGreaterEqual(len(bursts), 3)
        ticks = sorted(a["tick"] for a in bursts)
        self.assertEqual(ticks[0], res["events"][0]["burst_tick"])
        # steps with delay created later ticks
        self.assertTrue(any(t > ticks[0] for t in ticks))
        # custom composite using event colors
        custom = {
            "id": "custom_test1", "name": "测试组合", "icon": "T", "description": "",
            "kind": "composite", "steps": [
                {"template": "single_layer", "delay": 0.0, "offset": [1, 2, 3],
                 "use_event_colors": True, "params": {"speed": 30}},
                {"template": "shape_heart", "delay": 0.5, "offset": [0, 0, 0],
                 "use_event_colors": False, "params": {"size": 5}},
            ],
        }
        proj["custom_templates"] = [custom]
        ev2 = mk_event("c2", template="custom_test1", time=0.0)
        ev2["burst_params"] = {"color1": "#112233", "color2": "#445566"}
        proj["events"] = [ev2]
        res = GEN.resolve_project(proj)
        bursts = [a for a in res["events"][0]["actions"] if a["type"] == "burst"]
        self.assertEqual(len(bursts), 2)
        first = bursts[0]
        self.assertEqual(first["template"], "single_layer")
        self.assertEqual(first["params"]["color1"], "#112233")
        self.assertEqual(first["params"]["color2"], "#445566")
        self.assertEqual(first["params"]["speed"], 30.0)
        self.assertEqual(first["pos"], [1.0, 112.0, 3.0])  # base end (0,110,0) + offset (1,2,3)
        self.assertEqual(bursts[1]["template"], "shape_heart")
        self.assertEqual(bursts[1]["tick"] - bursts[0]["tick"], 10)

    def test_warnings_for_unreachable_trajectory(self):
        proj = GEN.default_project()
        ev = mk_event("down")
        ev["start"] = [0, 100, 0]
        ev["end"] = [0, 80, 0]
        proj["events"] = [ev]
        res = GEN.resolve_project(proj)
        self.assertTrue(any("轨迹不可达" in w for w in res["events"][0]["warnings"]))
        ev2 = mk_event("far")
        ev2["start"] = [0, 64, 0]
        ev2["end"] = [150, 64, 0]
        ev2["flight"]["duration"] = 0.5
        proj["events"] = [ev2]
        res = GEN.resolve_project(proj)
        self.assertTrue(res["events"][0]["warnings"])

    def test_disabled_events_skipped(self):
        proj = GEN.default_project()
        ev = mk_event("off")
        ev["enabled"] = False
        proj["events"] = [ev]
        res = GEN.resolve_project(proj)
        self.assertEqual(res["events"], [])

    def test_flight_modes_generate_commands(self):
        for mode, needle in (("none", None), ("launch", "df launch "), ("spiral", "df spiral "),
                             ("launchspark", "df launchspark ")):
            with self.subTest(mode=mode):
                proj = GEN.default_project()
                ev = mk_event("m", template="single_layer", time=0.5)
                ev["flight_mode"] = mode
                proj["events"] = [ev]
                res = GEN.resolve_project(proj)
                by_tick = GEN.build_commands_by_tick(proj, res)
                flat = [c for cmds in by_tick.values() for c in cmds]
                if needle is None:
                    self.assertFalse(any(c.startswith("df launch") or c.startswith("df spiral") for c in flat))
                    self.assertTrue(any(c.startswith("df singlelayer") for c in flat))
                else:
                    self.assertTrue(any(c.startswith(needle) for c in flat), flat)
                    self.assertTrue(any(c.startswith("df singlelayer") for c in flat))


class ExportTests(unittest.TestCase):
    def _make_project(self, mc="26.4"):
        proj = GEN.default_project()
        proj["name"] = "unit show"
        proj["namespace"] = "firework"
        proj["mc_version"] = mc
        proj["seed"] = 5
        e1 = mk_event("e1", template="single_layer", t=0.0)
        e2 = mk_event("e2", template="comp_galaxy", t=1.2, start=(20, 70, 0), end=(20, 130, 0))
        e3 = mk_event("e3", template="shape_heart", t=1.2, start=(20, 70, 0), end=(20, 130, 0), flight_mode="none")
        proj["events"] = [e1, e2, e3]
        return proj

    def test_export_zip_structure_and_schedule_chain(self):
        for mc, pack in (("26.4", [129, 0]), ("1.21.11", [94, 1])):
            with self.subTest(mc=mc):
                proj = self._make_project(mc)
                data, filename, stats = GEN.export_datapack(proj)
                self.assertTrue(filename.endswith(".zip"))
                z = zipfile.ZipFile(io.BytesIO(data))
                self.assertIsNone(z.testzip())
                names = z.namelist()
                self.assertIn("pack.mcmeta", names)
                self.assertIn("README.txt", names)
                meta = json.loads(z.read("pack.mcmeta"))
                self.assertEqual(meta["pack"]["min_format"], pack)
                self.assertEqual(meta["pack"]["max_format"], pack)
                funcs = {int(re.search(r"/(\d+)\.mcfunction$", n).group(1)): z.read(n).decode("utf-8")
                         for n in names if n.endswith(".mcfunction")}
                self.assertIn(0, funcs)
                # all commands have no leading slash
                for text in funcs.values():
                    for line in text.splitlines():
                        self.assertFalse(line.startswith("/"), line)
                # schedule chain simulation
                sched_re = re.compile(r"^schedule function ([a-z0-9_.-]+):(\d+) (\d+)t$")
                cur, elapsed = 0, 0
                visited = set()
                while True:
                    self.assertIn(cur, funcs, f"missing function {cur}")
                    visited.add(cur)
                    nxt = None
                    for line in funcs[cur].splitlines():
                        m = sched_re.match(line)
                        if m:
                            self.assertEqual(m.group(1), "firework")
                            delay = int(m.group(3))
                            self.assertGreater(delay, 0)
                            nxt = (int(m.group(2)), elapsed + delay)
                            break
                    if nxt is None:
                        break
                    cur, elapsed = nxt
                self.assertTrue(any("df singlelayer" in t for t in funcs.values()))
                self.assertTrue(any("df nebula" in t for t in funcs.values()))
                self.assertTrue(any("dfpbatch" in t for t in funcs.values()))
                self.assertTrue(any("playsound" in t for t in funcs.values()))
                self.assertGreater(stats["commands"], 5)

    def test_empty_project_exports(self):
        proj = GEN.default_project()
        data, filename, stats = GEN.export_datapack(proj)
        z = zipfile.ZipFile(io.BytesIO(data))
        self.assertIn("data/firework/function/0.mcfunction", z.namelist())
        self.assertEqual(stats["events"], 0)

    def test_random_events_showcase_all_templates(self):
        """Every built-in template resolves & exports without error."""
        proj = GEN.default_project()
        evs = []
        t = 0.0
        for tpl in T.BUILTIN_TEMPLATES:
            ev = mk_event(f"a_{tpl['id']}", template=tpl["id"], t=t, end=(0, 120, 0))
            evs.append(ev)
            t += 1.0
        for tpl in T.BUILTIN_COMPOSITES:
            evs.append(mk_event(f"c_{tpl['id']}", template=tpl["id"], t=t, end=(0, 120, 0)))
            t += 1.0
        proj["events"] = evs
        res = GEN.resolve_project(proj)
        self.assertEqual(len(res["events"]), len(evs))
        data, _, stats = GEN.export_datapack(proj, res)
        self.assertGreater(stats["commands"], len(evs))
        self.assertIsNone(zipfile.ZipFile(io.BytesIO(data)).testzip())


class NoAnnounceTests(unittest.TestCase):
    """报幕功能已删除：即使旧工程 JSON 里残留 announce 字段，也不会生成 title/tellraw/actionbar 指令。"""

    def _legacy_project(self):
        proj = GEN.default_project()
        proj["namespace"] = "demo"
        proj["seed"] = 42
        e1 = mk_event("e1", template="single_layer", t=0.5)
        e1["name"] = '单层 "测试" \\ 名'
        e2 = mk_event("e2", template="comp_galaxy", t=3.0)
        e2["flight_mode"] = "spiral"
        e3 = mk_event("e3", template="shape_ring", t=5.0)
        e3["flight_mode"] = "none"
        proj["events"] = [e1, e2, e3]
        proj["announce"] = {
            "enabled": True, "mode": "actionbar",
            "label": "[{index}/{total}] {name}",
            "detail": "{template} · {category} · {mode_label}",
            "start_title": "演示开始", "start_subtitle": "共 {total} 种",
            "start_chat": "提示 /function {namespace}:0",
            "end_title": "演示结束", "end_subtitle": "共 {total} 种", "end_delay": 2.0,
            "cues": [{"at": 1.0, "mode": "title", "title": "第一幕", "subtitle": "序幕"}],
        }
        return proj

    def test_announce_ignored_in_commands_and_export(self):
        for mode in ("actionbar", "title", "chat"):
            proj = self._legacy_project()
            proj["announce"]["mode"] = mode
            res = GEN.resolve_project(proj)
            by_tick = GEN.build_commands_by_tick(proj, res)
            flat = [c for cmds in by_tick.values() for c in cmds]
            self.assertTrue(flat, "should still generate firework commands")
            self.assertFalse(any(c.startswith(("title ", "tellraw ", "actionbar ")) for c in flat), flat[:5])
            # no announce end block is appended after the show ends
            self.assertLessEqual(max(by_tick.keys()), res["max_tick"])
            data, _, stats = GEN.export_datapack(proj, res)
            z = zipfile.ZipFile(io.BytesIO(data))
            self.assertIsNone(z.testzip())
            text = "\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".mcfunction"))
            self.assertNotIn("title @a", text)
            self.assertNotIn("tellraw @a", text)
            self.assertNotIn("演示开始", text)
            self.assertNotIn("演示结束", text)
            self.assertGreater(stats["commands"], 0)

    def test_default_project_has_no_announce_key(self):
        proj = GEN.default_project()
        self.assertNotIn("announce", proj)
        proj["events"] = [mk_event("x")]
        flat = [c for cmds in GEN.build_commands_by_tick(proj, GEN.resolve_project(proj)).values() for c in cmds]
        self.assertFalse(any(c.startswith(("title ", "tellraw ")) for c in flat))


class WorkspaceModelTests(unittest.TestCase):
    def test_composite_step_overrides_apply_params_delay_offset(self):
        proj = GEN.default_project()
        proj["events"] = [mk_event(
            "ov1", template="comp_diadem", t=0.0, flight_mode="none",
            step_overrides={
                "1": {"delay": 0.4, "offset": [0, 2, 0],
                      "params": {"speed": 50, "particle_count": 10}},
            },
        )]
        res = GEN.resolve_project(proj)
        bursts = [a for a in res["actions"] if a["type"] == "burst"]
        self.assertEqual(len(bursts), 2)
        self.assertEqual(bursts[0]["template"], "single_layer")
        self.assertEqual(bursts[1]["template"], "single_layer")
        self.assertEqual(bursts[1]["tick"] - bursts[0]["tick"], 8)
        self.assertEqual(bursts[1]["pos"][1], bursts[0]["pos"][1] + 2)
        self.assertEqual(bursts[1]["params"]["speed"], 50)
        self.assertEqual(bursts[1]["params"]["particle_count"], 10)
        # commands generated from overridden params
        cmds = T.build_atomic_command(bursts[1]["template"], bursts[1]["params"], tuple(bursts[1]["pos"]))
        self.assertTrue(cmds)
        self.assertIn("50", cmds[0])
        self.assertIn("10", cmds[0])

    def test_kept_showpiece_effects_match_user_copies(self):
        """星河瀑布 / 棕榈椰果 的内置效果已按用户保存的「副本」更新（其余 4 个保留模板不变）。"""
        all_tpl = {t["id"]: t for t in T.BUILTIN_TEMPLATES + T.BUILTIN_COMPOSITES}
        # 星河瀑布 副本：nebula + 0.05s 后单层白蓝花芯（不再有两道 directional 瀑布）
        wf = all_tpl["comp_milky_waterfall"]
        self.assertEqual([st["template"] for st in wf["steps"]], ["nebula", "single_layer"])
        self.assertEqual([st["delay"] for st in wf["steps"]], [0.0, 0.05])
        self.assertEqual(wf["steps"][0]["params"], {"color1": "#3A7BD5", "color2": "#B388FF", "particle_count": 140,
                                                     "expansion_speed": 14.0, "lifetime": 2.2, "density_falloff": 0.9})
        self.assertEqual(wf["steps"][1]["params"], {"color1": "#FFFFFF", "color2": "#9BD7FF", "speed": 40.0,
                                                     "particle_count": 32, "duration": 2.4, "lifetime": 1.0,
                                                     "enable_tail_flicker": True})
        # 棕榈椰果 副本：clustered + 同时（0.0s）单层白金色椰果
        pc = all_tpl["comp_palm_coconut"]
        self.assertEqual([st["template"] for st in pc["steps"]], ["clustered", "single_layer"])
        self.assertEqual([st["delay"] for st in pc["steps"]], [0.0, 0.0])
        self.assertEqual(pc["steps"][0]["params"], {"color1": "#FFD166", "color2": "#FF7A00", "speed": 58,
                                                     "direction_count": 6, "track_count": 8, "spread": 0.12,
                                                     "duration": 3.6, "lifetime": 1.4, "enable_tail_flicker": True})
        self.assertEqual(pc["steps"][1]["params"], {"color1": "#FFFFFF", "color2": "#FFE066", "speed": 34,
                                                     "particle_count": 34, "duration": 2.2, "lifetime": 1.0,
                                                     "enable_tail_flicker": True})
        # 解析动作数随之变化：星河瀑布 2 个动作、棕榈椰果 2 个动作且同一 tick
        proj = GEN.default_project()
        proj["events"] = [
            mk_event("wf", template="comp_milky_waterfall", t=0.0, flight_mode="none"),
            mk_event("pc", template="comp_palm_coconut", t=1.0, flight_mode="none"),
        ]
        res = GEN.resolve_project(proj)
        acts = res["actions"]
        by_ev = {}
        for ev in res["events"]:
            by_ev[ev["id"]] = [a for a in acts if a["event_id"] == ev["id"]]
        self.assertEqual([a["template"] for a in by_ev["wf"]], ["nebula", "single_layer"])
        self.assertEqual([a["template"] for a in by_ev["pc"]], ["clustered", "single_layer"])
        self.assertEqual(by_ev["wf"][1]["tick"] - by_ev["wf"][0]["tick"], 1)
        self.assertEqual(by_ev["pc"][1]["tick"], by_ev["pc"][0]["tick"])
        # 其余 4 个保留模板与副本无关，保持可见且定义未变
        for tid in ("giant_peony", "giant_double_peony", "golden_palm", "comp_finale"):
            self.assertFalse(all_tpl[tid].get("hidden"))
            self.assertEqual(all_tpl[tid]["category"], "名场面花形")
        self.assertEqual(all_tpl["giant_peony"]["params"][2]["default"], 72)

    def test_point_matrix_templates_hidden_but_still_resolvable(self):
        hidden = T.HIDDEN_TEMPLATE_IDS
        all_tpl = {t["id"]: t for t in T.BUILTIN_TEMPLATES + T.BUILTIN_COMPOSITES}
        for tid in ("shape_heart", "shape_star", "shape_ring", "shape_sphere",
                    "comp_heart_star", "comp_saturn", "comp_heart_halo", "comp_sea_moon",
                    "comp_willow", "comp_galaxy", "comp_peony_ring", "comp_cascade",
                    "giant_chrysanthemum", "giant_dahlia", "giant_willow", "silver_strobe", "sea_waterfall",
                    "comp_peacock", "comp_diadem", "comp_brocade_curtain"):
            self.assertIn(tid, hidden)
            self.assertTrue(all_tpl[tid].get("hidden"), tid)
        self.assertFalse(all_tpl["single_layer"].get("hidden"))
        self.assertFalse(all_tpl["comp_palm_coconut"].get("hidden"))
        # 名场面花形仅保留 6 个；终章礼花归入此分类；其余旧模板全部隐藏（组合模板分类不再出现）
        kept_finale = {"giant_peony", "giant_double_peony", "golden_palm", "comp_finale",
                       "comp_milky_waterfall", "comp_palm_coconut"}
        visible_finale = {t["id"] for t in T.BUILTIN_TEMPLATES + T.BUILTIN_COMPOSITES
                          if not t.get("hidden") and t["category"] == "名场面花形"}
        self.assertEqual(visible_finale, kept_finale)
        for tid in kept_finale:
            self.assertEqual(all_tpl[tid]["category"], "名场面花形")
            self.assertFalse(all_tpl[tid].get("hidden"))
        for cid in ("comp_willow", "comp_galaxy", "comp_peony_ring", "comp_cascade",
                    "comp_heart_star", "comp_saturn", "comp_heart_halo", "comp_sea_moon",
                    "giant_chrysanthemum", "giant_dahlia", "giant_willow", "silver_strobe", "sea_waterfall",
                    "comp_peacock", "comp_diadem", "comp_brocade_curtain"):
            self.assertTrue(all_tpl[cid].get("hidden"), cid)
        visible_cats = {t["category"] for t in T.BUILTIN_TEMPLATES + T.BUILTIN_COMPOSITES if not t.get("hidden")}
        self.assertNotIn("组合模板", visible_cats)
        self.assertIn("名场面花形", visible_cats)
        # 旧工程引用旧组合模板仍可解析（向后兼容）
        proj2 = GEN.default_project()
        proj2["events"] = [mk_event("oldc", template="comp_galaxy", t=0.0, flight_mode="none")]
        self.assertGreaterEqual(len(GEN.resolve_project(proj2)["actions"]), 1)
        # legacy project referencing a hidden shape still resolves (backward compatibility)
        proj = GEN.default_project()
        proj["events"] = [mk_event("old", template="shape_heart", t=0.0, flight_mode="none")]
        res = GEN.resolve_project(proj)
        self.assertEqual(len(res["actions"]), 1)
        self.assertEqual(res["actions"][0]["template"], "shape_heart")


if __name__ == "__main__":
    unittest.main(verbosity=2)
