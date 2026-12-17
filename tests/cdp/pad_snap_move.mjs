// Tests: launch point horizontal snapping (Alt bypass), pad move shifts attached endpoints, move modal anchor pad selection.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9246; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-snap-"));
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
  await wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`);
  await sleep(300);
  const setup = await ev(`(() => {
    const vm = document.getElementById('view-mode'); vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#btn-pad-manage').click();
    const set=(id,v)=>{const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true}));};
    set('pad-batch-count','3'); set('pad-batch-spacing','10'); set('pad-batch-x','0'); set('pad-batch-y','64'); set('pad-batch-z','-10'); set('pad-batch-prefix','P');
    document.querySelector('#btn-pad-batch-generate').click();
    document.querySelector('#modal-pads [data-close="modal-pads"]').click();
    const pads = state.project.launch_points;
    const add = (pi, tpl, t) => { document.querySelector('.pad-chip[data-pad-id="' + pads[pi].id + '"]').click(); seekTo(t); document.querySelector('.tpl-card[data-tpl-id="' + tpl + '"]').click(); return state.project.events[state.project.events.length-1].id; };
    window.__s = { e1: add(0,'single_layer',0), e2: add(1,'double_layer',1) };
    drawPreviewFrame();
    return { pads: pads.map(p => ({id:p.id,name:p.name,pos:[...p.pos]})), e1: { id: window.__s.e1, start: [...state.project.events[0].start], end: [...state.project.events[0].end] }, e2: { id: window.__s.e2, start: [...state.project.events[1].start], end: [...state.project.events[1].end] } };
  })()`);
  check("setup pads along Z + events", setup.pads.length === 3 && setup.pads.every(p => p.pos[1] === 64 && p.pos[0] === 0), setup.pads);

  // 1. Alt bypass snapping
  const altRes = await ev(`(() => {
    drawPreviewFrame();
    const pad = state.project.launch_points[0];
    const ps = state.padScreen.find(p => p.id === pad.id);
    const canvas = document.getElementById('preview'); const rect = canvas.getBoundingClientRect();
    const x = rect.left + ps.x, y = rect.top + ps.y;
    const opt = (cx, cy, extra={}) => ({ clientX: cx, clientY: cy, pointerId: 51, pointerType: 'mouse', bubbles: true, cancelable: true, ...extra });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x - 20, y + 8, { altKey: true })));
    const pos = [...pad.pos];
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x - 20, y + 8, { altKey: true })));
    return { y: pos[1], z: pos[2], x: pos[0], guides: state.snapGuides.length };
  })()`);
  check("Alt disables snap so vertical jitter moves Y", altRes.y !== 64 && altRes.x === 0 && altRes.z < -10, altRes);
  await ev(`doUndo(); true`); await sleep(200);
  check("undo restores pad from Alt drag", await ev(`state.project.launch_points[0].pos[1] === 64 && state.project.launch_points[0].pos[2] === -10`));

  // 2. Normal drag snaps Y to horizontal line and moves event endpoints too
  const snapRes = await ev(`(async () => {
    await new Promise(r => setTimeout(r, 150));
    drawPreviewFrame();
    const pad = state.project.launch_points[0];
    const e1 = state.project.events.find(e => e.id === window.__s.e1);
    const beforePad = [...pad.pos], beforeEnd = [...e1.end], beforeStartOffset = [...e1.start_offset];
    const ps = state.padScreen.find(p => p.id === pad.id);
    const canvas = document.getElementById('preview'); const rect = canvas.getBoundingClientRect();
    const x = rect.left + ps.x, y = rect.top + ps.y;
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 52, pointerType: 'mouse', bubbles: true, cancelable: true });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x - 36, y + 7)));
    const mid = { pad: [...pad.pos], guides: clone(state.snapGuides), evEnd: [...e1.end], evStart: [...e1.start] };
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x - 36, y + 7)));
    await new Promise(r => setTimeout(r, 350));
    const afterPad = [...pad.pos], afterEnd = [...e1.end], afterStart = [...e1.start];
    const dPad = [afterPad[0]-beforePad[0], afterPad[1]-beforePad[1], afterPad[2]-beforePad[2]];
    const dEnd = [afterEnd[0]-beforeEnd[0], afterEnd[1]-beforeEnd[1], afterEnd[2]-beforeEnd[2]];
    return { beforePad, mid, afterPad, beforeEnd, afterEnd, dPad, dEnd, afterStart, ySnappedGuide: mid.guides.some(g => g.axis === 1 && g.value === 64), guidesCleared: state.snapGuides.length === 0, resolvedEnd: [...state.resolvedById[e1.id].end] };
  })()`);
  check("dragging pad near horizontal line snaps Y to 64 and shows guide", snapRes.afterPad[1] === 64 && snapRes.dPad[1] === 0 && snapRes.afterPad[2] < -10 && snapRes.ySnappedGuide && snapRes.guidesCleared, { before: snapRes.beforePad, mid: snapRes.mid, after: snapRes.afterPad, guide: snapRes.ySnappedGuide });
  check("moving pad shifts attached event start and end by same delta", JSON.stringify(snapRes.afterStart) === JSON.stringify(snapRes.afterPad) && Math.abs(snapRes.dEnd[2] - snapRes.dPad[2]) < 1e-6 && Math.abs(snapRes.dEnd[1] - 0) < 1e-6 && snapRes.afterEnd[1] === snapRes.beforeEnd[1], { dPad: snapRes.dPad, dEnd: snapRes.dEnd, afterEnd: snapRes.afterEnd, beforeEnd: snapRes.beforeEnd });
  check("preview resolved endpoint follows pad move", Math.abs(snapRes.resolvedEnd[2] - snapRes.afterEnd[2]) < 0.01, snapRes.resolvedEnd);

  // 3. Pad inspector coordinate edit moves endpoints too
  const inspMove = await ev(`(async () => {
    const pad = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + pad.id + '"]').click();
    const e1 = state.project.events.find(e => e.id === window.__s.e1);
    const bEnd = [...e1.end], bStart = [...e1.start];
    const inp = document.querySelector('#inspector-body [data-pad-bind="pos.2"]');
    inp.value = String(pad.pos[2] + 4); inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    return { bEnd, bStart, aEnd: [...e1.end], aStart: [...e1.start], pad: [...pad.pos] };
  })()`);
  check("editing pad coordinate via inspector moves endpoint too", Math.abs((inspMove.aEnd[2] - inspMove.bEnd[2]) - 4) < 1e-6 && Math.abs((inspMove.aStart[2] - inspMove.bStart[2]) - 4) < 1e-6 && inspMove.aStart[2] === inspMove.pad[2], inspMove);

  // 4. Global move modal: choose launch point anchor
  const anchorRes = await ev(`(async () => {
    const pads = state.project.launch_points;
    const p2 = pads[1];
    const before = { pads: pads.map(p => ({ id: p.id, pos: [...p.pos] })), evs: state.project.events.map(e => ({ id: e.id, start: [...e.start], end: [...e.end], pad: e.launch_point_id })) };
    document.querySelector('#btn-move').click();
    await new Promise(r => setTimeout(r, 100));
    const sel = document.getElementById('move-anchor-pad');
    const opts = [...sel.options].map(o => o.value);
    sel.value = p2.id; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const targetAfterSelect = [document.getElementById('move-tx').value, document.getElementById('move-ty').value, document.getElementById('move-tz').value].map(Number);
    const set = (id, v) => { const e = document.getElementById(id); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); };
    set('move-tx', 5); set('move-ty', 70); set('move-tz', -20);
    const previewText = document.getElementById('move-preview').innerText;
    document.getElementById('btn-move-apply').click();
    await new Promise(r => setTimeout(r, 400));
    const after = { pads: state.project.launch_points.map(p => ({ id: p.id, pos: [...p.pos] })), evs: state.project.events.map(e => ({ id: e.id, start: [...e.start], end: [...e.end], pad: e.launch_point_id })) };
    const oldP2 = before.pads.find(p => p.id === p2.id).pos;
    const delta = [5 - oldP2[0], 70 - oldP2[1], -20 - oldP2[2]];
    document.getElementById('btn-move').click();
    await new Promise(r => setTimeout(r, 100));
    document.getElementById('btn-move-undo').click();
    await new Promise(r => setTimeout(r, 300));
    const restored = { pads: state.project.launch_points.map(p => ({ id: p.id, pos: [...p.pos] })), evs: state.project.events.map(e => ({ id: e.id, start: [...e.start], end: [...e.end] })) };
    return { opts, targetAfterSelect, p2New: after.pads.find(p => p.id === p2.id).pos, delta, before, after, previewText, restored };
  })()`);
  check("move modal lists launch points as anchor options", anchorRes.opts.length === 4 && anchorRes.opts.includes(await ev(`state.project.launch_points[1].id`)), anchorRes.opts);
  check("selecting anchor pad sets target coords to that pad", JSON.stringify(anchorRes.targetAfterSelect) === JSON.stringify(anchorRes.before.pads.find(p => p.id === anchorRes.opts[1]).pos), anchorRes.targetAfterSelect);
  const p2Ok = anchorRes.p2New[0] === 5 && anchorRes.p2New[1] === 70 && anchorRes.p2New[2] === -20;
  const padsDeltaOk = anchorRes.before.pads.every(b => { const a = anchorRes.after.pads.find(x => x.id === b.id); const d = [a.pos[0]-b.pos[0], a.pos[1]-b.pos[1], a.pos[2]-b.pos[2]]; return Math.abs(d[0]-anchorRes.delta[0]) < 1e-6 && Math.abs(d[1]-anchorRes.delta[1]) < 1e-6 && Math.abs(d[2]-anchorRes.delta[2]) < 1e-6; });
  const evDeltaOk = anchorRes.before.evs.every((b, i) => { const a = anchorRes.after.evs[i]; const ds = [a.start[0]-b.start[0], a.start[1]-b.start[1], a.start[2]-b.start[2]]; const de = [a.end[0]-b.end[0], a.end[1]-b.end[1], a.end[2]-b.end[2]]; return [0,1,2].every(k => Math.abs(ds[k]-anchorRes.delta[k]) < 1e-6 && Math.abs(de[k]-anchorRes.delta[k]) < 1e-6); });
  check("global move places anchor pad at target and shifts all pads/events (start+end)", p2Ok && padsDeltaOk && evDeltaOk && anchorRes.previewText.includes("基准点") && anchorRes.previewText.includes("发射点"), { p2New: anchorRes.p2New, delta: anchorRes.delta, pad: anchorRes.previewText.slice(0,80) });
  const restoredOk = anchorRes.restored.pads.every((p, i) => JSON.stringify(p.pos) === JSON.stringify(anchorRes.before.pads[i].pos)) && anchorRes.restored.evs.every((e, i) => JSON.stringify(e.start) === JSON.stringify(anchorRes.before.evs[i].start) && JSON.stringify(e.end) === JSON.stringify(anchorRes.before.evs[i].end));
  check("undo last global move restores pads and event endpoints", restoredOk);

  check("no page errors", errors.length === 0, errors.slice(0, 3));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
