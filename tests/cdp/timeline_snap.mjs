// Tests: timeline column snapping (grid + burst alignment + Alt bypass), variable clip lengths & burst markers, multi-select interval editing with same-time group preservation.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9249; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-tlsnap-"));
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

  // 1. demo show bars: variable lengths by actual time + burst markers + column grid background
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`);
  await sleep(900);
  const barsInfo = await ev(`(() => {
    const bars = [...document.querySelectorAll('#tl-rows .tl-bar')];
    return {
      n: bars.length,
      widths: bars.map(b => Math.round(parseFloat(b.style.width))),
      bursts: document.querySelectorAll('#tl-rows .tl-bar .bar-burst').length,
      rowsBg: document.querySelector('#tl-rows').style.backgroundImage,
      rowsBgSize: document.querySelector('#tl-rows').style.backgroundSize,
      markerOffsets: bars.slice(0,3).map(b => { const m = b.querySelector('.bar-burst'); return { barW: parseFloat(b.style.width), markerLeft: parseFloat(m.style.left) }; })
    };
  })()`);
  const uniqW = [...new Set(barsInfo.widths)];
  check("timeline bars have different lengths based on actual time", barsInfo.n === 5 && uniqW.length >= 3 && barsInfo.bursts === barsInfo.n, { widths: barsInfo.widths, uniq: uniqW.length, bursts: barsInfo.bursts });
  check("timeline shows column grid lines and burst markers inside bars", /gradient/.test(barsInfo.rowsBg) && barsInfo.rowsBgSize.includes("px") && barsInfo.markerOffsets.every(m => m.markerLeft >= 0 && m.markerLeft <= m.barW), barsInfo.markerOffsets);

  // 2. fresh deterministic project with two same-duration events at t=0 and t=2
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`);
  await sleep(300);
  await ev(`(() => {
    const t1 = getTemplate('single_layer'), t2 = getTemplate('double_layer');
    const e1 = makeEventFromTemplate(t1, { time: 0 });
    const e2 = makeEventFromTemplate(t2, { time: 2 });
    e1.flight_mode = 'launch'; e2.flight_mode = 'launch';
    for (const e of [e1, e2]) { e.random.time_jitter = 0; e.random.flight_jitter = 0; e.random.burst_jitter = 0; e.random.end_mode = 'fixed'; e.flight.duration = 2.0; }
    e2.flight.duration = 1.5; // different flight time so only burst edges align (3.5s)
    state.project.events.push(e1, e2);
    setSingleEventSelection(e1.id); renderInspector(); renderTimeline(); scheduleResolve(); persistLocal();
  })()`);
  await sleep(500);

  // drag e1 so its burst is near e2 burst (4.0s); should snap burst-to-burst
  const snapRes = await ev(`(() => {
    const e1 = state.project.events[0], e2 = state.project.events[1];
    const t1 = eventTimes(e1), t2 = eventTimes(e2);
    const px = state.pxPerSec;
    const bar = document.querySelector('.tl-bar[data-ev-id="' + e1.id + '"]');
    const r = bar.getBoundingClientRect();
    const rawDx = (t2.burst - t1.burst) * px + 5;
    const cx = r.left + 12, cy = r.top + 12;
    bar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, pointerId: 71 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 71 }));
    const guide = document.getElementById('tl-snap-guide');
    const mid = { time: e1.time, guideVisible: !guide.classList.contains('hidden'), label: document.getElementById('tl-snap-label').textContent, guideLeft: parseFloat(guide.style.left) };
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 71 }));
    return { t1, t2, targetBurst: t2.burst, rawDx, mid, guideHiddenAfter: guide.classList.contains('hidden') };
  })()`);
  await sleep(600);
  const snapAfter = await ev(`(() => { const e1 = state.project.events[0], e2 = state.project.events[1]; const r1 = state.resolvedById[e1.id], r2 = state.resolvedById[e2.id]; return { time: e1.time, ticksDiff: Math.abs(r1.burst_tick - r2.burst_tick), r1burst: r1.burst_tick, r2burst: r2.burst_tick }; })()`);
  check("dragging near another event's burst shows snap guide and aligns burst time", snapRes.mid.guideVisible && snapRes.mid.label.includes("爆炸对齐") && snapRes.mid.label.includes("3.50") && snapRes.guideHiddenAfter && snapAfter.ticksDiff <= 1 && Math.abs(snapAfter.time - 1.5) < 0.06, { mid: snapRes.mid, after: snapAfter });

  // Alt bypass snapping
  const altRes = await ev(`(() => {
    const e1 = state.project.events[0], e2 = state.project.events[1];
    const t1 = eventTimes(e1), t2 = eventTimes(e2);
    const px = state.pxPerSec;
    const bar = document.querySelector('.tl-bar[data-ev-id="' + e1.id + '"]');
    const r = bar.getBoundingClientRect(); const cx = r.left + 12, cy = r.top + 12;
    const rawDx = (t2.burst - t1.burst) * px + 5;
    bar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, pointerId: 72 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 72, altKey: true }));
    const guideHidden = document.getElementById('tl-snap-guide').classList.contains('hidden');
    const movedTime = e1.time;
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 72, altKey: true }));
    return { guideHidden, movedTime, rawDx };
  })()`);
  await sleep(500);
  const altAfter = await ev(`(() => { const e1 = state.project.events[0], e2 = state.project.events[1]; const r1 = state.resolvedById[e1.id], r2 = state.resolvedById[e2.id]; return { ticksDiff: Math.abs(r1.burst_tick - r2.burst_tick), time: e1.time }; })()`);
  check("Alt disables timeline snapping while dragging", altRes.guideHidden && altAfter.ticksDiff > 1, { altRes, altAfter });

  // 3. grid column snap: reset e1 then drag near 1.0s grid column (far from other event edges)
  await ev(`doUndo(); true`); await sleep(250);
  const gridRes = await ev(`(async () => {
    const e1 = state.project.events[0];
    e1.time = 0; renderTimeline(); scheduleResolve(); await new Promise(r => setTimeout(r, 300));
    const bar = document.querySelector('.tl-bar[data-ev-id="' + e1.id + '"]');
    const r = bar.getBoundingClientRect(); const px = state.pxPerSec; const cx = r.left + 12, cy = r.top + 12;
    // target launch at 1.0s (grid step 0.5s), slightly past
    const rawDx = 1.0 * px + 4;
    bar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, pointerId: 73 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 73 }));
    const label = document.getElementById('tl-snap-label').textContent;
    const visible = !document.getElementById('tl-snap-guide').classList.contains('hidden');
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx + rawDx, clientY: cy, pointerId: 73 }));
    return { visible, label, time: e1.time };
  })()`);
  check("dragging near timeline column snaps launch time to column", gridRes.visible && Math.abs(gridRes.time - 1.0) < 0.06, gridRes);

  // 4. multi-select interval editing, preserving equal-time group
  await ev(`(() => {
    window.askConfirm = async () => true; document.querySelector('#btn-new').click();
  })()`);
  await sleep(250);
  await ev(`(() => {
    const t = getTemplate('single_layer');
    const add = (time) => { const e = makeEventFromTemplate(t, { time }); e.flight_mode = 'launch'; e.flight.duration = 2.0; e.random.time_jitter = 0; e.random.flight_jitter = 0; e.random.burst_jitter = 0; e.random.end_mode = 'fixed'; state.project.events.push(e); return e.id; };
    window.__g = [add(0), add(0), add(2), add(4)];
    setMultiEventSelection(window.__g, window.__g[3]); renderInspector(); renderTimeline(); scheduleResolve(); persistLocal();
  })()`);
  await sleep(600);
  const intervalUi = await ev(`(() => {
    const inp = document.getElementById('multi-interval');
    const btn = document.querySelector('#inspector-body [data-action="multi-apply-interval"]');
    const text = document.querySelector('#inspector-body').innerText;
    return { hasInput: !!inp, defaultGap: inp?.value, hasBtn: !!btn, disabled: btn?.disabled, text: text.includes("时间间隔") && text.includes("0.00s×2") && text.includes("2.00s×1") && text.includes("4.00s×1") };
  })()`);
  check("multi-select panel shows time groups and interval control", intervalUi.hasInput && intervalUi.hasBtn && !intervalUi.disabled && intervalUi.text, intervalUi);
  const applyInterval = await ev(`(async () => {
    const inp = document.getElementById('multi-interval'); inp.value = '1.0';
    document.querySelector('#inspector-body [data-action="multi-apply-interval"]').click();
    await new Promise(r => setTimeout(r, 500));
    const times = state.project.events.map(e => e.time);
    const ids = window.__g.map(id => state.project.events.find(e => e.id === id).time);
    const groups = multiTimeGroups(selectedEvents()).map(g => g.time);
    return { times, ids, groups, sameGroupKept: ids[0] === ids[1], toast: document.querySelector('#toast-container').innerText.split('\\n').slice(-1)[0] };
  })()`);
  check("editing interval redistributes groups while same-time fireworks stay synced", Math.abs(applyInterval.ids[0] - 0) < 1e-6 && applyInterval.ids[0] === applyInterval.ids[1] && Math.abs(applyInterval.ids[2] - 1.0) < 1e-6 && Math.abs(applyInterval.ids[3] - 2.0) < 1e-6 && applyInterval.sameGroupKept, applyInterval);
  const zeroInterval = await ev(`(async () => {
    const inp = document.getElementById('multi-interval'); inp.value = '0';
    document.querySelector('#inspector-body [data-action="multi-apply-interval"]').click();
    await new Promise(r => setTimeout(r, 400));
    const times = state.project.events.map(e => e.time);
    return { times, allSame: times.every(t => Math.abs(t - times[0]) < 1e-9) };
  })()`);
  check("interval 0 makes all selected fireworks fire at the same time", zeroInterval.allSame, zeroInterval);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
