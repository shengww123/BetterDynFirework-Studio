// Tests: panels detach into real independent popup windows (movable to another monitor), dock back, close detection, layout fill, library panel window.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9250; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-detach-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let browser; const pending = new Map(); let id = 0; const errors = [];
class CDP {
  constructor(u) { this.u = u; this.id = 0; this.p = new Map(); }
  async open() { this.ws = new WebSocket(this.u); await new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; }); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const p = this.p.get(m.id); this.p.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); }; }
  send(method, params = {}) { return new Promise((res, rej) => { const n = ++this.id; this.p.set(n, { res, rej }); this.ws.send(JSON.stringify({ id: n, method, params })); }); }
  async ev(expr, userGesture = false) { const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, userGesture }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  async wait(expr, t = 12000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await this.ev(expr)) return true; } catch (e) {} await sleep(120); } return false; }
}
const list = async () => await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
async function attachTarget(targetId) { for (let i = 0; i < 80; i++) { const t = (await list()).find((x) => x.id === targetId); if (t?.webSocketDebuggerUrl) { const p = new CDP(t.webSocketDebuggerUrl); await p.open(); await p.send("Runtime.enable"); await p.send("Page.enable"); return p; } await sleep(100); } throw new Error("no target"); }
async function newPage(url) { const r = await browser.send("Target.createTarget", { url: "about:blank" }); const p = await attachTarget(r.targetId); await p.send("Page.navigate", { url }); return p; }
let passed = 0, failed = 0;
const check = (n, ok, d) => { console.log((ok ? "PASS " : "FAIL ") + n + (d !== undefined ? " :: " + JSON.stringify(d) : "")); ok ? passed++ : failed++; };
try {
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  browser = new CDP(ver.webSocketDebuggerUrl); await browser.open();
  const main = await newPage(URL_BASE);
  await main.wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete" && state.dockReady === true`);
  await main.ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`); await sleep(700);

  // 1. detach preview panel with trusted gesture -> real popup window
  const targetCount0 = (await list()).filter(t => t.type === "page").length;
  await main.ev(`document.querySelector('#panel-preview [data-dock-action="float"]').click(); true`, true);
  await sleep(900);
  const targets = (await list()).filter(t => t.type === "page");
  const popupTarget = targets.find(t => t.url.includes("panel=preview") && t.url.includes("detached=1"));
  const mainAfter = await main.ev(`(() => { const r = s => { const el = document.querySelector(s); const b = el.getBoundingClientRect(); return { w: Math.round(b.width), disp: getComputedStyle(el).display }; }; return { detached: state.dock.preview.detached, open: state.dock.preview.open, floating: state.dock.preview.floating, parent: document.querySelector('#panel-preview').parentElement.id, previewDisp: r('#panel-preview').disp, libW: r('#panel-library').w, inspW: r('#panel-inspector').w, cols: document.querySelector('#dock-columns').style.gridTemplateColumns, winHandle: !!state.dockWindows?.preview }; })()`);
  check("clicking panel button opens real independent popup window", !!popupTarget && targets.length === targetCount0 + 1 && mainAfter.detached === true && mainAfter.parent === "dock-columns" && mainAfter.previewDisp === "none" && mainAfter.libW > 500 && mainAfter.inspW > 500 && mainAfter.libW + mainAfter.inspW > 1200, { popup: popupTarget?.url, mainAfter, targetCount0, targets: targets.length });

  // 2. popup panel content works and shows detached bar / dock button
  const popup = await attachTarget(popupTarget.id);
  await popup.wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await sleep(500);
  const popupInfo = await popup.ev(`(() => { const cs = s => getComputedStyle(document.querySelector(s)).display; const bar = document.getElementById('detached-panel-bar'); const wrap = document.querySelector('#preview-wrap').getBoundingClientRect(); return { panel: document.body.dataset.panel, bar: !!bar, barText: bar?.innerText || '', barDisplay: bar ? getComputedStyle(bar).display : 'none', dockBtn: !!document.getElementById('detached-dock-back'), topbar: cs('#topbar'), sidebar: cs('#sidebar'), inspector: cs('#inspector'), tl: cs('#timeline-wrap'), wrapW: Math.round(wrap.width), wrapH: Math.round(wrap.height), winW: innerWidth, winH: innerHeight, events: state.project.events.length, resolved: state.resolved?.events?.length, detachedQuery: new URLSearchParams(location.search).get('detached') }; })()`);
  check("independent window shows only the panel + detached bar and dock control", popupInfo.panel === "preview" && popupInfo.bar && popupInfo.dockBtn && popupInfo.barText.includes("停靠回主界面") && popupInfo.barText.includes("预览监视器") && popupInfo.topbar === "none" && popupInfo.sidebar === "none" && popupInfo.inspector === "none" && popupInfo.tl === "none" && popupInfo.wrapW >= popupInfo.winW - 2 && popupInfo.wrapH >= popupInfo.winH - 40 && popupInfo.events === 5 && popupInfo.resolved === 5, popupInfo);

  // 3. dock back via button in popup -> main re-docks and popup closes
  await popup.ev(`document.getElementById('detached-dock-back').click(); true`, true);
  await sleep(900);
  const docked = await main.ev(`(() => { const el = document.querySelector('#panel-preview'); const b = el.getBoundingClientRect(); return { detached: state.dock.preview.detached, open: state.dock.preview.open, floating: state.dock.preview.floating, parent: el.parentElement.id, disp: getComputedStyle(el).display, w: Math.round(b.width), cols: document.querySelector('#dock-columns').style.gridTemplateColumns }; })()`);
  const popupStill = (await list()).filter(t => t.type === "page").some(t => t.id === popupTarget.id);
  check("clicking dock button in independent window docks panel back and closes popup", !docked.detached && docked.open && !docked.floating && docked.parent === "dock-columns" && docked.disp === "flex" && docked.w > 700 && docked.cols.startsWith("264px") && docked.cols.includes("420px") && !popupStill, { docked, popupStill });

  // 4. detach inspector, then close popup window via OS/target close -> main marks panel closed after polling
  const before2 = (await list()).filter(t => t.type === "page").length;
  await main.ev(`document.querySelector('#btn-multi').click(); true`);
  await sleep(150);
  await main.ev(`document.querySelector('#dock-manager-list [data-dock-mgr-action="float"][data-panel="inspector"]').click(); true`, true);
  await sleep(900);
  const pages2 = (await list()).filter(t => t.type === "page");
  const inspTarget = pages2.find(t => t.url.includes("panel=inspector") && t.url.includes("detached=1"));
  const inspMain = await main.ev(`({ detached: state.dock.inspector.detached, modalOpen: !document.querySelector('#modal-windows').classList.contains('hidden'), rowState: document.querySelector('#dock-manager-list .dock-manager-row[data-dock-row="inspector"] .state').innerText })`);
  check("panel manager detaches inspector into independent window and reflects status", !!inspTarget && pages2.length === before2 + 1 && inspMain.detached && inspMain.modalOpen && inspMain.rowState.includes("独立窗口"), { inspTarget: inspTarget?.url, inspMain });
  await main.ev(`document.querySelector('#modal-windows [data-close]').click(); true`);
  await browser.send("Target.closeTarget", { targetId: inspTarget.id });
  await sleep(1500);
  const closedByX = await main.ev(`({ open: state.dock.inspector.open, detached: state.dock.inspector.detached, floating: state.dock.inspector.floating, disp: getComputedStyle(document.querySelector('#panel-inspector')).display })`);
  check("closing independent window marks panel closed in main layout", closedByX.open === false && closedByX.detached === false && closedByX.disp === "none", closedByX);

  // 5. detach library panel (new ?panel=library mode)
  await main.ev(`document.querySelector('#btn-multi').click(); true`); await sleep(150);
  await main.ev(`document.querySelector('#dock-manager-list [data-dock-mgr-action="float"][data-panel="library"]').click(); true`, true);
  await sleep(900);
  const pages3 = (await list()).filter(t => t.type === "page");
  const libTarget = pages3.find(t => t.url.includes("panel=library") && t.url.includes("detached=1"));
  check("library panel can open as independent window", !!libTarget);
  let libInfo = null;
  if (libTarget) {
    const libPage = await attachTarget(libTarget.id);
    await libPage.wait(`typeof state!=="undefined" && document.readyState==="complete"`); await sleep(400);
    libInfo = await libPage.ev(`(() => { const cs = s => getComputedStyle(document.querySelector(s)).display; const sb = document.querySelector('#sidebar').getBoundingClientRect(); return { panel: document.body.dataset.panel, bar: !!document.getElementById('detached-panel-bar'), topbar: cs('#topbar'), preview: cs('#panel-preview'), tl: cs('#timeline-wrap'), sidebarW: Math.round(sb.width), sidebarH: Math.round(sb.height), winW: innerWidth, winH: innerHeight, cards: document.querySelectorAll('#tpl-list .tpl-card').length }; })()`);
    await browser.send("Target.closeTarget", { targetId: libTarget.id });
  }
  check("library independent window shows full-height template/launch point sidebar", libInfo && libInfo.panel === "library" && libInfo.bar && libInfo.topbar === "none" && libInfo.preview === "none" && libInfo.tl === "none" && libInfo.sidebarW >= libInfo.winW - 2 && libInfo.sidebarH >= libInfo.winH - 40 && libInfo.cards > 20, libInfo);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
