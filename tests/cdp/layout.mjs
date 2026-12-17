// Tests: ray sweep template UI, template editor live preview, general batch parameter categories.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9236;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-layout-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-background-networking", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pending = new Map(); const errs = []; const pageErrs = [];
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find((t) => t.type === "page");
      if (p) {
        ws = new WebSocket(p.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
          else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) errs.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description).join(" "));
          else if (m.method === "Runtime.exceptionThrown") pageErrs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        };
        return;
      }
    } catch (e) {}
    await sleep(200);
  }
  throw new Error("no CDP");
}
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
async function ev(expr) { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
const results = [];
function check(name, cond, detail) { console.log((cond ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + JSON.stringify(detail).slice(0, 320) : "")); results.push(!!cond); if (!cond) process.exitCode = 1; }
const setInput = (sel, val, evt = "input") => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, {bubbles:true})); return true; })()`);

async function wait(expr, timeout = 8000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await ev(expr)) return; } catch (e) {} await sleep(120); } throw new Error("wait timeout: " + expr); }
const dragSplitter = (name, dx) => ev(`(() => {
  const sp = document.querySelector('.dock-splitter[data-splitter="${name}"]');
  const r = sp.getBoundingClientRect();
  const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
  sp.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x0, clientY: y0, pointerId: 71 }));
  window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x0 + (${dx}), clientY: y0, pointerId: 71 }));
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x0 + (${dx}), clientY: y0, pointerId: 71 }));
  return { x0, y0 };
})()`);
const rects = () => ev(`(() => {
  const r = (s) => { const el = document.querySelector(s); const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right) }; };
  const dock = JSON.parse(localStorage.getItem('better_dynfirework_studio_dock_v1') || '{}');
  const sp = (name) => { const el = document.querySelector('.dock-splitter[data-splitter="' + name + '"]'); const b = el.getBoundingClientRect(); return { hidden: el.classList.contains('hidden') || getComputedStyle(el.parentElement).display === 'none', cx: Math.round((b.left + b.right) / 2), display: getComputedStyle(el).display }; };
  return { cols: r('#dock-columns'), grid: document.querySelector('#dock-columns').style.gridTemplateColumns, lib: r('#panel-library'), prev: r('#panel-preview'), insp: r('#panel-inspector'), splib: sp('library'), spinsp: sp('inspector'), widths: dock.widths, stateWidths: state.colWidths };
})()`);
const overflowInfo = (sel) => ev(`(() => {
  const root = document.querySelector(${JSON.stringify(sel)});
  const rr = root.getBoundingClientRect();
  const bad = [];
  const els = root.querySelectorAll('input, select, button');
  for (const el of els) {
    if (getComputedStyle(el).display === 'none' || el.closest('.hidden') || el.type === 'hidden' || el.type === 'file') continue;
    const b = el.getBoundingClientRect();
    if (b.width <= 0) continue;
    if (b.right > rr.right + 1.5 || b.left < rr.left - 1.5) bad.push({ tag: el.tagName, type: el.type, bind: el.dataset.bind || el.dataset.action || el.dataset.multiBind || el.id || '', left: Math.round(b.left), right: Math.round(b.right), rootRight: Math.round(rr.right), w: Math.round(b.width) });
  }
  const scroll = { sw: root.scrollWidth, cw: root.clientWidth };
  return { root: { left: Math.round(rr.left), right: Math.round(rr.right), width: Math.round(rr.width) }, bad, scroll };
})()`);
const fieldBox = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), right: Math.round(b.right), val: el.value }; })()`);

(async () => {
  try {
    await connect(); await send("Page.enable"); await send("Runtime.enable");
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`);
    await ev(`window.askConfirm = async () => true; true`);
    await sleep(350);

    // ---------- 1. wider default inspector + visible splitters ----------
    const r0 = await rects();
    check("default inspector width widened to 420 and library 264", Math.abs(r0.insp.w - 420) <= 2 && Math.abs(r0.lib.w - 264) <= 2 && r0.grid.includes("264px") && r0.grid.includes("420px") && r0.prev.w > 500, r0.grid + " prev=" + r0.prev.w);
    check("two resize splitters visible at panel boundaries", !r0.splib.hidden && !r0.spinsp.hidden && Math.abs(r0.splib.cx - r0.lib.r) <= 2 && Math.abs(r0.spinsp.cx - r0.insp.x) <= 2, { splib: r0.splib, spinsp: r0.spinsp, libR: r0.lib.r, inspX: r0.insp.x });

    // ---------- 2. atomic inspector fields (结束颜色 / 水平方向角) stay inside panel ----------
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="directional"]').click(); true`);
    await sleep(800);
    const boxes = await ev(`(() => {
      const f = (b) => { const el = document.querySelector('#inspector-body [data-bind="burst_params.' + b + '"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(r.right), left: Math.round(r.left) }; };
      const ir = document.querySelector('#panel-inspector').getBoundingClientRect();
      return { color1c: f('color1'), color1h: document.querySelector('#inspector-body input.hex[data-bind="burst_params.color1"]') ? true : false, color2hex: (() => { const el = document.querySelector('#inspector-body input.hex[data-bind="burst_params.color2"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(r.right), left: Math.round(r.left) }; })(), hAngle: f('direction_h_angle'), inspRight: Math.round(ir.right), inspLeft: Math.round(ir.left) };
    })()`);
    const ofsAtomic = await overflowInfo('#inspector');
    check("directional 结束颜色/水平方向角 inputs visible within inspector", boxes.color2hex && boxes.color2hex.w > 70 && boxes.hAngle && boxes.hAngle.w > 80 && boxes.color2hex.right <= boxes.inspRight && boxes.hAngle.right <= boxes.inspRight && ofsAtomic.bad.length === 0 && ofsAtomic.scroll.sw <= ofsAtomic.scroll.cw + 1, { boxes, ofsAtomic });

    // ---------- 3. composite substep fields + multi-select fields don't overflow ----------
    await ev(`document.querySelector('#btn-new').click(); true`); await sleep(250);
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_palm_coconut"]').click(); true`); await sleep(1000);
    await ev(`document.querySelectorAll('.substep-card').forEach(d => d.open = true); true`); await sleep(120);
    const subGrid = await ev(`(() => {
      const fg = document.querySelector('#inspector-body .substep-body .form-grid');
      const cols = fg ? getComputedStyle(fg).gridTemplateColumns : '';
      const sub = fg?.closest('.substep-body');
      const hasColor2 = !!document.querySelector('.substep-body [data-bind$=".color2"]');
      const hasHAngle = !!document.querySelector('.substep-body [data-bind$=".direction_h_angle"]');
      const hasHAngle2 = !!document.querySelector('.substep-body [data-bind$=".horizontalAngle"]');
      return { cols, colCount: cols ? cols.trim().split(/\s+/).length : 0, hasColor2, hasHAngle, hasHAngle2, substeps: document.querySelectorAll('.substep-card').length };
    })()`);
    const ofsComp = await overflowInfo('#inspector');
    check("composite substep form is single column and fits inspector", subGrid.colCount === 1 && ofsComp.bad.length === 0 && ofsComp.scroll.sw <= ofsComp.scroll.cw + 1, { subGrid, ofsComp });

    // multi-select inspector same template directional: 2 events
    await ev(`document.querySelector('#btn-new').click(); true`); await sleep(250);
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="directional"]').click(); true`); await sleep(250);
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="directional"]').click(); true`); await sleep(700);
    await ev(`(() => { const ids = state.project.events.map(e => e.id); state.selectedIds = ids; state.selectedEventIds = new Set(ids); state.selectedId = ids[0]; state.selectionKind = 'multi'; renderInspector(); renderTimeline(); return true; })()`); await sleep(250);
    const multiInfo = await ev(`(() => {
      const fg = document.querySelector('#inspector-body .form-grid');
      const cols = fg ? getComputedStyle(fg).gridTemplateColumns : '';
      const hasColor2 = !!document.querySelector('#inspector-body [data-multi-bind="burst_params.color2"]');
      const hasHAngle = !!document.querySelector('#inspector-body [data-multi-bind="burst_params.direction_h_angle"]');
      return { cols, colCount: cols ? cols.trim().split(/\s+/).length : 0, hasColor2, hasHAngle };
    })()`);
    const ofsMulti = await overflowInfo('#inspector');
    check("multi-select inspector field grid single column and fits", multiInfo.colCount === 1 && multiInfo.hasColor2 && multiInfo.hasHAngle && ofsMulti.bad.length === 0 && ofsMulti.scroll.sw <= ofsMulti.scroll.cw + 1, { multiInfo, ofsMulti });

    // ---------- 4. drag library splitter wider / narrower ----------
    await dragSplitter("library", 86); await sleep(250);
    const r1 = await rects();
    check("dragging library splitter widens 模板与发射点 panel and saves width", Math.abs(r1.lib.w - (r0.lib.w + 86)) <= 3 && Math.abs(r1.insp.w - r0.insp.w) <= 2 && Math.abs(r1.prev.w - (r0.prev.w - (r1.lib.w - r0.lib.w))) <= 3 && Math.abs(Number(r1.widths?.library) - r1.lib.w) <= 2 && Math.abs(r1.stateWidths.library - r1.lib.w) <= 2 && Math.abs(r1.splib.cx - r1.lib.r) <= 2, { r1, dLib: r1.lib.w - r0.lib.w, dPrev: r1.prev.w - r0.prev.w });
    await dragSplitter("library", -50); await sleep(150);
    const r2 = await rects();
    check("dragging library splitter left narrows panel", r2.lib.w < r1.lib.w - 30 && r2.lib.w >= 200 && r2.insp.w === r1.insp.w, { lib: r2.lib.w, prev: r2.prev.w });

    // ---------- 5. drag inspector splitter wider / narrower + clamp ----------
    const beforeInsp = r2;
    await dragSplitter("inspector", -60); await sleep(200);
    const r3 = await rects();
    check("dragging inspector splitter widens 属性检查器 panel", Math.abs(r3.insp.w - (beforeInsp.insp.w + 60)) <= 3 && r3.lib.w === beforeInsp.lib.w && r3.prev.w < beforeInsp.prev.w && Math.abs(Number(r3.widths?.inspector) - r3.insp.w) <= 2 && Math.abs(r3.spinsp.cx - r3.insp.x) <= 2, { beforeInsp, r3 });
    await dragSplitter("inspector", -3000); await sleep(200);
    const rMax = await rects();
    check("inspector width clamps leaving preview usable width", rMax.prev.w >= 290 && rMax.insp.w <= 900 && rMax.lib.w + rMax.insp.w + rMax.prev.w <= rMax.cols.w + 2, { prev: rMax.prev.w, insp: rMax.insp.w, cols: rMax.cols.w });
    await dragSplitter("inspector", 3000); await sleep(200);
    const rMin = await rects();
    check("inspector width clamps at minimum 340", Math.abs(rMin.insp.w - 340) <= 2, rMin.insp.w);

    // library max clamp
    await dragSplitter("library", 3000); await sleep(200);
    const rLibMax = await rects();
    check("library width clamps leaving preview usable width", rLibMax.prev.w >= 290 && rLibMax.lib.w <= 720 && rLibMax.lib.w + rLibMax.insp.w + rLibMax.prev.w <= rLibMax.cols.w + 2, { prev: rLibMax.prev.w, lib: rLibMax.lib.w, cols: rLibMax.cols.w });
    await dragSplitter("library", -3000); await sleep(200);
    const rLibMin = await rects();
    check("library width clamps at minimum 200", Math.abs(rLibMin.lib.w - 200) <= 2, rLibMin.lib.w);

    // ---------- 6. persistence across reload ----------
    await dragSplitter("library", 120); await sleep(120); // 320
    await dragSplitter("inspector", -50); await sleep(200); // 390
    const beforeReload = await rects();
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`); await sleep(350);
    const afterReload = await rects();
    check("custom panel widths persist after reload", Math.abs(afterReload.lib.w - beforeReload.lib.w) <= 2 && Math.abs(afterReload.insp.w - beforeReload.insp.w) <= 2 && afterReload.grid.includes(afterReload.lib.w + "px") && afterReload.grid.includes(afterReload.insp.w + "px"), { before: [beforeReload.lib.w, beforeReload.insp.w], after: [afterReload.lib.w, afterReload.insp.w], grid: afterReload.grid });

    // ---------- 7. double-click reset + panel close/float splitter states ----------
    await ev(`document.querySelector('.dock-splitter[data-splitter="library"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`); await sleep(200);
    const dblLib = await rects();
    check("double-click library splitter resets default width", Math.abs(dblLib.lib.w - 264) <= 2 && dblLib.stateWidths.library === null, { lib: dblLib.lib.w, widths: dblLib.stateWidths });
    await ev(`document.querySelector('.dock-splitter[data-splitter="inspector"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`); await sleep(200);
    const dblInsp = await rects();
    check("double-click inspector splitter resets default width", Math.abs(dblInsp.insp.w - 420) <= 2 && dblInsp.stateWidths.inspector === null, { insp: dblInsp.insp.w, widths: dblInsp.stateWidths });

    await ev(`document.querySelector('#panel-inspector [data-dock-action="close"]').click(); true`); await sleep(250);
    const closed = await rects();
    check("closing inspector hides its splitter, library splitter remains at preview boundary", closed.spinsp.hidden && !closed.splib.hidden && Math.abs(closed.splib.cx - closed.lib.r) <= 2, { splib: closed.splib, spinsp: closed.spinsp });
    await ev(`(() => { document.querySelector('#btn-multi').click(); return true; })()`); await sleep(150);
    await ev(`document.querySelector('#dock-manager-list [data-dock-mgr-action="open"][data-panel="inspector"]').click(); true`); await sleep(250);
    await ev(`document.querySelector('#modal-windows [data-close]').click(); true`); await sleep(80);
    await ev(`document.querySelector('#panel-library [data-dock-action="float"]').click(); true`); await sleep(300);
    const floatedLib = await rects();
    check("floating library hides library splitter, inspector splitter stays", floatedLib.splib.hidden && !floatedLib.spinsp.hidden && Math.abs(floatedLib.spinsp.cx - floatedLib.insp.x) <= 2, { splib: floatedLib.splib, spinsp: floatedLib.spinsp });
    await ev(`document.querySelector('#panel-library [data-dock-action="float"]').click(); true`); await sleep(300);
    const dockedBack = await rects();
    check("docking library back restores both splitters", !dockedBack.splib.hidden && !dockedBack.spinsp.hidden && Math.abs(dockedBack.lib.w - 264) <= 2 && Math.abs(dockedBack.insp.w - 420) <= 2, { lib: dockedBack.lib.w, insp: dockedBack.insp.w });

    // reset dock layout resets widths too (after custom drag)
    await dragSplitter("library", 70); await sleep(150);
    await ev(`document.querySelector('#btn-multi').click(); true`); await sleep(100);
    await ev(`document.querySelector('#btn-dock-reset').click(); true`); await sleep(300);
    await ev(`document.querySelector('#modal-windows [data-close]')?.click(); true`);
    const reset = await rects();
    check("恢复默认布局 resets panel widths to defaults", Math.abs(reset.lib.w - 264) <= 2 && Math.abs(reset.insp.w - 420) <= 2 && reset.stateWidths.library === null && reset.stateWidths.inspector === null, { lib: reset.lib.w, insp: reset.insp.w, widths: reset.stateWidths });


    // ---------- 8. narrow viewport: auto-fit + splitter does not jump ----------
    await ev(`(() => { state.colWidths = { library: 324, inspector: 720 }; applyDockLayout(); saveDockPrefs(); return true; })()`); await sleep(150);
    await send("Emulation.setDeviceMetricsOverride", { width: 1120, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(`window.dispatchEvent(new Event('resize')); true`); await sleep(300);
    const narrow0 = await rects();
    check("narrow window auto-shrinks wider side keeping preview >= 300", narrow0.cols.w === 1120 && narrow0.lib.w === 324 && narrow0.prev.w >= 298 && narrow0.insp.w < 720 && narrow0.lib.w + narrow0.insp.w + narrow0.prev.w <= 1122 && Math.abs(narrow0.spinsp.cx - narrow0.insp.x) <= 2, { lib: narrow0.lib.w, prev: narrow0.prev.w, insp: narrow0.insp.w, grid: narrow0.grid, cx: narrow0.spinsp.cx, ix: narrow0.insp.x });
    await dragSplitter("library", 20); await sleep(200);
    const narrow1 = await rects();
    check("dragging library at narrow width does not jump/shrink unexpectedly", narrow1.lib.w >= narrow0.lib.w - 1 && narrow1.lib.w === 324 && narrow1.stateWidths.library === 324, { before: narrow0.lib.w, after: narrow1.lib.w, state: narrow1.stateWidths });
    await dragSplitter("library", -40); await sleep(200);
    const narrow2 = await rects();
    check("narrowing library yields space to inspector while keeping preview min", Math.abs(narrow2.lib.w - 284) <= 3 && narrow2.insp.w > narrow0.insp.w + 10 && narrow2.prev.w >= 298 && Math.abs(Number(narrow2.widths?.library) - narrow2.lib.w) <= 2, { lib: narrow2.lib.w, prev: narrow2.prev.w, insp: narrow2.insp.w });

    await send("Emulation.setDeviceMetricsOverride", { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(`window.dispatchEvent(new Event('resize')); true`); await sleep(300);
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="directional"]').click(); true`); await sleep(700);
    const tiny = await ev(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { w: Math.round(b.width), x: Math.round(b.left), r: Math.round(b.right) }; }; const bad = []; const root = document.querySelector('#inspector'); const rr = root.getBoundingClientRect(); for (const el of root.querySelectorAll('input, select, button')) { if (getComputedStyle(el).display === 'none' || el.closest('.hidden') || el.type === 'hidden') continue; const b = el.getBoundingClientRect(); if (b.width > 0 && (b.right > rr.right + 1.5 || b.left < rr.left - 1.5)) bad.push({ bind: el.dataset.bind || el.id || el.type, right: Math.round(b.right), rootRight: Math.round(rr.right) }); } return { lib: r('#panel-library'), prev: r('#panel-preview'), insp: r('#panel-inspector'), bad, sw: root.scrollWidth, cw: root.clientWidth }; })()`);
    check("very narrow viewport (700px) still keeps directional fields inside inspector", tiny.insp.w >= 235 && tiny.bad.length === 0 && tiny.sw <= tiny.cw + 1 && tiny.lib.w + tiny.insp.w <= 420, tiny);
    await ev(`(() => { const d = document.querySelector('.dock-splitter[data-splitter="library"]'); if (d) d.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); const e = document.querySelector('.dock-splitter[data-splitter="inspector"]'); if (e) e.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; })()`); await sleep(150);
    await send("Emulation.clearDeviceMetricsOverride");
    await ev(`window.dispatchEvent(new Event('resize')); true`); await sleep(250);

    console.log("CONSOLE ERRORS:", JSON.stringify(errs));
    console.log("PAGE ERRORS:", JSON.stringify(pageErrs));
    if (errs.length || pageErrs.length) process.exitCode = 1;
    console.log("SUMMARY:", results.filter(Boolean).length + "/" + results.length + " checks passed");
  } catch (e) {
    console.error("TEST FAILED:", e);
    console.log("CONSOLE ERRORS:", JSON.stringify(errs));
    console.log("PAGE ERRORS:", JSON.stringify(pageErrs));
    process.exitCode = 1;
  } finally {
    try { ws?.close(); } catch (e) {}
    try { edge.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
    process.exit(process.exitCode || 0);
  }
})();
