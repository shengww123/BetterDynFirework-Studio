// Tests: ray sweep template UI, template editor live preview, general batch parameter categories.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 9235;
const URL_BASE = "http://127.0.0.1:8790/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "studio-edge-lib-"));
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
const setSelect = (sel, val) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);

(async () => {
  try {
    await connect(); await send("Page.enable"); await send("Runtime.enable");
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`);
    await ev(`window.askConfirm = async () => true; true`);
    await sleep(300);

    // ---------- 1. rename + clean button icons ----------
    const top = await ev(`(() => {
      const t = id => document.getElementById(id)?.textContent.trim();
      return { multi: t('btn-multi'), templates: t('btn-templates'), move: t('btn-move'), exp: t('btn-export'),
        allText: document.querySelector('#topbar').innerText,
        emojiInTop: /[\u{1F300}-\u{1FAFF}]/u.test(document.querySelector('#topbar').innerText),
        expNoAnnounce: !!document.getElementById('exp-no-announce') };
    })()`);
    check("topbar buttons renamed, icons removed", top.multi === "面板" && top.templates === "自定义烟花" && top.move === "移动原点" && top.exp === "导出数据包" && !top.emojiInTop && !top.expNoAnnounce, top);
    await ev(`document.querySelector('#btn-move').click(); true`); await sleep(80);
    const moveUi = await ev(`({ title: document.querySelector('#modal-move .modal-head b').textContent, apply: document.getElementById('btn-move-apply').textContent, undo: document.getElementById('btn-move-undo').textContent, body: document.querySelector('#modal-move').innerText })`);
    check("move modal renamed to 移动原点", moveUi.title.includes("移动原点") && !/整体平移|整体移动/.test(moveUi.body) && moveUi.apply === "应用移动" && moveUi.undo === "撤销上一次移动", { title: moveUi.title, apply: moveUi.apply, undo: moveUi.undo });
    await ev(`document.querySelector('#modal-move [data-close]').click(); true`);
    await ev(`document.querySelector('#btn-templates').click(); true`); await sleep(120);
    const tplUi = await ev(`({ title: document.querySelector('#modal-template .modal-head b').textContent, neu: document.getElementById('btn-new-template').textContent, body: document.querySelector('#modal-template').innerText })`);
    check("template editor renamed to 自定义烟花", tplUi.title.includes("自定义烟花") && !tplUi.title.includes("组合模板") && tplUi.neu.includes("新建自定义烟花") && !tplUi.body.includes("组合模板"), { title: tplUi.title, neu: tplUi.neu });
    await ev(`document.querySelector('#modal-template [data-close]').click(); true`);

    // ---------- 2. initial library structure: 名场面花形 + hidden legacy + no 组合模板 ----------
    const lib0 = await ev(`(() => {
      const groups = [...document.querySelectorAll('#tpl-list .tpl-group-head')].map(h => ({ cat: h.dataset.groupCat, count: Number(h.querySelector('.tpl-group-count').textContent), caret: h.querySelector('.tpl-group-caret').textContent }));
      const cards = [...document.querySelectorAll('#tpl-list .tpl-card')].map(c => c.dataset.tplId);
      return { chips: [...document.querySelectorAll('.cat-chip')].map(c => c.dataset.cat), groups, cards };
    })()`);
    const chipsExpected = ["全部","基础球形","特殊形态","射线扫射","名场面花形","自定义模板"];
    check("category chips exclude 组合模板 and use 名场面花形", JSON.stringify(lib0.chips) === JSON.stringify(chipsExpected), lib0.chips);
    const gmap = Object.fromEntries(lib0.groups.map(g => [g.cat, g.count]));
    check("group counts: 基础6 特殊7 射线2 名场面花形6", gmap["基础球形"] === 6 && gmap["特殊形态"] === 7 && gmap["射线扫射"] === 2 && gmap["名场面花形"] === 6 && !("组合模板" in gmap), lib0.groups);
    const keptFinale = ["giant_peony","giant_double_peony","golden_palm","comp_finale","comp_milky_waterfall","comp_palm_coconut"];
    check("名场面花形 keeps only the 6 requested templates", keptFinale.every(id => lib0.cards.includes(id)) && lib0.cards.filter(id => !["single_layer","double_layer","clustered","directional","expanding","nebula","combo_ec","rotatingring","doublehelix","beam","spray","secondary_type1","secondary_type2","ray_sweep","ray_fan","custom_mxrj4x8i"].includes(id)).sort().join(",") === keptFinale.slice().sort().join(","), { cards: lib0.cards });
    const legacyHidden = ["comp_willow","comp_galaxy","comp_peony_ring","comp_cascade","comp_heart_star","comp_saturn","comp_heart_halo","comp_sea_moon","shape_heart","shape_star","shape_ring","shape_sphere","giant_chrysanthemum","giant_dahlia","giant_willow","silver_strobe","sea_waterfall","comp_peacock","comp_diadem","comp_brocade_curtain"];
    check("legacy templates hidden from library", !legacyHidden.some(id => lib0.cards.includes(id)) && lib0.cards.includes("comp_finale"), { bad: legacyHidden.filter(id => lib0.cards.includes(id)), total: lib0.cards.length });
    const inFinale = await ev(`!!document.querySelector('[data-group-items="名场面花形"] .tpl-card[data-tpl-id="comp_finale"]')`);
    check("终章礼花 is grouped under 名场面花形", inFinale === true);
    const icons = await ev(`[...document.querySelectorAll('#tpl-list .tpl-card .tpl-icon')].map(e => e.textContent.trim()).filter(x => /[\u{1F300}-\u{1FAFF}]/u.test(x))`);
    check("built-in sidebar template icons are monochrome", icons.filter(x => x !== "✨").length === 0, icons);

    // ---------- 3. collapse / expand + persistence ----------
    await ev(`document.querySelector('#tpl-list .tpl-group-head[data-group-cat="名场面花形"]').click(); true`);
    await sleep(80);
    const col1 = await ev(`(() => { const items = document.querySelector('[data-group-items="名场面花形"]'); const head = document.querySelector('.tpl-group-head[data-group-cat="名场面花形"]'); return { collapsed: items.classList.contains("collapsed"), display: getComputedStyle(items).display, caret: head.querySelector(".tpl-group-caret").textContent, saved: JSON.parse(localStorage.getItem("better_dynfirework_studio_tpl_collapsed_v1")||"{}") }; })()`);
    check("clicking category header collapses group", col1.collapsed && col1.display === "none" && col1.caret === "▸" && col1.saved["名场面花形"] === true, col1);
    await ev(`document.querySelector('#tpl-list .tpl-group-head[data-group-cat="名场面花形"]').click(); true`); await sleep(80);
    const col2 = await ev(`({ collapsed: document.querySelector('[data-group-items="名场面花形"]').classList.contains("collapsed"), caret: document.querySelector('.tpl-group-head[data-group-cat="名场面花形"] .tpl-group-caret').textContent })`);
    check("clicking again expands group", !col2.collapsed && col2.caret === "▾", col2);
    // collapse 基础球形 and reload -> persisted
    await ev(`document.querySelector('#tpl-list .tpl-group-head[data-group-cat="基础球形"]').click(); true`); await sleep(100);
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`); await sleep(300);
    await ev(`window.askConfirm = async () => true; true`);
    const persisted = await ev(`(() => { const items = document.querySelector('[data-group-items="基础球形"]'); return { collapsed: items?.classList.contains("collapsed"), display: items ? getComputedStyle(items).display : null, hiddenCount: items ? items.querySelectorAll('.tpl-card').length : 0, otherVisible: document.querySelector('[data-group-items="名场面花形"]').classList.contains("collapsed") }; })()`);
    check("collapsed categories persist after reload", persisted.collapsed && persisted.display === "none" && persisted.otherVisible === false, persisted);

    // ---------- 4. manager: add / delete categories, assign, hide/restore, new 名场面花形 ----------
    await ev(`document.querySelector('#btn-library-manage').click(); true`); await sleep(150);
    const mgr0 = await ev(`({ open: !document.getElementById('modal-library').classList.contains('hidden'), rows: document.querySelectorAll('#lib-template-list .lib-tpl-row').length, builtinCats: document.querySelectorAll('#lib-category-list .lib-category-row').length, finaleSel: document.querySelector('.lib-cat-select[data-tpl-id="comp_finale"]')?.value, hiddenText: document.getElementById('lib-hidden-list').innerText })`);
    check("library manager opens with template/category rows", mgr0.open && mgr0.rows >= 22 && mgr0.builtinCats === 5 && mgr0.finaleSel === "名场面花形" && mgr0.hiddenText.includes("没有被移除的模板"), mgr0);

    // invalid category name
    await ev(`(() => { const i = document.getElementById('lib-new-category'); i.value = '名场面花形'; document.getElementById('btn-lib-add-category').click(); return true; })()`); await sleep(250);
    const badCat = await ev(`({ cats: state.library.categories.slice(), toast: document.getElementById('toast-container').innerText })`);
    check("reserved category name rejected", badCat.cats.length === 0 && badCat.toast.includes("内置"), badCat.toast.slice(-120));

    // add valid custom category
    await ev(`(() => { const i = document.getElementById('lib-new-category'); i.value = '我的专属花形'; document.getElementById('btn-lib-add-category').click(); return true; })()`); await sleep(350);
    const addCat = await ev(`({ cats: state.library.categories.slice(), row: !!document.querySelector('#lib-category-list [data-cat-row="我的专属花形"]'), chip: [...document.querySelectorAll('.cat-chip')].map(c => c.dataset.cat) })`);
    check("custom category added and shown in chips/manager", addCat.cats.includes("我的专属花形") && addCat.row && addCat.chip.includes("我的专属花形"), addCat);
    await send("Page.navigate", { url: URL_BASE });
    await wait(`typeof state!=="undefined" && state.meta && state.resolved && document.readyState==="complete"`); await sleep(250);
    await ev(`window.askConfirm = async () => true; true`);
    const afterReload = await ev(`({ cats: state.library.categories.slice(), chip: [...document.querySelectorAll('.cat-chip')].map(c => c.dataset.cat) })`);
    check("custom category persists via /api/library", afterReload.cats.includes("我的专属花形") && afterReload.chip.includes("我的专属花形"), afterReload);

    // assign comp_palm_coconut -> custom category
    await ev(`document.querySelector('#btn-library-manage').click(); true`); await sleep(120);
    await setSelect('.lib-cat-select[data-tpl-id="comp_palm_coconut"]', "我的专属花形"); await sleep(350);
    const assigned = await ev(`({ val: document.querySelector('.lib-cat-select[data-tpl-id="comp_palm_coconut"]')?.value, ov: state.library.template_categories.comp_palm_coconut, inCustomGroup: !!document.querySelector('[data-group-items="我的专属花形"] .tpl-card[data-tpl-id="comp_palm_coconut"]'), finaleCount: document.querySelector('.tpl-group-head[data-group-cat="名场面花形"] .tpl-group-count')?.textContent, api: null })`);
    const apiLib = await (await fetch(URL_BASE + "api/library")).json();
    check("assign template to custom category persists", assigned.val === "我的专属花形" && assigned.ov === "我的专属花形" && assigned.inCustomGroup && assigned.finaleCount === "5" && apiLib.template_categories.comp_palm_coconut === "我的专属花形", { assigned, apiLib });
    // close manager; category chip filter
    await ev(`document.querySelector('#modal-library [data-close]').click(); true`); await sleep(80);
    await ev(`(() => { [...document.querySelectorAll('.cat-chip')].find(c => c.dataset.cat === '我的专属花形').click(); return true; })()`); await sleep(100);
    const chipFilter = await ev(`({ cards: [...document.querySelectorAll('#tpl-list .tpl-card')].map(c => c.dataset.tplId), bars: document.querySelectorAll('#tpl-list .tpl-group-head').length })`);
    check("custom category chip lists only its templates", JSON.stringify(chipFilter.cards) === JSON.stringify(["comp_palm_coconut"]) && chipFilter.bars === 1, chipFilter);
    await ev(`(() => { [...document.querySelectorAll('.cat-chip')].find(c => c.dataset.cat === '全部').click(); return true; })()`); await sleep(80);

    // hide & restore comp_finale
    await ev(`document.querySelector('#btn-library-manage').click(); true`); await sleep(120);
    await ev(`document.querySelector('[data-lib-hide="comp_finale"]').click(); true`); await sleep(350);
    const hidden1 = await ev(`({ hasCard: !!document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_finale"]'), hasHiddenRow: !!document.querySelector('#lib-hidden-list [data-lib-hidden-row="comp_finale"]'), restoreBtn: !!document.querySelector('[data-lib-restore="comp_finale"]'), hiddenIds: state.library.hidden.slice() })`);
    check("hide template removes from library and adds to recoverable list", !hidden1.hasCard && hidden1.hasHiddenRow && hidden1.restoreBtn && hidden1.hiddenIds.includes("comp_finale"), hidden1);
    await ev(`document.querySelector('[data-lib-restore="comp_finale"]').click(); true`); await sleep(350);
    const restored = await ev(`({ hasCard: !!document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_finale"]'), group: document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_finale"]')?.closest('.tpl-group-items')?.dataset.groupItems, hiddenIds: state.library.hidden.slice(), hiddenText: document.getElementById('lib-hidden-list').innerText })`);
    check("restore template brings it back to original category", restored.hasCard && restored.group === "名场面花形" && !restored.hiddenIds.includes("comp_finale"), restored);

    // delete custom category with templates -> moves back to original category
    await setSelect('.lib-cat-select[data-tpl-id="comp_finale"]', "我的专属花形"); await sleep(300);
    let confirmMsgs = await ev(`(() => { window.__confirms = []; window.askConfirm = async (m) => { window.__confirms.push(String(m)); return true; }; return true; })()`);
    await ev(`document.querySelector('[data-lib-del-cat="我的专属花形"]').click(); true`); await sleep(350);
    const delCat = await ev(`({ cats: state.library.categories.slice(), confirms: window.__confirms.slice(), peacockGroup: document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_palm_coconut"]')?.closest('.tpl-group-items')?.dataset.groupItems, diademGroup: document.querySelector('#tpl-list .tpl-card[data-tpl-id="comp_finale"]')?.closest('.tpl-group-items')?.dataset.groupItems, chip: [...document.querySelectorAll('.cat-chip')].map(c => c.dataset.cat) })`);
    check("delete custom category moves templates back to original categories", !delCat.cats.includes("我的专属花形") && !delCat.chip.includes("我的专属花形") && delCat.peacockGroup === "名场面花形" && delCat.diademGroup === "名场面花形" && delCat.confirms.length === 1 && delCat.confirms[0].includes("2 个模板"), delCat);

    // empty custom category can be deleted without confirm
    await ev(`(() => { const i = document.getElementById('lib-new-category'); i.value = '临时分类'; document.getElementById('btn-lib-add-category').click(); return true; })()`); await sleep(300);
    await ev(`(() => { window.__confirms = []; document.querySelector('[data-lib-del-cat="临时分类"]').click(); return true; })()`); await sleep(350);
    const delEmpty = await ev(`({ cats: state.library.categories.slice(), confirms: window.__confirms.slice() })`);
    check("empty custom category deleted without confirm", !delEmpty.cats.includes("临时分类") && delEmpty.confirms.length === 0, delEmpty);

    // new 名场面花形 template via manager button
    await ev(`document.querySelector('#btn-lib-new-show-template').click(); true`); await sleep(200);
    const newDraft = await ev(`({ libHidden: document.getElementById('modal-library').classList.contains('hidden'), tplOpen: !document.getElementById('modal-template').classList.contains('hidden'), cat: document.getElementById('draft-category')?.value, name: document.getElementById('draft-name')?.value })`);
    check("新增名场面花形模板 opens editor pre-set to 名场面花形", newDraft.libHidden && newDraft.tplOpen && newDraft.cat === "名场面花形", newDraft);
    await setInput('#draft-name', '测试名场面花形烟花'); await sleep(60);
    await ev(`document.getElementById('btn-save-template').click(); true`); await sleep(500);
    const savedNew = await ev(`(() => { const t = state.customTemplates.find(x => x.name === '测试名场面花形烟花'); return { id: t?.id || null, cat: t?.category, inGroup: t ? !!document.querySelector('[data-group-items="名场面花形"] .tpl-card[data-tpl-id="' + t.id + '"]') : false, finaleCount: document.querySelector('.tpl-group-head[data-group-cat="名场面花形"] .tpl-group-count')?.textContent, customCount: state.customTemplates.length }; })()`);
    check("new 名场面花形 template saved, categorized and visible in group", savedNew.id && savedNew.cat === "名场面花形" && savedNew.inGroup && savedNew.finaleCount === "7", savedNew);

    // hide new custom template, then save-edit restores it? test hide then delete custom template via editor list
    await ev(`document.querySelector('#modal-template [data-close]').click(); true`); await sleep(60);
    await ev(`document.querySelector('#btn-library-manage').click(); true`); await sleep(100);
    await ev(`document.querySelector('[data-lib-hide="${savedNew.id}"]').click(); true`); await sleep(300);
    const customHidden = await ev(`({ hasCard: !!document.querySelector('#tpl-list .tpl-card[data-tpl-id="${savedNew.id}"]'), hiddenIds: state.library.hidden.slice() })`);
    check("hide custom template works", !customHidden.hasCard && customHidden.hiddenIds.includes(savedNew.id), customHidden);
    await ev(`document.querySelector('[data-lib-restore="${savedNew.id}"]').click(); true`); await sleep(300);
    // delete custom template via editor list
    await ev(`document.querySelector('#modal-library [data-close]').click(); true`);
    await ev(`document.querySelector('#btn-templates').click(); true`); await sleep(120);
    await ev(`window.__confirms = []; document.querySelector('#custom-tpl-list [data-del-tpl="${savedNew.id}"]').click(); true`); await sleep(500);
    const delCustom = await ev(`({ exists: state.customTemplates.some(x => x.id === '${savedNew.id}'), hasCard: !!document.querySelector('#tpl-list .tpl-card[data-tpl-id="${savedNew.id}"]'), confirms: window.__confirms.slice() })`);
    check("deleting custom template removes it from library and manager", !delCustom.exists && !delCustom.hasCard, delCustom);
    await ev(`document.querySelector('#modal-template [data-close]').click(); true`);

    // ---------- 5. export never includes announce, no 报幕 UI ----------
    const exp = await ev(`(() => {
      state.project.announce = { enabled: true, mode: 'actionbar', start_title: '开场', start_chat: '提示', end_title: '结束', event_labels: true, cues: [{ at: 1, mode: 'title', title: '第一幕' }] };
      const out = buildExportProject();
      return { hasAnnounce: Object.prototype.hasOwnProperty.call(out, 'announce'), events: out.events.length, bodyText: document.body.innerText.includes('报幕'), exportOpt: !!document.getElementById('exp-no-announce'), metaHasAnnounce: 'announce' in (state.meta.default_project || {}) };
    })()`);
    check("frontend export strips legacy announce & UI has no 报幕 option", !exp.hasAnnounce && !exp.bodyText && !exp.exportOpt && !exp.metaHasAnnounce, exp);

    // ---------- 6. parallel ray RTL direction through UI/resolver ----------
    await ev(`document.querySelector('#btn-new').click(); true`); await sleep(200);
    await ev(`document.querySelector('#tpl-list .tpl-card[data-tpl-id="ray_sweep"]').click(); true`); await sleep(600);
    await setInput('#inspector-body [data-bind="burst_params.sweep_mode"]', "rtl", "change"); await sleep(350);
    const rayUi = await ev(`(() => { const ev = state.project.events.at(-1); const beams = (state.resolvedById[ev.id]?.actions || []).filter(a => a.type === 'burst' && a.template === 'beam'); return { n: beams.length, xs: beams.map(a => a.pos[0]), hs: [...new Set(beams.map(a => a.params.horizontalAngle))] }; })()`);
    check("parallel ray RTL preview beams point right-to-left (horizontalAngle 180)", rayUi.n === 9 && rayUi.xs.every((v,i,a) => i===0 || v<a[i-1]) && rayUi.hs.length === 1 && rayUi.hs[0] === 180, rayUi);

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
