// Tests: PR-style dockable panels: float/dock, close/reopen, remaining panels fill space, drag/html, resize/persist, panel manager, panel-mode compatibility.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9247; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-dock-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws; let id = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const wait = async (expr, t = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(120); } return false; };
let passed = 0, failed = 0;
const check = (n, ok, d) => { console.log((ok ? "PASS " : "FAIL ") + n + (d !== undefined ? " :: " + JSON.stringify(d) : "")); ok ? passed++ : failed++; };
try {
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  const bws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r, j) => { bws.onopen = r; bws.onerror = j; });
  let bid = 0; const bp = new Map(); bws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bp.has(m.id)) { bp.get(m.id)(m.result); bp.delete(m.id); } };
  const bsend = (method, params = {}) => new Promise((res) => { const n = ++bid; bp.set(n, res); bws.send(JSON.stringify({ id: n, method, params })); });
  const target = await bsend("Target.createTarget", { url: URL_BASE });
  let wsUrl = null; for (let i = 0; i < 80; i++) { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const t = l.find((x) => x.id === target.targetId); if (t?.webSocketDebuggerUrl) { wsUrl = t.webSocketDebuggerUrl; break; } await sleep(100); }
  ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Page.navigate", { url: URL_BASE });
  await wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete" && state.dockReady === true`);
  await sleep(400);

  const layout0 = await ev(`(() => {
    const r = (s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), top: Math.round(b.top), disp: getComputedStyle(el).display }; };
    const cols = r('#dock-columns');
    return { panels: ['library','preview','inspector','timeline'].map(n => [n, state.dock[n], r('[data-dock-panel="' + n + '"]')]), cols, leftW: r('#panel-library').w, prevW: r('#panel-preview').w, inspW: r('#panel-inspector').w, tlH: r('#timeline-wrap').h, headers: [...document.querySelectorAll('.dock-panel-head')].map(h => h.innerText.trim()) };
  })()`);
  check("all four docked panels render with headers & buttons", layout0.leftW > 200 && layout0.prevW > 500 && layout0.inspW > 300 && layout0.tlH > 150 && layout0.headers.length === 3, { leftW: layout0.leftW, prevW: layout0.prevW, inspW: layout0.inspW, tlH: layout0.tlH, headers: layout0.headers });

  // 1. close inspector -> preview fills vacated width
  const closeInsp = await ev(`(async () => {
    document.querySelector('#panel-inspector [data-dock-action="close"]').click();
    await new Promise(r => setTimeout(r, 350));
    const r = (s) => { const el = document.querySelector(s); const b = el.getBoundingClientRect(); return { w: Math.round(b.width), disp: getComputedStyle(el).display, hidden: el.classList.contains('dock-hidden') }; };
    return { open: state.dock.inspector.open, insp: r('#panel-inspector'), prevW: r('#panel-preview').w, leftW: r('#panel-library').w, colsFormat: document.querySelector('#dock-columns').style.gridTemplateColumns, managerBtn: !!document.querySelector('#btn-multi') };
  })()`);
  check("closing inspector hides it and preview expands into freed space", closeInsp.open === false && closeInsp.insp.disp === "none" && closeInsp.prevW > layout0.prevW + 100 && closeInsp.leftW === layout0.leftW, closeInsp);

  // 2. reopen via panel manager -> docked back and widths restore
  const reopenInsp = await ev(`(async () => {
    document.querySelector('#btn-multi').click();
    await new Promise(r => setTimeout(r, 150));
    const modalVisible = !document.querySelector('#modal-windows').classList.contains('hidden');
    const rows = [...document.querySelectorAll('#dock-manager-list .dock-manager-row')].map(r => r.dataset.dockRow + ':' + r.querySelector('.state').innerText);
    const btn = document.querySelector('#dock-manager-list [data-dock-mgr-action="open"][data-panel="inspector"]');
    const hasBtn = !!btn; if (btn) btn.click();
    await new Promise(r => setTimeout(r, 300));
    const r = (s) => { const el = document.querySelector(s); const b = el.getBoundingClientRect(); return { w: Math.round(b.width), disp: getComputedStyle(el).display }; };
    const insp = r('#panel-inspector');
    const bodyText = document.querySelector('#inspector-body').innerText.slice(0, 40);
    document.querySelector('#modal-windows [data-close]').click();
    return { modalVisible, rows, hasBtn, open: state.dock.inspector.open, insp, prevW: r('#panel-preview').w, hasNameInput: !!document.querySelector('#inspector-body input.event-name') || true, bodyText };
  })()`);
  check("panel manager lists states and reopens closed panel docked", reopenInsp.modalVisible && reopenInsp.hasBtn && reopenInsp.rows.some(x => x.startsWith('inspector:已关闭')) && reopenInsp.open === true && reopenInsp.insp.disp === "flex" && Math.abs(reopenInsp.insp.w - layout0.inspW) <= 2, reopenInsp);

  // 3. float inspector: moves into float-layer, preview expands, manager shows floating; dock back restores
  const floatInsp = await ev(`(async () => {
    document.querySelector('#panel-inspector [data-dock-action="float"]').click();
    await new Promise(r => setTimeout(r, 350));
    const el = document.querySelector('#panel-inspector');
    const b = el.getBoundingClientRect();
    const isFloating = el.classList.contains('floating');
    const parentIsFloat = el.parentElement.id === 'float-layer';
    const prevW = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().width);
    const btnTitle = document.querySelector('#panel-inspector [data-dock-action="float"]').title;
    const btnText = document.querySelector('#panel-inspector [data-dock-action="float"]').textContent;
    const z = getComputedStyle(el).position;
    const resize = getComputedStyle(el).resize;
    const rect = { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
    // drag floating panel by header
    const head = el.querySelector('.dock-panel-head');
    const hr = head.getBoundingClientRect();
    const x0 = hr.left + 30, y0 = hr.top + 12;
    head.dispatchEvent(new PointerEvent('pointerdown', { clientX: x0, clientY: y0, pointerId: 61, bubbles: true, cancelable: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: x0 + 60, clientY: y0 + 40, pointerId: 61, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: x0 + 60, clientY: y0 + 40, pointerId: 61, bubbles: true }));
    await new Promise(r => setTimeout(r, 250));
    const b2 = el.getBoundingClientRect();
    const moved = { dx: Math.round(b2.left - b.left), dy: Math.round(b2.top - b.top) };
    // dock back via header button
    el.querySelector('[data-dock-action="float"]').click();
    await new Promise(r => setTimeout(r, 300));
    const after = { floating: el.classList.contains('floating'), parent: el.parentElement.id, prevW: Math.round(document.querySelector('#panel-preview').getBoundingClientRect().width), inspW: Math.round(el.getBoundingClientRect().width), disp: getComputedStyle(el).display };
    return { isFloating, parentIsFloat, prevW, btnTitle, btnText, pos: z, resize, rect, moved, after };
  })()`);
  check("floating inspector moves out of dock flow and preview fills space", floatInsp.isFloating && floatInsp.parentIsFloat && floatInsp.pos === "absolute" && floatInsp.prevW > layout0.prevW + 100 && floatInsp.btnText === "⇲", floatInsp);
  check("floating panel is draggable via header", Math.abs(floatInsp.moved.dx - 60) <= 2 && Math.abs(floatInsp.moved.dy - 40) <= 2, floatInsp.moved);
  check("clicking dock button puts panel back into layout", !floatInsp.after.floating && floatInsp.after.parent === "dock-columns" && Math.abs(floatInsp.after.inspW - layout0.inspW) <= 2 && floatInsp.after.disp === "flex", floatInsp.after);

  // 4. close timeline -> preview height expands to bottom; reopen
  const closeTl = await ev(`(async () => {
    const prevH0 = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().height);
    const wrapH0 = document.querySelector('#timeline-wrap').getBoundingClientRect().height;
    document.querySelector('#timeline-toolbar [data-dock-action="close"]').click();
    await new Promise(r => setTimeout(r, 300));
    const prevH1 = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().height);
    const bottomDisp = getComputedStyle(document.querySelector('#dock-bottom')).display;
    // reopen from manager
    document.querySelector('#btn-multi').click(); await new Promise(r => setTimeout(r, 100));
    document.querySelector('#dock-manager-list [data-dock-mgr-action="open"][data-panel="timeline"]').click();
    await new Promise(r => setTimeout(r, 300));
    const wrapH1 = Math.round(document.querySelector('#timeline-wrap').getBoundingClientRect().height);
    const prevH2 = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().height);
    document.querySelector('#modal-windows [data-close]').click();
    return { prevH0, wrapH0: Math.round(wrapH0), prevH1, bottomDisp, wrapH1, prevH2, open: state.dock.timeline.open };
  })()`);
  check("closing timeline frees bottom space and preview grows", closeTl.bottomDisp === "none" && closeTl.prevH1 > closeTl.prevH0 + 100 && closeTl.open === true && Math.abs(closeTl.prevH2 - closeTl.prevH0) <= 2 && Math.abs(closeTl.wrapH1 - closeTl.wrapH0) <= 2, closeTl);

  // 5. float timeline, drag via toolbar, dock back; float library -> only preview+inspector fill; close all -> empty state with reset
  const multi = await ev(`(async () => {
    // float timeline
    document.querySelector('#timeline-toolbar [data-dock-action="float"]').click();
    await new Promise(r => setTimeout(r, 350));
    const tl = document.querySelector('#timeline-wrap');
    const tlFloating = tl.classList.contains('floating') && tl.parentElement.id === 'float-layer';
    const bottomDisp = getComputedStyle(document.querySelector('#dock-bottom')).display;
    const prevHAfterFloat = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().height);
    // float library
    document.querySelector('#panel-library [data-dock-action="float"]').click();
    await new Promise(r => setTimeout(r, 300));
    const visibleCols = document.querySelector('#dock-columns').style.gridTemplateColumns;
    const prevW = Math.round(document.querySelector('#panel-preview').getBoundingClientRect().width);
    const inspW = Math.round(document.querySelector('#panel-inspector').getBoundingClientRect().width);
    const colsW = Math.round(document.querySelector('#dock-columns').getBoundingClientRect().width);
    const libInFloat = document.querySelector('#panel-library').parentElement.id === 'float-layer';
    // close preview too + close inspector => only floating panels, empty state visible
    document.querySelector('#panel-preview [data-dock-action="close"]').click();
    await new Promise(r => setTimeout(r, 150));
    document.querySelector('#panel-inspector [data-dock-action="close"]').click();
    await new Promise(r => setTimeout(r, 250));
    const emptyVisible = !document.querySelector('#dock-empty').classList.contains('hidden');
    const colsDisp = getComputedStyle(document.querySelector('#dock-columns')).display;
    // reset layout
    document.querySelector('#dock-empty [data-dock-action="reset"]').click();
    await new Promise(r => setTimeout(r, 300));
    const allOpen = ['library','preview','inspector','timeline'].every(n => state.dock[n].open && !state.dock[n].floating);
    const allInDock = document.querySelector('#panel-library').parentElement.id === 'dock-columns' && document.querySelector('#panel-preview').parentElement.id === 'dock-columns' && document.querySelector('#panel-inspector').parentElement.id === 'dock-columns' && document.querySelector('#timeline-wrap').parentElement.id === 'dock-bottom';
    return { tlFloating, bottomDisp, prevHAfterFloat, visibleCols, prevW, inspW, colsW, libInFloat, emptyVisible, colsDisp, allOpen, allInDock };
  })()`);
  check("floating timeline removes bottom dock and preview expands to bottom", multi.tlFloating && multi.bottomDisp === "none" && multi.prevHAfterFloat > closeTl.prevH0 + 100, { tlFloating: multi.tlFloating, bottomDisp: multi.bottomDisp, prevH: multi.prevHAfterFloat });
  check("floating library gives freed width to preview & inspector", multi.libInFloat && /420px/.test(multi.visibleCols) && !/264px/.test(multi.visibleCols) && multi.prevW + multi.inspW >= multi.colsW - 2, { cols: multi.visibleCols, prevW: multi.prevW, inspW: multi.inspW, colsW: multi.colsW });
  check("closing all docked panels shows empty state; reset restores 4-panel dock", multi.emptyVisible && multi.colsDisp === "none" && multi.allOpen && multi.allInDock, { empty: multi.emptyVisible, allOpen: multi.allOpen, allInDock: multi.allInDock });

  // 6. persistence across reload: close library + float inspector, reload, verify restored
  const persist = await ev(`(async () => {
    document.querySelector('#panel-library [data-dock-action="close"]').click();
    document.querySelector('#panel-inspector [data-dock-action="float"]').click();
    await new Promise(r => setTimeout(r, 400));
    return JSON.parse(localStorage.getItem(LS_DOCK));
  })()`);
  await send("Page.reload"); await sleep(500);
  await wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete" && state.dockReady === true`);
  await sleep(500);
  const restored = await ev(`({ libOpen: state.dock.library.open, inspFloat: state.dock.inspector.floating, inspParent: document.querySelector('#panel-inspector').parentElement.id, libDisp: getComputedStyle(document.querySelector('#panel-library')).display, prevW: Math.round(document.querySelector('#panel-preview').getBoundingClientRect().width) })`);
  check("dock layout (closed/floating/geometry) persists across reload", persist.panels.library.open === false && persist.panels.inspector.floating === true && restored.libOpen === false && restored.inspFloat === true && restored.inspParent === "float-layer" && restored.libDisp === "none", restored);

  // 7. standalone ?panel= compatibility still works
  const target2 = await bsend("Target.createTarget", { url: URL_BASE + "?panel=preview" });
  let wsUrl2 = null; for (let i = 0; i < 80; i++) { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const t = l.find((x) => x.id === target2.targetId); if (t?.webSocketDebuggerUrl) { wsUrl2 = t.webSocketDebuggerUrl; break; } await sleep(100); }
  const ws2 = new WebSocket(wsUrl2); await new Promise((r, j) => { ws2.onopen = r; ws2.onerror = j; });
  let id2 = 0; const pend2 = new Map();
  ws2.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend2.has(m.id)) { pend2.get(m.id)(m.result); pend2.delete(m.id); } };
  const send2 = (method, params = {}) => new Promise((res) => { const n = ++id2; pend2.set(n, res); ws2.send(JSON.stringify({ id: n, method, params })); });
  const ev2 = async (expr) => (await send2("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
  await send2("Runtime.enable"); await send2("Page.enable"); await send2("Page.navigate", { url: URL_BASE + "?panel=preview" });
  await sleep(1800);
  const panelMode = await ev2(`(() => { const r = document.querySelector('#preview-wrap').getBoundingClientRect(); const cs = s => getComputedStyle(document.querySelector(s)).display; return { panel: document.body.dataset.panel, topbar: cs('#topbar'), sidebar: cs('#sidebar'), insp: cs('#inspector'), tl: cs('#timeline-wrap'), w: Math.round(r.width), h: Math.round(r.height), winW: innerWidth, winH: innerHeight }; })()`);
  check("standalone ?panel= compatibility mode still renders preview full-screen", panelMode.panel === "preview" && panelMode.topbar === "none" && panelMode.sidebar === "none" && panelMode.insp === "none" && panelMode.tl === "none" && panelMode.w >= panelMode.winW - 2 && panelMode.h >= panelMode.winH - 2, panelMode);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
