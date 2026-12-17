// Tests: ray sweep template UI, template editor live preview, general batch parameter categories.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9237;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-confirm-"));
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

async function wait(expr, timeout = 8000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await ev(expr)) return; } catch (e) {} await sleep(120); } throw new Error("wait timeout: " + expr); }
const modalState = () => ev(`(() => { const m = document.getElementById('modal-confirm'); const cs = getComputedStyle(m); return { exists: !!m, visible: !m.classList.contains('hidden') && cs.display !== 'none', title: document.getElementById('confirm-title').textContent, message: document.getElementById('confirm-message').textContent, ok: document.getElementById('confirm-ok').textContent, cancel: document.getElementById('confirm-cancel').textContent, danger: document.getElementById('confirm-ok').classList.contains('danger'), active: document.activeElement?.id || document.activeElement?.tagName, z: cs.zIndex, native: window.__nativeConfirmCalls || 0, events: state.project.events.length, pads: (state.project.launch_points || []).length }; })()`);
const clickSel = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);

(async () => {
  try {
    await connect(); await send("Page.enable"); await send("Runtime.enable");
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`);
    await ev(`window.__nativeConfirmCalls = 0; window.confirm = () => { window.__nativeConfirmCalls++; return false; }; window.alert = () => { window.__nativeAlertCalls = (window.__nativeAlertCalls || 0) + 1; }; true`);
    await sleep(250);

    // prepare one event
    await clickSel('#tpl-list .tpl-card[data-tpl-id="directional"]'); await sleep(600);
    check("setup: 1 event added", (await modalState()).events === 1);

    // ---------- 1. #btn-new uses in-page confirm modal instead of native confirm ----------
    await clickSel('#btn-new'); await sleep(120);
    const m1 = await modalState();
    check("新建空白项目 opens in-page confirm modal (not native confirm)", m1.visible && m1.title === "新建空白项目" && m1.message.includes("未保存") && m1.ok === "新建" && m1.cancel === "取消" && m1.danger && m1.active === "confirm-cancel" && m1.native === 0 && m1.events === 1, m1);
    // Escape cancels
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); true`); await sleep(120);
    const m2 = await modalState();
    check("Esc closes confirm modal without changing project", !m2.visible && m2.events === 1 && m2.native === 0, m2);
    // cancel button
    await clickSel('#btn-new'); await sleep(100);
    await clickSel('#confirm-cancel'); await sleep(100);
    const m3 = await modalState();
    check("取消 button dismisses modal and keeps project", !m3.visible && m3.events === 1, m3);
    // X button
    await clickSel('#btn-new'); await sleep(100);
    await clickSel('#confirm-x'); await sleep(100);
    const m3b = await modalState();
    check("✕ button dismisses modal and keeps project", !m3b.visible && m3b.events === 1, m3b);
    // backdrop click
    await clickSel('#btn-new'); await sleep(100);
    await ev(`document.getElementById('modal-confirm').dispatchEvent(new MouseEvent('click', { bubbles: true })); true`); await sleep(100);
    const m3c = await modalState();
    check("clicking backdrop cancels confirm modal", !m3c.visible && m3c.events === 1, m3c);
    // confirm button
    await clickSel('#btn-new'); await sleep(100);
    await clickSel('#confirm-ok'); await sleep(450);
    const m4 = await modalState();
    check("确定 button creates blank project and closes modal", !m4.visible && m4.events === 0 && m4.native === 0, m4);

    // keyboard Enter on focused OK confirms
    await clickSel('#tpl-list .tpl-card[data-tpl-id="single_layer"]'); await sleep(400);
    await clickSel('#btn-new'); await sleep(100);
    await ev(`(() => { document.getElementById('confirm-ok').focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); return true; })()`); await sleep(350);
    const m5 = await modalState();
    check("Enter on focused 确定 confirms and resets project", !m5.visible && m5.events === 0, m5);

    // direct askConfirm Promise API + custom options
    const promiseRes = await ev(`(async () => {
      const p = askConfirm("第一行\\n第二行", { title: "自定义确认", okText: "执行", cancelText: "放弃", danger: true });
      await new Promise(r => setTimeout(r, 60));
      const vis = !document.getElementById('modal-confirm').classList.contains('hidden');
      const title = document.getElementById('confirm-title').textContent;
      const msg = document.getElementById('confirm-message').textContent;
      const danger = document.getElementById('confirm-ok').classList.contains('danger');
      document.getElementById('confirm-ok').click();
      const r1 = await p;
      const p2 = askConfirm("第二个确认");
      await new Promise(r => setTimeout(r, 60));
      document.getElementById('confirm-cancel').click();
      const r2 = await p2;
      return { vis, title, msg, danger, r1, r2, closed: document.getElementById('modal-confirm').classList.contains('hidden') };
    })()`);
    check("askConfirm Promise resolves true on confirm / false on cancel with custom title/buttons", promiseRes.vis && promiseRes.title === "自定义确认" && promiseRes.msg === "第一行\n第二行" && promiseRes.danger && promiseRes.r1 === true && promiseRes.r2 === false && promiseRes.closed && (await ev(`window.__nativeConfirmCalls`)) === 0, promiseRes);

    // ---------- 2. pad deletion with attached events uses modal ----------
    await clickSel('#btn-pad-add'); await sleep(200);
    await clickSel('#tpl-list .tpl-card[data-tpl-id="single_layer"]'); await sleep(500);
    const padSetup = await ev(`(() => { const p = state.project.launch_points[0]; return { padId: p.id, events: state.project.events.length, attached: state.project.events.filter(e => e.launch_point_id === p.id).length }; })()`);
    await ev(`document.querySelector('#pad-list .pad-chip[data-pad-id="${padSetup.padId}"]').click(); true`); await sleep(200);
    await clickSel('#inspector-body [data-action="delete-pad"]'); await sleep(150);
    const pm1 = await modalState();
    check("deleting launch point with events opens confirm modal with details", pm1.visible && pm1.title === "删除发射点" && pm1.message.includes("1 个烟花") && pm1.message.includes("\n") && pm1.kind !== "x" && pm1.danger && pm1.native === 0 && pm1.pads === 1, pm1);
    await clickSel('#confirm-cancel'); await sleep(150);
    const pm2 = await modalState();
    check("canceling pad deletion keeps pad and event attachment", !pm2.visible && pm2.pads === 1 && (await ev(`state.project.events[0].launch_point_id === state.project.launch_points[0].id`)) === true, pm2);
    await clickSel('#inspector-body [data-action="delete-pad"]'); await sleep(120);
    await clickSel('#confirm-ok'); await sleep(350);
    const padAfter = await ev(`({ pads: state.project.launch_points.length, lp: state.project.events[0].launch_point_id, events: state.project.events.length, modal: !document.getElementById('modal-confirm').classList.contains('hidden') })`);
    check("confirming pad deletion removes pad, keeps event coords as custom", padAfter.pads === 0 && padAfter.lp === null && padAfter.events === 1 && !padAfter.modal, padAfter);

    // ---------- 3. library category delete + custom template delete use modal (stacked over modals) ----------
    await clickSel('#btn-library-manage'); await sleep(150);
    await ev(`(() => { const i = document.getElementById('lib-new-category'); i.value = '确认测试分类'; document.getElementById('btn-lib-add-category').click(); return true; })()`); await sleep(300);
    await ev(`(() => { const el = document.querySelector('.lib-cat-select[data-tpl-id="golden_palm"]'); el.value = '确认测试分类'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(350);
    await clickSel('[data-lib-del-cat="确认测试分类"]'); await sleep(150);
    const lm1 = await modalState();
    const stacked = await ev(`(() => { const a = getComputedStyle(document.getElementById('modal-library')).zIndex; const b = getComputedStyle(document.getElementById('modal-confirm')).zIndex; return { libStillOpen: !document.getElementById('modal-library').classList.contains('hidden'), libZ: a, confirmZ: b }; })()`);
    check("category delete confirm modal stacks above library manager modal", lm1.visible && lm1.title === "删除自定义分类" && lm1.message.includes("1 个模板") && lm1.danger && lm1.native === 0 && stacked.libStillOpen && Number(stacked.confirmZ) > Number(stacked.libZ), { lm1, stacked });
    await clickSel('#confirm-cancel'); await sleep(150);
    const lm2 = await ev(`({ cats: state.library.categories.slice(), stillCustom: document.querySelector('.lib-cat-select[data-tpl-id="golden_palm"]')?.value, modal: !document.getElementById('modal-confirm').classList.contains('hidden') })`);
    check("canceling category delete keeps category and assignment", !lm2.modal && lm2.cats.includes("确认测试分类") && lm2.stillCustom === "确认测试分类", lm2);
    await clickSel('[data-lib-del-cat="确认测试分类"]'); await sleep(120);
    await clickSel('#confirm-ok'); await sleep(400);
    const lm3 = await ev(`({ cats: state.library.categories.slice(), goldenGroup: document.querySelector('#tpl-list .tpl-card[data-tpl-id="golden_palm"]')?.closest('.tpl-group-items')?.dataset.groupItems, modal: !document.getElementById('modal-confirm').classList.contains('hidden') })`);
    check("confirming category delete removes category and moves template back", !lm3.modal && !lm3.cats.includes("确认测试分类") && lm3.goldenGroup === "名场面花形", lm3);
    await clickSel('#modal-library [data-close]'); await sleep(100);

    // create new custom template then delete with cancel/confirm
    await clickSel('#btn-library-manage'); await sleep(100);
    await clickSel('#btn-lib-new-show-template'); await sleep(250);
    await ev(`(() => { const el = document.getElementById('draft-name'); el.value = '确认测试烟花'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(60);
    await clickSel('#btn-save-template'); await sleep(500);
    const newTid = await ev(`state.customTemplates.find(t => t.name === '确认测试烟花')?.id || null`);
    check("setup: custom template created for delete test", !!newTid);
    await ev(`document.querySelector('#custom-tpl-list [data-del-tpl="${newTid}"]').click(); true`); await sleep(150);
    const cm1 = await modalState();
    check("deleting custom template opens in-page confirm modal", cm1.visible && cm1.title === "删除自定义模板" && cm1.message.includes("删除自定义模板") && cm1.danger && cm1.native === 0, cm1);
    await clickSel('#confirm-cancel'); await sleep(150);
    const cm2 = await ev(`({ exists: state.customTemplates.some(t => t.id === '${newTid}'), modal: !document.getElementById('modal-confirm').classList.contains('hidden') })`);
    check("canceling custom template delete keeps template", !cm2.modal && cm2.exists, cm2);
    await ev(`document.querySelector('#custom-tpl-list [data-del-tpl="${newTid}"]').click(); true`); await sleep(120);
    await clickSel('#confirm-ok'); await sleep(500);
    const cm3 = await ev(`({ exists: state.customTemplates.some(t => t.id === '${newTid}'), card: !!document.querySelector('#tpl-list .tpl-card[data-tpl-id="${newTid}"]'), modal: !document.getElementById('modal-confirm').classList.contains('hidden') })`);
    check("confirming custom template delete removes template", !cm3.modal && !cm3.exists && !cm3.card, cm3);
    await clickSel('#modal-template [data-close]'); await sleep(100);

    // ---------- 4. load demo over existing project uses modal ----------
    const evBefore = (await modalState()).events;
    await clickSel('#btn-demo'); await sleep(150);
    const dm1 = await modalState();
    check("载入示例演出 over existing project opens confirm modal", dm1.visible && dm1.title === "载入示例演出" && dm1.message.includes("内容将被替换") === false && dm1.message.includes("当前项目将被替换") && dm1.ok === "载入" && !dm1.danger && dm1.native === 0 && dm1.events === evBefore, dm1);
    await clickSel('#confirm-cancel'); await sleep(120);
    const dm2 = await modalState();
    check("canceling demo load keeps current project", !dm2.visible && dm2.events === evBefore, dm2);
    await clickSel('#btn-demo'); await sleep(120);
    await clickSel('#confirm-ok'); await sleep(500);
    const dm3 = await modalState();
    check("confirming demo load replaces project with demo", !dm3.visible && dm3.events === 5 && dm3.native === 0, dm3);

    // no native alert/confirm used anywhere
    const natives = await ev(`({ confirmCalls: window.__nativeConfirmCalls, alertCalls: window.__nativeAlertCalls || 0 })`);
    check("no browser-native confirm/alert was called during all flows", natives.confirmCalls === 0 && natives.alertCalls === 0, natives);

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
})();
