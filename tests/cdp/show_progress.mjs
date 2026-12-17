// Tests: show preview progress bar accuracy after first drag, scrub pause/resume, stable time text / controls layout (no jitter).
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9253; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-showprog-"));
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
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`);
  await wait(`state.resolved && state.resolved.events.length === 5`);
  await sleep(300);
  await ev(`document.querySelector('#btn-show-preview').click(); true`);
  await sleep(350);
  const base = await ev(`({ active: state.showActive, playing: state.playing, end: showEndTime(), t: state.currentTime, text: document.querySelector('#show-time').textContent })`);
  check("show preview opens and plays", base.active && base.playing && base.end > 1 && base.t >= 0, base);

  // 1. drag progress while playing (focus remains on range after drag, like a real browser)
  const drag1 = await ev(`(async () => {
    const prog = document.querySelector('#show-progress');
    prog.focus();
    const end = showEndTime();
    prog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 81 }));
    const scrubbing0 = state.showScrubbing;
    prog.value = '400';
    prog.dispatchEvent(new Event('input', { bubbles: true }));
    const tAtScrub = state.currentTime;
    await new Promise(r => setTimeout(r, 300));
    const tWhileHolding = state.currentTime;
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 81 }));
    const scrubbing1 = state.showScrubbing;
    await new Promise(r => setTimeout(r, 600));
    return { end, scrubbing0, tAtScrub, tWhileHolding, scrubbing1, tAfter: state.currentTime, val: Number(prog.value), active: document.activeElement === prog, text: document.querySelector('#show-time').textContent };
  })()`);
  check("dragging progress pauses time while held then resumes on release", drag1.scrubbing0 === true && Math.abs(drag1.tAtScrub - drag1.end * 0.4) < 0.2 && Math.abs(drag1.tWhileHolding - drag1.tAtScrub) < 0.06 && drag1.scrubbing1 === false && drag1.tAfter > drag1.tAtScrub + 0.25, drag1);
  const expectedVal1 = Math.round((drag1.tAfter / drag1.end) * 1000);
  check("after first drag progress bar continues updating accurately (focus kept)", drag1.active && drag1.val > 400 && Math.abs(drag1.val - expectedVal1) <= 1 && drag1.text.startsWith(drag1.tAfter.toFixed(2).slice(0, 4)), drag1);

  // 2. second drag after first still accurate
  const drag2 = await ev(`(async () => {
    const prog = document.querySelector('#show-progress');
    const end = showEndTime();
    prog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 82 }));
    prog.value = '700';
    prog.dispatchEvent(new Event('input', { bubbles: true }));
    const tAtScrub = state.currentTime;
    await new Promise(r => setTimeout(r, 200));
    const tHolding = state.currentTime;
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 82 }));
    await new Promise(r => setTimeout(r, 500));
    return { end, tAtScrub, tHolding, tAfter: state.currentTime, val: Number(prog.value), active: document.activeElement === prog, text: document.querySelector('#show-time').textContent };
  })()`);
  const expectedVal2 = Math.round((drag2.tAfter / drag2.end) * 1000);
  check("second drag seeks accurately and progress keeps tracking playback", Math.abs(drag2.tAtScrub - drag2.end * 0.7) < 0.2 && Math.abs(drag2.tHolding - drag2.tAtScrub) < 0.06 && drag2.tAfter > drag2.tAtScrub + 0.25 && drag2.val > 700 && Math.abs(drag2.val - expectedVal2) <= 1 && drag2.text.startsWith(drag2.tAfter.toFixed(2).slice(0, 4)), drag2);

  // 3. time text / controls layout stays fixed even when trailing-zero formatting differs and duration > 100s
  const stable = await ev(`(() => {
    const prog = document.querySelector('#show-progress');
    const origDur = state.resolved.duration, origT = state.currentTime;
    state.resolved.duration = 300;
    state.showScrubbing = false;
    const sample = (t) => {
      state.currentTime = t;
      updateShowUI();
      const time = document.querySelector('#show-time').getBoundingClientRect();
      const ctrl = document.querySelector('#show-controls').getBoundingClientRect();
      const p = prog.getBoundingClientRect();
      return { t, text: document.querySelector('#show-time').textContent, timeW: Math.round(time.width * 10) / 10, timeL: Math.round(time.left * 10) / 10, ctrlL: Math.round(ctrl.left * 10) / 10, ctrlW: Math.round(ctrl.width * 10) / 10, progL: Math.round(p.left * 10) / 10 };
    };
    const a = sample(123.40), b = sample(123.45), c = sample(223.40), d = sample(223.45), e = sample(9.2), f = sample(9.25);
    state.resolved.duration = origDur;
    state.currentTime = origT;
    updateShowUI();
    return { a, b, c, d, e, f, progVal: String(prog.value) };
  })()`);
  const sameLayout = (x, y) => Math.abs(x.timeW - y.timeW) < 0.2 && Math.abs(x.timeL - y.timeL) < 0.2 && Math.abs(x.ctrlL - y.ctrlL) < 0.2 && Math.abs(x.ctrlW - y.ctrlW) < 0.2 && Math.abs(x.progL - y.progL) < 0.2;
  check("time text uses fixed two decimals", stable.a.text === "123.40s / 303.00s" && stable.b.text === "123.45s / 303.00s" && stable.e.text === "9.20s / 303.00s", [stable.a.text, stable.b.text, stable.e.text]);
  check("controls/progress/time layout does not jitter across values", sameLayout(stable.a, stable.b) && sameLayout(stable.a, stable.c) && sameLayout(stable.c, stable.d) && sameLayout(stable.e, stable.f) && stable.a.timeW >= 130, stable);

  // 4. keyboard-style seek (input event without pointerdown) remains synchronized
  const keySeek = await ev(`(async () => {
    const prog = document.querySelector('#show-progress');
    prog.value = '250';
    prog.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    return { t: state.currentTime, end: showEndTime(), val: Number(prog.value), scrubbing: state.showScrubbing, text: document.querySelector('#show-time').textContent };
  })()`);
  check("keyboard/programmatic progress input seeks and keeps syncing", Math.abs(keySeek.t - keySeek.end * 0.25) < 0.5 && keySeek.scrubbing === false && keySeek.val > 250 && Math.abs(keySeek.val - Math.round((keySeek.t / keySeek.end) * 1000)) <= 1, keySeek);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
