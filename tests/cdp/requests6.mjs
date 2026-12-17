// Tests: view label cleanup, clear timeline + undo, no-confirm delete, 25-step undo, ray_fan UI (fan sweep axis/direction), parallel ray axis z.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9251; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-req6-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws; let id = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const wait = async (expr, t = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(120); } return false; };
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

  // 1. view label cleanup
  const viewLabels = await ev(`[...document.querySelectorAll('#view-mode option')].map(o => ({ v: o.value, t: o.textContent }))`);
  check("view option labels no longer say 九点排开", viewLabels.every(o => !o.t.includes("九点排开")) && viewLabels.find(o => o.v === "zy")?.t === "侧视 · 横Z / 纵Y", viewLabels);

  // 2. load demo, clear timeline button + undo restore
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`); await sleep(700);
  const clearRes = await ev(`(() => {
    const btn = document.getElementById('tl-clear');
    const before = state.project.events.length;
    btn.click();
    return { hasBtn: !!btn, btnText: btn?.textContent, before, after: state.project.events.length, bars: document.querySelectorAll('#tl-rows .tl-bar').length, undoLen: state.undoStack.length, pads: state.project.launch_points.length };
  })()`);
  check("clear timeline button empties all events (keeps pads) and is undoable", clearRes.hasBtn && clearRes.btnText.includes("清空时间轴") && clearRes.before === 5 && clearRes.after === 0 && clearRes.bars === 0 && clearRes.undoLen >= 1, clearRes);
  const clearUndo = await ev(`(async () => { doUndo(); await new Promise(r => setTimeout(r, 250)); return { events: state.project.events.length, bars: document.querySelectorAll('#tl-rows .tl-bar').length }; })()`);
  check("Ctrl+Z / undo restores cleared timeline", clearUndo.events === 5 && clearUndo.bars === 5, clearUndo);

  // 3. delete fireworks never asks confirm (inspector button, multi delete, keyboard Delete)
  const delRes = await ev(`(async () => {
    let confirmCalls = 0;
    const origConfirm = window.askConfirm;
    window.askConfirm = async () => { confirmCalls++; return true; };
    // single delete via inspector button
    setSingleEventSelection(state.project.events[0].id); renderInspector(); renderTimeline();
    document.querySelector('#inspector-body [data-action="delete-event"]').click();
    await new Promise(r => setTimeout(r, 180));
    const afterSingle = state.project.events.length;
    // multi delete via panel button
    const ids = state.project.events.slice(0, 2).map(e => e.id);
    setMultiEventSelection(ids, ids[1]); renderInspector(); renderTimeline();
    document.querySelector('#inspector-body [data-action="multi-delete"]').click();
    await new Promise(r => setTimeout(r, 180));
    const afterMulti = state.project.events.length;
    // keyboard Delete
    const id2 = state.project.events[0].id;
    setSingleEventSelection(id2); renderInspector(); renderTimeline();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
    await new Promise(r => setTimeout(r, 180));
    const afterKey = state.project.events.length;
    window.askConfirm = origConfirm;
    return { confirmCalls, afterSingle, afterMulti, afterKey };
  })()`);
  check("deleting fireworks (button / multi / Delete key) never shows confirm dialog", delRes.confirmCalls === 0 && delRes.afterSingle === 4 && delRes.afterMulti === 2 && delRes.afterKey === 1, delRes);

  // 4. undo supports at least 25 steps
  const undoRes = await ev(`(async () => {
    window.askConfirm = async () => true;
    document.querySelector('#btn-new').click();
    await new Promise(r => setTimeout(r, 150));
    const card = document.querySelector('.tpl-card[data-tpl-id="single_layer"]');
    for (let i = 0; i < 25; i++) { card.click(); await new Promise(r => setTimeout(r, 15)); }
    const added = state.project.events.length;
    const stackBefore = state.undoStack.length;
    for (let i = 0; i < 25; i++) doUndo();
    await new Promise(r => setTimeout(r, 200));
    return { added, stackBefore, left: state.project.events.length, stackAfter: state.undoStack.length };
  })()`);
  check("undo stack supports at least 25 consecutive undo steps", undoRes.added === 25 && undoRes.stackBefore >= 25 && undoRes.left === 0, undoRes);

  // 5. ray_fan (new 射线扫射 fan) UI: fields, same origin, axis z, rtl, sequential fan
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`); await sleep(200);
  const fanUi = await ev(`(async () => {
    const chip = [...document.querySelectorAll('.cat-chip')].find(c => c.dataset.cat === '射线扫射'); chip.click();
    await new Promise(r => setTimeout(r, 120));
    const names = [...document.querySelectorAll('#tpl-list .tpl-card')].map(c => ({ id: c.dataset.tplId, name: c.querySelector('.tpl-name').textContent }));
    document.querySelector('#tpl-list .tpl-card[data-tpl-id="ray_fan"]').click();
    await new Promise(r => setTimeout(r, 700));
    const e = state.project.events.at(-1);
    const has = k => !!document.querySelector('#inspector-body [data-bind="burst_params.' + k + '"]');
    const fields = { axis: has('sweep_axis'), mode: has('sweep_mode'), rays: has('rays'), fanAngle: has('fan_angle'), interval: has('ray_interval') };
    const set = (k, v) => { const el = document.querySelector('#inspector-body [data-bind="burst_params.' + k + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const setN = (k, v) => { const el = document.querySelector('#inspector-body [data-bind="burst_params.' + k + '"]'); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('sweep_axis', 'z'); set('sweep_mode', 'rtl'); setN('rays', 4); await new Promise(r => setTimeout(r, 500));
    const r = state.resolvedById[e.id];
    const beams = (r?.actions || []).filter(a => a.type === 'burst' && a.template === 'beam');
    return { names, fields, n: beams.length, samePos: beams.every(a => JSON.stringify(a.pos) === JSON.stringify(beams[0].pos)), ticks: beams.map(a => a.tick - r.burst_tick), hAngles: beams.map(a => a.params.horizontalAngle), vAngles: beams.map(a => a.params.verticalAngle), axisVal: e.burst_params.sweep_axis, modeVal: e.burst_params.sweep_mode };
  })()`);
  check("射线扫射 category lists 平行射线 + 射线扫射; ray_fan has axis/mode/rays/fan_angle controls", fanUi.names.length === 2 && fanUi.names.find(x => x.id === 'ray_sweep')?.name === '平行射线' && fanUi.names.find(x => x.id === 'ray_fan')?.name === '射线扫射' && fanUi.fields.axis && fanUi.fields.mode && fanUi.fields.rays && fanUi.fields.fanAngle, fanUi);
  check("ray_fan fires sequential fan beams from same origin, axis z & right->left", fanUi.n === 4 && fanUi.samePos && fanUi.axisVal === 'z' && fanUi.modeVal === 'rtl' && JSON.stringify(fanUi.ticks) === JSON.stringify([0, 2, 4, 6]) && JSON.stringify(fanUi.hAngles) === JSON.stringify([90, 90, -90, -90]) && JSON.stringify(fanUi.vAngles.map(v => Math.round(v*100)/100)) === JSON.stringify([45, 75, 75, 45]), fanUi);

  // 6. parallel ray axis z on selected ray_sweep event
  const parRes = await ev(`(async () => {
    document.querySelector('.tpl-card[data-tpl-id="ray_sweep"]').click(); await new Promise(r => setTimeout(r, 600));
    const e = state.project.events.at(-1);
    const set = (k, v) => { const el = document.querySelector('#inspector-body [data-bind="burst_params.' + k + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('sweep_axis', 'z'); set('sweep_mode', 'ltr'); await new Promise(r => setTimeout(r, 500));
    const r = state.resolvedById[e.id]; const beams = (r?.actions || []).filter(a => a.type === 'burst' && a.template === 'beam');
    return { n: beams.length, zAsc: beams.every((a,i) => i === 0 || a.pos[2] > beams[i-1].pos[2]), xSame: beams.every(a => a.pos[0] === beams[0].pos[0]), h: beams[0].params.horizontalAngle };
  })()`);
  check("平行射线 supports Z axis left-to-right layout", parRes.n === 9 && parRes.zAsc && parRes.xSame && parRes.h === 90, parRes);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
