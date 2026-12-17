// Tests: launch points, pad drag, preview axes, copy/paste, box select, multi-edit, scope sync, composite substeps, big template editor, hidden templates.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9241; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-ws2-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--window-size=1680,1000", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const wait = async (expr, t = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(120); } return false; };
let passed = 0, failed = 0;
const check = (name, ok, detail) => { console.log((ok ? "PASS" : "FAIL") + " " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); ok ? passed++ : failed++; };
try {
  for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === "page"); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; } } catch (e) {} await sleep(150); }
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Page.navigate", { url: URL_BASE });
  await wait(`typeof state!=="undefined" && state.resolved && document.readyState==="complete"`);
  await ev(`window.askConfirm = async () => true; true`);

  // 1. hidden templates removed from UI
  const lib = await ev(`({ ids: [...document.querySelectorAll('.tpl-card')].map(c => c.dataset.tplId), cats: [...document.querySelectorAll('.cat-chip')].map(c => c.textContent) })`);
  const hiddenIds = ["shape_heart", "shape_star", "shape_ring", "shape_sphere", "comp_heart_star", "comp_saturn", "comp_heart_halo", "comp_sea_moon"];
  check("point-matrix templates hidden from library", !hiddenIds.some((x) => lib.ids.includes(x)), { count: lib.ids.length, bad: hiddenIds.filter((x) => lib.ids.includes(x)) });
  check("点阵形状 category removed", !lib.cats.includes("点阵形状"), lib.cats);
  check("visible templates still present", lib.ids.includes("single_layer") && lib.ids.includes("ray_sweep") && lib.ids.includes("comp_palm_coconut"));

  // fresh empty project
  await ev(`document.querySelector('#btn-new').click()`);
  await sleep(300);
  check("fresh project empty", await ev(`state.project.events.length === 0 && (state.project.launch_points || []).length === 0`));

  // 2. batch generate 9 pads along Z
  await ev(`document.querySelector('#btn-pad-manage').click()`);
  await sleep(150);
  const modalOpen = await ev(`!document.querySelector('#modal-pads').classList.contains('hidden')`);
  await ev(`(() => {
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('pad-batch-count', '9'); set('pad-batch-spacing', '12'); document.getElementById('pad-batch-axis').value = 'z';
    set('pad-batch-x', '0'); set('pad-batch-y', '64'); set('pad-batch-z', '-48'); set('pad-batch-prefix', 'P');
    document.getElementById('btn-pad-batch-generate').click();
    return true;
  })()`);
  await sleep(400);
  const padsInfo = await ev(`({ open: !document.querySelector('#modal-pads').classList.contains('hidden'), pads: state.project.launch_points.map(p => ({id:p.id,name:p.name,pos:p.pos})), active: state.activePadId, kind: state.selectionKind, chips: document.querySelectorAll('.pad-chip').length, rows: document.querySelectorAll('.pad-manage-row').length })`);
  check("pad modal opened", modalOpen === true);
  check("generated 9 pads along Z", padsInfo.pads.length === 9 && padsInfo.pads[0].name === "P1" && padsInfo.pads[0].pos[2] === -48 && padsInfo.pads[8].pos[2] === 48 && padsInfo.chips === 9 && padsInfo.rows === 9, { n: padsInfo.pads.length, first: padsInfo.pads[0], last: padsInfo.pads[8] });
  check("first pad active & pad inspector", padsInfo.active === padsInfo.pads[0].id && padsInfo.kind === "pad", { active: padsInfo.active });
  await ev(`document.querySelector('#modal-pads [data-close="modal-pads"]').click()`);

  // 3. preview axes Z-Y shows nine pads spread horizontally
  const axisInfo = await ev(`(() => {
    const vm = document.getElementById('view-mode');
    vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    drawPreviewFrame();
    const zy = state.padScreen.map(p => ({x: p.x, y: p.y}));
    const spanX = Math.max(...zy.map(p => p.x)) - Math.min(...zy.map(p => p.x));
    const spanY = Math.max(...zy.map(p => p.y)) - Math.min(...zy.map(p => p.y));
    vm.value = 'xy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    drawPreviewFrame();
    const xy = state.padScreen.map(p => ({x: p.x, y: p.y}));
    const spanXxy = Math.max(...xy.map(p => p.x)) - Math.min(...xy.map(p => p.x));
    vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    drawPreviewFrame();
    return { axes: viewAxes('zy'), zySpanX: spanX, zySpanY: spanY, xySpanX: spanXxy, labels: document.querySelector('#view-mode').options.length };
  })()`);
  check("Z-Y view spreads 9 pads along horizontal", axisInfo.axes.h === 2 && axisInfo.axess === undefined && axisInfo.zySpanX > 120 && axisInfo.zySpanY < 1 && axisInfo.xySpanX < 1, axisInfo);

  // 4. add fireworks on selected pads
  const addInfo = await ev(`(() => {
    window.__ids = {};
    seekTo(0);
    const p1 = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    const e1 = state.project.events[state.project.events.length - 1];
    window.__ids.e1 = e1.id;
    const p2 = state.project.launch_points[1];
    document.querySelector('.pad-chip[data-pad-id="' + p2.id + '"]').click();
    seekTo(2.0);
    document.querySelector('.tpl-card[data-tpl-id="double_layer"]').click();
    const e2 = state.project.events[state.project.events.length - 1];
    window.__ids.e2 = e2.id;
    // two more single_layer: one on P1 @1s, one on P2 @3s
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    seekTo(1.0);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    const e3 = state.project.events[state.project.events.length - 1];
    window.__ids.e3 = e3.id;
    document.querySelector('.pad-chip[data-pad-id="' + p2.id + '"]').click();
    seekTo(3.0);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    const e4 = state.project.events[state.project.events.length - 1];
    window.__ids.e4 = e4.id;
    renderInspector(); renderTimeline();
    return { count: state.project.events.length, e1: { pad: e1.launch_point_id === p1.id, start: e1.start, time: e1.time }, e2: { pad: e2.launch_point_id === p2.id, start: e2.start, time: e2.time }, e3: { t: e3.time }, e4: { t: e4.time } };
  })()`);
  check("events added on active pad/playhead", addInfo.count === 4 && addInfo.e1.pad && addInfo.e1.time === 0 && addInfo.e1.start[2] === -48 && addInfo.e2.pad && addInfo.e2.time === 2 && addInfo.e2.start[2] === -36 && addInfo.e3.t === 1 && addInfo.e4.t === 3, addInfo);

  // 5. moving pad by inspector coordinate shifts attached events
  const moveRes = await ev(`(() => {
    const p1 = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    const inp = document.querySelector('#inspector-body [data-pad-bind="pos.2"]');
    const beforePadInspector = !!inp;
    inp.value = '-40'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const e1 = state.project.events.find(e => e.id === window.__ids.e1);
    const e3 = state.project.events.find(e => e.id === window.__ids.e3);
    const e2 = state.project.events.find(e => e.id === window.__ids.e2);
    return { beforePadInspector, padZ: state.project.launch_points[0].pos[2], e1z: e1.start[2], e3z: e3.start[2], e2z: e2.start[2], e1off: e1.start_offset };
  })()`);
  check("editing pad coordinate moves attached events only", moveRes.beforePadInspector && moveRes.padZ === -40 && moveRes.e1z === -40 && moveRes.e3z === -40 && moveRes.e2z === -36, moveRes);

  // 6. copy/paste pad with Ctrl+C / Ctrl+V
  const copyPad = await ev(`(() => {
    const p1 = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }));
    const clip = state.clipboard ? { type: state.clipboard.type, pads: state.clipboard.pads.length, events: state.clipboard.events.length } : null;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true }));
    const pads = state.project.launch_points;
    const np = pads[pads.length - 1];
    const newEvs = state.project.events.filter(e => e.launch_point_id === np.id);
    return { clip, nPads: pads.length, newName: np.name, newPos: np.pos, active: state.activePadId === np.id, newEvs: newEvs.map(e => ({t: e.time, off: e.start_offset, sz: e.start[2]})), origPadZ: p1.pos[2], totalEv: state.project.events.length };
  })()`);
  check("Ctrl+C copies pad + its fireworks", copyPad.clip && copyPad.clip.type === "pads" && copyPad.clip.pads === 1 && copyPad.clip.events === 2, copyPad.clip);
  check("Ctrl+V pastes new pad offset by spacing with events", copyPad.nPads === 10 && copyPad.newName.includes("副本") && copyPad.newPos[2] === -28 && copyPad.active && copyPad.newEvs.length === 2 && copyPad.newEvs[0].t === 0 && copyPad.newEvs[0].sz === -28 && copyPad.origPadZ === -40, copyPad);

  // 7. preview drag a pad marker shifts attached events
  const dragRes = await ev(`(() => {
    const p2 = state.project.launch_points[1];
    document.querySelector('.pad-chip[data-pad-id="' + p2.id + '"]').click();
    drawPreviewFrame();
    const ps = state.padScreen.find(p => p.id === p2.id);
    const canvas = document.getElementById('preview');
    const rect = canvas.getBoundingClientRect();
    const x = rect.left + ps.x, y = rect.top + ps.y;
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 11, pointerType: 'mouse', bubbles: true, cancelable: true });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    const hadDrag = !!state.padDrag;
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + 45, y)));
    const mid = { padPos: [...p2.pos], e2start: [...state.project.events.find(e => e.id === window.__ids.e2).start] };
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + 45, y)));
    const e2 = state.project.events.find(e => e.id === window.__ids.e2);
    const e4 = state.project.events.find(e => e.id === window.__ids.e4);
    return { hadDrag, before: [-36, 64, -36], mid, after: { pad: p2.pos, e2: e2.start, e4: e4.start, dragCleared: !state.padDrag && !state.drag } };
  })()`);
  check("dragging pad marker moves pad and attached fireworks", dragRes.hadDrag && dragRes.after.pad[2] !== -36 && dragRes.after.e2[2] === dragRes.after.pad[2] && dragRes.after.e4[2] === dragRes.after.pad[2] && dragRes.after.dragCleared, dragRes);

  // 8. copy/paste events via keyboard onto active pad at playhead
  const pasteEv = await ev(`(() => {
    const p3 = state.project.launch_points[2];
    document.querySelector('.pad-chip[data-pad-id="' + p3.id + '"]').click();
    const e1 = state.project.events.find(e => e.id === window.__ids.e1);
    setSingleEventSelection(e1.id); renderInspector(); renderTimeline();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }));
    seekTo(5.0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true }));
    const added = state.project.events[state.project.events.length - 1];
    window.__ids.pasted = added.id;
    const e3 = state.project.events.find(e => e.id === window.__ids.e3);
    // multi copy e1 + e3 relative timing
    setMultiEventSelection([e1.id, e3.id], e3.id);
    renderInspector(); renderTimeline();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }));
    seekTo(8.0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true }));
    const last2 = state.project.events.slice(-2);
    return { pasted: { pad: added.launch_point_id === p3.id, time: added.time, start: added.start, padPos: p3.pos }, multi: last2.map(e => ({ time: e.time, pad: e.launch_point_id === p3.id })), total: state.project.events.length, selCount: state.selectedEventIds.size };
  })()`);
  check("Ctrl+C/V pastes event at playhead on active pad", pasteEv.pasted.pad && pasteEv.pasted.time === 5 && pasteEv.pasted.start[2] === pasteEv.pasted.padPos[2], pasteEv.pasted);
  check("multi-event paste preserves relative times", pasteEv.multi.length === 2 && pasteEv.multi[0].time === 8 && pasteEv.multi[1].time === 9 && pasteEv.multi.every(x => x.pad) && pasteEv.selCount === 2, pasteEv.multi);

  // 9. box select on timeline
  const boxRes = await ev(`(() => {
    renderTimeline();
    const bars = [...document.querySelectorAll('.tl-bar')];
    // pick two bars on the same row (pads) and make a rect around first two bars in DOM
    const target = bars.slice(0, 2).map(b => ({ id: b.dataset.evId, r: b.getBoundingClientRect() }));
    if (target.length < 2) return { error: 'not enough bars' };
    const x1 = Math.min(...target.map(t => t.r.left)) - 6;
    const y1 = Math.min(...target.map(t => t.r.top)) - 6;
    const x2 = Math.max(...target.map(t => t.r.right)) + 6;
    const y2 = Math.max(...target.map(t => t.r.bottom)) + 6;
    const rowsEl = document.querySelector('#tl-rows');
    const opt = (cx, cy) => ({ clientX: cx, clientY: cy, pointerId: 12, pointerType: 'mouse', bubbles: true, cancelable: true });
    clearSelection();
    rowsEl.dispatchEvent(new PointerEvent('pointerdown', opt(x1, y1)));
    window.dispatchEvent(new PointerEvent('pointermove', opt((x1+x2)/2, (y1+y2)/2)));
    window.dispatchEvent(new PointerEvent('pointermove', opt(x2, y2)));
    const mid = { marquee: state.marquee ? { lastIds: state.marquee.lastIds } : null };
    window.dispatchEvent(new PointerEvent('pointerup', opt(x2, y2)));
    return { targetIds: target.map(t => t.id), mid, selected: [...state.selectedEventIds], kind: state.selectionKind, headText: document.querySelector('#inspector-body .insp-head')?.innerText || '', multiSummary: document.querySelector('#inspector-body .multi-summary')?.innerText || '', marqueeHidden: document.querySelector('#tl-marquee').classList.contains('hidden') };
  })()`);
  check("box select selects intersected clips", boxRes.selected && boxRes.selected.length >= 2 && boxRes.targetIds.every(id => boxRes.selected.includes(id)) && boxRes.kind === "multi" && boxRes.headText.includes("已选中") && boxRes.marqueeHidden, { target: boxRes.targetIds, selected: boxRes.selected, kind: boxRes.kind, head: boxRes.headText, summary: boxRes.multiSummary, marqueeHidden: boxRes.marqueeHidden, err: boxRes.error });

  // 10. multi-select common properties editing
  const multiRes = await ev(`(() => {
    const ids = [window.__ids.e1, window.__ids.e3, window.__ids.e4];
    setMultiEventSelection(ids, window.__ids.e4); renderInspector(); renderTimeline();
    const speed = document.querySelector('#inspector-body [data-multi-bind="burst_params.speed"]');
    const hasSpeed = !!speed;
    if (speed) { speed.value = '33'; speed.dispatchEvent(new Event('input', { bubbles: true })); }
    const speeds = ids.map(id => state.project.events.find(e => e.id === id).burst_params.speed);
    const shiftInput = document.getElementById('multi-time-shift');
    shiftInput.value = '0.5'; document.querySelector('#inspector-body [data-action="multi-time-shift"]').click();
    const times = ids.map(id => state.project.events.find(e => e.id === id).time);
    const p4 = state.project.launch_points[3];
    const padSel = document.querySelector('#inspector-body select[data-multi-action="pad"]');
    padSel.value = p4.id; padSel.dispatchEvent(new Event('change', { bubbles: true }));
    const after = ids.map(id => { const e = state.project.events.find(x => x.id === id); return { pad: e.launch_point_id === p4.id, sz: e.start[2] }; });
    return { hasSpeed, speeds, times, after, padZ: p4.pos[2], total: state.project.events.length };
  })()`);
  check("multi-edit burst param applies to all selected", multiRes.hasSpeed && multiRes.speeds.every(v => v === 33), multiRes.speeds);
  check("multi-edit time shift applies to all selected", multiRes.times[0] === 0.5 && multiRes.times[1] === 1.5 && multiRes.times[2] === 3.5, multiRes.times);
  check("multi-edit leaves all selected on same template", multiRes.total === 9, multiRes.total);
  // after reassign, selected events on P4
  check("multi-edit reassigns launch point", multiRes.after.every(x => x.pad && x.sz === multiRes.padZ), multiRes.after);

  // 11. single-event scope: same template vs same pad
  const scopeRes = await ev(`(() => {
    // add one more single_layer on P1 @6s for cross-pad same-template test
    const p1 = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    seekTo(6.0);
    document.querySelector('.tpl-card[data-tpl-id="single_layer"]').click();
    const eX = state.project.events[state.project.events.length - 1];
    window.__ids.eX = eX.id;
    // select e1 (on P4) and edit with scope=template
    const e1 = state.project.events.find(e => e.id === window.__ids.e1);
    setSingleEventSelection(e1.id); renderInspector(); renderTimeline();
    const sc = document.getElementById('edit-scope');
    const opts = [...sc.options].map(o => ({ v: o.value, t: o.textContent, d: o.disabled }));
    sc.value = 'template'; sc.dispatchEvent(new Event('change', { bubbles: true }));
    const speed = document.querySelector('#inspector-body [data-bind="burst_params.speed"]');
    speed.value = '44'; speed.dispatchEvent(new Event('input', { bubbles: true }));
    const allSingle = () => state.project.events.filter(e => e.template === 'single_layer').map(e => ({ id: e.id, speed: e.burst_params.speed, pad: e.launch_point_id }));
    const afterTemplate = allSingle();
    // now scope=pad, edit speed again
    const sc2 = document.getElementById('edit-scope');
    sc2.value = 'pad'; sc2.dispatchEvent(new Event('change', { bubbles: true }));
    const speed2 = document.querySelector('#inspector-body [data-bind="burst_params.speed"]');
    speed2.value = '55'; speed2.dispatchEvent(new Event('input', { bubbles: true }));
    const afterPad = allSingle();
    const evX = state.project.events.find(e => e.id === window.__ids.eX);
    const p4 = state.project.launch_points[3];
    return { opts, afterTemplate, afterPad, eXspeed: evX.burst_params.speed, eXPadded: evX.launch_point_id === p1.id, p4id: p4.id };
  })()`);
  const p4id = await ev(`state.project.launch_points[3].id`);
  check("scope select offers self/template/pad", scopeRes.opts.map(o => o.v).join(",") === "self,template,pad" && /\d+ 发/.test(scopeRes.opts.find(o => o.v === "template").t) && scopeRes.opts.find(o => o.v === "pad").d === false, scopeRes.opts);
  check("scope=所有同模板 syncs property to all same-template events", scopeRes.afterTemplate.filter(x => x.id !== scopeRes.afterTemplate[0].id || true).length >= 4 && scopeRes.afterTemplate.every(x => x.speed === 44), scopeRes.afterTemplate.map(x => [x.id, x.speed]));
  check("scope=同发射点 syncs only same-pad events", scopeRes.eXspeed === 44 && scopeRes.afterPad.filter(x => x.pad === p4id).every(x => x.speed === 55) && scopeRes.afterPad.filter(x => x.pad !== p4id).every(x => x.speed === 44), scopeRes.afterPad.map(x => [x.id, x.speed, x.pad === p4id ? 'P4' : 'other']));

  // 12. composite event substeps editable (event-level override)
  const compRes = await ev(`(async () => {
    const p1 = state.project.launch_points[0];
    document.querySelector('.pad-chip[data-pad-id="' + p1.id + '"]').click();
    seekTo(7.0);
    const tdm = [...document.querySelectorAll('.tpl-card[data-tpl-id="comp_palm_coconut"]')][0];
    tdm.click();
    const ec = state.project.events[state.project.events.length - 1];
    window.__ids.comp = ec.id;
    renderInspector();
    const cards = [...document.querySelectorAll('#inspector-body .substep-card')].length;
    const sp = document.querySelector('#inspector-body [data-bind="step_overrides.1.params.speed"]');
    const hasSpeed = !!sp;
    if (sp) { sp.value = '50'; sp.dispatchEvent(new Event('input', { bubbles: true })); }
    const dl = document.querySelector('#inspector-body [data-bind="step_overrides.1.delay"]');
    if (dl) { dl.value = '0.4'; dl.dispatchEvent(new Event('input', { bubbles: true })); }
    await new Promise(r => setTimeout(r, 700));
    const evNow = state.project.events.find(e => e.id === ec.id);
    const r = state.resolvedById[ec.id];
    const acts = (r?.actions || []).filter(a => a.type === "burst").map(a => ({ template: a.template, tick: a.tick - r.burst_tick, speed: a.params?.speed }));
    return { cards, hasSpeed, ov: evNow.step_overrides, acts, resolveErr: state.resolveError };
  })()`);
  check("composite event shows substep cards", compRes.cards === 2 && compRes.hasSpeed, { cards: compRes.cards, hasSpeed: compRes.hasSpeed });
  check("event-level substep params/delay override reach resolver", compRes.ov && compRes.ov["1"] && compRes.ov["1"].params.speed === 50 && compRes.ov["1"].delay === 0.4 && compRes.acts.length === 2 && compRes.acts[1].speed === 50 && compRes.acts[1].tick === 8 && compRes.resolveErr === null, compRes.acts);

  // 13. template editor: fullscreen big preview, detailed steps, builtin read-only copy
  const tplRes = await ev(`(async () => {
    document.querySelector('#btn-templates').click();
    await new Promise(r => setTimeout(r, 200));
    const builtinItems = [...document.querySelectorAll('#builtin-comp-list .tpl-list-item')].map(x => x.dataset.copyId);
    const hiddenBuiltin = builtinItems.filter(x => ["comp_heart_star","comp_saturn","comp_heart_halo","comp_sea_moon"].includes(x));
    const copyBtn = document.querySelector('#builtin-comp-list [data-copy-tpl="comp_palm_coconut"]');
    if (copyBtn) copyBtn.click();
    await new Promise(r => setTimeout(r, 500));
    const modalBox = document.querySelector('#modal-template .modal-box').getBoundingClientRect();
    const preview = document.querySelector('#tpl-preview-canvas').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#tpl-editor-form .step-card')].length;
    const chips = document.querySelectorAll('#tpl-step-strip .tpl-step-chip').length;
    const optVals = [...document.querySelectorAll('#tpl-editor-form select[data-step-template]')].flatMap(s => [...s.options].map(o => o.value));
    const hiddenOpts = optVals.filter(x => x.startsWith('shape_'));
    // edit step 2 param
    const card = document.querySelector('#tpl-editor-form .step-card[data-step-card="1"]');
    const speed = card ? card.querySelector('input[data-param-key="speed"]') : null;
    const hasSpeed = !!speed;
    if (speed) { speed.value = '45'; speed.dispatchEvent(new Event('input', { bubbles: true })); }
    await new Promise(r => setTimeout(r, 600));
    const tp = { actions: state.tplPreview.actions.length, error: state.tplPreview.error, msg: document.querySelector('#tpl-preview-msg').textContent };
    return { builtinItems: builtinItems.length, hiddenBuiltin, modalW: modalBox.width, modalH: modalBox.height, previewW: preview.width, previewH: preview.height, cards, chips, hiddenOpts, hasSpeed, draftSpeed: state.tplDraft?.steps?.[1]?.params?.speed, tp };
  })()`);
  check("template editor hides removed point-matrix builtins", tplRes.hiddenBuiltin.length === 0 && tplRes.hiddenOpts.length === 0, { hiddenBuiltin: tplRes.hiddenBuiltin, hiddenOpts: tplRes.hiddenOpts });
  check("template editor is large with big preview", tplRes.modalW > 1100 && tplRes.modalH > 500 && tplRes.previewW > 350 && tplRes.previewH > 200, { modal: [tplRes.modalW, tplRes.modalH], preview: [tplRes.previewW, tplRes.previewH] });
  check("template editor renders detailed step cards & live preview", tplRes.cards === 2 && tplRes.chips === 2 && tplRes.hasSpeed && tplRes.draftSpeed === 45 && tplRes.tp.actions === 2 && tplRes.tp.error === null, { cards: tplRes.cards, chips: tplRes.chips, draftSpeed: tplRes.draftSpeed, tp: tplRes.tp });
  await ev(`closeTemplateModal()`);
  await sleep(200);

  // 14. undo/redo basic
  const undoRes = await ev(`(async () => {
    const ec = state.project.events.find(e => e.id === window.__ids.comp);
    setSingleEventSelection(ec.id); renderInspector();
    const nameInput = document.querySelector('#inspector-body input.event-name');
    const oldName = nameInput.value;
    nameInput.value = '改名测试'; nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    const newName = state.project.events.find(e => e.id === ec.id).name;
    await new Promise(r => setTimeout(r, 900));
    doUndo();
    const restored = state.project.events.find(e => e.id === window.__ids.comp)?.name;
    doRedo();
    const redone = state.project.events.find(e => e.id === window.__ids.comp)?.name;
    return { oldName, newName, restored, redone, undoBtn: !document.getElementById('btn-undo').disabled, redoBtn: !document.getElementById('btn-redo').disabled };
  })()`);
  check("undo / redo restore event edit", undoRes.newName === "改名测试" && undoRes.restored === undoRes.oldName && undoRes.redone === "改名测试", undoRes);

  check("no page errors", errors.length === 0, errors.slice(0, 5));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
