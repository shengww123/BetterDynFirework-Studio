// Tests: firework trajectory vertical snapping, launch point vertical centerline snapping, fit button renamed to 重置位置.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9252; const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-vsnap-"));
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

  // 1. fit button renamed to 重置位置 and resets view
  const fitRes = await ev(`(() => {
    const b = document.getElementById('btn-fit');
    const label = b.textContent.trim(), title = b.title;
    state.zoom = 2.3; state.panX = 120; state.panY = -80;
    b.click();
    return { label, title, zoom: state.zoom, panX: state.panX, panY: state.panY };
  })()`);
  check("fit button renamed to 重置位置 and resets zoom/pan", fitRes.label === "重置位置" && fitRes.title.includes("重置位置") && fitRes.zoom === 1 && fitRes.panX === 0 && fitRes.panY === 0, fitRes);

  // setup 3 pads offset at z = 20,30,40 (layout center = 30, world center line = 0)
  await ev(`(() => {
    const vm = document.getElementById('view-mode'); vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#btn-pad-manage').click();
    const set = (id, v) => { const e = document.getElementById(id); e.value = String(v); e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('pad-batch-count', 3); set('pad-batch-spacing', 10); set('pad-batch-axis', 'z');
    set('pad-batch-x', 0); set('pad-batch-y', 64); set('pad-batch-z', 20); set('pad-batch-prefix', 'P');
    document.querySelector('#btn-pad-batch-generate').click();
    document.querySelector('#modal-pads [data-close="modal-pads"]').click();
    drawPreviewFrame();
    return true;
  })()`);
  await sleep(350);

  const dragPadNear = (padIdx, targetZ, alt = false) => ev(`(async () => {
    drawPreviewFrame();
    const pad = state.project.launch_points[${padIdx}];
    const proj = computeProjection();
    const ps = state.padScreen.find(p => p.id === pad.id);
    const canvas = document.getElementById('preview'); const rect = canvas.getBoundingClientRect();
    const x = rect.left + ps.x, y = rect.top + ps.y;
    const dxPx = (${targetZ} - pad.pos[2]) * proj.scale;
    const opt = (cx, cy, extra = {}) => ({ clientX: cx, clientY: cy, pointerId: 61, pointerType: 'mouse', bubbles: true, cancelable: true, ...extra });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + dxPx, y, ${alt ? "{ altKey: true }" : "{}"})));
    const mid = { z: pad.pos[2], x: pad.pos[0], y: pad.pos[1], guides: clone(state.snapGuides) };
    drawPreviewFrame();
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + dxPx, y, ${alt ? "{ altKey: true }" : "{}"})));
    await new Promise(r => setTimeout(r, 200));
    return { mid, after: [...pad.pos], guidesAfter: state.snapGuides.length, scale: proj.scale };
  })()`);
  const doUndo = () => ev(`(async () => { doUndo(); await new Promise(r => setTimeout(r, 200)); return state.project.launch_points.map(p => [...p.pos]); })()`);

  // 2. world vertical center line snapping (z = 0)
  const snapZero = await dragPadNear(2, 0.35, false);
  const guideZero = snapZero.mid.guides.find(g => g.axis === 2 && g.value === 0);
  check("launch point snaps to world vertical center line Z=0 with 中线 guide", snapZero.mid.z === 0 && guideZero && guideZero.label && guideZero.label.includes("中线") && snapZero.guidesAfter === 0, snapZero);
  await doUndo();
  // 3. layout vertical center line snapping (mid of pads 20 and 30 = 30 when dragging P3 whose original 40 included in layout -> all 20,30,40 center 30)
  const snapMid = await dragPadNear(2, 30.35, false);
  const guideMid = snapMid.mid.guides.find(g => g.axis === 2 && g.value === 30);
  check("launch point snaps to layout vertical center line Z=30 with 中线 guide", snapMid.mid.z === 30 && guideMid && guideMid.label && guideMid.label.includes("中线 = 30"), snapMid);
  await doUndo();
  // 4. Alt bypasses centerline snap
  const altDrag = await dragPadNear(2, 0.35, true);
  check("Alt disables launch point vertical centerline snapping", Math.abs(altDrag.mid.z - 0.35) < 0.25 && altDrag.mid.z !== 0 && altDrag.mid.guides.length === 0, altDrag);
  await doUndo();

  // 4b. mirror symmetry about world vertical center line (z = 0): mirror of P1 (z=20) is z=-20
  const snapSymWorld = await dragPadNear(2, -19.7, false);
  const guideSymWorld = snapSymWorld.mid.guides.find(g => g.axis === 2 && g.value === -20);
  check("launch point snaps to mirror position about world vertical centerline", snapSymWorld.mid.z === -20 && guideSymWorld && guideSymWorld.label && guideSymWorld.label.includes("对称") && guideSymWorld.label.includes("中线 0"), snapSymWorld);
  await doUndo();
  // 4c. mirror symmetry about layout vertical center line (pads 10,20,50 -> center 30, mirror of 20 is 40)
  await ev(`(() => { const ps = state.project.launch_points; [10, 20, 50].forEach((z, i) => { ps[i].pos[2] = z; }); drawPreviewFrame(); return true; })()`); await sleep(120);
  const snapSymLayout = await dragPadNear(2, 40.3, false);
  const guideSymLayout = snapSymLayout.mid.guides.find(g => g.axis === 2 && g.value === 40);
  check("launch point snaps to mirror position about layout vertical centerline", snapSymLayout.mid.z === 40 && guideSymLayout && guideSymLayout.label && guideSymLayout.label.includes("对称") && guideSymLayout.label.includes("中线 30"), snapSymLayout);
  await doUndo();

  // 5. trajectory vertical snapping
  await ev(`window.askConfirm = async () => true; document.querySelector('#btn-new').click(); true`); await sleep(300);
  const setupEvent = await ev(`(() => {
    const vm = document.getElementById('view-mode'); vm.value = 'zy'; vm.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('btn-pad-add').click();
    document.querySelector('#tpl-list .tpl-card[data-tpl-id="single_layer"]').click();
    return true;
  })()`);
  await sleep(700);
  await ev(`(() => {
    const evn = state.project.events[0];
    evn.end = [3, 110, 2.5];
    markEventDirty(evn.id, 'end');
    scheduleResolve();
    return true;
  })()`);
  await sleep(350);
  const dragEndNear = (targetZ, alt = false) => ev(`(async () => {
    const evn = state.project.events[0];
    drawPreviewFrame();
    const proj = computeProjection();
    const es = state.endScreen.find(e => e.id === evn.id);
    const canvas = document.getElementById('preview'); const rect = canvas.getBoundingClientRect();
    const x = rect.left + es.x, y = rect.top + es.y;
    const dxPx = (${targetZ} - evn.end[2]) * proj.scale;
    const opt = (cx, cy, extra = {}) => ({ clientX: cx, clientY: cy, pointerId: 62, pointerType: 'mouse', bubbles: true, cancelable: true, ...extra });
    canvas.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
    canvas.dispatchEvent(new PointerEvent('pointermove', opt(x + dxPx, y - 18, ${alt ? "{ altKey: true }" : "{}"})));
    const mid = { end: [...evn.end], guides: clone(state.snapGuides) };
    drawPreviewFrame();
    canvas.dispatchEvent(new PointerEvent('pointerup', opt(x + dxPx, y - 18, ${alt ? "{ altKey: true }" : "{}"})));
    await new Promise(r => setTimeout(r, 250));
    return { mid, after: [...evn.end], start: [...evn.start], guidesAfter: state.snapGuides.length };
  })()`);
  const vSnap = await dragEndNear(0.35, false);
  const vGuide = vSnap.mid.guides.find(g => g.axis === 2 && g.value === 0);
  check("firework endpoint near vertical above launch point snaps to true vertical trajectory", vSnap.mid.end[0] === 0 && vSnap.mid.end[2] === 0 && vSnap.mid.end[1] > 110 && vSnap.after[0] === 0 && vSnap.after[2] === 0 && vGuide && vGuide.label && vGuide.label.includes("垂直轨迹") && vSnap.guidesAfter === 0, vSnap);
  await doUndo();
  await ev(`(() => { const evn = state.project.events[0]; evn.end = [3, 110, 2.5]; markEventDirty(evn.id, 'end'); scheduleResolve(); return true; })()`); await sleep(300);
  const vAlt = await dragEndNear(0.35, true);
  check("Alt disables trajectory vertical snapping", Math.abs(vAlt.mid.end[2] - 0.35) < 0.25 && vAlt.mid.end[2] !== 0 && vAlt.mid.end[0] === 3 && vAlt.mid.guides.length === 0, vAlt);

  check("no page errors", errors.length === 0, errors.slice(0, 3));
  console.log(`SUMMARY: ${passed}/${passed + failed} checks passed`);
} catch (e) { console.error("TEST ERROR", e); failed++; } finally { try { edge.kill(); } catch (e) {} await sleep(200); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(failed ? 1 : 0); }
