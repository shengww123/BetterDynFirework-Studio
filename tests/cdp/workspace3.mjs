// Extra tests: timeline pad-track drag reassign, multi template change, scope substep sync, pad delete, multiwindow pad sync.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9242; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-ws3-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let browser; const targets = new Map(); let id = 0; const errors = [];
class CDP {
  constructor(u) { this.u = u; this.id = 0; this.p = new Map(); }
  async open() { this.ws = new WebSocket(this.u); await new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; }); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const p = this.p.get(m.id); this.p.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); }; }
  send(method, params = {}) { return new Promise((res, rej) => { const n = ++this.id; this.p.set(n, { res, rej }); this.ws.send(JSON.stringify({ id: n, method, params })); }); }
  async ev(expr) { const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  async wait(expr, t = 10000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await this.ev(expr)) return true; } catch (e) {} await sleep(120); } return false; }
}
const list = async () => await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
let passed = 0, failed = 0;
const check = (n, ok, d) => { console.log((ok ? "PASS " : "FAIL ") + n + (d !== undefined ? " :: " + JSON.stringify(d) : "")); ok ? passed++ : failed++; };
let main, insp;
async function newPage(url) { const r = await browser.send("Target.createTarget", { url }); for (let i = 0; i < 80; i++) { const t = (await list()).find((x) => x.id === r.targetId); if (t?.webSocketDebuggerUrl) { const p = new CDP(t.webSocketDebuggerUrl); await p.open(); await p.send("Runtime.enable"); return p; } await sleep(100); } throw new Error("no page"); }
try {
  let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(200); }
  browser = new CDP(ver.webSocketDebuggerUrl); await browser.open();
  main = await newPage(URL_BASE);
  await main.wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await main.ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`);
  await sleep(300);
  // create 3 pads via batch
  await main.ev(`(() => {
    document.querySelector('#btn-pad-manage').click();
    const set=(id,v)=>{const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true}));};
    set('pad-batch-count','3'); set('pad-batch-spacing','10'); set('pad-batch-x','0'); set('pad-batch-y','64'); set('pad-batch-z','-10'); set('pad-batch-prefix','P');
    document.querySelector('#btn-pad-batch-generate').click();
    document.querySelector('#modal-pads [data-close="modal-pads"]').click();
  })()`);
  await sleep(300);
  // add events: P1 single_layer t0, P1 double_layer t1, P2 single_layer t2, P2 comp_palm_coconut t3, P3 comp_palm_coconut t4
  const setup = await main.ev(`(() => {
    const pads = state.project.launch_points;
    const add = (padIdx, tpl, t) => {
      document.querySelector('.pad-chip[data-pad-id="' + pads[padIdx].id + '"]').click();
      seekTo(t);
      document.querySelector('.tpl-card[data-tpl-id="' + tpl + '"]').click();
      return state.project.events[state.project.events.length - 1].id;
    };
    window.__w = { e1: add(0,'single_layer',0), e2: add(0,'double_layer',1), e3: add(1,'single_layer',2), e4: add(1,'comp_palm_coconut',3), e5: add(2,'comp_palm_coconut',4) };
    renderTimeline(); return { pads: pads.map(p=>p.id), ev: state.project.events.map(e=>({id:e.id,tpl:e.template,pad:e.launch_point_id,time:e.time})) };
  })()`);
  check("setup pads/events", setup.ev.length === 5 && setup.pads.length === 3, setup.ev.map(e => [e.tpl, e.time]));

  // timeline vertical drag: drag e1 from P1 row0 to P2 row1
  const dragPad = await main.ev(`(() => {
    const e1 = state.project.events.find(e => e.id === window.__w.e1);
    const bar = document.querySelector('.tl-bar[data-ev-id="' + e1.id + '"]');
    const rect = bar.getBoundingClientRect();
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 21, pointerType: 'mouse', bubbles: true, cancelable: true });
    bar.dispatchEvent(new PointerEvent('pointerdown', opt(rect.left + 20, rect.top + 10)));
    window.dispatchEvent(new PointerEvent('pointermove', opt(rect.left + 20, rect.top + 10 + 36)));
    window.dispatchEvent(new PointerEvent('pointerup', opt(rect.left + 20, rect.top + 10 + 36)));
    const after = state.project.events.find(e => e.id === e1.id);
    return { pad: after.launch_point_id, p2: state.project.launch_points[1].id, start: after.start, p2pos: state.project.launch_points[1].pos, time: after.time };
  })()`);
  check("timeline vertical drag reassigns launch point", dragPad.pad === dragPad.p2 && dragPad.start[2] === dragPad.p2pos[2] && dragPad.time === 0, dragPad);

  // multi template change
  const multiTpl = await main.ev(`(() => {
    setMultiEventSelection([window.__w.e1, window.__w.e2], window.__w.e2); renderInspector();
    const sel = document.querySelector('#inspector-body select[data-multi-action="template"]');
    sel.value = 'clustered'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const evs = [window.__w.e1, window.__w.e2].map(id => state.project.events.find(e => e.id === id));
    return { tpls: evs.map(e => e.template), hasParams: evs.map(e => !!e.burst_params.speed), hasStub: !!document.querySelector('#inspector-body [data-multi-bind="burst_params.speed"]') };
  })()`);
  check("multi-select change template resets params on all selected", multiTpl.tpls.every(t => t === "clustered") && multiTpl.hasParams.every(Boolean) && multiTpl.hasStub, multiTpl);

  // scope substep sync across same-template composite events (e4, e5 both comp_palm_coconut, different pads)
  const substepScope = await main.ev(`(async () => {
    const e4 = state.project.events.find(e => e.id === window.__w.e4);
    setSingleEventSelection(e4.id); renderInspector(); renderTimeline();
    const sc = document.getElementById('edit-scope'); sc.value = 'template'; sc.dispatchEvent(new Event('change', { bubbles: true }));
    const sp = document.querySelector('#inspector-body [data-bind="step_overrides.1.params.speed"]');
    sp.value = '47'; sp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 600));
    const e5 = state.project.events.find(e => e.id === window.__w.e5);
    const a5 = (state.resolvedById[window.__w.e5]?.actions || []).filter(a => a.type === 'burst');
    return { ov4: e4.step_overrides?.['1']?.params?.speed, ov5: e5.step_overrides?.['1']?.params?.speed, a5: a5.map(a => a.params.speed) };
  })()`);
  check("scope=template syncs composite substep overrides to same-template events", substepScope.ov4 === 47 && substepScope.ov5 === 47 && substepScope.a5.includes(47), substepScope);

  // multiwindow: open inspector panel, select pad in main, edit pad via modal/main, check inspector updates
  insp = await newPage(URL_BASE + "?panel=inspector");
  await insp.wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await sleep(500);
  await main.ev(`(() => { const pad = state.project.launch_points[0]; document.querySelector('.pad-chip[data-pad-id="' + pad.id + '"]').click(); })()`);
  await sleep(400);
  const inspPad1 = await insp.ev(`({ kind: state.selectionKind, padId: state.activePadId, hasName: !!document.querySelector('#inspector-body [data-pad-bind="name"]'), name: document.querySelector('#inspector-body [data-pad-bind="name"]')?.value })`);
  check("multiwindow pad selection syncs inspector panel", inspPad1.kind === "pad" && inspPad1.hasName, inspPad1);
  await main.ev(`(() => { const inp = document.querySelector('#inspector-body [data-pad-bind="pos.2"]'); inp.value = '-7'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(500);
  const inspPad2 = await insp.ev(`(() => { const pad = state.project.launch_points.find(p => p.id === state.activePadId); const ev = state.project.events.find(e => e.launch_point_id === pad.id && e.template === 'comp_palm_coconut'); return { z: pad.pos[2], evZ: ev?.start?.[2], dom: document.querySelector('#inspector-body [data-pad-bind="pos.2"]')?.value }; })()`);
  check("multiwindow pad coordinate edit syncs", inspPad2.z === -7 && inspPad2.dom === "-7", inspPad2);

  // delete a pad with attached events keeps coords as custom
  const delPad = await main.ev(`(async () => {
    const pad = state.project.launch_points[2];
    const e5 = state.project.events.find(e => e.id === window.__w.e5);
    const before = [...e5.start];
    await deletePadById(pad.id);
    const after = state.project.events.find(e => e.id === window.__w.e5);
    return { pads: state.project.launch_points.length, lp: after.launch_point_id, start: after.start, before };
  })()`);
  check("deleting launch point preserves event coords as custom start", delPad.pads === 2 && delPad.lp === null && JSON.stringify(delPad.start) === JSON.stringify(delPad.before), delPad);

  check("no page errors", errors.length === 0, errors.slice(0, 4));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
