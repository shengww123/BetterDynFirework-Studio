// Tests: first-launch empty project; clean show preview overlay; standalone ?panel=show page without points/lines/grid.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9248; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-show-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let browser; const pending = new Map(); let id = 0; const errors = [];
class CDP {
  constructor(u) { this.u = u; this.id = 0; this.p = new Map(); }
  async open() { this.ws = new WebSocket(this.u); await new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; }); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const p = this.p.get(m.id); this.p.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); }; }
  send(method, params = {}) { return new Promise((res, rej) => { const n = ++this.id; this.p.set(n, { res, rej }); this.ws.send(JSON.stringify({ id: n, method, params })); }); }
  async ev(expr) { const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  async wait(expr, t = 12000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await this.ev(expr)) return true; } catch (e) {} await sleep(120); } return false; }
}
const list = async () => await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
let passed = 0, failed = 0;
const check = (n, ok, d) => { console.log((ok ? "PASS " : "FAIL ") + n + (d !== undefined ? " :: " + JSON.stringify(d) : "")); ok ? passed++ : failed++; };
async function newPage(url) { const r = await browser.send("Target.createTarget", { url: "about:blank" }); for (let i = 0; i < 80; i++) { const t = (await list()).find((x) => x.id === r.targetId); if (t?.webSocketDebuggerUrl) { const p = new CDP(t.webSocketDebuggerUrl); await p.open(); await p.send("Runtime.enable"); await p.send("Page.enable"); await p.send("Page.navigate", { url }); return p; } await sleep(100); } throw new Error("no page"); }
try {
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  browser = new CDP(ver.webSocketDebuggerUrl); await browser.open();

  // 1. fresh profile -> empty project (no demo events in timeline)
  const main = await newPage(URL_BASE);
  await main.wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await sleep(400);
  const empty = await main.ev(`({events: state.project.events.length, pads: (state.project.launch_points||[]).length, bars: document.querySelectorAll('#tl-rows .tl-bar').length, resolvedEvents: state.resolved?.events?.length, name: state.project.name, inspectorEmpty: !document.querySelector('#inspector-empty').classList.contains('hidden')})`);
  check("first launch Studio has empty timeline/project", empty.events === 0 && empty.pads === 0 && empty.bars === 0 && empty.resolvedEvents === 0 && empty.inspectorEmpty, empty);
  // example button still loads demo
  await main.ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`);
  await sleep(700);
  const demo = await main.ev(`({events: state.project.events.length, bars: document.querySelectorAll('#tl-rows .tl-bar').length, resolved: state.resolved?.events?.length})`);
  check("example button still loads demo show", demo.events === 5 && demo.bars === 5 && demo.resolved === 5, demo);

  // 2. overlay preview: full show clean player
  await main.ev(`seekTo(1.0); document.querySelector('#btn-show-preview').click(); true`);
  await sleep(300);
  const overlay0 = await main.ev(`({visible: !document.querySelector('#show-layer').classList.contains('hidden'), active: state.showActive, mode: state.showMode, playing: state.playing, view: state.showViewMode, t: state.currentTime, controls: !!document.querySelector('#show-controls'), canvasW: document.querySelector('#show-canvas').width, canvasH: document.querySelector('#show-canvas').height, timeText: document.querySelector('#show-time').textContent})`);
  check("show preview overlay opens full-window clean player and autoplays", overlay0.visible && overlay0.active && overlay0.mode === "overlay" && overlay0.playing && overlay0.t < 1.2 && overlay0.canvasW > 1000 && overlay0.canvasH > 600 && overlay0.controls, overlay0);
  await sleep(700);
  const overlayT = await main.ev(`state.currentTime`);
  check("overlay playback advances time", overlayT > overlay0.t + 0.35, { from: overlay0.t, to: overlayT });
  // seek near first burst (comp_willow at ~2.4s) and check canvas actually has fireworks pixels
  await main.ev(`seekShow(2.35); true`);
  await sleep(750);
  const lit = await main.ev(`(() => { const c = document.querySelector('#show-canvas'); const ctx = c.getContext('2d'); const d = ctx.getImageData(0,0,c.width,c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] + d[i+1] + d[i+2] > 160) n++; return { lit: n, total: d.length/16, t: state.currentTime }; })()`);
  check("overlay renders firework particles on clean canvas", lit.lit > 5, lit);
  // pause via control & space, restart, progress, loop, view
  const ctrl1 = await main.ev(`(async () => {
    document.querySelector('#show-play').click();
    const paused = { playing: state.playing, btn: document.querySelector('#show-play').textContent };
    document.querySelector('#show-play').click();
    const resumed = state.playing;
    const end = showEndTime();
    const prog = document.querySelector('#show-progress'); prog.value = '500'; prog.dispatchEvent(new Event('input', { bubbles: true }));
    const half = state.currentTime;
    const loop = document.querySelector('#show-loop'); loop.checked = true; loop.dispatchEvent(new Event('change', { bubbles: true }));
    const view = document.querySelector('#show-view'); view.value = 'zy'; view.dispatchEvent(new Event('change', { bubbles: true }));
    return { paused, resumed, end, half, loop: state.showLoop, view: state.showViewMode };
  })()`);
  check("show player controls pause/play/seek/loop/view work", ctrl1.paused.playing === false && ctrl1.resumed === true && Math.abs(ctrl1.half - ctrl1.end * 0.5) < 0.15 && ctrl1.loop === true && ctrl1.view === "zy", ctrl1);
  // exit via Esc restores editor
  await main.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); true`);
  await sleep(300);
  const exited = await main.ev(`({hidden: document.querySelector('#show-layer').classList.contains('hidden'), active: state.showActive, playing: state.playing, t: state.currentTime, editorVisible: getComputedStyle(document.querySelector('#workspace')).display !== 'none'})`);
  check("Esc closes overlay and returns to editor at previous time", exited.hidden && !exited.active && !exited.playing && Math.abs(exited.t - 1.0) < 0.1 && exited.editorVisible, exited);

  // 3. standalone ?panel=show page: clean render without grid / trajectory lines / marker points
  const showPage = await newPage(URL_BASE + "?panel=show");
  await showPage.wait(`typeof state!=="undefined" && document.readyState==="complete" && document.body.dataset.panel === "show"`);
  // wait resolve + autoplay start
  const started = await showPage.wait(`state.playing === true && state.resolved && state.resolved.events.length === 5`, 8000);
  await sleep(400);
  const layerInfo = await showPage.ev(`(() => { const cs = s => getComputedStyle(document.querySelector(s)).display; return { panel: document.body.dataset.panel, topbar: cs('#topbar'), workspace: cs('#workspace'), floatLayer: cs('#float-layer'), showDisplay: cs('#show-layer'), playing: state.playing, mode: state.showMode, active: state.showActive, canvasW: document.querySelector('#show-canvas').width, canvasH: document.querySelector('#show-canvas').height, padScreen: state.padScreen.length, endScreen: state.endScreen.length }; })()`);
  check("standalone show page autoplays with editor UI hidden", started && layerInfo.panel === "show" && layerInfo.topbar === "none" && layerInfo.workspace === "none" && layerInfo.floatLayer === "none" && layerInfo.showDisplay === "flex" && layerInfo.playing && layerInfo.mode === "page" && layerInfo.canvasW > 1000, layerInfo);
  // instrument grid/trajectory/pad draw calls after load; wait frames and verify counters stay zero
  const clean = await showPage.ev(`(async () => {
    window.__audit = { grid: 0, trajectories: 0, pads: 0, particles: 0 };
    const g = window.drawGrid, t = window.drawTrajectories, p = window.drawLaunchPoints, pa = window.drawParticles;
    window.drawGrid = function(...a){ window.__audit.grid++; return g.apply(this,a); };
    window.drawTrajectories = function(...a){ window.__audit.trajectories++; return t.apply(this,a); };
    window.drawLaunchPoints = function(...a){ window.__audit.pads++; return p.apply(this,a); };
    window.drawParticles = function(...a){ window.__audit.particles++; return pa.apply(this,a); };
    state.showIdleTimer && clearTimeout(state.showIdleTimer);
    seekShow(2.35);
    document.querySelector('#show-play').click(); // ensure playing
    if (!state.playing) document.querySelector('#show-play').click();
    await new Promise(r => setTimeout(r, 800));
    return { audit: window.__audit, padScreen: state.padScreen.length, endScreen: state.endScreen.length, playing: state.playing, t: state.currentTime };
  })()`);
  const showLit = await showPage.ev(`(() => { const c = document.querySelector('#show-canvas'); const ctx = c.getContext('2d'); const d = ctx.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=0;i<d.length;i+=16) if(d[i]+d[i+1]+d[i+2] > 160) n++; return n; })()`);
  check("clean page draws only particles (no grid, no trajectories, no launch-point markers)", clean.playing && clean.audit.particles > 5 && clean.audit.grid === 0 && clean.audit.trajectories === 0 && clean.audit.pads === 0 && clean.padScreen === 0 && clean.endScreen === 0 && showLit > 5, { clean, showLit });

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
