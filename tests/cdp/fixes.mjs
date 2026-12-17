// Regression tests for audit findings: targeted hello/state, concurrent edits merge, focused inspector DOM sync,
// pause race, batch prefs cross-window, timeline height isolation, ensureDefaults & preview fixes.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9232;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-fixes-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-background-networking", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
const errorsAll = [];
class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.ws = null; this.errors = []; }
  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
      else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) this.errors.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description).join(" "));
      else if (m.method === "Runtime.exceptionThrown") this.errors.push("EXC: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    };
  }
  send(method, params = {}) { return new Promise((res, rej) => { const n = ++this.id; this.pending.set(n, { res, rej }); this.ws.send(JSON.stringify({ id: n, method, params })); }); }
  async eval(expr, awaitPromise = true) {
    const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async waitFor(expr, timeout = 12000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { try { if (await this.eval(expr)) return true; } catch (e) {} await sleep(140); }
    return false;
  }
}
async function jsonList() { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); }
let browserCdp;
async function newPage(url) {
  const r = await browserCdp.send("Target.createTarget", { url });
  const targetId = r.targetId;
  for (let i = 0; i < 80; i++) {
    const list = await jsonList();
    const t = list.find((x) => x.id === targetId);
    if (t && t.webSocketDebuggerUrl) {
      const page = new CDP(t.webSocketDebuggerUrl); await page.open();
      await page.send("Runtime.enable"); await page.send("Page.enable");
      return page;
    }
    await sleep(100);
  }
  throw new Error("no target " + url);
}
const results = [];
function check(name, cond, detail) { console.log((cond ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + JSON.stringify(detail).slice(0, 420) : "")); results.push(!!cond); if (!cond) process.exitCode = 1; }
const readyExpr = `typeof state !== "undefined" && state.resolved && state.project && state.project.events && state.project.events.length > 0 && document.readyState === "complete"`;

try {
  let ver = null;
  for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  browserCdp = new CDP(ver.webSocketDebuggerUrl); await browserCdp.open();

  const main = await newPage(URL_BASE);
  if (!(await main.waitFor(`typeof state !== "undefined" && state.resolved && document.readyState === "complete"`))) throw new Error("main not ready");
  // first-launch is empty now; load the demo show before opening detached panel pages
  await main.eval(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`);
  await sleep(700);
  const timeline = await newPage(URL_BASE + "?panel=timeline");
  const inspector = await newPage(URL_BASE + "?panel=inspector");
  const preview = await newPage(URL_BASE + "?panel=preview");
  const pages = { main, timeline, inspector, preview };
  for (const [n, p] of Object.entries(pages)) if (!(await p.waitFor(readyExpr))) throw new Error("not ready " + n);
  await sleep(500);

  // ---------- 0. helpers: select single_layer event in main & broadcast
  const sel = await main.eval(`(async () => {
    const id = state.project.events.find(e => e.template === 'single_layer').id;
    state.selectedId = id; broadcastSelect(); renderInspector();
    await new Promise(r => setTimeout(r, 250));
    return {id, name: state.project.events.find(e => e.id === id).name};
  })()`);
  await sleep(250);
  const selSync = await inspector.eval(`({sel: state.selectedId, hasSpeed: !!document.querySelector('#inspector-body [data-bind="burst_params.speed"]')})`);
  check("setup: single_layer event selected across windows", selSync.sel === sel.id && selSync.hasSpeed, {sel, selSync});

  // ---------- 1. unsaved edit survives opening a new panel immediately (targeted hello/state)
  const edit1 = await inspector.eval(`(() => {
    const el = document.querySelector('#inspector-body input.event-name');
    el.focus(); el.value = 'TYPED_EDIT_A'; el.dispatchEvent(new Event('input', {bubbles:true}));
    return true;
  })()`);
  const newPanel = await newPage(URL_BASE + "?panel=preview");
  if (!(await newPanel.waitFor(readyExpr))) throw new Error("newPanel not ready");
  await sleep(900);
  const namesAfterHello = {
    main: await main.eval(`state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}).name`),
    inspector: await inspector.eval(`({state: state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}).name, dom: document.querySelector('#inspector-body input.event-name')?.value})`),
    timeline: await timeline.eval(`state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}).name`),
    preview: await preview.eval(`state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}).name`),
    newPanel: await newPanel.eval(`state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}).name`),
  };
  check("opening new panel does not roll back unsaved edit; all windows converge", namesAfterHello.main === "TYPED_EDIT_A" && namesAfterHello.inspector.state === "TYPED_EDIT_A" && namesAfterHello.timeline === "TYPED_EDIT_A" && namesAfterHello.preview === "TYPED_EDIT_A" && namesAfterHello.newPanel === "TYPED_EDIT_A", namesAfterHello);
  // close extra newPanel by Target.closeTarget? leave; kill at end.

  // ---------- 2. driver not downgraded when opening a panel during playback
  await preview.send("Page.bringToFront"); await sleep(150);
  await preview.eval(`(() => { seekTo(3); state.lastPauseTs = 0; state.playing = true; state.playbackRole = 'driver'; syncPlayButton(); broadcastPlayback(true, true); })()`);
  await sleep(500);
  const newPanel2 = await newPage(URL_BASE + "?panel=timeline");
  if (!(await newPanel2.waitFor(readyExpr))) throw new Error("newPanel2 not ready");
  await sleep(1000);
  const playRoles = {
    preview: await preview.eval(`({playing: state.playing, role: state.playbackRole, t: state.currentTime})`),
    main: await main.eval(`({playing: state.playing, role: state.playbackRole, t: state.currentTime})`),
    newPanel2: await newPanel2.eval(`({playing: state.playing, role: state.playbackRole, t: state.currentTime})`),
  };
  check("opening panel during playback keeps original driver & syncs new window", playRoles.preview.playing && playRoles.preview.role === "driver" && playRoles.main.playing && playRoles.newPanel2.playing && Math.abs(playRoles.newPanel2.t - playRoles.preview.t) < 0.5, playRoles);

  // ---------- 3. pause race: pause from main follower stops all & no late restart
  await main.eval(`document.querySelector('#btn-play').click()`);
  await sleep(1000);
  const paused = {
    preview: await preview.eval(`({playing: state.playing, role: state.playbackRole, t: state.currentTime})`),
    main: await main.eval(`({playing: state.playing, role: state.playbackRole, t: state.currentTime})`),
    timeline: await timeline.eval(`({playing: state.playing, role: state.playbackRole})`),
    inspector: await inspector.eval(`({playing: state.playing, role: state.playbackRole})`),
  };
  await sleep(400);
  const paused2 = { preview: await preview.eval(`({playing: state.playing, t: state.currentTime})`), main: await main.eval(`({playing: state.playing, t: state.currentTime})`) };
  check("pause from follower stops all windows and no late restart", !paused.preview.playing && !paused.main.playing && !paused.timeline.playing && !paused.inspector.playing && !paused2.preview.playing && Math.abs(paused2.preview.t - paused.preview.t) < 0.03 && Math.abs(paused2.main.t - paused.main.t) < 0.03, {paused, paused2});

  // ---------- 4. concurrent edits within debounce window (both directions)
  async function concurrentEdit(mainName, insSpeed, gapMs) {
    const r = await main.eval(`(async () => {
      const el = document.querySelector('#inspector-body input.event-name'); el.value = ${JSON.stringify(mainName)}; el.dispatchEvent(new Event('input', {bubbles:true}));
      await new Promise(r => setTimeout(r, ${gapMs}));
      return true;
    })()`);
    await inspector.eval(`(() => { const el = document.querySelector('#inspector-body [data-bind="burst_params.speed"]'); el.value = '${insSpeed}'; el.dispatchEvent(new Event('input', {bubbles:true})); return true; })()`);
    await sleep(1600);
    return {
      main: await main.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed}; })()`),
      inspector: await inspector.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed, domSpeed: document.querySelector('#inspector-body [data-bind="burst_params.speed"]')?.value, domName: document.querySelector('#inspector-body input.event-name')?.value}; })()`),
      timeline: await timeline.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed}; })()`),
      ls: await main.eval(`(() => { const s = JSON.parse(localStorage.getItem(LS_KEY)); const e = s.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed}; })()`),
    };
  }
  const c1 = await concurrentEdit("CONCURRENT_MAIN_A", 87, 120);
  check("concurrent edits (main name then inspector speed @120ms) both preserved", c1.main.name === "CONCURRENT_MAIN_A" && c1.main.speed === 87 && c1.inspector.name === "CONCURRENT_MAIN_A" && c1.inspector.speed === 87 && c1.timeline.name === "CONCURRENT_MAIN_A" && c1.timeline.speed === 87 && c1.ls.name === "CONCURRENT_MAIN_A" && c1.ls.speed === 87, c1);
  // reverse direction
  await inspector.eval(`(() => { const el = document.querySelector('#inspector-body [data-bind="burst_params.speed"]'); el.value = '82'; el.dispatchEvent(new Event('input', {bubbles:true})); return true; })()`);
  await sleep(120);
  await main.eval(`(() => { const el = document.querySelector('#inspector-body input.event-name'); el.value = 'CONCURRENT_MAIN_B'; el.dispatchEvent(new Event('input', {bubbles:true})); return true; })()`);
  await sleep(1600);
  const c2 = await main.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed}; })()`);
  const c2i = await inspector.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); return {name: e.name, speed: e.burst_params.speed}; })()`);
  check("concurrent edits reverse (inspector speed then main name @120ms) both preserved", c2.name === "CONCURRENT_MAIN_B" && c2.speed === 82 && c2i.name === "CONCURRENT_MAIN_B" && c2i.speed === 82, {c2, c2i});
  // very tight gap 15ms (dirty merge path)
  const c3 = await concurrentEdit("TIGHT_NAME_C", 79, 10);
  check("tight concurrent edits (~10ms) merged via dirty fields", c3.main.name === "TIGHT_NAME_C" && c3.main.speed === 79 && c3.inspector.name === "TIGHT_NAME_C" && c3.inspector.speed === 79 && c3.ls.name === "TIGHT_NAME_C" && c3.ls.speed === 79, c3);

  // ---------- 5. focused inspector DOM updates when timeline drags event
  await inspector.eval(`(() => { const el = document.querySelector('#inspector-body input.event-name'); el.focus(); return document.activeElement === el; })()`);
  const dragSync = await timeline.eval(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const bar = document.querySelector('.tl-bar[data-ev-id="' + ${JSON.stringify(sel.id)} + '"]');
    const item = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)});
    const before = item.time;
    const r = bar.getBoundingClientRect(); const cx = r.left + 20, cy = r.top + 10;
    bar.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX: cx, clientY: cy, pointerId: 31}));
    bar.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX: cx + 48, clientY: cy, pointerId: 31}));
    bar.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX: cx + 48, clientY: cy, pointerId: 31}));
    await sleep(900);
    return {id: item.id, before, after: item.time};
  })()`);
  await sleep(700);
  const focusSync = await inspector.eval(`(() => { const item = state.project.events.find(e => e.id === ${JSON.stringify(sel.id)}); const timeEl = document.querySelector('#inspector-body [data-bind="time"]'); const nameEl = document.querySelector('#inspector-body input.event-name'); return {stateTime: item.time, domTime: timeEl?.value, focusedName: document.activeElement === nameEl, domName: nameEl?.value}; })()`);
  check("focused inspector DOM refreshes remote time change without losing focus", focusSync.focusedName && Number(focusSync.domTime) === focusSync.stateTime && Math.abs(focusSync.stateTime - dragSync.after) < 1e-6, {dragSync, focusSync});

  // ---------- 6. batch prefs cross-window sync + height isolation
  await main.send("Page.bringToFront"); await sleep(150);
  const heightSetup = await main.eval(`(() => { state.timelineHeight = 420; applyTimelineHeight(); persistPrefs(); return {h: state.timelineHeight, ls: localStorage.getItem(LS_TIMELINE_HEIGHT)}; })()`);
  // toggle batch prefs in main via UI (flight category + sync checkbox)
  await main.eval(`(() => {
    const setCat = (k, v) => { const el = document.querySelector('#inspector-body [data-batch-cat="' + k + '"]'); el.checked = v; el.dispatchEvent(new Event('input', {bubbles:true})); };
    setCat('flight', true); setCat('coords', false);
    const lbl = document.querySelector('#inspector-body .batch-box .row.checkbox-row label'); lbl.click();
    return true;
  })()`);
  await sleep(350);
  const prefsSync = {
    ls: await main.eval(`localStorage.getItem(LS_BATCH_PREFS)`),
    inspector: await inspector.eval(`({sync: state.syncSameTemplate, flight: state.batchCats.flight, coords: state.batchCats.coords, cb: document.querySelector('#sync-same-template')?.checked, flightBox: document.querySelector('#inspector-body [data-batch-cat="flight"]')?.checked})`),
    timeline: await timeline.eval(`({sync: state.syncSameTemplate, flight: state.batchCats.flight, coords: state.batchCats.coords})`),
  };
  check("batch prefs sync to other windows via storage event", prefsSync.inspector.sync === true && prefsSync.inspector.flight === true && prefsSync.inspector.coords === false && prefsSync.inspector.cb === true && prefsSync.inspector.flightBox === true && prefsSync.timeline.sync === true && prefsSync.timeline.flight === true && prefsSync.timeline.coords === false, prefsSync);
  // open a new panel and verify it does not overwrite saved timeline height
  const panelH = await newPage(URL_BASE + "?panel=preview");
  if (!(await panelH.waitFor(readyExpr))) throw new Error("panelH not ready");
  await sleep(500);
  const heightAfter = await main.eval(`({ls: localStorage.getItem(LS_TIMELINE_HEIGHT), stateH: state.timelineHeight, domH: Math.round(document.querySelector('#timeline-wrap').getBoundingClientRect().height)})`);
  check("panel windows do not overwrite main timeline height", heightAfter.ls === "420" && heightAfter.stateH === 420 && Math.abs(heightAfter.domH - 420) <= 2, {heightSetup, heightAfter});
  // reset prefs to default for cleanliness
  await main.eval(`(() => { const setCat = (k, v) => { const el = document.querySelector('#inspector-body [data-batch-cat="' + k + '"]'); if (el) { el.checked = v; el.dispatchEvent(new Event('input', {bubbles:true})); } }; setCat('flight', false); const lbl = document.querySelector('#inspector-body .batch-box .row.checkbox-row label'); lbl.click(); state.timelineHeight = 208; applyTimelineHeight(); persistPrefs(); })()`);

  // ---------- 7. malformed ensureDefaults & preview angle/helix fixes
  const defTest = await main.eval(`(() => {
    const ev = { template: 'ray_sweep', burst_params: null, random: { start_jitter: null, end_offset: null, end_region: undefined, end_mode: null }, flight: { duration: null }, sounds: { radius: null } };
    let err = null; try { ensureDefaults(ev); } catch (e) { err = String(e); }
    const out = { err, bp: ev.burst_params, rnd: ev.random, dur: ev.flight.duration, rad: ev.sounds.radius };
    // beam preview verticalAngle=0 must go horizontal
    state.particles = [];
    spawnBurstPreview({ type: 'burst', tick: 0, pos: [0, 100, 0], color: '#00E5FF', preview: { type: 'beam' },
      params: { color1: '#00E5FF', color2: '#FFFFFF', minSpeed: 50, maxSpeed: 50, horizontalAngle: 0, verticalAngle: 0, spreadAngle: 0, beamCount: 1, particlesPerBeam: 20, lifetime: 1.0 } });
    const ps = state.particles; const meanVy = ps.reduce((s, p) => s + p.v0[1], 0) / (ps.length || 1); const meanVx = ps.reduce((s, p) => s + p.v0[0], 0) / (ps.length || 1);
    state.particles = [];
    // helix extent includes rise height
    const helixExt = tplActionExtent({ params: { helix_radius: 6, rise_speed: 1.5, duration_ticks: 60 }, preview: { type: 'helix' }, pos: [0, 0, 0] });
    // beam extent up to 800 for long rays
    const beamExtLong = tplActionExtent({ params: { maxSpeed: 798, lifetime: 0.3 }, preview: { type: 'beam' }, pos: [0, 0, 0] });
    return { ...out, meanVy, meanVx, n: ps.length, helixExt, beamExtLong };
  })()`);
  check("ensureDefaults fixes missing params/random null vectors/flight/sounds", !defTest.err && defTest.bp && defTest.bp.sweep_axis === "x" && defTest.bp.sweep_mode === "ltr" && defTest.bp.rays_per_round === 9 && Array.isArray(defTest.rnd.start_jitter) && defTest.rnd.start_jitter.length === 3 && defTest.rnd.end_mode === "offset" && defTest.dur === 2.0 && defTest.rad === 200, defTest);
  check("beam preview verticalAngle=0 is horizontal (not 90)", Math.abs(defTest.meanVy) < 1 && Math.abs(defTest.meanVx) > 40, {meanVy: defTest.meanVy, meanVx: defTest.meanVx, n: defTest.n});
  check("template extent handles helix rise & long beam rays", defTest.helixExt >= 90 && defTest.beamExtLong > 100 && defTest.beamExtLong <= 800, {helixExt: defTest.helixExt, beamExtLong: defTest.beamExtLong});

  for (const [name, p] of Object.entries({ ...pages, newPanel, newPanel2, panelH })) errorsAll.push(...p.errors.map((e) => name + ": " + e));
  console.log("ERRORS:", JSON.stringify(errorsAll));
  if (errorsAll.length) process.exitCode = 1;
  console.log("SUMMARY:", results.filter(Boolean).length + "/" + results.length + " checks passed");
} catch (e) {
  console.error("TEST FAILED:", e);
  console.log("ERRORS:", JSON.stringify(errorsAll));
  process.exitCode = 1;
} finally {
  try { browserCdp?.ws?.close(); } catch (e) {}
  try { edge.kill(); } catch (e) {}
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exit(process.exitCode || 0);
}
