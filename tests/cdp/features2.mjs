// Edge-case regression tests for audit findings: drag/resolve race, 4-decimal move anchor,
// coordinate normalization, checkbox label click, timeline scroll ruler/playhead, timeline height clamp,
// topbar widths.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9228;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-feat2-"));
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
function check(name, cond, detail) { console.log((cond ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); results.push(!!cond); if (!cond) process.exitCode = 1; }
const setInput = (sel, val, evt = "input") => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, {bubbles:true})); return true; })()`);

try {
  await connect(); await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: URL_BASE }); await sleep(1900);
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`); await sleep(600);

  // ---------- 1. drag race with resolve during drag
  const race = await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const bar = document.querySelector('#tl-rows .tl-bar');
    const id = bar.dataset.evId; const item = state.project.events.find(e => e.id === id);
    const r = bar.getBoundingClientRect(); const cx = r.left + 20, cy = r.top + 10;
    const before = item.time;
    bar.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX: cx, clientY: cy, pointerId: 11, altKey: true}));
    scheduleResolve(); // resolve will complete while dragging
    bar.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX: cx + 48, clientY: cy, pointerId: 11, altKey: true}));
    await sleep(450);
    const mid = {dragActive: !!state.drag, connected: state.drag?.bar?.isConnected, timeDuring: item.time};
    // release outside timeline (dispatch on window)
    window.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX: cx + 48, clientY: 50, pointerId: 11, altKey: true}));
    await sleep(500);
    const after = {drag: !!state.drag, time: item.time, expected: Math.round((before + 48 / state.pxPerSec) * 20) / 20,
      resolvedTick: state.resolvedById[id]?.launch_tick};
    // hover after release must not mutate
    const t0 = item.time;
    window.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX: cx + 300, clientY: cy + 100, pointerId: 11}));
    await sleep(80);
    return {id, before, mid, after, hoverDelta: item.time - t0};
  })()`);
  check("resolve during drag does not destroy bar / stuck drag", race.mid.dragActive && race.mid.connected === true && race.after.drag === false && Math.abs(race.after.time - race.after.expected) < 0.06 && Math.abs(race.after.time - race.before) > 0.5 && race.hoverDelta === 0, race);

  // ---------- 2. timeline scroll: sticky ruler + full-height playhead
  const scrollTest = await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const base = clone(state.project.events[0]);
    for (let i = 0; i < 12; i++) { const c = clone(base); c.id = 'lanetest_' + i; c.name = 'L' + i; c.time = 0.1 * i; delete c.lane; state.project.events.push(c); }
    state.timelineHeight = 200; applyTimelineHeight(); scheduleResolve();
    await sleep(900);
    const sc = document.querySelector('#timeline-scroll');
    const inner = document.querySelector('#timeline-inner');
    const rows = document.querySelector('#tl-rows');
    const ruler = document.querySelector('#tl-ruler');
    const ph = document.querySelector('#tl-playhead');
    sc.scrollTop = sc.scrollHeight;
    await sleep(80);
    const scR = sc.getBoundingClientRect(), ruR = ruler.getBoundingClientRect(), phR = ph.getBoundingClientRect(), rowsR = rows.getBoundingClientRect(), inR = inner.getBoundingClientRect();
    return {rows: state.timelineRowCount, scrollTop: sc.scrollTop, innerH: inR.height, rowsH: rowsR.height,
      rulerVisible: ruR.bottom > scR.top + 1 && ruR.top < scR.bottom && Math.abs(ruR.top - scR.top) <= 2,
      playheadCoversRows: phR.top <= rowsR.top + 1 && phR.bottom >= rowsR.bottom - 1, phTop: phR.top, phBottom: phR.bottom, rowsTop: rowsR.top, rowsBottom: rowsR.bottom};
  })()`);
  check("scrolled timeline keeps sticky ruler and full-height playhead", scrollTest.rows >= 10 && scrollTest.scrollTop > 50 && scrollTest.rulerVisible && scrollTest.playheadCoversRows, scrollTest);

  // ---------- 3. timeline height clamp / resize behavior
  await send("Emulation.setDeviceMetricsOverride", { width: 1680, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  const h1 = await ev(`({max: maxTimelineHeight(), ratio70: Math.round(1000 * 0.70)})`);
  check("max timeline height is 70% on 1000px viewport", h1.max === 700, h1);
  await ev(`state.timelineHeight = 720; applyTimelineHeight();`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1680, height: 500, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const h2 = await ev(`(() => { const f = document.querySelector('#timeline-wrap').getBoundingClientRect(); const m = document.querySelector('main').getBoundingClientRect(); return {stateH: state.timelineHeight, footerH: f.height, footerBottom: f.bottom, innerH: window.innerHeight, mainH: m.height, saved: localStorage.getItem(LS_TIMELINE_HEIGHT)}; })()`);
  check("shrinking window re-clamps timeline height & keeps main usable", h2.stateH <= 304 && h2.footerBottom <= h2.innerH + 1 && h2.mainH >= 100 && Number(h2.saved) === h2.stateH, h2);
  await send("Emulation.setDeviceMetricsOverride", { width: 1680, height: 300, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const h3 = await ev(`(() => { const f = document.querySelector('#timeline-wrap').getBoundingClientRect(); const m = document.querySelector('main').getBoundingClientRect(); return {footerBottom: f.bottom, innerH: window.innerHeight, mainH: m.height, stateH: state.timelineHeight}; })()`);
  check("tiny 300px viewport does not push timeline off-screen", h3.footerBottom <= h3.innerH + 1 && h3.mainH > 0 && h3.stateH >= 120, h3);
  // restore metrics & default timeline height
  await send("Emulation.setDeviceMetricsOverride", { width: 1680, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(200);

  // ---------- 4. checkbox label click
  await ev(`(() => { state.timelineHeight = 208; applyTimelineHeight(); state.selectedId = state.project.events[0].id; renderInspector(); })()`);
  await sleep(80);
  const labelClick = await ev(`(() => {
    const lbl = document.querySelector('#inspector-body .batch-box .row.checkbox-row label');
    const cb = document.querySelector('#sync-same-template');
    lbl.click();
    const after1 = {checked: cb.checked, sync: state.syncSameTemplate};
    lbl.click();
    const after2 = {checked: cb.checked, sync: state.syncSameTemplate};
    // existing checkbox label
    const uLbl = document.querySelector('#inspector-body .row.checkbox-row input[data-bind="random.unique_endpoint"]').nextElementSibling;
    const uCb = uLbl.previousElementSibling;
    const uBefore = uCb.checked; uLbl.click(); const uAfter = uCb.checked; uLbl.click();
    return {after1, after2, uBefore, uAfter};
  })()`);
  check("clicking checkbox label toggles checkbox (new + existing)", labelClick.after1.checked === true && labelClick.after1.sync === true && labelClick.after2.checked === false && labelClick.after2.sync === false && labelClick.uAfter === !labelClick.uBefore, labelClick);

  // ---------- 5. 4-decimal move anchor / no phantom delta + coordinate normalization
  const prec = await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const mk = (start, end) => {
      const e = clone(state.meta.default_event);
      e.id = 'p1'; e.template = 'single_layer'; e.name = 'P'; e.time = 0; e.start = start; e.end = end;
      return e;
    };
    state.project = {name:'prec', mc_version:'26.4', namespace:'prec', seed:1, defaults:{start:[0.1235,64,10.0002], end:[0.5,110.25,0]}, events:[mk([12.3456,64,0],[12.3456,110,0])], custom_templates:[]};
    state.selectedId = 'p1'; initAllAfterProjectChange();
    await sleep(500);
    document.querySelector('#btn-move').click();
    await sleep(80);
    const open = {tx: document.querySelector('#move-tx').value, ty: document.querySelector('#move-ty').value,
      disabled: document.querySelector('#btn-move-apply').disabled, preview: document.querySelector('#move-preview').innerText,
      anchor: getLaunchAnchor()};
    document.querySelector('#modal-move').classList.add('hidden');
    // delta 0.0001 with 4-decimal display
    document.querySelector('#btn-move').click(); await sleep(60);
    const mode = document.querySelector('#move-mode'); mode.value = 'delta'; mode.dispatchEvent(new Event('change', {bubbles:true}));
    document.querySelector('#move-dx').value = '0.0001'; document.querySelector('#move-dx').dispatchEvent(new Event('input', {bubbles:true}));
    await sleep(60);
    const deltaPrev = document.querySelector('#move-preview').innerText;
    document.querySelector('#btn-move-apply').click(); await sleep(400);
    const afterDelta = clone(state.project.events[0].start);
    document.querySelector('#btn-move').click(); await sleep(60); document.querySelector('#btn-move-undo').click(); await sleep(300);
    // string coords + short arrays normalization
    const p2 = {name:'norm', mc_version:'26.4', namespace:'norm', seed:1, defaults:{start:['0','64','0'], end:['0','110','0']}, events:[mk(['10','64','0'], ['10','100','0'])], custom_templates:[]};
    state.project = p2; state.selectedId='p1'; initAllAfterProjectChange(); await sleep(400);
    const anchorStr = getLaunchAnchor();
    document.querySelector('#btn-move').click(); await sleep(60);
    const mode2 = document.querySelector('#move-mode'); mode2.value = 'delta'; mode2.dispatchEvent(new Event('change', {bubbles:true}));
    document.querySelector('#move-dx').value = '5'; document.querySelector('#move-dx').dispatchEvent(new Event('input', {bubbles:true}));
    document.querySelector('#btn-move-apply').click(); await sleep(400);
    const strAfter = {start: clone(state.project.events[0].start), end: clone(state.project.events[0].end), resolved: clone(state.resolved.events[0].start)};
    document.querySelector('#btn-move').click(); await sleep(60); document.querySelector('#btn-move-undo').click(); await sleep(250);
    const strUndo = {start: clone(state.project.events[0].start), end: clone(state.project.events[0].end)};
    // short arrays: backend treats them as fallback [0,64,0]/[0,110,0]
    const p3 = {name:'short', mc_version:'26.4', namespace:'short', seed:1, defaults:{start:[0,64,0], end:[0,110,0]}, events:[mk([1], [1,2])], custom_templates:[]};
    state.project = p3; state.selectedId='p1'; initAllAfterProjectChange(); await sleep(400);
    const anchorShort = getLaunchAnchor();
    document.querySelector('#btn-move').click(); await sleep(60);
    const mode3 = document.querySelector('#move-mode'); mode3.value = 'delta'; mode3.dispatchEvent(new Event('change', {bubbles:true}));
    for (const [id2, v] of [['#move-dx','10'],['#move-dy','10'],['#move-dz','10']]) { const el = document.querySelector(id2); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); }
    document.querySelector('#btn-move-apply').click(); await sleep(400);
    const shortAfter = {start: clone(state.project.events[0].start), end: clone(state.project.events[0].end)};
    return {open, deltaPrev, afterDelta, anchorStr, strAfter, strUndo, anchorShort, shortAfter};
  })()`);
  check("4-decimal anchor opens with zero delta & disabled apply", prec.open.tx === "12.3456" && prec.open.disabled === true && prec.open.preview.includes("平移量为 0") && prec.open.anchor[0] === 12.3456, prec.open);
  check("4-decimal delta displayed with 4 decimals & applied", prec.deltaPrev.includes("0.0001") && Math.abs(prec.afterDelta[0] - 12.3457) < 1e-6, {deltaPrev: prec.deltaPrev.slice(0, 80), afterDelta: prec.afterDelta});
  check("string coords normalized on move & undo restores raw", prec.anchorStr[0] === 10 && JSON.stringify(prec.strAfter.start) === "[15,64,0]" && JSON.stringify(prec.strAfter.end) === "[15,100,0]" && prec.strAfter.resolved[0] === 15 && JSON.stringify(prec.strUndo.start) === '["10","64","0"]', {anchorStr: prec.anchorStr, strAfter: prec.strAfter, strUndo: prec.strUndo});
  check("short arrays use backend fallback & normalize to [10,74,10]/[10,120,10]", prec.anchorShort[0] === 0 && prec.anchorShort[1] === 64 && JSON.stringify(prec.shortAfter.start) === "[10,74,10]" && JSON.stringify(prec.shortAfter.end) === "[10,120,10]", {anchorShort: prec.anchorShort, shortAfter: prec.shortAfter});

  // ---------- 6. topbar widths: all core controls fully inside viewport
  const widths = [1680, 1600, 1536, 1440, 1366, 1280, 1024];
  const topbarReport = {};
  for (const w of widths) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(180);
    const r = await ev(`(() => {
      const sel = ['#proj-name','#proj-mc','#proj-ns','#proj-seed','#btn-reseed','#btn-multi','#btn-templates','#btn-move','#btn-export'];
      const out = {};
      let ok = true;
      for (const s of sel) {
        const el = document.querySelector(s); const b = el.getBoundingClientRect();
        const inView = b.width > 1 && b.left >= -0.5 && b.right <= window.innerWidth + 0.5;
        const hit = document.elementFromPoint(b.left + b.width/2, b.top + b.height/2);
        const clickable = !!hit && (hit === el || el.contains(hit) || hit.contains(el));
        out[s] = {ok: inView && clickable, left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), hit: hit ? hit.id || hit.tagName : null};
        if (!inView || !clickable) ok = false;
      }
      const tb = document.querySelector('#topbar').getBoundingClientRect();
      const main = document.querySelector('main').getBoundingClientRect();
      return {ok, out, topbarH: Math.round(tb.height), mainH: Math.round(main.height)};
    })()`);
    topbarReport[w] = r;
    check(`topbar controls fully visible & clickable @${w}px`, r.ok && r.mainH > 100, r.ok ? {topbarH: r.topbarH, mainH: r.mainH} : r);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync("studio_features_1366.png", Buffer.from(shot.data, "base64"));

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
