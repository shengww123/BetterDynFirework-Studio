// Tests: drag firework endpoints in preview (single, multi-select, view axes, inspector sync, undo).
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9244; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-ep-"));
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
    const vm = document.getElementById('view-mode'); vm.value = 'xy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    seekTo(0);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    const e1 = state.project.events[0];
    // force fixed endpoint for exact assertions
    const rm = document.querySelector('#inspector-body [data-bind="random.end_mode"]');
    rm.value = 'fixed'; rm.dispatchEvent(new Event('change', { bubbles: true }));
    return { id: e1.id, end: [...e1.end] };
  })()`);
  // wait resolve & draw
  await sleep(500);
  const single = await ev(`(async () => {
    drawPreviewFrame();
    const es = state.endScreen.find(p => p.id === ${JSON.stringify(setup.id)});
    const proj = computeProjection();
    const canvas = document.getElementById('preview');
    const rect = canvas.getBoundingClientRect();
    const x = rect.left + es.x, y = rect.top + es.y;
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 41, pointerType: 'mouse', bubbles: true, cancelable: true });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    const hadDrag = !!state.endDrag;
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + 60, y - 30)));
    const mid = { evEnd: [...state.project.events[0].end], resolvedEnd: [...state.resolvedById[${JSON.stringify(setup.id)}].end] };
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + 60, y - 30)));
    await new Promise(r => setTimeout(r, 500));
    const e1 = state.project.events[0];
    const insEnd = [0,1,2].map(i => document.querySelector('#inspector-body [data-bind="end.' + i + '"]')?.value);
    return { hadDrag, scale: proj.scale, before: ${JSON.stringify(setup.end)}, mid, end: [...e1.end], resolvedEnd: [...state.resolvedById[e1.id].end], insEnd, dragCleared: !state.endDrag, sel: state.selectedId === e1.id };
  })()`);
  const dxExpected = 60 / single.scale, dyExpected = 30 / single.scale;
  check("dragging endpoint selects event and enters endpoint drag state", single.hadDrag && single.sel && single.dragCleared, { hadDrag: single.hadDrag, sel: single.sel });
  check("dragging endpoint updates base end along visible axes (X, Y), not Z", Math.abs((single.end[0] - single.before[0]) - dxExpected) < 0.05 && Math.abs((single.end[1] - single.before[1]) - dyExpected) < 0.05 && single.end[2] === single.before[2], { before: single.before, end: single.end, dxExpected, dyExpected });
  check("resolved endpoint and inspector inputs follow drag", Math.abs(single.resolvedEnd[0] - single.end[0]) < 0.02 && Math.abs(single.resolvedEnd[1] - single.end[1]) < 0.02 && Number(single.insEnd[0]) === single.end[0] && Number(single.insEnd[1]) === single.end[1], { resolved: single.resolvedEnd, insEnd: single.insEnd });
  check("mid-drag preview endpoint updates immediately", Math.abs(single.mid.evEnd[0] - single.before[0]) > 1 && Math.abs(single.mid.resolvedEnd[0] - single.mid.evEnd[0]) < 0.05, single.mid);

  // undo single drag
  const undoRes = await ev(`(() => { doUndo(); const e1 = state.project.events[0]; return { end: [...e1.end], before: ${JSON.stringify(setup.end)} }; })()`);
  check("undo restores endpoint", JSON.stringify(undoRes.end) === JSON.stringify(undoRes.before), undoRes);

  // multi-select drag: add second event, select both, drag second endpoint -> both shift together
  const multi = await ev(`(async () => {
    seekTo(2.0);
    document.querySelector('.tpl-card[data-tpl-id="double_layer"]').click();
    const evs = state.project.events;
    const [e1, e2] = evs;
    const rm = document.querySelector('#inspector-body [data-bind="random.end_mode"]');
    rm.value = 'fixed'; rm.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    setMultiEventSelection([e1.id, e2.id], e2.id); renderInspector(); renderTimeline();
    await new Promise(r => setTimeout(r, 100));
    drawPreviewFrame();
    const before1 = [...e1.end], before2 = [...e2.end];
    const es = state.endScreen.find(p => p.id === e2.id);
    const proj = computeProjection();
    const canvas = document.getElementById('preview');
    const rect = canvas.getBoundingClientRect();
    const x = rect.left + es.x, y = rect.top + es.y;
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 42, pointerType: 'mouse', bubbles: true, cancelable: true });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + 40, y)));
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + 40, y)));
    await new Promise(r => setTimeout(r, 400));
    return { ids: state.endDrag ? [] : [...state.selectedEventIds], before1, before2, after1: [...e1.end], after2: [...e2.end], dxExpected: 40 / proj.scale };
  })()`);
  const d1 = multi.after1[0] - multi.before1[0], d2 = multi.after2[0] - multi.before2[0];
  check("multi-selected endpoints move together when dragging one", multi.ids.length === 2 && Math.abs(d1 - multi.dxExpected) < 0.05 && Math.abs(d2 - multi.dxExpected) < 0.05 && multi.after1[1] === multi.before1[1] && multi.after2[1] === multi.before2[1], { d1, d2, dxExpected: multi.dxExpected });

  // undo restores both
  const undoMulti = await ev(`(() => { doUndo(); const [e1, e2] = state.project.events; return { a1: [...e1.end], a2: [...e2.end] }; })()`);
  check("undo restores multi endpoint drag", JSON.stringify(undoMulti.a1) === JSON.stringify(multi.before1) && JSON.stringify(undoMulti.a2) === JSON.stringify(multi.before2), undoMulti);

  // Z-Y view: drag endpoint modifies Z/Y, X stays
  const zy = await ev(`(async () => {
    const vm = document.getElementById('view-mode'); vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    const e1 = state.project.events[0];
    setSingleEventSelection(e1.id); renderInspector(); renderTimeline();
    await new Promise(r => setTimeout(r, 100));
    drawPreviewFrame();
    const before = [...e1.end];
    const es = state.endScreen.find(p => p.id === e1.id);
    const proj = computeProjection();
    const canvas = document.getElementById('preview');
    const rect = canvas.getBoundingClientRect();
    const x = rect.left + es.x, y = rect.top + es.y;
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 43, pointerType: 'mouse', bubbles: true, cancelable: true });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + 50, y - 20)));
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + 50, y - 20)));
    await new Promise(r => setTimeout(r, 300));
    return { before, after: [...e1.end], dx: 50 / proj.scale, dy: 20 / proj.scale };
  })()`);
  check("Z-Y view drag changes Z & Y only, X unchanged", Math.abs((zy.after[2] - zy.before[2]) - zy.dx) < 0.05 && Math.abs((zy.after[1] - zy.before[1]) - zy.dy) < 0.05 && zy.after[0] === zy.before[0], zy);

  check("no page errors", errors.length === 0, errors.slice(0, 3));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
