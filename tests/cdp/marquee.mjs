// Tests: append-to-selection box select (default append, Alt replace, toggle off replace, Shift add).
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9243; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-mq-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws; let id = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const wait = async (expr, t = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(120); } return false; };
let passed = 0, failed = 0;
const check = (n, ok, d) => { console.log((ok ? "PASS " : "FAIL ") + n + (d !== undefined ? " :: " + JSON.stringify(d) : "")); ok ? passed++ : failed++; };
try {
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  const browserWs = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r, j) => { browserWs.onopen = r; browserWs.onerror = j; });
  let bid = 0; const bp = new Map(); browserWs.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && bp.has(m.id)) { const p = bp.get(m.id); bp.delete(m.id); p.res(m.result); } };
  const bsend = (method, params = {}) => new Promise((res) => { const n = ++bid; bp.set(n, { res }); browserWs.send(JSON.stringify({ id: n, method, params })); });
  const target = await bsend("Target.createTarget", { url: URL_BASE });
  let wsUrl = null; for (let i = 0; i < 80; i++) { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const t = l.find((x) => x.id === target.targetId); if (t?.webSocketDebuggerUrl) { wsUrl = t.webSocketDebuggerUrl; break; } await sleep(100); }
  ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Page.navigate", { url: URL_BASE });
  await wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`);
  await sleep(300);
  // make events on 3 pads to have distinct rows/times
  await ev(`(() => {
    document.querySelector('#btn-pad-manage').click();
    const set=(id,v)=>{const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true}));};
    set('pad-batch-count','3'); set('pad-batch-spacing','10'); set('pad-batch-x','0'); set('pad-batch-y','64'); set('pad-batch-z','-10'); set('pad-batch-prefix','P');
    document.querySelector('#btn-pad-batch-generate').click();
    document.querySelector('#modal-pads [data-close="modal-pads"]').click();
    const pads = state.project.launch_points;
    const add = (pi, tpl, t) => { document.querySelector('.pad-chip[data-pad-id="' + pads[pi].id + '"]').click(); seekTo(t); document.querySelector('.tpl-card[data-tpl-id="' + tpl + '"]').click(); return state.project.events[state.project.events.length-1].id; };
    window.__m = { a: add(0,'single_layer',0), b: add(1,'double_layer',1), c: add(2,'clustered',2) };
    renderTimeline();
    return true;
  })()`);
  await sleep(300);
  const res = await ev(`(() => {
    const dragBox = (targetId, mods = {}) => {
      const bar = document.querySelector('.tl-bar[data-ev-id="' + targetId + '"]');
      const r = bar.getBoundingClientRect();
      const rowsEl = document.querySelector('#tl-rows');
      const x1 = r.left - 2, y1 = r.top - 2, x2 = r.right + 2, y2 = r.bottom + 2;
      const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 31, pointerType: 'mouse', bubbles: true, cancelable: true, ...mods });
      rowsEl.dispatchEvent(new PointerEvent('pointerdown', opt(x1, y1)));
      window.dispatchEvent(new PointerEvent('pointermove', opt((x1+x2)/2, (y1+y2)/2)));
      window.dispatchEvent(new PointerEvent('pointermove', opt(x2, y2)));
      window.dispatchEvent(new PointerEvent('pointerup', opt(x2, y2)));
      return [...state.selectedEventIds];
    };
    const out = {};
    out.defaultChecked = document.getElementById('tl-append-select').checked;
    out.appendDefault = state.appendMarquee;
    clearSelection();
    out.selA = dragBox(window.__m.a);
    out.selAB = dragBox(window.__m.b);
    out.aKeptAfterB = out.selAB.includes(window.__m.a) && out.selAB.includes(window.__m.b);
    // Alt+drag on c should replace
    out.selAltC = dragBox(window.__m.c, { altKey: true });
    out.altReplaced = !out.selAltC.includes(window.__m.a) && out.selAltC.includes(window.__m.c);
    // toggle off -> normal drag replaces
    const chk = document.getElementById('tl-append-select');
    chk.checked = false; chk.dispatchEvent(new Event('change', { bubbles: true }));
    out.toggleOff = state.appendMarquee;
    out.selReplaceA = dragBox(window.__m.a);
    out.offReplaced = !out.selReplaceA.includes(window.__m.c) && out.selReplaceA.includes(window.__m.a);
    // toggle off + Shift drag adds
    out.selShiftAB = dragBox(window.__m.b, { shiftKey: true });
    out.shiftAdded = out.selShiftAB.includes(window.__m.a) && out.selShiftAB.includes(window.__m.b);
    // toggle back on persisted
    chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true }));
    out.ls = localStorage.getItem('better_dynfirework_studio_marquee_append_v1');
    return out;
  })()`);
  check("append-marquee default enabled & checkbox checked", res.defaultChecked === true && res.appendDefault === true, res);
  check("box select 1 then box select 2 adds to selection by default", res.aKeptAfterB === true, { selA: res.selA, selAB: res.selAB });
  check("Alt+drag box replaces selection even in append mode", res.altReplaced === true, { selAltC: res.selAltC });
  check("unchecking 追加框选 makes plain box replace", res.offReplaced === true && res.toggleOff === false, { selReplaceA: res.selReplaceA });
  check("Shift+drag adds while toggle off", res.shiftAdded === true, { selShiftAB: res.selShiftAB });
  check("toggle persisted to localStorage", res.ls === "1", res.ls);
  check("no page errors", errors.length === 0, errors.slice(0, 3));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
