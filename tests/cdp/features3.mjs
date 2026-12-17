// Tests: ray sweep template UI, template editor live preview, general batch parameter categories.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9229;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-feat3-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-background-networking", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pending = new Map(); const errs = []; const pageErrs = [];
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find((t) => t.type === "page");
      if (p) {
        ws = new WebSocket(p.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
          else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) errs.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description).join(" "));
          else if (m.method === "Runtime.exceptionThrown") pageErrs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        };
        return;
      }
    } catch (e) {}
    await sleep(200);
  }
  throw new Error("no CDP");
}
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
async function ev(expr) { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
const results = [];
function check(name, cond, detail) { console.log((cond ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + JSON.stringify(detail).slice(0, 320) : "")); results.push(!!cond); if (!cond) process.exitCode = 1; }
const setInput = (sel, val, evt = "input") => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, {bubbles:true})); return true; })()`);

try {
  await connect(); await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: URL_BASE }); await sleep(1900);
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-demo').click(); true`); await sleep(600);

  // ---------- 1. ray sweep category/library/inspector/resolve
  const meta = await ev(`({atomic: state.meta.atomic.length, ray: state.meta.atomic.find(t=>t.id==='ray_sweep')?.kind, cats: CATEGORIES})`);
  check("ray_sweep metadata & category", meta.ray === "sweep" && meta.cats.includes("射线扫射") && meta.atomic === 27, meta);
  await ev(`(() => { const chip = [...document.querySelectorAll('.cat-chip')].find(c => c.dataset.cat === '射线扫射'); chip.click(); })()`);
  await sleep(100);
  const card = await ev(`({count: document.querySelectorAll('#tpl-list .tpl-card').length, ids: [...document.querySelectorAll('#tpl-list .tpl-card')].map(c => c.dataset.tplId), names: [...document.querySelectorAll('#tpl-list .tpl-name')].map(n => n.textContent)})`);
  check("ray sweep category shows 平行射线 + 射线扫射 cards", card.count === 2 && card.ids.includes("ray_sweep") && card.ids.includes("ray_fan") && card.names.includes("平行射线") && card.names.includes("射线扫射"), card);
  await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="ray_sweep"]').click()`);
  await sleep(700);
  const ray = await ev(`(() => {
    const ev = state.project.events.at(-1); const r = state.resolvedById[ev.id];
    const bursts = (r?.actions || []).filter(a => a.type === 'burst'); const beams = bursts.filter(a => a.template === 'beam');
    const xs = beams.map(a => a.pos[0]);
    const asc = arr => arr.every((v,i) => i === 0 || v > arr[i-1]);
    return {id: ev.id, tpl: ev.template, selected: state.selectedId === ev.id, beams: beams.length, bursts: bursts.length,
      asc: asc(xs), xs0: xs.slice(0,3),
      hasSweepMode: !!document.querySelector('#inspector-body [data-bind="burst_params.sweep_mode"]'),
      hasAxis: !!document.querySelector('#inspector-body [data-bind="burst_params.sweep_axis"]'),
      hasRounds: !!document.querySelector('#inspector-body [data-bind="burst_params.rounds"]'),
      hasRays: !!document.querySelector('#inspector-body [data-bind="burst_params.rays_per_round"]'),
      hasWidth: !!document.querySelector('#inspector-body [data-bind="burst_params.sweep_width"]')};
  })()`);
  check("平行射线 default: 9 beams one round, left->right", ray.tpl === "ray_sweep" && ray.beams === 9 && ray.asc && ray.hasSweepMode && ray.hasAxis && !ray.hasRounds && ray.hasRays && ray.hasWidth, ray);

  // switch axis x/z and direction ltr/rtl, change rays
  await setInput('#inspector-body [data-bind="burst_params.sweep_mode"]', "ltr", "change");
  await sleep(450);
  const ltr = await ev(`(() => { const ev = state.project.events.at(-1); const beams = state.resolvedById[ev.id].actions.filter(a=>a.type==='burst'&&a.template==='beam'); const xs=beams.map(a=>a.pos[0]); const asc = arr => arr.every((v,i)=>i===0||v>arr[i-1]); return {n: beams.length, allAsc: asc(xs)}; })()`);
  check("平行射线 ltr left->right", ltr.n === 9 && ltr.allAsc, ltr);
  await setInput('#inspector-body [data-bind="burst_params.sweep_mode"]', "rtl", "change");
  await sleep(450);
  const rtl = await ev(`(() => { const ev = state.project.events.at(-1); const beams = state.resolvedById[ev.id].actions.filter(a=>a.type==='burst'&&a.template==='beam'); const xs=beams.map(a=>a.pos[0]); const desc = arr => arr.every((v,i)=>i===0||v<arr[i-1]); return {n: beams.length, allDesc: desc(xs)}; })()`);
  check("平行射线 rtl right->left", rtl.n === 9 && rtl.allDesc, rtl);
  await setInput('#inspector-body [data-bind="burst_params.rays_per_round"]', "4");
  await sleep(450);
  const custom = await ev(`(() => { const ev = state.project.events.at(-1); const beams = state.resolvedById[ev.id].actions.filter(a=>a.type==='burst'&&a.template==='beam'); return {n: beams.length, xs: beams.map(a=>a.pos[0]), ticks: beams.map(a=>a.tick), zs: beams.map(a=>a.pos[2])}; })()`);
  check("平行射线 rays_per_round=4 -> 4 beams rtl", custom.n === 4 && custom.xs.every((v,i,a)=>i===0||v<a[i-1]) && custom.ticks.length === 4, custom);
  await setInput('#inspector-body [data-bind="burst_params.sweep_axis"]', "z", "change");
  await sleep(450);
  const zaxis = await ev(`(() => { const ev = state.project.events.at(-1); const beams = state.resolvedById[ev.id].actions.filter(a=>a.type==='burst'&&a.template==='beam'); return {n: beams.length, zs: beams.map(a=>a.pos[2]), xSame: beams.every(a => a.pos[0] === beams[0].pos[0]), h: beams[0].params.horizontalAngle}; })()`);
  check("平行射线 axis z spreads along Z & rtl shoots -Z", zaxis.n === 4 && zaxis.xSame && zaxis.h === -90 && zaxis.zs.every((v,i,a)=>i===0||v<a[i-1]), zaxis);
  // preview playback for ray sweep (burst at launch+2s -> seek to 2.0)
  await ev(`(() => { seekTo(Math.max(0, (state.resolvedById[state.project.events.at(-1).id]?.burst_tick||40)/20)); state.playing = true; syncPlayButton(); })()`);
  await sleep(650);
  const rayPlay = await ev(`({t: state.currentTime, particles: state.particles.length})`);
  check("ray_sweep preview spawns particles", rayPlay.particles > 0, rayPlay);
  await ev(`state.playing = false; syncPlayButton();`);

  // ---------- 2. template editor live preview
  await ev(`document.querySelector('#btn-templates').click()`);
  await sleep(150);
  await ev(`document.querySelector('#btn-new-template').click()`);
  await sleep(750);
  const tpv = await ev(`(() => { const tp = state.tplPreview; const box = document.querySelector('#tpl-preview-box'); const c = document.querySelector('#tpl-preview-canvas');
    return {visible: !box.classList.contains('hidden'), boxH: Math.round(box.getBoundingClientRect().height), cw: c.width, ch: c.height,
      actions: tp.actions.length, particles: tp.particles.length, info: document.querySelector('#tpl-preview-info').textContent, msg: document.querySelector('#tpl-preview-msg').textContent, error: tp.error}; })()`);
  check("template editor preview visible & running", tpv.visible && tpv.boxH > 150 && tpv.cw > 100 && tpv.ch > 80 && tpv.actions >= 1 && tpv.particles > 0 && tpv.info.includes("效果点") && !tpv.error, tpv);
  // canvas actually drawn? sample pixels via getImageData
  const pixels = await ev(`(() => { const c = document.querySelector('#tpl-preview-canvas'); const ctx = c.getContext('2d'); const data = ctx.getImageData(0,0,c.width,c.height).data; let lit=0; for (let i=0;i<data.length;i+=16) { if (data[i]+data[i+1]+data[i+2] > 120) lit++; } return {lit, total: data.length/16}; })()`);
  check("template preview canvas has drawn content", pixels.lit > 5, pixels);
  // add a second step and set it to ray_sweep -> preview updates
  await ev(`document.querySelector('#btn-add-step').click()`);
  await sleep(120);
  await setInput('#tpl-editor-form .step-card[data-step-card="1"] select[data-step-template]', "ray_sweep", "change");
  await sleep(900);
  const tpv2 = await ev(`(() => { const tp = state.tplPreview; const beams = tp.actions.filter(a => a.template === 'beam').length; return {actions: tp.actions.length, beams, info: document.querySelector('#tpl-preview-info').textContent, error: tp.error, particles: tp.particles.length}; })()`);
  check("template preview updates when adding ray_sweep step", tpv2.beams === 9 && !tpv2.error && tpv2.info.includes("效果点"), tpv2);
  // replay button resets time
  await sleep(400); // let time advance
  const tBefore = await ev(`state.tplPreview.time`);
  await ev(`document.querySelector('#btn-tpl-preview-replay').click()`);
  await sleep(30);
  const tAfter = await ev(`state.tplPreview.time`);
  check("template preview replay resets time", tBefore > 0.2 && tAfter < 0.15, { tBefore, tAfter });
  // close modal -> preview box hidden & stops
  await ev(`document.querySelector('#modal-template [data-close="modal-template"]').click()`);
  await sleep(120);
  const closed = await ev(`({modalHidden: document.querySelector('#modal-template').classList.contains('hidden'), boxHidden: document.querySelector('#tpl-preview-box').classList.contains('hidden')})`);
  check("closing template modal hides preview", closed.modalHidden && closed.boxHidden, closed);

  // ---------- 3. general batch parameter categories
  await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    // make two more single_layer events via template card click (reset category filter to 全部 first)
    const chip = [...document.querySelectorAll('.cat-chip')].find(c => c.dataset.cat === '全部'); chip.click();
    await sleep(60);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    await sleep(150);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    await sleep(600);
    const ids = state.project.events.filter(e => e.template === 'single_layer').map(e => e.id);
    state.selectedId = ids[0]; renderInspector();
  })()`);
  await sleep(150);
  const batchUi = await ev(`(() => {
    const boxes = [...document.querySelectorAll('#inspector-body .batch-cat input[data-batch-cat]')];
    const states = Object.fromEntries(boxes.map(b => [b.dataset.batchCat, b.checked]));
    return {count: boxes.length, states, syncChecked: document.querySelector('#sync-same-template')?.checked,
      btnText: document.querySelector('[data-action="apply-same-template"]')?.innerText,
      singleCount: state.project.events.filter(e => e.template === 'single_layer').length};
  })()`);
  check("batch box lists 6 categories with defaults", batchUi.count === 6 && batchUi.states.burst === true && batchUi.states.offsets === true && batchUi.states.flight === false && batchUi.states.coords === false && batchUi.states.timeRandom === false && batchUi.states.sounds === false && batchUi.singleCount === 3, batchUi);

  // selective burst apply
  const setupSnap = await ev(`(() => { const ids = state.project.events.filter(e => e.template === 'single_layer').map(e => e.id);
    window.__slIds = ids;
    const src = state.project.events.find(e => e.id === state.selectedId);
    window.__othersSnap = ids.filter(i => i !== src.id).map(i => { const e = state.project.events.find(x => x.id === i); return {id:i, start:[...e.start], end:[...e.end], flight_mode:e.flight_mode, bpColor: e.burst_params.color1, radius:e.sounds.radius, offset: JSON.stringify(e.random.end_offset)}; });
    return {src: src.id, others: ids.length - 1, srcBpColor: src.burst_params.color1}; })()`);
  // only burst checked (already default has burst+offsets; uncheck offsets)
  await ev(`(() => { const cb = document.querySelector('#inspector-body [data-batch-cat="offsets"]'); cb.checked = false; cb.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await setInput('#inspector-body input[type="color"][data-bind="burst_params.color1"]', "#123456");
  await sleep(100);
  await ev(`document.querySelector('#inspector-body [data-action="apply-same-template"]').click()`);
  await sleep(250);
  const burstApplied = await ev(`(() => { const others = window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i)); const snap = window.__othersSnap;
    return {allColor: others.every(e => e.burst_params.color1 === '#123456'), startSame: snap.every(s => { const e = state.project.events.find(x => x.id === s.id); return JSON.stringify(e.start) === JSON.stringify(s.start) && e.flight_mode === s.flight_mode && e.sounds.radius === s.radius && JSON.stringify(e.random.end_offset) === s.offset; }), toast: document.querySelector('#toast-container').innerText.split('\\n').slice(-1)[0]}; })()`);
  check("apply burst only to same-template events", burstApplied.allColor && burstApplied.startSame && burstApplied.toast.includes("爆炸效果参数"), burstApplied);

  // auto-sync flight via label click; sounds unchecked should not sync
  await ev(`(() => {
    const setCat = (k, v) => { const el = document.querySelector('#inspector-body [data-batch-cat="' + k + '"]'); el.checked = v; el.dispatchEvent(new Event('input', {bubbles:true})); };
    setCat('burst', false); setCat('flight', true); setCat('sounds', false); setCat('coords', false); setCat('offsets', false); setCat('timeRandom', false);
    // click label for auto-sync checkbox (label click delegation should toggle)
    const lbl = [...document.querySelectorAll('#inspector-body .batch-box .row.checkbox-row label')][0]; lbl.click();
  })()`);
  await sleep(100);
  const syncOn = await ev(`({sync: state.syncSameTemplate === true, checked: document.querySelector('#sync-same-template').checked})`);
  await setInput('#inspector-body [data-bind="flight_mode"]', "spiral", "change");
  await sleep(120);
  await setInput('#inspector-body [data-bind="sounds.radius"]', "333");
  await sleep(150);
  const auto1 = await ev(`(() => { const others = window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i)); return {modes: others.map(e => e.flight_mode), radii: others.map(e => e.sounds.radius)}; })()`);
  check("auto-sync selected category only (flight yes, sounds no)", syncOn.sync && syncOn.checked && auto1.modes.every(v => v === "spiral") && auto1.radii.every(v => v !== 333), {syncOn, auto1});
  // enable sounds category -> now radius edit syncs
  await ev(`(() => { const el = document.querySelector('#inspector-body [data-batch-cat="sounds"]'); el.checked = true; el.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await setInput('#inspector-body [data-bind="sounds.radius"]', "444");
  await sleep(150);
  const auto2 = await ev(`(() => { const others = window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i)); return {radii: others.map(e => e.sounds.radius)}; })()`);
  check("auto-sync sounds after ticking category", auto2.radii.every(v => v === 444), auto2);
  // coords category + apply button
  await ev(`(() => {
    const setCat = (k, v) => { const el = document.querySelector('#inspector-body [data-batch-cat="' + k + '"]'); el.checked = v; el.dispatchEvent(new Event('input', {bubbles:true})); };
    setCat('flight', false); setCat('sounds', false); setCat('coords', true);
  })()`);
  await setInput('#inspector-body [data-bind="start.0"]', "77.5");
  await sleep(120);
  const coordsAuto = await ev(`(() => { const src = state.project.events.find(e => e.id === state.selectedId); const others = window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i)); return {srcStart: src.start, allMatch: others.every(e => JSON.stringify(e.start) === JSON.stringify(src.start) && JSON.stringify(e.end) === JSON.stringify(src.end)), sample: others[0].start}; })()`);
  check("coords category auto-sync copies start/end", coordsAuto.srcStart[0] === 77.5 && coordsAuto.allMatch, coordsAuto);
  // timeRandom category via apply button (auto sync off first)
  await ev(`(() => { const setCat = (k, v) => { const el = document.querySelector('#inspector-body [data-batch-cat="' + k + '"]'); el.checked = v; el.dispatchEvent(new Event('input', {bubbles:true})); };
    setCat('coords', false); setCat('timeRandom', true);
    const lbl = [...document.querySelectorAll('#inspector-body .batch-box .row.checkbox-row label')][0]; lbl.click(); // toggle auto sync off
  })()`);
  await sleep(80);
  await setInput('#inspector-body [data-bind="random.time_jitter"]', "0.35");
  await sleep(100);
  const beforeApply = await ev(`window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i).random.time_jitter)`);
  await ev(`document.querySelector('#inspector-body [data-action="apply-same-template"]').click()`);
  await sleep(150);
  const afterApply = await ev(`window.__slIds.filter(i => i !== state.selectedId).map(i => state.project.events.find(e => e.id === i).random.time_jitter)`);
  check("timeRandom apply only with button (sync off)", beforeApply.every(v => v !== 0.35) && afterApply.every(v => v === 0.35), {beforeApply, afterApply});
  // no category checked -> error toast, no change
  await ev(`(() => { const el = document.querySelector('#inspector-body [data-batch-cat="timeRandom"]'); el.checked = false; el.dispatchEvent(new Event('input', {bubbles:true})); document.querySelector('#inspector-body [data-action="apply-same-template"]').click(); })()`);
  await sleep(120);
  const noCat = await ev(`document.querySelector('#toast-container').innerText.split('\\n').filter(Boolean).slice(-1)[0]`);
  check("apply with no categories shows error toast", noCat.includes("请先勾选"), noCat);

  console.log("CONSOLE ERRORS:", JSON.stringify(errs));
  console.log("PAGE ERRORS:", JSON.stringify(pageErrs));
  if (errs.length || pageErrs.length) process.exitCode = 1;
  console.log("SUMMARY:", results.filter(Boolean).length + "/" + results.length + " checks passed");
} catch (e) {
  console.error("TEST FAILED:", e);
  console.log("CONSOLE ERRORS:", JSON.stringify(errs));
  console.log("PAGE ERRORS:", JSON.stringify(pageErrs));
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch (e) {}
  try { edge.kill(); } catch (e) {}
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exit(process.exitCode || 0);
}
