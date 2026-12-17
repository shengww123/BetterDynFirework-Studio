// Multi-window editing tests: detached panel modes, live sync (selection / edits / timeline drag / seek / playback),
// and multi-window modal popup opening.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9230;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-multi-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-background-networking", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
const allErrors = [];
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
  async clickAt(selector) {
    const r = await this.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: b.left + b.width/2, y: b.top + b.height/2}; })()`);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: r.x, y: r.y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r.x, y: r.y, button: "left", clickCount: 1 });
    return r;
  }
  async waitFor(expr, timeout = 12000, interval = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await this.eval(expr)) return true; } catch (e) {}
      await sleep(interval);
    }
    return false;
  }
}
async function jsonList() { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); }
let browserCdp;
async function newPage(url) {
  const before = new Set((await jsonList()).map((t) => t.id));
  const r = await browserCdp.send("Target.createTarget", { url });
  const targetId = r.targetId;
  for (let i = 0; i < 80; i++) {
    const list = await jsonList();
    const t = list.find((x) => x.id === targetId);
    if (t && t.webSocketDebuggerUrl) {
      const page = new CDP(t.webSocketDebuggerUrl);
      await page.open();
      await page.send("Runtime.enable"); await page.send("Page.enable");
      return page;
    }
    await sleep(100);
  }
  throw new Error("target did not appear: " + url);
}
const results = [];
function check(name, cond, detail) { console.log((cond ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + JSON.stringify(detail).slice(0, 360) : "")); results.push(!!cond); if (!cond) process.exitCode = 1; }

try {
  // connect browser-level CDP
  let ver = null;
  for (let i = 0; i < 60; i++) {
    try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {}
    await sleep(200);
  }
  browserCdp = new CDP(ver.webSocketDebuggerUrl); await browserCdp.open();

  // ---------- main page + 3 panel pages (fresh launch is empty -> load demo in main first)
  const main = await newPage(URL_BASE);
  if (!(await main.waitFor(`typeof state !== "undefined" && state.resolved && document.readyState === "complete"`))) throw new Error("main not ready");
  await main.eval(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`);
  await sleep(700);
  const preview = await newPage(URL_BASE + "?panel=preview");
  const timeline = await newPage(URL_BASE + "?panel=timeline");
  const inspector = await newPage(URL_BASE + "?panel=inspector");
  const pages = { main, preview, timeline, inspector };
  for (const [name, p] of Object.entries(pages)) {
    const ok = await p.waitFor(`typeof state !== "undefined" && state.resolved && state.project && state.project.events && state.project.events.length > 0 && document.readyState === "complete"`);
    if (!ok) throw new Error("page not ready: " + name);
  }
  await sleep(600);
  for (const [name, p] of Object.entries(pages)) allErrors.push(...p.errors.map((e) => name + ": " + e));

  // panel mode layout checks
  const layout = {};
  layout.preview = await preview.eval(`(() => {
    const cs = (s) => getComputedStyle(document.querySelector(s)).display;
    const r = document.querySelector('#preview-wrap').getBoundingClientRect();
    return {panel: document.body.dataset.panel, title: document.title, topbar: cs('#topbar'), sidebar: cs('#sidebar'), insp: cs('#inspector'), tl: cs('#timeline-wrap'),
      wrapW: Math.round(r.width), wrapH: Math.round(r.height), winW: window.innerWidth, winH: window.innerHeight, playVisible: cs('#btn-play') !== 'none'};
  })()`);
  check("preview panel shows only preview canvas full-window", layout.preview.panel === "preview" && layout.preview.topbar === "none" && layout.preview.sidebar === "none" && layout.preview.insp === "none" && layout.preview.tl === "none" && layout.preview.wrapW >= layout.preview.winW - 2 && layout.preview.wrapH >= layout.preview.winH - 2 && layout.preview.playVisible, layout.preview);
  layout.timeline = await timeline.eval(`(() => {
    const cs = (s) => getComputedStyle(document.querySelector(s)).display;
    const r = document.querySelector('#timeline-wrap').getBoundingClientRect();
    const sc = document.querySelector('#timeline-scroll').getBoundingClientRect();
    return {panel: document.body.dataset.panel, topbar: cs('#topbar'), sidebar: cs('#sidebar'), center: cs('#center'), insp: cs('#inspector'),
      w: Math.round(r.width), h: Math.round(r.height), winW: window.innerWidth, winH: window.innerHeight, scrollH: Math.round(sc.height),
      bars: document.querySelectorAll('#tl-rows .tl-bar').length, resizer: cs('#timeline-resizer')};
  })()`);
  check("timeline panel shows only full-height timeline", layout.timeline.panel === "timeline" && layout.timeline.topbar === "none" && layout.timeline.sidebar === "none" && layout.timeline.center === "none" && layout.timeline.insp === "none" && layout.timeline.w >= layout.timeline.winW - 2 && layout.timeline.h >= layout.timeline.winH - 2 && layout.timeline.scrollH > 200 && layout.timeline.bars >= 5, layout.timeline);
  layout.inspector = await inspector.eval(`(() => {
    const cs = (s) => getComputedStyle(document.querySelector(s)).display;
    const r = document.querySelector('#inspector').getBoundingClientRect();
    const body = document.querySelector('#inspector-body');
    return {panel: document.body.dataset.panel, topbar: cs('#topbar'), sidebar: cs('#sidebar'), center: cs('#center'), tl: cs('#timeline-wrap'),
      w: Math.round(r.width), h: Math.round(r.height), winW: window.innerWidth, winH: window.innerHeight,
      bodyVisible: cs('#inspector-body') !== 'none', hasName: !!document.querySelector('#inspector-body input.event-name')};
  })()`);
  check("inspector panel shows only full-window parameter editor", layout.inspector.panel === "inspector" && layout.inspector.topbar === "none" && layout.inspector.tl === "none" && layout.inspector.center === "none" && layout.inspector.sidebar === "none" && layout.inspector.w >= layout.inspector.winW - 2 && Math.abs(layout.inspector.h - layout.inspector.winH) <= 2 && layout.inspector.bodyVisible && layout.inspector.hasName, layout.inspector);

  // ---------- selection sync: click a different bar in timeline -> inspector & preview follow
  const selRes = await timeline.eval(`(async () => {
    const bars = [...document.querySelectorAll('#tl-rows .tl-bar')];
    const target = bars.find(b => b.dataset.evId !== state.selectedId) || bars[0];
    const id = target.dataset.evId; const r = target.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX: r.left + 12, clientY: r.top + 10, pointerId: 21}));
    window.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX: r.left + 12, clientY: r.top + 10, pointerId: 21}));
    await new Promise(r => setTimeout(r, 300));
    return {id, name: state.project.events.find(e => e.id === id)?.name};
  })()`);
  await sleep(300);
  const selSync = {
    inspector: await inspector.eval(`({sel: state.selectedId, nameInput: document.querySelector('#inspector-body input.event-name')?.value})`),
    preview: await preview.eval(`state.selectedId`),
    main: await main.eval(`state.selectedId`),
  };
  check("timeline selection syncs to inspector/preview/main", selRes.id && selSync.inspector.sel === selRes.id && selSync.inspector.nameInput === selRes.name && selSync.preview === selRes.id && selSync.main === selRes.id, {selRes, selSync});

  // ---------- inspector edit syncs project to other windows
  await inspector.eval(`(() => { const el = document.querySelector('#inspector-body input.event-name'); el.value = '跨窗口测试事件'; el.dispatchEvent(new Event('input', {bubbles:true})); return true; })()`);
  await sleep(1100);
  const editSync = {};
  for (const [name, p] of [["preview", preview], ["timeline", timeline], ["main", main]]) {
    editSync[name] = await p.eval(`state.project.events.find(e => e.id === ${JSON.stringify(selRes.id)})?.name`);
  }
  check("inspector edit propagates via storage sync", editSync.preview === "跨窗口测试事件" && editSync.timeline === "跨窗口测试事件" && editSync.main === "跨窗口测试事件", editSync);

  // ---------- timeline vertical + horizontal drag syncs to preview & inspector
  const dragRes = await timeline.eval(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const bar = document.querySelector('.tl-bar[data-ev-id="' + state.selectedId + '"]');
    const id = state.selectedId; const item = state.project.events.find(e => e.id === id);
    const before = {time: item.time, row: Math.round((parseFloat(bar.style.top) - 5) / 36)};
    const r = bar.getBoundingClientRect(); const cx = r.left + 20, cy = r.top + 10;
    bar.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX: cx, clientY: cy, pointerId: 22}));
    bar.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX: cx + 48, clientY: cy + 36, pointerId: 22}));
    bar.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX: cx + 48, clientY: cy + 36, pointerId: 22}));
    await sleep(900);
    return {id, before, after: {time: item.time, lane: item.lane}, bars: document.querySelectorAll('#tl-rows .tl-bar').length};
  })()`);
  await sleep(600);
  const dragSync = {
    preview: await preview.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(selRes.id)}); return {time: e?.time, lane: e?.lane}; })()`),
    inspector: await inspector.eval(`(() => ({timeInput: document.querySelector('#inspector-body [data-bind="time"]')?.value, sel: state.selectedId}))()`),
    main: await main.eval(`(() => { const e = state.project.events.find(e => e.id === ${JSON.stringify(selRes.id)}); return {time: e?.time, lane: e?.lane}; })()`),
  };
  check("timeline drag (time+lane) syncs to other windows", Math.abs(dragRes.after.time - (dragRes.before.time + 1)) < 0.11 && dragRes.after.lane === dragRes.before.row + 1 && Math.abs(dragSync.preview.time - dragRes.after.time) < 1e-6 && dragSync.preview.lane === dragRes.after.lane && dragSync.main.lane === dragRes.after.lane && Math.abs(Number(dragSync.inspector.timeInput) - dragRes.after.time) < 1e-6, {dragRes, dragSync});

  // ---------- seek sync from timeline ruler -> preview & main
  const seekRes = await timeline.eval(`(async () => {
    const ruler = document.querySelector('#tl-ruler'); const r = ruler.getBoundingClientRect();
    const x = r.left + 240;
    ruler.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX: x, clientY: r.top + 8, pointerId: 23}));
    ruler.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, clientX: x, clientY: r.top + 8, pointerId: 23}));
    await new Promise(r => setTimeout(r, 250));
    return state.currentTime;
  })()`);
  await sleep(250);
  const seekSync = { preview: await preview.eval(`state.currentTime`), main: await main.eval(`state.currentTime`) };
  check("timeline ruler seek syncs to preview/main", seekRes > 3 && Math.abs(seekSync.preview - seekRes) < 0.2 && Math.abs(seekSync.main - seekRes) < 0.2, {seekRes, seekSync});

  // ---------- playback sync: play in preview -> timeline & main follow playhead; pause stops all
  await preview.send("Page.bringToFront");
  await sleep(200);
  await preview.eval(`document.querySelector('#btn-play').click()`);
  await sleep(900);
  const playState = {
    preview: await preview.eval(`({playing: state.playing, t: state.currentTime, role: state.playbackRole})`),
    timeline: await timeline.eval(`({playing: state.playing, t: state.currentTime, role: state.playbackRole, label: document.querySelector('#time-label').textContent, headLeft: parseFloat(document.querySelector('#tl-playhead').style.left)})`),
    main: await main.eval(`({playing: state.playing, t: state.currentTime, role: state.playbackRole})`),
  };
  check("preview play drives timeline/main playback in sync", playState.preview.playing && playState.preview.role === "driver" && playState.timeline.playing && playState.timeline.t > seekRes + 0.4 && Math.abs(playState.timeline.t - playState.preview.t) < 0.35 && playState.main.playing && Math.abs(playState.main.t - playState.preview.t) < 0.35 && playState.timeline.headLeft > 0, playState);
  // pause from timeline window? timeline has hidden #btn-play button; call click via JS? Test pause from main window (follower) to verify pause propagates to driver
  await main.eval(`document.querySelector('#btn-play').click()`);
  await sleep(350);
  const pauseState = {
    preview: await preview.eval(`({playing: state.playing, role: state.playbackRole})`),
    timeline: await timeline.eval(`state.playing`),
    main: await main.eval(`state.playing`),
  };
  check("pause from follower window stops driver & all windows", pauseState.preview.playing === false && pauseState.timeline === false && pauseState.main === false, pauseState);

  // ---------- dockable panel manager (replaces old popup multi-window modal)
  await main.eval(`document.querySelector('#btn-multi').click()`);
  await sleep(150);
  const modalInfo = await main.eval(`({visible: !document.querySelector('#modal-windows').classList.contains('hidden'), rows: [...document.querySelectorAll('#dock-manager-list .dock-manager-row')].map(r => r.dataset.dockRow + ':' + r.querySelector('.state').innerText), reset: !!document.querySelector('#btn-dock-reset')})`);
  check("panel manager modal opens with 4 panels & reset", modalInfo.visible && modalInfo.rows.length === 4 && modalInfo.rows.every(x => x.endsWith('已停靠')) && modalInfo.reset, modalInfo);
  const beforeTargets = (await jsonList()).length;
  await main.eval(`document.querySelector('#dock-manager-list [data-dock-mgr-action="float"][data-panel="inspector"]').click()`);
  await sleep(300);
  const floatState = await main.eval(`({floating: state.dock.inspector.floating, parent: document.querySelector('#panel-inspector').parentElement.id, modalStillOpen: !document.querySelector('#modal-windows').classList.contains('hidden'), row: document.querySelector('#dock-manager-list .dock-manager-row[data-dock-row="inspector"] .state').innerText})`);
  await sleep(300);
  const afterTargets = (await jsonList()).length;
  check("panel manager floats panel in-app without opening new web pages", floatState.floating && floatState.parent === "float-layer" && floatState.modalStillOpen && afterTargets === beforeTargets, { floatState, beforeTargets, afterTargets });
  await main.eval(`document.querySelector('#dock-manager-list [data-dock-mgr-action="dock"][data-panel="inspector"]').click()`);
  await sleep(250);
  await main.eval(`document.querySelector('#modal-windows [data-close]').click()`);
  await sleep(100);
  const dockBack = await main.eval(`({modalHidden: document.querySelector('#modal-windows').classList.contains('hidden'), floating: state.dock.inspector.floating, parent: document.querySelector('#panel-inspector').parentElement.id})`);
  check("panel docks back and manager modal closes", dockBack.modalHidden && !dockBack.floating && dockBack.parent === "dock-columns", dockBack);

  for (const [name, p] of Object.entries(pages)) allErrors.push(...p.errors.map((e) => name + ": " + e));
  console.log("ERRORS:", JSON.stringify(allErrors));
  if (allErrors.length) process.exitCode = 1;
  console.log("SUMMARY:", results.filter(Boolean).length + "/" + results.length + " checks passed");
} catch (e) {
  console.error("TEST FAILED:", e);
  console.log("ERRORS:", JSON.stringify(allErrors));
  process.exitCode = 1;
} finally {
  try { browserCdp?.ws?.close(); } catch (e) {}
  try { edge.kill(); } catch (e) {}
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exit(process.exitCode || 0);
}
