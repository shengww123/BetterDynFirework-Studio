/* BetterDynFirework Studio frontend (vanilla JS, no external dependencies) */
"use strict";

// ============================================================================
// Utilities
// ============================================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => JSON.parse(JSON.stringify(o));

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function fmtNum(v, digits = 2) {
  const n = Number(v);
  if (!isFinite(n)) return "0";
  return String(Math.round(n * 10 ** digits) / 10 ** digits);
}
function getPath(obj, path) {
  const parts = path.split(".");
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}
function setPath(obj, path, value) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}
function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, ms);
  };
}
function toast(msg, type = "", ms = 3200) {
  const c = $("#toast-container");
  const d = document.createElement("div");
  d.className = "toast " + type;
  d.textContent = msg;
  c.appendChild(d);
  setTimeout(() => { d.style.opacity = "0"; d.style.transition = "opacity .25s"; setTimeout(() => d.remove(), 260); }, ms);
}
function isConfirmModalOpen() {
  const m = document.getElementById("modal-confirm");
  return !!(m && !m.classList.contains("hidden"));
}
// 页内确认弹窗（替代浏览器原生 confirm/alert）：返回 Promise<boolean>，取消/Esc/点遮罩/✕ 为 false
function askConfirm(message, opts = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById("modal-confirm");
    if (!modal) { resolve(false); return; }
    const titleEl = document.getElementById("confirm-title");
    const msgEl = document.getElementById("confirm-message");
    const okBtn = document.getElementById("confirm-ok");
    const cancelBtn = document.getElementById("confirm-cancel");
    const xBtn = document.getElementById("confirm-x");
    if (!titleEl || !msgEl || !okBtn || !cancelBtn) { resolve(false); return; }
    if (typeof modal._finishConfirm === "function") modal._finishConfirm(false);
    titleEl.textContent = opts.title || "请确认";
    msgEl.textContent = String(message == null ? "" : message);
    okBtn.textContent = opts.okText || "确定";
    cancelBtn.textContent = opts.cancelText || "取消";
    okBtn.classList.toggle("danger", opts.danger === true);
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let done = false;
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); return; }
      if (e.key === "Tab") {
        const focusables = [cancelBtn, okBtn, xBtn].filter(Boolean);
        const idx = focusables.indexOf(document.activeElement);
        e.preventDefault();
        const next = e.shiftKey
          ? (idx <= 0 ? focusables.length - 1 : idx - 1)
          : (idx < 0 || idx >= focusables.length - 1 ? 0 : idx + 1);
        focusables[next].focus();
        return;
      }
      if (e.key === "Enter" && document.activeElement === okBtn) { e.preventDefault(); e.stopPropagation(); finish(true); }
    };
    const finish = (val) => {
      if (done) return;
      done = true;
      modal.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      if (xBtn) xBtn.onclick = null;
      modal.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      if (modal._finishConfirm === finish) modal._finishConfirm = null;
      if (prevFocus && prevFocus.isConnected) { try { prevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      resolve(!!val);
    };
    modal._finishConfirm = finish;
    okBtn.onclick = () => finish(true);
    cancelBtn.onclick = () => finish(false);
    if (xBtn) xBtn.onclick = () => finish(false);
    modal.onclick = (e) => { if (e.target === modal) finish(false); };
    document.addEventListener("keydown", onKey, true);
    modal.classList.remove("hidden");
    try { cancelBtn.focus(); } catch (e) { /* ignore */ }
  });
}
function randId(prefix = "evt") {
  return prefix + "_" + Math.random().toString(36).slice(2, 8);
}
function snapTime(t) { return Math.max(0, Math.round(t * 20) / 20); }
function round4(v) {
  const n = Math.round((Number(v) || 0) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
}
// Normalize [x,y,z] like backend generator._vec3: numeric strings allowed; otherwise fallback.
function coordVec3(v, fallback) {
  if (Array.isArray(v) && v.length >= 3) {
    const out = [];
    for (let i = 0; i < 3; i++) {
      const x = v[i];
      if (typeof x === "number" && Number.isFinite(x)) out.push(x);
      else if (typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x))) out.push(Number(x));
      else return [...fallback];
    }
    return out;
  }
  return [...fallback];
}
function numOr(v, def) {
  if (v === null || v === undefined || v === "") return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
function beamPreviewExtent(p) {
  const speed = Math.max(0, numOr(p && p.maxSpeed, 10));
  const life = clamp(numOr(p && p.lifetime, 1.0), 0.05, 10);
  return Math.max(6, Math.min(800, speed * 0.8 * (1 - Math.exp(-1.25 * life))));
}
function maxTimelineHeight() {
  // 70% of window height, but always leave room for topbar (56px) and a usable main area (>=140px)
  const byRatio = Math.round(window.innerHeight * 0.70);
  const bySpace = window.innerHeight - 56 - 140;
  return Math.max(120, Math.min(byRatio, bySpace));
}
function persistPrefs() {
  try {
    localStorage.setItem(LS_BATCH_PREFS, JSON.stringify({ sync: !!state.syncSameTemplate, cats: state.batchCats || {} }));
    if (PANEL === "") localStorage.setItem(LS_TIMELINE_HEIGHT, String(state.timelineHeight));
  } catch (e) { /* ignore */ }
}
function loadExportPrefs() {
  const p = { noSounds: false };
  try {
    const raw = localStorage.getItem(LS_EXPORT_PREFS);
    if (raw) {
      const j = JSON.parse(raw);
      if (j && typeof j === "object") {
        p.noSounds = !!j.noSounds;
      }
    }
  } catch (e) { /* ignore */ }
  return p;
}
function syncExportPrefsDom() {
  const s = $("#exp-no-sounds");
  if (s) s.checked = !!state.exportPrefs.noSounds;
}
function persistExportPrefs() {
  try { localStorage.setItem(LS_EXPORT_PREFS, JSON.stringify(state.exportPrefs)); } catch (e) { /* ignore */ }
}
function applyTimelineHeight() {
  if (PANEL) return; // detached panel windows do not own the main window timeline height
  const el = $("#timeline-wrap");
  if (!el) return;
  if (state.dock && state.dock.timeline && (!state.dock.timeline.open || state.dock.timeline.floating)) return;
  const maxH = maxTimelineHeight();
  state.timelineHeight = clamp(Math.round(Number(state.timelineHeight) || 208), 120, Math.max(120, maxH));
  el.style.flexBasis = "";
  el.style.height = state.timelineHeight + "px";
}

const HEX_RE = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;
function normHex(v, fallback = "#FFFFFF") {
  let s = String(v == null ? "" : v).trim();
  if (!HEX_RE.test(s)) s = fallback;
  s = s.replace("#", "");
  if (s.length === 3) s = s.split("").map((c) => c + c).join("");
  return "#" + s.toUpperCase();
}
function hexToRgb(hex) {
  hex = normHex(hex);
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function rgbToCss(rgb, a = 1) {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${a})`;
}
function lerp(a, b, t) { return a + (b - a) * t; }
function lerpRgb(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

// ============================================================================
// State
// ============================================================================
// localStorage key prefix (with one-time migration from the legacy DynFirework Studio keys)
const LS_OLD_PREFIX = "dynfirework_studio_";
const LS_PREFIX = "better_dynfirework_studio_";
const LS_MIGRATE_SUFFIXES = [
  "project_v1", "sync_offsets_v1", "batch_prefs_v1", "timeline_height_v1",
  "export_prefs_v1", "marquee_append_v1", "dock_v1", "tpl_collapsed_v1", "library_v1",
];
(function migrateLegacyStudioStorage() {
  try {
    for (const suf of LS_MIGRATE_SUFFIXES) {
      const oldK = LS_OLD_PREFIX + suf;
      const newK = LS_PREFIX + suf;
      if (localStorage.getItem(newK) == null) {
        const v = localStorage.getItem(oldK);
        if (v != null) localStorage.setItem(newK, v);
      }
    }
  } catch (e) { /* ignore */ }
})();
const LS_KEY = LS_PREFIX + "project_v1";
const PANEL = (() => {
  try {
    const p = new URLSearchParams(location.search).get("panel");
    return ["preview", "timeline", "inspector", "library", "show"].includes(p) ? p : "";
  } catch (e) { return ""; }
})();
const WINDOW_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
const SYNC_CHANNEL_NAME = "better_dynfirework_studio_sync_v1";
let syncChannel = null;
try { if (typeof BroadcastChannel !== "undefined") syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME); } catch (e) { syncChannel = null; }
const LS_SYNC_OFFSETS = LS_PREFIX + "sync_offsets_v1"; // legacy, migrated to LS_BATCH_PREFS
const LS_BATCH_PREFS = LS_PREFIX + "batch_prefs_v1";
const LS_TIMELINE_HEIGHT = LS_PREFIX + "timeline_height_v1";
const LS_EXPORT_PREFS = LS_PREFIX + "export_prefs_v1";
const LS_MARQUEE_APPEND = LS_PREFIX + "marquee_append_v1";
const LS_DOCK = LS_PREFIX + "dock_v1";
const TIMELINE_ROW_H = 36;
const OFFSET_KEYS = ["start_jitter", "end_mode", "end_offset", "end_region", "height_jitter", "unique_endpoint"];
const TIME_RANDOM_KEYS = ["time_jitter", "flight_jitter", "burst_jitter"];
// 批量应用到同种烟花（同模板）的可选参数类别
const BATCH_CATEGORIES = [
  { key: "burst", label: "爆炸效果参数（颜色 / 速度 / 粒子数 / 时长等）" },
  { key: "flight", label: "飞行参数（飞行模式 / 物理 / 爆炸延迟）" },
  { key: "coords", label: "起点与终点坐标（复制相同坐标）" },
  { key: "offsets", label: "随机偏移设置（起点/终点偏移、区域、高度随机、终点唯一）" },
  { key: "timeRandom", label: "时间随机量（发射时间 / 飞行时长 / 爆炸时间随机）" },
  { key: "sounds", label: "音效（发射/爆炸音效开关与半径）" },
];
const DEFAULT_BATCH_CATS = { burst: true, flight: false, coords: false, offsets: true, timeRandom: false, sounds: false };

const state = {
  meta: null,
  project: null,
  customTemplates: [],
  selectedId: null,
  resolved: null,
  resolvedById: {},
  resolveToken: 0,
  resolveTimer: null,
  resolveError: null,
  currentTime: 0,
  playing: false,
  lastTs: 0,
  pxPerSec: 48,
  viewMode: "xy",
  zoom: 1,
  panX: 0,
  panY: 0,
  tplCategory: "全部",
  tplSearch: "",
  tplCollapsed: {},
  library: { hidden: [], categories: [], template_categories: {} },
  particles: [],
  timelineRows: [],
  drag: null,
  tplDraft: null,
  tplEditingId: null,
  syncSameTemplate: false,
  batchCats: { ...DEFAULT_BATCH_CATS },
  timelineHeight: 208,
  timelineRowCount: 1,
  lastMoveUndo: null,
  moveAnchor: [0, 64, 0],
  pendingTimelineRender: false,
  tplPreview: { actions: [], duration: 5, time: 0, lastSpawnT: -1e6, particles: [], token: 0, error: null, lastTs: 0 },
  playbackRole: "idle",
  lastPlaybackSync: 0,
  lastPauseTs: 0,
  lastDriverMsgTs: 0,
  panelWindows: {},
  syncRev: 0,
  baseRev: 0,
  dirtyEvents: new Map(),
  dirtyDefaults: false,
  dirtyCustom: false,
  helloRequestId: "",
  lastHelloRev: 0,
  inspectedTemplateId: null,
  exportPrefs: { noSounds: false },
  selectedEventIds: new Set(),
  selectionKind: "none",
  activePadId: null,
  editScope: "self",
  appendMarquee: true,
  clipboard: null,
  undoStack: [],
  redoStack: [],
  undoKey: "",
  undoAt: 0,
  restoringHistory: false,
  dirtyPads: false,
  tplStepIdx: 0,
  padScreen: [],
  padDrag: null,
  endScreen: [],
  endDrag: null,
  snapGuides: [],
  moveAnchorPadId: null,
  moveAnchorLabel: "",
  dock: null,
  colWidths: { library: null, inspector: null },
  dockReady: false,
  dockApplying: false,
  topDockZ: 90,
  showActive: false,
  showMode: "",
  showPrev: null,
  showLoop: false,
  showViewMode: "xy",
  showPendingAutoplay: false,
  showIdleTimer: null,
  showStarted: false,
  showScrubbing: false,
};

const LS_TPL_COLLAPSED = LS_PREFIX + "tpl_collapsed_v1";
const LS_LIBRARY = LS_PREFIX + "library_v1";
const BUILTIN_CATEGORIES = ["基础球形", "特殊形态", "射线扫射", "名场面花形", "自定义模板"];
const CATEGORIES = ["全部", ...BUILTIN_CATEGORIES];
const RESERVED_CATEGORIES = new Set(["全部", ...BUILTIN_CATEGORIES, "组合模板"]);

// ============================================================================
// Template helpers
// ============================================================================
const REMOVED_TEMPLATE_IDS = new Set([
  "shape_heart", "shape_star", "shape_ring", "shape_sphere",
  "comp_heart_star", "comp_saturn", "comp_heart_halo", "comp_sea_moon",
  "comp_willow", "comp_galaxy", "comp_peony_ring", "comp_cascade",
  "giant_chrysanthemum", "giant_dahlia", "giant_willow", "silver_strobe", "sea_waterfall",
  "comp_peacock", "comp_diadem", "comp_brocade_curtain",
]);
function normalizeLibrary(lib) {
  const out = { hidden: [], categories: [], template_categories: {} };
  if (!lib || typeof lib !== "object") return out;
  for (const id of Array.isArray(lib.hidden) ? lib.hidden : []) {
    const tid = String(id || "").trim();
    if (tid && !out.hidden.includes(tid)) out.hidden.push(tid);
  }
  for (const c of Array.isArray(lib.categories) ? lib.categories : []) {
    const name = String(c || "").replace(/[\x00-\x1f]+/g, "").trim().slice(0, 24);
    if (name && !RESERVED_CATEGORIES.has(name) && !out.categories.includes(name)) out.categories.push(name);
  }
  if (lib.template_categories && typeof lib.template_categories === "object") {
    for (const [id, cat] of Object.entries(lib.template_categories)) {
      const tid = String(id || "").trim();
      const c = String(cat || "").trim().slice(0, 24);
      if (tid && c && c !== "全部") out.template_categories[tid] = c;
    }
  }
  return out;
}
function isLibraryHiddenId(id) { return (state.library?.hidden || []).includes(id); }
function templateHardHidden(t) {
  return !!(t && (t.hidden || REMOVED_TEMPLATE_IDS.has(t.id)));
}
function isTemplateHidden(t) {
  return !!(t && (templateHardHidden(t) || isLibraryHiddenId(t.id)));
}
function templateBaseCategory(t) {
  if (!t) return "自定义模板";
  const c = String(t.category || "").trim();
  if (!c || c === "全部") return "自定义模板";
  return c;
}
function effectiveTemplateCategory(t) {
  if (!t) return "";
  const ov = state.library?.template_categories?.[t.id];
  if (ov && ov !== "全部") return ov;
  return templateBaseCategory(t);
}
function allTemplates() {
  if (!state.meta) return [];
  return [...(state.meta.atomic || []), ...(state.meta.composites || []), ...state.customTemplates];
}
function allCategoryNames() {
  const out = [...BUILTIN_CATEGORIES];
  for (const c of state.library?.categories || []) if (!out.includes(c)) out.push(c);
  for (const t of allTemplates()) {
    if (templateHardHidden(t)) continue;
    const c = effectiveTemplateCategory(t);
    if (c && c !== "组合模板" && !out.includes(c)) out.push(c);
  }
  return out;
}
function categoriesList() { return ["全部", ...allCategoryNames()]; }
function templateMap() {
  const m = {};
  for (const t of state.meta.atomic) m[t.id] = t;
  for (const t of state.meta.composites) m[t.id] = t;
  for (const t of state.customTemplates) m[t.id] = t;
  return m;
}
function getTemplate(id) { return templateMap()[id] || null; }
function templateFields(tpl) {
  if (!tpl) return [];
  if (tpl.kind === "atomic") return tpl.params || [];
  return (tpl.params && tpl.params.length) ? tpl.params : [];
}
function templateDefaults(tpl) {
  const out = {};
  for (const f of templateFields(tpl)) out[f.key] = f.default;
  return out;
}
function templateUsesEventColors(tpl) {
  if (!tpl) return false;
  if (tpl.kind === "composite") return (tpl.steps || []).some((s) => s.use_event_colors);
  return false;
}
function selectedEvent() {
  if (!state.project || !state.selectedId) return null;
  return state.project.events.find((e) => e.id === state.selectedId) || null;
}
function ensureDefaults(ev) {
  // defensive fill of missing/invalid structures (older saved projects)
  const base = state.meta.default_event;
  for (const k of ["flight", "burst_params", "sounds", "random"]) {
    if (!ev[k] || typeof ev[k] !== "object") ev[k] = clone(base[k]);
  }
  const tpl = getTemplate(ev.template);
  if (tpl) {
    const defs = templateDefaults(tpl);
    ev.burst_params = { ...defs, ...(ev.burst_params && typeof ev.burst_params === "object" ? ev.burst_params : {}) };
  }
  const defFlight = state.meta.default_flight;
  for (const k of Object.keys(defFlight)) {
    if (ev.flight[k] === null || ev.flight[k] === undefined) ev.flight[k] = clone(defFlight[k]);
  }
  ev.flight = { ...clone(defFlight), ...ev.flight };
  const defRnd = clone(state.meta.default_random);
  for (const k of ["time_jitter", "flight_jitter", "burst_jitter", "height_jitter"]) {
    const raw = ev.random[k];
    const n = (raw === null || raw === undefined || raw === "") ? NaN : Number(raw);
    ev.random[k] = Number.isFinite(n) ? n : defRnd[k];
  }
  for (const k of ["start_jitter", "end_offset", "end_region"]) {
    const arr = ev.random[k];
    const ok = Array.isArray(arr) && arr.length >= 3 && [0, 1, 2].every((i) => arr[i] !== null && arr[i] !== undefined && arr[i] !== "" && Number.isFinite(Number(arr[i])));
    ev.random[k] = ok ? [Number(arr[0]), Number(arr[1]), Number(arr[2])] : [...defRnd[k]];
  }
  ev.random.end_mode = ["fixed", "offset", "region"].includes(ev.random.end_mode) ? ev.random.end_mode : defRnd.end_mode;
  ev.random.unique_endpoint = !!ev.random.unique_endpoint;
  const defSnd = state.meta.default_sounds;
  ev.sounds = { ...clone(defSnd), ...(ev.sounds && typeof ev.sounds === "object" ? ev.sounds : {}) };
  for (const k of ["radius"]) {
    const raw = ev.sounds[k];
    const n = (raw === null || raw === undefined || raw === "") ? NaN : Number(raw);
    ev.sounds[k] = Number.isFinite(n) ? n : defSnd[k];
  }
  ev.sounds.launch = ev.sounds.launch === undefined ? defSnd.launch : !!ev.sounds.launch;
  ev.sounds.burst = ev.sounds.burst === undefined ? defSnd.burst : !!ev.sounds.burst;
  if (!ev.step_overrides || typeof ev.step_overrides !== "object" || Array.isArray(ev.step_overrides)) ev.step_overrides = {};
  if (!Array.isArray(ev.start_offset) || ev.start_offset.length < 3) ev.start_offset = [0, 0, 0];
  ev.start_offset = coordVec3(ev.start_offset, [0, 0, 0]);
  if (ev.launch_point_id && !padById(ev.launch_point_id)) ev.launch_point_id = null;
}

function makeEventFromTemplate(tpl, opts = {}) {
  const defStart = state.project.defaults?.start || [0, 64, 0];
  const defEnd = state.project.defaults?.end || [0, 110, 0];
  const activePad = padById(state.activePadId) || (state.project.launch_points || [])[0] || null;
  let pad = null;
  if (opts.launch_point_id) pad = padById(opts.launch_point_id);
  else if (!opts.start && activePad) pad = activePad;
  let start = pad ? [...pad.pos] : [...defStart];
  let offset = [0, 0, 0];
  if (opts.start) {
    start = coordVec3(opts.start, defStart);
    if (pad) offset = [round4(start[0] - pad.pos[0]), round4(start[1] - pad.pos[1]), round4(start[2] - pad.pos[2])];
  }
  const ev = {
    id: randId("evt"),
    name: opts.name || tpl.name,
    enabled: true,
    time: opts.time != null ? snapTime(opts.time) : snapTime(state.currentTime),
    template: tpl.id,
    start,
    start_offset: offset,
    launch_point_id: pad ? pad.id : null,
    end: [...defEnd],
    flight_mode: "launch",
    flight: clone(state.meta.default_flight),
    burst_params: templateDefaults(tpl),
    burst_delay: 0.0,
    step_overrides: {},
    random: {
      ...clone(state.meta.default_random),
      start_jitter: [0, 0, 0], end_offset: [0, 0, 0], end_region: [0, 0, 0],
    },
    sounds: clone(state.meta.default_sounds),
  };
  if (opts.end) ev.end = [...opts.end];
  if (opts.overrides) Object.assign(ev, opts.overrides);
  return ev;
}

function buildDemoProject() {
  const p = {
    name: "demo_show", mc_version: "26.4", namespace: "firework", seed: 20261216,
    defaults: { start: [0, 64, 0], end: [0, 112, 0] },
    events: [], custom_templates: [],
  };
  state.project = p; // makeEventFromTemplate reads defaults from state.project
  const tmap = templateMap();
  const add = (tplId, opts) => {
    const tpl = tmap[tplId];
    if (!tpl) return;
    const ev = makeEventFromTemplate(tpl, opts);
    p.events.push(ev);
    return ev;
  };
  // 1. opening willow
  add("comp_willow", {
    name: "开场·金色垂柳", time: 0.2, start: [-12, 64, 0], end: [0, 118, 0],
    overrides: {
      flight: { ...clone(state.meta.default_flight), duration: 2.2, color1: "#FFE9A8", color2: "#FFD27A", shell_color: "#FFD27A", shell_size: 0.6 },
      random: { ...clone(state.meta.default_random), time_jitter: 0.05, end_mode: "region", end_region: [2, 1, 2], unique_endpoint: true },
    },
  });
  // 2. single layer
  add("single_layer", {
    name: "蓝色单层球形", time: 1.6, start: [12, 64, 0], end: [-10, 108, 4],
    overrides: {
      flight: { ...clone(state.meta.default_flight), duration: 2.0, color1: "#8FD3FF", color2: "#FFFFFF", shell_color: "#8FD3FF" },
      burst_params: { color1: "#3B82F6", color2: "#FFFFFF", speed: 24, particle_count: 90, duration: 3.0, lifetime: 1.1, enable_tail_flicker: true },
      random: { ...clone(state.meta.default_random), time_jitter: 0.08, end_offset: [2, 2, 2], end_mode: "offset" },
    },
  });
  // 3. double layer
  add("double_layer", {
    name: "金色双层牡丹", time: 3.6, start: [-6, 64, -8], end: [8, 122, -4],
    overrides: {
      flight: { ...clone(state.meta.default_flight), duration: 2.3, color1: "#FFFFFF", color2: "#FFE066", shell_color: "#FFE066" },
      burst_params: { ...templateDefaults(tmap["double_layer"]), outer_color1: "#FF3B30", outer_color2: "#FFE066", inner_color1: "#FFFFFF", inner_color2: "#FFE066", inner_speed: 40, outer_speed: 64 },
      random: { ...clone(state.meta.default_random), time_jitter: 0.1, flight_jitter: 0.1, end_mode: "region", end_region: [3, 2, 3], unique_endpoint: true },
    },
  });
  // 4. peacock fan
  add("comp_peacock", {
    name: "孔雀开屏", time: 6.2, start: [0, 64, 0], end: [0, 108, 0],
    overrides: {
      flight_mode: "none",
    },
  });
  // 5. finale
  add("comp_finale", {
    name: "终章礼花", time: 8.0, start: [0, 64, 0], end: [0, 126, 0],
    overrides: {
      flight: { ...clone(state.meta.default_flight), duration: 2.4, color1: "#FFFFFF", color2: "#FFD93D", shell_color: "#FFD93D" },
      random: { ...clone(state.meta.default_random), time_jitter: 0.08, flight_jitter: 0.08, end_mode: "region", end_region: [3, 2, 3], unique_endpoint: true },
    },
  });
  return p;
}

// ============================================================================
// Project persistence / API
// ============================================================================
function mergeCustomTemplatesPreferFirst(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      if (!t || !t.id || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}
function projectForApi() {
  // Always include templates embedded in the project (e.g. demo_all_templates' custom_demo_ring),
  // even if state.customTemplates was temporarily out of sync after restore / multi-window sync.
  const custom = mergeCustomTemplatesPreferFirst(state.customTemplates, state.project && state.project.custom_templates);
  return { ...state.project, custom_templates: custom };
}
function touchRev() {
  state.syncRev = Math.max(Date.now(), (state.syncRev || 0) + 1);
}
function markEventDirty(id, path) {
  if (!state.dirtyEvents) state.dirtyEvents = new Map();
  if (!state.dirtyEvents.has(id)) state.dirtyEvents.set(id, new Set());
  const set = state.dirtyEvents.get(id);
  if (path) set.add(path); else set.add("__whole__");
  touchRev();
}
function markAllCoordsDirty() {
  for (const ev of state.project.events) {
    markEventDirty(ev.id, "start");
    markEventDirty(ev.id, "end");
  }
  state.dirtyDefaults = true;
  touchRev();
}
function deletePath(obj, path) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur == null) return;
    cur = cur[parts[i]];
  }
  if (cur && typeof cur === "object") delete cur[parts[parts.length - 1]];
}
function mergeDirtyIntoProject(localProj, targetProj) {
  const dirty = state.dirtyEvents;
  if (!localProj || !targetProj || !dirty || !dirty.size) return targetProj;
  for (const [evId, fields] of dirty) {
    const localEv = localProj.events.find((e) => e.id === evId);
    const remoteEv = targetProj.events.find((e) => e.id === evId);
    if (!localEv || !remoteEv) continue;
    for (const path of fields) {
      if (path === "__whole__") {
        for (const k of Object.keys(localEv)) {
          if (localEv[k] !== undefined) remoteEv[k] = clone(localEv[k]);
        }
        continue;
      }
      const val = getPath(localEv, path);
      if (val === undefined) deletePath(remoteEv, path);
      else setPath(remoteEv, path, clone(val));
    }
  }
  return targetProj;
}
function writeLocalNow() {
  try {
    let projectToWrite = state.project;
    let customToWrite = state.customTemplates;
    const dirtyCount = state.dirtyEvents ? state.dirtyEvents.size : 0;
    const hasDirty = dirtyCount > 0 || state.dirtyDefaults || state.dirtyCustom || state.dirtyPads;
    let saved = null;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (e) { saved = null; }
    let revToWrite = Math.max(Date.now(), state.syncRev || 0);
    if (saved && saved.project && Array.isArray(saved.project.events)) {
      const savedRev = Number(saved.rev) || 0;
      if (savedRev > (state.baseRev || 0) && savedRev !== (state.syncRev || 0) && hasDirty) {
        // Another window wrote a newer snapshot since our base. Merge our pending field edits onto it.
        const base = saved.project;
        mergeDirtyIntoProject(state.project, base);
        if (state.dirtyDefaults) base.defaults = clone(state.project.defaults || { start: [0, 64, 0], end: [0, 110, 0] });
        if (state.dirtyCustom) customToWrite = state.customTemplates;
        else if (Array.isArray(saved.customTemplates)) { customToWrite = saved.customTemplates; state.customTemplates = saved.customTemplates; }
        if (state.dirtyPads) {
          base.launch_points = clone(state.project.launch_points || []);
          state.activePadId = state.activePadId && (base.launch_points || []).some((p) => p.id === state.activePadId) ? state.activePadId : (base.launch_points?.[0]?.id || null);
        }
        projectToWrite = base;
        revToWrite = Math.max(revToWrite, savedRev + 1);
        // our local project now becomes the merged one; refresh non-focused UI
        state.project = base;
        if (!Array.isArray(state.project.custom_templates)) state.project.custom_templates = [];
        syncTopFields();
        renderTemplateLibrary();
        const active = document.activeElement;
        const typingInsp = active instanceof HTMLElement && $("#inspector-body").contains(active);
        if (!typingInsp) renderInspector();
        else syncInspectorDomFromState();
        renderTimeline();
        scheduleResolve();
      }
    }
    localStorage.setItem(LS_KEY, JSON.stringify({ project: projectToWrite, customTemplates: customToWrite, rev: revToWrite }));
    state.syncRev = revToWrite;
    state.baseRev = revToWrite;
    if (state.dirtyEvents) state.dirtyEvents.clear();
    state.dirtyDefaults = false;
    state.dirtyCustom = false;
    state.dirtyPads = false;
  } catch (e) { /* ignore quota */ }
}
// Persist synchronously: background windows throttle timers, and synchronous writes keep multi-window edits ordered.
function persistLocal() {
  touchRev();
  writeLocalNow();
}
function persistLocalNow() {
  touchRev();
  writeLocalNow();
}

// ---------------- multi-window sync (BroadcastChannel + localStorage storage events) ----------------
function broadcastSync(msg) {
  if (!syncChannel) return;
  try {
    msg.from = WINDOW_ID;
    syncChannel.postMessage(msg);
  } catch (e) { /* ignore */ }
}
function currentSelectionIds() {
  if (state.selectionKind === "pad") return [];
  if (state.selectionKind === "multi") {
    const ids = [...(state.selectedEventIds || [])];
    if (state.selectedId && !ids.includes(state.selectedId)) ids.push(state.selectedId);
    return ids;
  }
  return state.selectedId ? [state.selectedId] : [];
}
function broadcastSelect() {
  broadcastSync({
    type: "select",
    id: state.selectedId === undefined ? null : state.selectedId,
    ids: currentSelectionIds(),
    kind: state.selectionKind || "none",
    padId: state.activePadId || null,
  });
}
function broadcastPlayback(force = false, claim = false) {
  if (!syncChannel) return;
  const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  if (!force && !claim && now - state.lastPlaybackSync < 50) return;
  state.lastPlaybackSync = now;
  broadcastSync({ type: "playback", t: state.currentTime, playing: !!state.playing, claim: !!claim, ts: Date.now() });
}
function mergeLocalDirtyInto(remoteProj) {
  return mergeDirtyIntoProject(state.project, remoteProj);
}
function syncInspectorDomFromState() {
  const ev = selectedEvent();
  const body = $("#inspector-body");
  if (!ev || !body) return;
  ensureDefaults(ev);
  const active = document.activeElement;
  for (const el of $$("[data-bind]", body)) {
    if (el === active) continue;
    const path = el.dataset.bind;
    const val = getPath(ev, path);
    if (val === undefined) continue;
    const kind = el.dataset.kind || (el.type === "checkbox" ? "bool" : el.type === "number" ? "number" : "text");
    if (kind === "bool") el.checked = !!val;
    else if (kind === "color" || kind === "hex") el.value = normHex(val, el.value || "#FFFFFF");
    else el.value = val;
  }
  updateInspectorVisibility();
  updateResolvedInfo();
}
function applyRemoteProject(proj, customTemplates, remoteRev) {
  if (!proj || !Array.isArray(proj.events)) return;
  if (state.drag) {
    try { state.drag.bar.classList.remove("dragging"); } catch (e) { /* ignore */ }
    state.drag = null;
    state.pendingTimelineRender = false;
  }
  const hadEventDirty = !!(state.dirtyEvents && state.dirtyEvents.size);
  const hadDefaults = !!state.dirtyDefaults;
  const hadCustom = !!state.dirtyCustom;
  const localDefaults = hadDefaults ? clone(state.project.defaults || { start: [0, 64, 0], end: [0, 110, 0] }) : null;
  const localCustom = hadCustom ? clone(state.customTemplates || []) : null;
  const incoming = mergeLocalDirtyInto(proj);
  if (localDefaults) incoming.defaults = localDefaults;
  const incomingCustom = localCustom || (Array.isArray(customTemplates) ? customTemplates : state.customTemplates);
  const hadDirty = hadEventDirty || hadDefaults || hadCustom;
  state.project = incoming;
  if (!state.project.defaults || typeof state.project.defaults !== "object") {
    state.project.defaults = { start: [0, 64, 0], end: [0, 110, 0] };
  }
  if (!Array.isArray(state.project.custom_templates)) state.project.custom_templates = [];
  normalizeProjectPads(state.project);
  if (state.selectedId && !state.project.events.some((e) => e.id === state.selectedId)) state.selectedId = null;
  state.selectedEventIds = new Set([...state.selectedEventIds].filter((id) => state.project.events.some((e) => e.id === id)));
  if (!state.selectedId && state.selectedEventIds.size) state.selectedId = [...state.selectedEventIds][0];
  if (state.selectionKind === "pad" && !padById(state.activePadId)) state.selectionKind = state.selectedId ? "event" : "none";
  if (Array.isArray(incomingCustom)) {
    state.customTemplates = mergeCustomTemplatesPreferFirst(incomingCustom, state.project.custom_templates);
  }
  const rrev = Number(remoteRev);
  if (!hadDirty && Number.isFinite(rrev) && rrev < (state.syncRev || 0)) {
    // stale snapshot delivered after we already wrote/applied a newer revision
    return;
  }
  if (hadDirty) {
    state.syncRev = Math.max(Date.now(), (state.syncRev || 0) + 1, (Number.isFinite(rrev) ? rrev : 0) + 1);
    state.baseRev = Math.max(state.baseRev || 0, Number.isFinite(rrev) ? rrev : 0);
    persistLocal(); // synchronous write of merged state
  } else if (Number.isFinite(rrev)) {
    state.syncRev = Math.max(state.syncRev || 0, rrev);
    state.baseRev = Math.max(state.baseRev || 0, rrev);
  }
  syncTopFields();
  renderTemplateLibrary();
  renderPadList();
  renderPadManageList();
  const active = document.activeElement;
  const typingInsp = active instanceof HTMLElement && $("#inspector-body").contains(active);
  if (!typingInsp || state.selectionKind === "multi") {
    renderInspector();
  } else {
    const ev = selectedEvent();
    if (ev) ensureDefaults(ev);
    if (ev && state.inspectedTemplateId === ev.template) syncInspectorDomFromState();
    else updateResolvedInfo();
  }
  renderTimeline();
  state.resolveError = null;
  scheduleResolve();
}
function applyBatchPrefsObject(bp) {
  if (!bp || typeof bp !== "object") return;
  state.syncSameTemplate = !!bp.sync;
  if (bp.cats && typeof bp.cats === "object") {
    state.batchCats = { ...DEFAULT_BATCH_CATS };
    for (const c of BATCH_CATEGORIES) if (typeof bp.cats[c.key] === "boolean") state.batchCats[c.key] = bp.cats[c.key];
  }
}
function syncBatchPrefsDom() {
  const cb = $("#sync-same-template");
  if (cb) cb.checked = !!state.syncSameTemplate;
  for (const el of $$("#inspector-body [data-batch-cat]")) {
    el.checked = !!(state.batchCats || {})[el.dataset.batchCat];
  }
}
function handleSyncMessage(msg) {
  if (!msg || typeof msg !== "object" || msg.from === WINDOW_ID) return;
  if (msg.type === "dock-request") {
    if (!PANEL && msg.panel && state.dock && state.dock[msg.panel]) {
      const cfg = state.dock[msg.panel];
      if (cfg.detached || cfg.floating) window.__dockPanelFromWindow(msg.panel);
    }
    return;
  }
  if (msg.type === "detached-closed") {
    if (!PANEL && msg.panel && state.dock && state.dock[msg.panel] && state.dock[msg.panel].detached) {
      window.__onDetachedPanelClosed(msg.panel);
    }
    return;
  }
  if (msg.type === "library-updated") {
    const n = normalizeLibrary(msg.library);
    if (JSON.stringify(n) === JSON.stringify(normalizeLibrary(state.library))) return;
    state.library = n;
    refreshLibraryUI();
    return;
  }
  if (msg.type === "hello") {
    if (msg.from && state.project) {
      broadcastSync({
        type: "state", to: msg.from, requestId: msg.requestId, rev: state.syncRev || 0,
        project: projectForApi(), customTemplates: state.customTemplates,
        selectedId: state.selectedId, selectedIds: currentSelectionIds(),
        selectionKind: state.selectionKind, activePadId: state.activePadId,
        currentTime: state.currentTime, playing: !!state.playing,
      });
    }
    return;
  }
  if (msg.type === "state") {
    if (msg.to !== WINDOW_ID) return;
    if (msg.requestId && state.helloRequestId && msg.requestId !== state.helloRequestId) return;
    if (!msg.project || !Array.isArray(msg.project.events)) return;
    const rev = Number(msg.rev) || 0;
    if (rev < (state.lastHelloRev || 0)) return; // an older responder arrived late
    state.lastHelloRev = rev;
    applyRemoteProject(msg.project, Array.isArray(msg.customTemplates) ? msg.customTemplates : state.customTemplates, rev);
    if (Array.isArray(msg.selectedIds)) {
      let valid = msg.selectedIds.filter((id) => state.project.events.some((e) => e.id === id));
      if (msg.selectionKind === "pad") valid = [];
      else if (msg.selectedId && msg.selectionKind !== "multi") valid = state.project.events.some((e) => e.id === msg.selectedId) ? [msg.selectedId] : [];
      else if (msg.selectedId && !valid.includes(msg.selectedId)) valid = [...valid, msg.selectedId];
      state.selectedEventIds = new Set(valid);
      state.selectedId = msg.selectedId && valid.includes(msg.selectedId) ? msg.selectedId : (valid[0] || null);
      if (msg.activePadId !== undefined && padById(msg.activePadId)) state.activePadId = msg.activePadId;
      state.selectionKind = msg.selectionKind === "pad" && padById(state.activePadId) ? "pad" : (valid.length > 1 ? "multi" : (state.selectedId ? "event" : (padById(state.activePadId) ? "pad" : "none")));
      renderPadList();
      const active = document.activeElement;
      const typing = active instanceof HTMLElement && $("#inspector-body").contains(active);
      const selEv = selectedEvent();
      if (!typing || !selEv || (state.selectionKind === "multi" && state.selectedEventIds.size > 1) || state.inspectedTemplateId !== selEv.template) renderInspector();
      renderTimeline();
    } else if (msg.selectedId !== undefined && (msg.selectedId === null || state.project.events.some((e) => e.id === msg.selectedId))) {
      state.selectedId = msg.selectedId;
      state.selectedEventIds = new Set(msg.selectedId ? [msg.selectedId] : []);
      if (msg.activePadId !== undefined && padById(msg.activePadId)) state.activePadId = msg.activePadId;
      state.selectionKind = msg.selectionKind === "pad" && padById(state.activePadId) ? "pad" : (msg.selectedId ? "event" : (padById(state.activePadId) ? "pad" : "none"));
      renderPadList();
      const active = document.activeElement;
      const typing = active instanceof HTMLElement && $("#inspector-body").contains(active);
      const selEv = selectedEvent();
      if (!typing || !selEv || state.inspectedTemplateId !== selEv.template) renderInspector();
      renderTimeline();
    }
    if (typeof msg.currentTime === "number" && Number.isFinite(msg.currentTime) && state.playbackRole !== "driver") {
      state.currentTime = clamp(msg.currentTime, 0, showDuration());
      state.playing = !!msg.playing;
      state.playbackRole = state.playing ? "follower" : "idle";
      state.lastDriverMsgTs = state.playing ? Date.now() : 0;
      state.particles = [];
      updatePlayheadUI();
      updatePreviewInfo();
      syncPlayButton();
    }
    return;
  }
  if (msg.type === "select") {
    const id = msg.id === undefined ? null : msg.id;
    let ids = Array.isArray(msg.ids) ? msg.ids.filter((x) => state.project.events.some((e) => e.id === x)) : (id ? [id] : []);
    const padId = msg.padId && padById(msg.padId) ? msg.padId : state.activePadId;
    let kind = msg.kind || (ids.length > 1 ? "multi" : (id ? "event" : (padId ? "pad" : "none")));
    if (kind === "pad") ids = [];
    else if (id && kind !== "multi") ids = state.project.events.some((e) => e.id === id) ? [id] : [];
    else if (id && !ids.includes(id)) ids = [...ids, id];
    const sameIds = ids.length === state.selectedEventIds.size && ids.every((x) => state.selectedEventIds.has(x));
    if (sameIds && state.selectedId === id && state.selectionKind === kind && state.activePadId === padId) return;
    state.selectedId = id && ids.includes(id) ? id : (ids[0] || id || null);
    state.selectedEventIds = new Set(ids);
    state.activePadId = padId;
    state.selectionKind = kind === "pad" && padId ? "pad" : (ids.length > 1 ? "multi" : (state.selectedId ? "event" : (padId ? "pad" : "none")));
    state.editScope = "self";
    renderPadList();
    const active = document.activeElement;
    const typing = active instanceof HTMLElement && $("#inspector-body").contains(active);
    const selEv = selectedEvent();
    if (!typing || !selEv || state.selectionKind === "multi" || state.selectionKind === "pad" || state.inspectedTemplateId !== selEv.template) renderInspector();
    else syncInspectorDomFromState();
    if (!state.drag) renderTimeline();
    drawPreviewFrame();
    return;
  }
  if (msg.type === "seek") {
    const t = Number(msg.t);
    if (!Number.isFinite(t)) return;
    seekTo(t, { broadcast: false });
    if (state.playbackRole === "driver" && state.playing) broadcastPlayback(true, false);
    return;
  }
  if (msg.type === "playback") {
    const t = Number(msg.t);
    if (!Number.isFinite(t)) return;
    const wantPlaying = !!msg.playing;
    const msgTs = Number.isFinite(Number(msg.ts)) ? Number(msg.ts) : Date.now();
    if (!wantPlaying) {
      state.lastPauseTs = Math.max(state.lastPauseTs || 0, msgTs);
      state.lastDriverMsgTs = 0;
      state.playing = false;
      state.playbackRole = "idle";
      state.currentTime = clamp(t, 0, showDuration());
      state.particles = [];
      updatePlayheadUI();
      updatePreviewInfo();
      syncPlayButton();
      return;
    }
    // ignore in-flight playing=true frames sent before the latest pause
    if (msgTs <= (state.lastPauseTs || 0)) return;
    if (msg.claim) {
      state.lastPauseTs = 0;
      state.lastDriverMsgTs = Date.now();
      state.playbackRole = "follower";
      state.playing = true;
      state.currentTime = clamp(t, 0, showDuration());
      state.particles = [];
      updatePlayheadUI();
      updatePreviewInfo();
      syncPlayButton();
      return;
    }
    if (state.playbackRole === "driver") return;
    const wasPlaying = state.playing;
    state.lastDriverMsgTs = Date.now();
    state.playbackRole = "follower";
    state.playing = true;
    if (!wasPlaying) {
      state.currentTime = clamp(t, 0, showDuration());
      state.particles = [];
      updatePlayheadUI();
      updatePreviewInfo();
      syncPlayButton();
    } else if (Math.abs(state.currentTime - t) > 0.12) {
      state.currentTime = clamp(t, 0, showDuration());
      updatePlayheadUI();
      updatePreviewInfo();
    }
    return;
  }
}
function initSyncBridge() {
  window.addEventListener("storage", (e) => {
    if (e.key === LS_KEY && e.newValue) {
      try {
        const saved = JSON.parse(e.newValue);
        if (!saved || !saved.project || !Array.isArray(saved.project.events)) return;
        applyRemoteProject(saved.project, Array.isArray(saved.customTemplates) ? saved.customTemplates : state.customTemplates, saved.rev);
      } catch (err) { /* ignore malformed remote state */ }
    } else if (e.key === LS_BATCH_PREFS && e.newValue) {
      try { applyBatchPrefsObject(JSON.parse(e.newValue)); syncBatchPrefsDom(); } catch (err) { /* ignore */ }
    } else if (e.key === LS_TIMELINE_HEIGHT && e.newValue && PANEL === "") {
      const h = Number(e.newValue);
      if (Number.isFinite(h) && h >= 120) { state.timelineHeight = h; applyTimelineHeight(); }
    } else if (e.key === LS_MARQUEE_APPEND && e.newValue !== null) {
      state.appendMarquee = e.newValue !== "0";
      const chk = $("#tl-append-select");
      if (chk) chk.checked = state.appendMarquee;
    } else if (e.key === LS_LIBRARY && e.newValue) {
      try {
        const saved = JSON.parse(e.newValue);
        if (saved && saved.library && saved.from !== WINDOW_ID) {
          const n = normalizeLibrary(saved.library);
          if (JSON.stringify(n) !== JSON.stringify(normalizeLibrary(state.library))) {
            state.library = n;
            refreshLibraryUI();
          }
        }
      } catch (err) { /* ignore */ }
    } else if (e.key === LS_DOCK && e.newValue && !PANEL && state.dockReady) {
      try {
        const incoming = JSON.parse(e.newValue);
        if (incoming && incoming.panels) {
          state.dock = normalizeDockPrefs(incoming);
          state.colWidths = normalizeColWidths(incoming.widths);
          applyDockLayout({ skipSave: true });
        }
      } catch (err) { /* ignore */ }
    }
  });
  if (syncChannel) {
    syncChannel.onmessage = (ev) => {
      try { handleSyncMessage(ev.data); } catch (err) { /* ignore */ }
    };
  }
  state.helloRequestId = WINDOW_ID + "-" + Date.now();
  state.lastHelloRev = 0;
  broadcastSync({ type: "hello", requestId: state.helloRequestId });
}
async function apiGet(url) {
  const r = await fetch(url);
  return await r.json();
}
async function apiPost(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { data = { ok: false, error: text }; }
  if (!r.ok || data.ok === false) throw new Error(data.error || ("HTTP " + r.status));
  return data;
}

// ============================================================================
// Resolve pipeline
// ============================================================================
function scheduleResolve() {
  if (state.resolveTimer) clearTimeout(state.resolveTimer);
  state.resolveTimer = setTimeout(() => { state.resolveTimer = null; doResolve(); }, 90);
}
async function doResolve() {
  const token = ++state.resolveToken;
  try {
    const data = await apiPost("/api/resolve", { project: projectForApi() });
    if (token !== state.resolveToken) return;
    state.resolved = data;
    state.resolvedById = {};
    for (const ev of data.events) state.resolvedById[ev.id] = ev;
    state.resolveError = null;
    updateResolvedInfo();
    if (state.drag) state.pendingTimelineRender = true;
    else renderTimeline();
    updatePreviewInfo();
    if (isShowActive() && state.showPendingAutoplay) {
      state.showPendingAutoplay = false;
      resizeShowCanvas();
      startShowPlayback(true);
    }
    if (state.playing && state.currentTime > playEndTime() && !isShowActive()) { state.currentTime = playEndTime(); state.playing = false; syncPlayButton(); }
  } catch (err) {
    if (token !== state.resolveToken) return;
    state.resolveError = err.message || String(err);
    updateResolvedInfo();
    toast("生成预览失败: " + state.resolveError, "error", 4200);
  }
}
function updateResolvedInfo() {
  const box = $("#resolved-info");
  if (!box) return;
  const ev = selectedEvent();
  if (!ev) { box.innerHTML = ""; return; }
  const r = state.resolvedById[ev.id];
  if (state.resolveError) {
    box.innerHTML = `<div class="err">${escapeHtml(state.resolveError)}</div>`;
    return;
  }
  if (!r) { box.innerHTML = `<div>解析中…</div>`; return; }
  const lines = [];
  if (r.flight_mode === "none") {
    lines.push(`直接引爆: <b>${fmtNum(r.burst_tick / 20)}s</b> (tick ${r.burst_tick})`);
  } else {
    lines.push(`实际发射: <b>${fmtNum(r.launch_tick / 20)}s</b> (tick ${r.launch_tick}) · 飞行 ${fmtNum(r.flight_duration)}s`);
    lines.push(`实际爆炸: <b>${fmtNum(r.burst_tick / 20)}s</b> (tick ${r.burst_tick})`);
  }
  lines.push(`发射点: (${fmtNum(r.start[0])}, ${fmtNum(r.start[1])}, ${fmtNum(r.start[2])})`);
  lines.push(`爆炸点: (${fmtNum(r.end[0])}, ${fmtNum(r.end[1])}, ${fmtNum(r.end[2])})`);
  if (r.random_offset) {
    const ro = r.random_offset;
    const anyStart = ro.start.some((v) => Math.abs(v) > 1e-6);
    const anyEnd = ro.end.some((v) => Math.abs(v) > 1e-6);
    if (anyStart || anyEnd) {
      lines.push(`随机偏移 → 起点 Δ(${ro.start.map((v) => fmtNum(v)).join(", ")}) · 终点 Δ(${ro.end.map((v) => fmtNum(v)).join(", ")})`);
    }
  }
  let html = lines.join("<br>");
  if (r.warnings && r.warnings.length) {
    html += "<br>" + r.warnings.map((w) => `<span class="warn">${escapeHtml(w)}</span>`).join("<br>");
  }
  box.innerHTML = html;
}

// ============================================================================
// Template library (sidebar)
// ============================================================================
function renderCategoryBar() {
  const bar = $("#tpl-cat-bar");
  const cats = categoriesList();
  if (!cats.includes(state.tplCategory)) state.tplCategory = "全部";
  bar.innerHTML = cats.map((c) =>
    `<span class="cat-chip ${state.tplCategory === c ? "active" : ""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</span>`
  ).join("");
}
function renderTemplateLibrary() {
  renderCategoryBar();
  const list = $("#tpl-list");
  if (!list) return;
  const all = allTemplates().filter((t) => !isTemplateHidden(t));
  const q = state.tplSearch.trim().toLowerCase();
  const cats = allCategoryNames();
  const filtered = all.filter((t) => {
    if (state.tplCategory !== "全部" && effectiveTemplateCategory(t) !== state.tplCategory) return false;
    if (q && !((t.name + " " + (t.description || "")).toLowerCase().includes(q))) return false;
    return true;
  });
  if (!filtered.length) {
    list.innerHTML = `<div class="empty" style="padding:22px 10px">没有匹配的模板<br><span class="hint">可在「分类」中恢复已移除的模板或添加新分类</span></div>`;
    return;
  }
  // group by effective category, ordered by category list
  const groups = new Map();
  for (const c of cats) groups.set(c, []);
  for (const t of filtered) {
    const cat = effectiveTemplateCategory(t);
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(t);
  }
  let html = "";
  for (const [cat, items] of groups) {
    if (!items.length) continue;
    const collapsed = !q && !!state.tplCollapsed[cat];
    html += `<div class="tpl-group-head" data-group-cat="${escapeHtml(cat)}" title="点击${collapsed ? "展开" : "收起"}分类「${escapeHtml(cat)}」"><span class="tpl-group-caret">${collapsed ? "▸" : "▾"}</span><span class="tpl-group-name">${escapeHtml(cat)}</span><span class="tpl-group-count">${items.length}</span></div>`;
    html += `<div class="tpl-group-items${collapsed ? " collapsed" : ""}" data-group-items="${escapeHtml(cat)}">`;
    for (const t of items) {
      html += `
        <div class="tpl-card" data-tpl-id="${escapeHtml(t.id)}" title="${escapeHtml(t.description || t.name)}">
          <div class="tpl-icon" style="color:${escapeHtml(t.color || "#FFD166")}">${escapeHtml(t.icon || "✦")}</div>
          <div class="tpl-meta">
            <div class="tpl-name">${escapeHtml(t.name)}</div>
            <div class="tpl-desc">${escapeHtml(t.description || "")}</div>
          </div>
        </div>`;
    }
    html += `</div>`;
  }
  list.innerHTML = html;
}
function persistTplCollapsed() {
  try { localStorage.setItem(LS_TPL_COLLAPSED, JSON.stringify(state.tplCollapsed || {})); } catch (e) { /* ignore */ }
}
function toggleTemplateGroup(cat) {
  if (!cat) return;
  state.tplCollapsed[cat] = !state.tplCollapsed[cat];
  persistTplCollapsed();
  renderTemplateLibrary();
}
function setAllTemplateGroupsCollapsed(collapsed) {
  for (const c of allCategoryNames()) state.tplCollapsed[c] = !!collapsed;
  persistTplCollapsed();
  renderTemplateLibrary();
}

// ---------------------------------------------------------------------------
// Template library manager (custom categories / hide & restore templates)
// ---------------------------------------------------------------------------
let libraryBusy = false;
function refreshLibraryUI() {
  if (!state.meta) return;
  renderTemplateLibrary();
  const mgr = $("#modal-library");
  if (mgr && !mgr.classList.contains("hidden")) renderLibraryManager();
  const tplModal = $("#modal-template");
  if (tplModal && !tplModal.classList.contains("hidden")) renderTemplateEditorLists();
}
function setLocalLibrary(lib) {
  state.library = normalizeLibrary(lib);
  try { localStorage.setItem(LS_LIBRARY, JSON.stringify({ library: state.library, from: WINDOW_ID, at: Date.now() })); } catch (e) { /* ignore */ }
  broadcastSync({ type: "library-updated", library: state.library });
  refreshLibraryUI();
}
async function persistLibrary(nextLib) {
  const res = await apiPost("/api/library", { library: normalizeLibrary(nextLib) });
  setLocalLibrary(res.library || nextLib);
  return state.library;
}
async function addLibraryCategory(rawName) {
  const name = String(rawName || "").replace(/[\x00-\x1f]+/g, "").trim().slice(0, 24);
  if (!name) { toast("请输入分类名称", "error"); return false; }
  if (RESERVED_CATEGORIES.has(name)) { toast(`「${name}」是内置/保留分类名，不能重复添加`, "error", 3600); return false; }
  if (state.library.categories.includes(name) || allCategoryNames().includes(name)) { toast("该分类已存在", "error"); return false; }
  if (libraryBusy) return false;
  libraryBusy = true;
  try {
    const next = normalizeLibrary(state.library);
    next.categories.push(name);
    await persistLibrary(next);
    delete state.tplCollapsed[name];
    persistTplCollapsed();
    renderTemplateLibrary();
    toast(`已添加分类「${name}」`, "success");
    return true;
  } catch (err) { toast("添加分类失败: " + err.message, "error", 4200); return false; }
  finally { libraryBusy = false; }
}
async function deleteLibraryCategory(name) {
  if (!name || !state.library.categories.includes(name)) return;
  const all = allTemplates();
  const affected = all.filter((t) => effectiveTemplateCategory(t) === name);
  if (affected.length) {
    const msg = `删除分类「${name}」？其中 ${affected.length} 个模板将移回原分类或「自定义模板」。`;
    if (!(await askConfirm(msg, { title: "删除自定义分类", okText: "删除", danger: true }))) return;
  }
  if (libraryBusy) return;
  libraryBusy = true;
  try {
    const next = normalizeLibrary(state.library);
    next.categories = next.categories.filter((c) => c !== name);
    for (const t of affected) {
      if (templateBaseCategory(t) === name) next.template_categories[t.id] = "自定义模板";
      else delete next.template_categories[t.id];
    }
    if (state.tplCategory === name) state.tplCategory = "全部";
    delete state.tplCollapsed[name];
    persistTplCollapsed();
    await persistLibrary(next);
    toast(`已删除分类「${name}」${affected.length ? `，${affected.length} 个模板已移回「自定义模板」` : ""}`);
  } catch (err) { toast("删除分类失败: " + err.message, "error", 4200); }
  finally { libraryBusy = false; }
}
async function assignTemplateCategory(tplId, cat) {
  const t = getTemplate(tplId);
  if (!t || !cat) return;
  if (libraryBusy) return;
  libraryBusy = true;
  try {
    const next = normalizeLibrary(state.library);
    const base = templateBaseCategory(t);
    if (cat === base) delete next.template_categories[tplId];
    else next.template_categories[tplId] = cat;
    await persistLibrary(next);
    toast(`已将「${t.name}」归入分类「${cat}」`, "success", 2400);
  } catch (err) { toast("修改分类失败: " + err.message, "error", 4200); }
  finally { libraryBusy = false; }
}
async function hideLibraryTemplate(tplId) {
  const t = getTemplate(tplId);
  if (!t || templateHardHidden(t)) return;
  if (libraryBusy) return;
  libraryBusy = true;
  try {
    const next = normalizeLibrary(state.library);
    if (!next.hidden.includes(tplId)) next.hidden.push(tplId);
    await persistLibrary(next);
    toast(`已从模板库移除「${t.name}」，可在「分类 → 已移除的模板」中恢复`, "success", 3000);
  } catch (err) { toast("移除失败: " + err.message, "error", 4200); }
  finally { libraryBusy = false; }
}
async function restoreLibraryTemplate(tplId) {
  const t = getTemplate(tplId);
  if (!t) return;
  if (libraryBusy) return;
  libraryBusy = true;
  try {
    const next = normalizeLibrary(state.library);
    next.hidden = next.hidden.filter((id) => id !== tplId);
    await persistLibrary(next);
    toast(`已恢复模板「${t.name}」到模板库`, "success", 2600);
  } catch (err) { toast("恢复失败: " + err.message, "error", 4200); }
  finally { libraryBusy = false; }
}
function categoryOptionsHtml(selected) {
  const cats = allCategoryNames();
  if (selected && !cats.includes(selected)) cats.push(selected);
  return cats.map((c) => `<option value="${escapeHtml(c)}" ${c === selected ? "selected" : ""}>${escapeHtml(c)}</option>`).join("");
}
function renderLibraryManager() {
  const catListEl = $("#lib-category-list");
  if (!catListEl) return;
  const all = allTemplates();
  const usable = all.filter((t) => !templateHardHidden(t));
  const countIn = (cat) => usable.filter((t) => effectiveTemplateCategory(t) === cat).length;
  let catsHtml = "";
  for (const c of BUILTIN_CATEGORIES) {
    catsHtml += `<div class="lib-category-row" data-cat-row="${escapeHtml(c)}"><span class="name">${escapeHtml(c)}</span><span class="hint">内置分类 · ${countIn(c)} 个模板</span></div>`;
  }
  for (const c of state.library.categories) {
    const n = countIn(c);
    catsHtml += `<div class="lib-category-row" data-cat-row="${escapeHtml(c)}"><span class="name">${escapeHtml(c)}</span><span class="hint">自定义分类 · ${n} 个模板</span><button class="small danger" data-lib-del-cat="${escapeHtml(c)}" title="${n ? "删除后该分类下的模板会移回原分类或「自定义模板」" : "删除这个自定义分类"}">删除</button></div>`;
  }
  catListEl.innerHTML = catsHtml;

  const visible = usable.filter((t) => !isLibraryHiddenId(t.id));
  const tplListEl = $("#lib-template-list");
  if (!visible.length) {
    tplListEl.innerHTML = `<div class="empty" style="padding:14px">模板库是空的</div>`;
  } else {
    tplListEl.innerHTML = visible.map((t) => {
      const cat = effectiveTemplateCategory(t);
      return `<div class="lib-tpl-row" data-lib-tpl-row="${escapeHtml(t.id)}">
        <span class="lib-tpl-icon" style="color:${escapeHtml(t.color || "#FFD166")}">${escapeHtml(t.icon || "✦")}</span>
        <span class="lib-tpl-name" title="${escapeHtml(t.description || t.name)}">${escapeHtml(t.name)}</span>
        <select class="lib-cat-select" data-tpl-id="${escapeHtml(t.id)}" title="修改归属分类">${categoryOptionsHtml(cat)}</select>
        <button class="small danger" data-lib-hide="${escapeHtml(t.id)}" title="从模板库移除（可恢复）">移除</button>
      </div>`;
    }).join("");
  }
  const hardIds = new Set(all.filter((t) => templateHardHidden(t)).map((t) => t.id));
  const hiddenIds = state.library.hidden.filter((id) => {
    const t = getTemplate(id);
    return t && !hardIds.has(id);
  });
  const hiddenEl = $("#lib-hidden-list");
  if (!hiddenIds.length) {
    hiddenEl.innerHTML = `<div class="hint" style="padding:2px 2px">没有被移除的模板（旧版点阵图案与旧版组合烟花模板已永久删除，不在可恢复列表中）</div>`;
  } else {
    hiddenEl.innerHTML = hiddenIds.map((id) => {
      const t = getTemplate(id);
      return `<div class="lib-hidden-row" data-lib-hidden-row="${escapeHtml(id)}">
        <span>${escapeHtml(t.icon || "✦")}</span>
        <span class="name">${escapeHtml(t.name)} <span class="hint">· 原分类：${escapeHtml(effectiveTemplateCategory(t))}</span></span>
        <button class="small primary" data-lib-restore="${escapeHtml(id)}" title="恢复到模板库">恢复</button>
      </div>`;
    }).join("");
  }
}
function openLibraryManager() {
  renderLibraryManager();
  $("#modal-library").classList.remove("hidden");
}


function onAddTemplateClick(tplId) {
  const tpl = getTemplate(tplId);
  if (!tpl || isTemplateHidden(tpl)) return;
  pushUndo("添加烟花", null);
  const ev = makeEventFromTemplate(tpl);
  state.project.events.push(ev);
  setSingleEventSelection(ev.id);
  renderPadList();
  renderInspector();
  scheduleResolve();
  persistLocal();
  const pad = padById(ev.launch_point_id);
  toast(`已添加「${tpl.name}」@ ${fmtNum(ev.time)}s${pad ? " · 发射点 " + pad.name : ""}`);
  syncTimelineScrollToTime(ev.time);
}
function syncTimelineScrollToTime(t) {
  const scroll = $("#timeline-scroll");
  const x = t * state.pxPerSec;
  if (x < scroll.scrollLeft + 20 || x > scroll.scrollLeft + scroll.clientWidth - 60) {
    scroll.scrollLeft = Math.max(0, x - 100);
  }
}

// ============================================================================
// Generic form field rendering
// ============================================================================
function colorFieldHtml(bind, value, extraAttrs = "") {
  const hex = normHex(value);
  return `
    <input type="color" data-bind="${bind}" data-kind="color" value="${hex}" ${extraAttrs}>
    <input type="text" class="hex" data-bind="${bind}" data-kind="hex" value="${hex}" spellcheck="false" ${extraAttrs}>`;
}
function renderFieldRows(fields, values, bindPrefix, opts = {}) {
  let html = "";
  let lastGroup = null;
  for (const f of fields) {
    const path = bindPrefix ? `${bindPrefix}.${f.key}` : f.key;
    const val = values ? values[f.key] : f.default;
    if (f.group && f.group !== lastGroup && opts.groupHeaders !== false) {
      html += `<div class="sub-label">${escapeHtml(f.group)}</div>`;
    }
    lastGroup = f.group || null;
    const attrs = opts.stepAttrs ? opts.stepAttrs(f.key) : `data-bind="${path}"`;
    if (f.type === "bool") {
      html += `<div class="row checkbox-row"><input type="checkbox" ${attrs} data-kind="bool" ${val ? "checked" : ""}><label>${escapeHtml(f.label)}</label></div>`;
    } else if (f.type === "color") {
      const hex = normHex(val);
      html += `<div class="row"><label class="fld-label">${escapeHtml(f.label)}</label><input type="color" ${attrs} data-kind="color" value="${hex}"><input type="text" class="hex" ${attrs} data-kind="hex" value="${hex}" spellcheck="false"></div>`;
    } else if (f.type === "select") {
      const options = (f.options || []).map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === val ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("");
      html += `<div class="row"><label class="fld-label">${escapeHtml(f.label)}</label><select ${attrs} data-kind="select">${options}</select></div>`;
    } else if (f.type === "text") {
      html += `<div class="row"><label class="fld-label">${escapeHtml(f.label)}</label><input type="text" ${attrs} data-kind="text" value="${escapeHtml(val ?? "")}"></div>`;
    } else {
      // number / int
      const step = f.step != null ? f.step : (f.type === "int" ? 1 : 0.1);
      const min = f.min != null ? `min="${f.min}"` : "";
      const max = f.max != null ? `max="${f.max}"` : "";
      html += `<div class="row"><label class="fld-label">${escapeHtml(f.label)}</label><input type="number" ${attrs} data-kind="${f.type}" step="${step}" ${min} ${max} value="${val ?? ""}">${f.unit ? `<span class="unit">${escapeHtml(f.unit)}</span>` : ""}</div>`;
    }
  }
  return html;
}

// ============================================================================
// Inspector (right panel)
// ============================================================================
const FLIGHT_ROWS = [
  { key: "duration", label: "飞行时长", type: "number", min: 0.05, step: 0.1, unit: "秒", modes: "launch spiral launchspark" },
  { key: "k", label: "阻力系数 k", type: "number", min: 0.01, step: 0.05, unit: "", modes: "launch spiral launchspark" },
  { key: "m0", label: "质量 m0", type: "number", min: 0.01, step: 0.1, unit: "", modes: "launch spiral launchspark" },
  { key: "lifetime", label: "轨迹粒子寿命", type: "number", min: 0.05, step: 0.1, unit: "秒", modes: "launch spiral" },
  { key: "rho", label: "轨迹密度 rho", type: "number", min: 0.1, step: 0.5, unit: "个/t", modes: "launch spiral" },
  { key: "spiral_radius", label: "螺旋半径", type: "number", min: 0.1, step: 0.5, unit: "格", modes: "spiral" },
  { key: "spiral_speed", label: "螺旋速度", type: "number", min: 0, step: 0.5, unit: "", modes: "spiral" },
  { key: "shrink_exponent", label: "收缩指数", type: "number", min: 0, step: 0.1, unit: "", modes: "spiral" },
  { key: "particle_count", label: "轨迹粒子数", type: "int", min: 1, step: 1, unit: "个", modes: "spiral launchspark" },
  { key: "color1", label: "轨迹起始色", type: "color", modes: "launch spiral launchspark" },
  { key: "color2", label: "轨迹结束色", type: "color", modes: "launch spiral launchspark" },
];

function flightRowHtml(key, label, inputHtml, modes) {
  return `<div class="row" data-flight-row data-modes="${modes || "launch spiral launchspark"}">
    <label class="fld-label">${label}</label>${inputHtml}
  </div>`;
}

function renderInspector() {
  if (state.selectionKind === "pad") {
    const pad = padById(state.activePadId);
    if (pad) { renderPadInspectorBody(pad); return; }
  }
  if (state.selectionKind === "multi" && state.selectedEventIds.size > 1) {
    renderMultiInspector();
    return;
  }
  const ev = selectedEvent();
  const emptyEl = $("#inspector-empty");
  const body = $("#inspector-body");
  if (!ev) {
    state.inspectedTemplateId = null;
    emptyEl.classList.remove("hidden");
    body.classList.add("hidden");
    body.innerHTML = "";
    return;
  }
  ensureDefaults(ev);
  emptyEl.classList.add("hidden");
  body.classList.remove("hidden");
  const tpl = getTemplate(ev.template);
  state.inspectedTemplateId = ev.template;
  const tplOptions = buildTemplateOptions(ev.template);
  const fp = ev.flight, rnd = ev.random, snd = ev.sounds;
  const sameTplCount = state.project.events.filter((x) => x.template === ev.template).length;
  const sameTplName = tpl?.name || ev.template;
  const samePadCount = ev.launch_point_id ? state.project.events.filter((x) => x.launch_point_id === ev.launch_point_id).length : 0;
  const scope = state.editScope || "self";
  let html = "";

  // ---- header
  html += `
    <div class="insp-head">
      <span class="insp-badge">${escapeHtml(tpl?.icon || "✦")} ${escapeHtml(tpl?.category || "")}</span>
      <input type="text" class="event-name" data-bind="name" data-kind="text" value="${escapeHtml(ev.name || "")}" placeholder="事件名称">
    </div>
    <div class="row">
      <label class="fld-label">烟花模板</label>
      <select data-action="template-select">${tplOptions}</select>
    </div>
    <div class="insp-actions">
      <button class="small" data-action="preview-event" title="从该事件开始播放预览">▶ 试放</button>
      <button class="small" data-action="duplicate-event">⧉ 复制事件</button>
      <button class="small danger" data-action="delete-event">删除</button>
    </div>
    <div class="scope-box${scope !== "self" ? " scope-active" : ""}">
      <label class="fld-label">修改范围</label>
      <select id="edit-scope" title="单发属性编辑的应用范围">
        <option value="self" ${scope === "self" ? "selected" : ""}>仅此烟花（独有）</option>
        <option value="template" ${scope === "template" ? "selected" : ""}>所有同模板烟花（${sameTplCount} 发）</option>
        <option value="pad" ${scope === "pad" ? "selected" : ""} ${ev.launch_point_id ? "" : "disabled"}>同发射点烟花（${samePadCount} 发）</option>
      </select>
      <span class="scope-hint">${escapeHtml(scopeHintText(ev, scope))}</span>
    </div>`;

  // ---- timing & flight
  html += `<div class="sec"><div class="sec-title">时间与发射轨迹</div><div class="sec-body">`;
  html += `<div class="row"><label class="fld-label">发射时间</label>
    <input type="number" data-bind="time" data-kind="number" step="0.05" min="0" value="${ev.time}"><span class="unit">秒</span></div>`;
  html += `<div class="row"><label class="fld-label">飞行模式</label>
    <select data-bind="flight_mode" data-kind="select">
      <option value="none" ${ev.flight_mode === "none" ? "selected" : ""}>无轨迹（原地引爆）</option>
      <option value="launch" ${ev.flight_mode === "launch" ? "selected" : ""}>发射轨迹 (launch)</option>
      <option value="spiral" ${ev.flight_mode === "spiral" ? "selected" : ""}>螺旋上升轨迹 (spiral)</option>
      <option value="launchspark" ${ev.flight_mode === "launchspark" ? "selected" : ""}>火星轨迹 (launchspark)</option>
    </select></div>`;
  html += `<div class="row" data-flight-row data-modes="launch spiral launchspark"><label class="fld-label">飞行时长</label>
    <input type="number" data-bind="flight.duration" data-kind="number" step="0.1" min="0.05" value="${fp.duration}"><span class="unit">秒</span></div>`;
  html += flightRowHtml("k", "阻力系数 k", `<input type="number" data-bind="flight.k" data-kind="number" step="0.05" min="0.01" value="${fp.k}">`);
  html += flightRowHtml("m0", "质量 m0", `<input type="number" data-bind="flight.m0" data-kind="number" step="0.1" min="0.01" value="${fp.m0}">`);
  html += flightRowHtml("life", "轨迹粒子寿命", `<input type="number" data-bind="flight.lifetime" data-kind="number" step="0.1" min="0.05" value="${fp.lifetime}"><span class="unit">秒</span>`, "launch spiral");
  html += flightRowHtml("rho", "轨迹密度 rho", `<input type="number" data-bind="flight.rho" data-kind="number" step="0.5" min="0.1" value="${fp.rho}"><span class="unit">个/t</span>`, "launch spiral");
  html += flightRowHtml("sr", "螺旋半径", `<input type="number" data-bind="flight.spiral_radius" data-kind="number" step="0.5" min="0.1" value="${fp.spiral_radius}"><span class="unit">格</span>`, "spiral");
  html += flightRowHtml("ss", "螺旋速度", `<input type="number" data-bind="flight.spiral_speed" data-kind="number" step="0.5" min="0" value="${fp.spiral_speed}">`, "spiral");
  html += flightRowHtml("se", "收缩指数", `<input type="number" data-bind="flight.shrink_exponent" data-kind="number" step="0.1" min="0" value="${fp.shrink_exponent}">`, "spiral");
  html += flightRowHtml("pc", "轨迹粒子数", `<input type="number" data-bind="flight.particle_count" data-kind="int" step="1" min="1" value="${fp.particle_count}"><span class="unit">个</span>`, "spiral launchspark");
  html += flightRowHtml("c1", "轨迹起始色", colorFieldHtml("flight.color1", fp.color1));
  html += flightRowHtml("c2", "轨迹结束色", colorFieldHtml("flight.color2", fp.color2));
  html += flightRowHtml("shell", "炮弹", `<input type="checkbox" data-bind="flight.add_shell" data-kind="bool" ${fp.add_shell ? "checked" : ""}><span class="hint">启用跟随弹体</span>`);
  html += flightRowHtml("sc", "炮弹颜色", colorFieldHtml("flight.shell_color", fp.shell_color));
  html += flightRowHtml("ssz", "炮弹大小", `<input type="number" data-bind="flight.shell_size" data-kind="number" step="0.1" min="0.1" max="10" value="${fp.shell_size}">`);
  html += `<div class="muted-note" data-flight-row data-modes="none">无轨迹模式：在发射时间直接于终点位置引爆。</div>`;
  html += `<div class="row"><label class="fld-label">爆炸延迟</label>
    <input type="number" data-bind="burst_delay" data-kind="number" step="0.05" value="${ev.burst_delay}"><span class="unit">秒</span></div>`;
  html += `<div class="hint">爆炸时间 = 发射时间 + 飞行时长 + 爆炸延迟（再叠加随机量）</div>`;
  html += `</div></div>`;

  // ---- coordinates
  html += `<div class="sec"><div class="sec-title">起点与终点坐标</div><div class="sec-body">`;
  const vec = (label, base) => `<div class="row"><label class="fld-label">${label}</label>
      <div class="vec-row">
        <input type="number" step="0.5" data-bind="${base}.0" data-kind="number" value="${getPath(ev, base + ".0")}" title="X">
        <input type="number" step="0.5" data-bind="${base}.1" data-kind="number" value="${getPath(ev, base + ".1")}" title="Y（高度）">
        <input type="number" step="0.5" data-bind="${base}.2" data-kind="number" value="${getPath(ev, base + ".2")}" title="Z">
      </div></div><div class="hint" style="margin:-3px 0 5px 118px">X · Y(高度) · Z</div>`;
  const pads = state.project.launch_points || [];
  const curPad = ev.launch_point_id || "";
  const padOptions = `<option value="">自定义起点（不跟随发射点）</option>` + pads.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === curPad ? "selected" : ""}>${escapeHtml(p.name)} · (${fmtNum(p.pos[0])}, ${fmtNum(p.pos[1])}, ${fmtNum(p.pos[2])})</option>`).join("");
  html += `<div class="row"><label class="fld-label">所属发射点</label><select data-action="pad-select">${padOptions}</select></div>`;
  html += `<div class="hint" style="margin:-2px 0 5px 118px">${curPad ? `跟随发射点「${escapeHtml(padById(curPad)?.name || "")}」：移动发射点会带动此烟花起点；单独修改下方起点会记录为相对发射点的偏移。` : "当前使用独立起点；可选择发射点使其跟随发射点移动。"}</div>`;
  html += vec("发射起点", "start");
  html += vec("爆炸终点", "end");
  html += `</div></div>`;

  // ---- randomness
  const em = rnd.end_mode || "offset";
  html += `<div class="sec"><div class="sec-title">随机性（种子 ${escapeHtml(String(state.project.seed))}）</div><div class="sec-body">`;
  html += `<div class="sub-label">时间随机量</div>`;
  html += `<div class="row"><label class="fld-label">发射时间随机</label><input type="number" data-bind="random.time_jitter" data-kind="number" step="0.05" min="0" value="${rnd.time_jitter}"><span class="unit">±秒</span></div>`;
  html += `<div class="row"><label class="fld-label">飞行时长随机</label><input type="number" data-bind="random.flight_jitter" data-kind="number" step="0.05" min="0" value="${rnd.flight_jitter}"><span class="unit">±秒</span></div>`;
  html += `<div class="row"><label class="fld-label">爆炸时间随机</label><input type="number" data-bind="random.burst_jitter" data-kind="number" step="0.05" min="0" value="${rnd.burst_jitter}"><span class="unit">±秒</span></div>`;
  html += `<div class="sub-label">起点随机偏移（±方块）</div>`;
  const vec3 = (path, arr) => `<div class="vec-row">
      <input type="number" step="0.5" data-bind="${path}.0" data-kind="number" value="${arr[0]}" title="X">
      <input type="number" step="0.5" data-bind="${path}.1" data-kind="number" value="${arr[1]}" title="Y">
      <input type="number" step="0.5" data-bind="${path}.2" data-kind="number" value="${arr[2]}" title="Z">
    </div>`;
  html += `<div class="row"><label class="fld-label">发射点偏移</label>${vec3("random.start_jitter", rnd.start_jitter)}</div>`;
  html += `<div class="sub-label">终点随机方式</div>`;
  html += `<div class="row"><label class="fld-label">终点模式</label>
    <select data-bind="random.end_mode" data-kind="select">
      <option value="fixed" ${em === "fixed" ? "selected" : ""}>固定终点</option>
      <option value="offset" ${em === "offset" ? "selected" : ""}>随机偏移（各轴 ±）</option>
      <option value="region" ${em === "region" ? "selected" : ""}>随机区域（区域内随机取点）</option>
    </select></div>`;
  html += `<div class="row" data-rmode="offset"><label class="fld-label">终点偏移 X/Y/Z</label>
    <div class="vec-row">
      <input type="number" step="0.5" data-bind="random.end_offset.0" data-kind="number" value="${rnd.end_offset[0]}" title="X 轴偏移 ±">
      <input type="number" step="0.5" data-bind="random.end_offset.1" data-kind="number" value="${rnd.end_offset[1]}" title="Y 轴/高度偏移 ±">
      <input type="number" step="0.5" data-bind="random.end_offset.2" data-kind="number" value="${rnd.end_offset[2]}" title="Z 轴偏移 ±">
    </div></div>`;
  html += `<div class="row" data-rmode="region"><label class="fld-label">区域范围 X/Y/Z</label>
    <div class="vec-row">
      <input type="number" step="0.5" min="0" data-bind="random.end_region.0" data-kind="number" value="${rnd.end_region[0]}" title="X 半径 ±">
      <input type="number" step="0.5" min="0" data-bind="random.end_region.1" data-kind="number" value="${rnd.end_region[1]}" title="Y(高度) 半径 ±">
      <input type="number" step="0.5" min="0" data-bind="random.end_region.2" data-kind="number" value="${rnd.end_region[2]}" title="Z 半径 ±">
    </div></div>`;
  html += `<div class="row"><label class="fld-label">额外高度随机</label><input type="number" step="0.5" min="0" data-bind="random.height_jitter" data-kind="number" value="${rnd.height_jitter}"><span class="unit">±格</span></div>`;
  html += `<div class="row checkbox-row"><input type="checkbox" data-bind="random.unique_endpoint" data-kind="bool" ${rnd.unique_endpoint ? "checked" : ""}><label>终点唯一（随机生成的终点不与其它烟花重复）</label></div>`;
  html += `<div class="hint">偏移/区域/高度随机量越大，发射路径与爆炸位置越分散；随机结果由上方“随机种子”决定，可复现。</div>`;
  const batchCats = state.batchCats || DEFAULT_BATCH_CATS;
  const catChecks = BATCH_CATEGORIES.map((c) =>
    `<label class="batch-cat"><input type="checkbox" data-batch-cat="${c.key}" ${batchCats[c.key] ? "checked" : ""}><span>${escapeHtml(c.label)}</span></label>`).join("");
  html += `<div class="batch-box">
    <div class="sub-label">批量应用到其他同种烟花（同模板「${escapeHtml(sameTplName)}」，共 ${sameTplCount} 个）</div>
    <div class="hint">勾选要批量应用的参数类别（可多选）：</div>
    <div class="batch-cats">${catChecks}</div>
    <div class="row checkbox-row"><input type="checkbox" id="sync-same-template" ${state.syncSameTemplate ? "checked" : ""}><label>修改已勾选类别的参数时，自动同步到其它同种烟花</label></div>
    <div class="inline-btns"><button class="small" data-action="apply-same-template" ${sameTplCount <= 1 ? "disabled" : ""}>将已勾选类别应用到其它 ${Math.max(0, sameTplCount - 1)} 个「${escapeHtml(sameTplName)}」烟花</button></div>
    <div class="hint">同种烟花 = 模板 ID 相同（含组合/自定义模板）；事件名称、发射时间、启用状态、手动轨道不会复制。</div>
  </div>`;
  html += `</div></div>`;

  // ---- burst effect params
  const params = ev.burst_params || {};
  html += `<div class="sec"><div class="sec-title">爆炸效果参数 · ${escapeHtml(tpl?.name || ev.template)}</div><div class="sec-body">`;
  if (tpl && tpl.kind === "composite") {
    if (templateUsesEventColors(tpl) && templateFields(tpl).length) {
      html += renderFieldRows(templateFields(tpl), params, "burst_params", { groupHeaders: false });
    }
    html += `<div class="muted-note">${escapeHtml(tpl.description || "")} 此模板内置定义只读；可在下方展开任意子烟花并覆盖参数（仅影响此事件），或到「自定义烟花」复制为自定义模板后整体修改。</div>`;
    html += renderCompositeStepsHtml(tpl, ev);
  } else if (tpl) {
    html += renderFieldRows(templateFields(tpl), params, "burst_params", { groupHeaders: true });
  }
  html += `</div></div>`;

  // ---- sounds
  html += `<div class="sec"><div class="sec-title">音效</div><div class="sec-body">`;
  html += `<div class="row checkbox-row"><input type="checkbox" data-bind="sounds.launch" data-kind="bool" data-sound-flight ${snd.launch ? "checked" : ""}><label>发射音效（firework_rocket.launch）</label></div>`;
  html += `<div class="row checkbox-row"><input type="checkbox" data-bind="sounds.burst" data-kind="bool" ${snd.burst ? "checked" : ""}><label>爆炸音效（firework_rocket.large_blast）</label></div>`;
  html += `<div class="row"><label class="fld-label">音效半径</label><input type="number" step="10" min="1" data-bind="sounds.radius" data-kind="number" value="${snd.radius}"><span class="unit">格</span></div>`;
  html += `</div></div>`;

  html += `<div class="resolved-box" id="resolved-info"></div>`;
  body.innerHTML = html;
  updateInspectorVisibility();
  updateResolvedInfo();
}

function buildTemplateOptions(currentId) {
  const order = allCategoryNames();
  const all = allTemplates().filter((t) => !isTemplateHidden(t) || t.id === currentId);
  const groups = new Map();
  for (const t of all) {
    const cat = effectiveTemplateCategory(t) || "其它";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(t);
  }
  const cats = [...order.filter((c) => groups.has(c)), ...[...groups.keys()].filter((c) => !order.includes(c))];
  let html = "";
  for (const label of cats) {
    const items = groups.get(label);
    html += `<optgroup label="${escapeHtml(label)}">`;
    for (const t of items) {
      html += `<option value="${escapeHtml(t.id)}" ${t.id === currentId ? "selected" : ""}>${escapeHtml(t.icon || "")} ${escapeHtml(t.name)}</option>`;
    }
    html += `</optgroup>`;
  }
  return html;
}

function updateInspectorVisibility() {
  const ev = selectedEvent();
  if (!ev) return;
  const mode = ev.flight_mode || "launch";
  for (const row of $$("[data-flight-row]", $("#inspector-body"))) {
    const modes = (row.dataset.modes || "").split(/\s+/);
    row.style.display = modes.includes(mode) ? "" : "none";
  }
  // flight section rows that are generic (not marked data-flight-row) with modes handled via explicit marks
  // hide sound "launch" row when no trajectory
  const soundFlight = $("#inspector-body [data-sound-flight]");
  if (soundFlight) {
    const row = soundFlight.closest(".row");
    if (row) row.style.display = mode === "none" ? "none" : "";
  }
  const rmode = (ev.random && ev.random.end_mode) || "offset";
  for (const row of $$("[data-rmode]", $("#inspector-body"))) {
    row.style.display = (row.dataset.rmode === rmode) ? "" : "none";
  }
}

function categoryOfPath(path) {
  if (!path) return null;
  if (path === "flight_mode" || path === "burst_delay" || path.startsWith("flight.")) return "flight";
  if (path.startsWith("start.") || path.startsWith("end.")) return "coords";
  if (path === "burst_params" || path.startsWith("burst_params.")) return "burst";
  if (path.startsWith("sounds.")) return "sounds";
  if (path.startsWith("random.")) {
    const key = path.slice("random.".length).split(".")[0];
    if (OFFSET_KEYS.includes(key)) return "offsets";
    if (TIME_RANDOM_KEYS.includes(key)) return "timeRandom";
  }
  return null;
}
function selectedBatchCats() {
  const cats = state.batchCats || DEFAULT_BATCH_CATS;
  return BATCH_CATEGORIES.filter((c) => cats[c.key]).map((c) => c.key);
}
function syncCategoriesToSameTemplate(srcEv, cats) {
  ensureDefaults(srcEv);
  const list = (Array.isArray(cats) ? cats : [cats]).filter(Boolean);
  if (!list.length) return 0;
  const targets = state.project.events.filter((x) => x.id !== srcEv.id && x.template === srcEv.template);
  if (!targets.length) return 0;
  const dirtyPaths = [];
  if (list.includes("burst")) dirtyPaths.push("burst_params");
  if (list.includes("flight")) dirtyPaths.push("flight_mode", "burst_delay", "flight");
  if (list.includes("coords")) dirtyPaths.push("start", "end");
  if (list.includes("offsets")) for (const k of OFFSET_KEYS) dirtyPaths.push("random." + k);
  if (list.includes("timeRandom")) for (const k of TIME_RANDOM_KEYS) dirtyPaths.push("random." + k);
  if (list.includes("sounds")) dirtyPaths.push("sounds");
  for (const t of targets) {
    ensureDefaults(t);
    if (list.includes("burst")) t.burst_params = clone(srcEv.burst_params || {});
    if (list.includes("flight")) {
      t.flight_mode = srcEv.flight_mode;
      t.burst_delay = srcEv.burst_delay;
      t.flight = clone(srcEv.flight);
    }
    if (list.includes("coords")) {
      t.start = coordVec3(srcEv.start, [0, 64, 0]);
      t.end = coordVec3(srcEv.end, [0, 110, 0]);
    }
    if (list.includes("offsets")) {
      for (const k of OFFSET_KEYS) if (srcEv.random[k] !== undefined) t.random[k] = clone(srcEv.random[k]);
    }
    if (list.includes("timeRandom")) {
      for (const k of TIME_RANDOM_KEYS) if (srcEv.random[k] !== undefined) t.random[k] = clone(srcEv.random[k]);
    }
    if (list.includes("sounds")) t.sounds = clone(srcEv.sounds || {});
    for (const p of dirtyPaths) markEventDirty(t.id, p);
  }
  touchRev();
  return targets.length;
}

// Inspector event delegation
function readInputFieldValue(el, currentVal) {
  const kind = el.dataset.kind || (el.type === "checkbox" ? "bool" : el.type === "number" ? "number" : "text");
  if (kind === "bool") return { ok: true, value: !!el.checked, kind };
  if (kind === "number" || kind === "int") {
    const n = Number(el.value);
    if (!isFinite(n) || el.value === "" || el.value === "-") return { ok: false };
    return { ok: true, value: kind === "int" ? Math.round(n) : n, kind };
  }
  if (kind === "hex") {
    if (!HEX_RE.test(el.value.trim())) return { ok: false };
    return { ok: true, value: normHex(el.value, currentVal || "#FFFFFF"), kind };
  }
  if (kind === "color") return { ok: true, value: normHex(el.value), kind };
  return { ok: true, value: el.value, kind };
}
function handleInspectorInput(e) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;

  // ---- launch point inspector
  if (el.dataset.padBind && state.selectionKind === "pad") {
    const pad = padById(state.activePadId);
    if (!pad) return;
    const path = el.dataset.padBind;
    const kind = el.dataset.padKind || (el.type === "color" ? "color" : el.type === "number" ? "number" : "text");
    const parsed = readInputFieldValue({ dataset: { ...el.dataset, kind }, type: el.type, value: el.value, checked: el.checked }, getPath(pad, path));
    if (!parsed.ok) return;
    pushUndo("编辑发射点", `pad:${pad.id}:${path}`);
    if (path.startsWith("pos.")) {
      const idx = Number(path.split(".")[1]);
      const np = coordVec3(pad.pos, [0, 64, 0]);
      np[idx] = Number(parsed.value) || 0;
      movePad(pad.id, np, { fromModal: true, live: true });
      scheduleResolve();
      persistLocal();
    } else {
      setPath(pad, path, parsed.kind === "color" ? normHex(parsed.value) : parsed.value);
      state.dirtyPads = true;
      touchRev();
      renderPadList();
      persistLocal();
      drawPreviewFrame();
    }
    return;
  }

  // ---- multi-select inspector
  if (el.dataset.multiBind) {
    const path = el.dataset.multiBind;
    const evs = selectedEvents();
    const primary = evs.find((x) => x.id === state.selectedId) || evs[0];
    if (!primary) return;
    const cur = getPath(primary, path);
    const parsed = readInputFieldValue(el, cur);
    if (!parsed.ok) return;
    if (parsed.kind === "hex" || parsed.kind === "color") {
      const row = el.closest(".row");
      if (row) {
        const cInp = row.querySelector('input[type="color"][data-multi-bind="' + path + '"]');
        const hInp = row.querySelector('input.hex[data-multi-bind="' + path + '"]');
        if (cInp && parsed.kind === "hex") cInp.value = parsed.value;
        if (hInp && parsed.kind === "color") hInp.value = parsed.value;
      }
    }
    applyMultiField(path, parsed.value);
    return;
  }

  if (el.dataset.action) return; // actions handled in click/change separately
  const ev = selectedEvent();
  if (!ev) return;
  ensureDefaults(ev);

  if (el.dataset.batchCat) {
    if (!state.batchCats) state.batchCats = { ...DEFAULT_BATCH_CATS };
    state.batchCats[el.dataset.batchCat] = !!el.checked;
    persistPrefs();
    return;
  }
  if (el.id === "sync-same-template") {
    if (state.syncSameTemplate === !!el.checked) return;
    state.syncSameTemplate = !!el.checked;
    persistPrefs();
    toast(state.syncSameTemplate ? "已开启：修改已勾选类别的参数会自动同步到其它同种烟花" : "已关闭参数自动同步");
    return;
  }

  if (el.dataset.bind) {
    const path = el.dataset.bind;
    const curVal = getPath(ev, path);
    const parsed = readInputFieldValue(el, curVal);
    if (!parsed.ok) return;
    const value = parsed.value;
    if (parsed.kind === "hex" || parsed.kind === "color") {
      const colorInput = el.parentElement.querySelector('input[type="color"][data-bind="' + path + '"]');
      const hexInput = el.parentElement.querySelector('input.hex[data-bind="' + path + '"]');
      if (colorInput && parsed.kind === "hex") colorInput.value = value;
      if (hexInput && parsed.kind === "color") hexInput.value = value;
    }
    pushUndo("编辑参数", `${ev.id}:${path}:${state.editScope || "self"}`);
    if (path.startsWith("start.")) {
      const idx = Number(path.split(".")[1]);
      const ns = coordVec3(ev.start, [0, 64, 0]);
      ns[idx] = value;
      setEventStart(ev, ns);
    } else if (path.startsWith("step_overrides.")) {
      prepareStepOverridePath(ev, path);
      setPath(ev, path, value);
      markEventDirty(ev.id, path);
    } else {
      setPath(ev, path, value);
      markEventDirty(ev.id, path);
    }
    if (path === "flight_mode" || path === "random.end_mode") updateInspectorVisibility();
    const cat = categoryOfPath(path);
    if (state.syncSameTemplate && cat && state.batchCats && state.batchCats[cat]) {
      syncCategoriesToSameTemplate(ev, cat);
    }
    // ---- new scope: sync edited property to all same-template / same-pad fireworks
    const scope = state.editScope || "self";
    if (scope !== "self" && scopablePath(path)) {
      let targets = scopeTargets(ev, scope).filter((x) => x.id !== ev.id);
      if (path.startsWith("step_overrides.")) targets = targets.filter((x) => x.template === ev.template);
      for (const t of targets) {
        ensureDefaults(t);
        if (path.startsWith("step_overrides.")) prepareStepOverridePath(t, path);
        setPath(t, path, clone(value));
        markEventDirty(t.id, path);
      }
      if (targets.length) {
        toast(`已同步到 ${targets.length} 个${scope === "template" ? "同模板" : "同发射点"}烟花`, "", 1400);
      }
    }
    onEventMutated(false);
    return;
  }
}

function handleInspectorChange(e) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  if (el.id === "edit-scope") {
    state.editScope = el.value || "self";
    renderInspector();
    const ev = selectedEvent();
    if (ev) toast(scopeHintText(ev, state.editScope), "", 2600);
    return;
  }
  if (el.dataset.padBind) { handleInspectorInput(e); return; }
  if (el.dataset.multiBind) { handleInspectorInput(e); return; }
  if (el.dataset.multiAction) {
    if (el.dataset.multiAction === "template") applyMultiTemplate(el.value);
    else if (el.dataset.multiAction === "pad") applyMultiPad(el.value);
    return;
  }
  if (el.dataset.action === "pad-select") {
    const ev = selectedEvent();
    if (!ev) return;
    ensureDefaults(ev);
    const padId = el.value || null;
    const pad = padById(padId);
    pushUndo("改派发射点", null);
    if (pad) {
      ev.launch_point_id = pad.id;
      ev.start_offset = [0, 0, 0];
      ev.start = [...pad.pos];
    } else {
      ev.start = coordVec3(ev.start, [0, 64, 0]);
      ev.launch_point_id = null;
      ev.start_offset = [0, 0, 0];
    }
    markEventDirty(ev.id, "launch_point_id");
    markEventDirty(ev.id, "start_offset");
    markEventDirty(ev.id, "start");
    renderPadList();
    renderInspector();
    onEventMutated(true);
    drawPreviewFrame();
    return;
  }
  if (el.dataset.action === "template-select") {
    const ev = selectedEvent();
    if (!ev) return;
    const tpl = getTemplate(el.value);
    if (!tpl) return;
    const oldTpl = ev.template;
    const scope = state.editScope || "self";
    const targets = scope !== "self" ? scopeTargets(ev, scope, oldTpl).filter((x) => x.id !== ev.id) : [];
    pushUndo("修改模板", null);
    ev.template = tpl.id;
    ev.burst_params = templateDefaults(tpl);
    ev.step_overrides = {};
    markEventDirty(ev.id, "template");
    markEventDirty(ev.id, "burst_params");
    markEventDirty(ev.id, "step_overrides");
    for (const t of targets) {
      ensureDefaults(t);
      t.template = tpl.id;
      t.burst_params = templateDefaults(tpl);
      t.step_overrides = {};
      markEventDirty(t.id, "template");
      markEventDirty(t.id, "burst_params");
      markEventDirty(t.id, "step_overrides");
    }
    if (targets.length) toast(`已同步模板到 ${targets.length} 个${scope === "template" ? "同模板" : "同发射点"}烟花`, "", 1500);
    renderPadList();
    renderInspector();
    if (!state.drag) renderTimeline();
    onEventMutated(true);
    drawPreviewFrame();
    return;
  }
  if (el.id === "sync-same-template" || el.dataset.batchCat) { handleInspectorInput(e); return; }
  if (el.dataset.bind) handleInspectorInput(e);
}

function handleInspectorClick(e) {
  const el = e.target instanceof HTMLElement ? e.target.closest("[data-action]") : null;
  if (!el) {
    // collapse section title toggle
    const t = e.target instanceof HTMLElement ? e.target.closest(".sec-title") : null;
    if (t && t.parentElement) t.parentElement.classList.toggle("collapsed");
    return;
  }
  const action = el.dataset.action;
  if (action.startsWith("multi-")) { handleMultiActionClick(action, el); return; }

  if (state.selectionKind === "pad") {
    const pad = padById(state.activePadId);
    if (!pad) return;
    if (action === "duplicate-pad") {
      copySelection();
      pasteClipboard();
    } else if (action === "delete-pad") {
      deletePadById(pad.id);
    } else if (action === "select-pad-events") {
      const ids = state.project.events.filter((x) => x.launch_point_id === pad.id).map((x) => x.id);
      if (!ids.length) return;
      setMultiEventSelection(ids, ids[ids.length - 1]);
    } else if (action === "select-event") {
      const id = el.dataset.evId;
      if (id && state.project.events.some((x) => x.id === id)) {
        setSingleEventSelection(id);
        renderPadList(); renderInspector(); if (!state.drag) renderTimeline(); drawPreviewFrame();
      }
    }
    return;
  }
  const ev = selectedEvent();
  if (!ev) return;
  if (action === "delete-event") {
    pushUndo("删除烟花", null);
    state.project.events = state.project.events.filter((x) => x.id !== ev.id);
    state.selectedEventIds.delete(ev.id);
    state.selectedId = [...state.selectedEventIds][0] || null;
    state.selectionKind = state.selectedEventIds.size > 1 ? "multi" : (state.selectedId ? "event" : (state.activePadId ? "pad" : "none"));
    state.editScope = "self";
    broadcastSelect();
    renderPadList();
    renderInspector();
    renderTimeline();
    scheduleResolve();
    persistLocal();
    drawPreviewFrame();
  } else if (action === "duplicate-event") {
    pushUndo("复制烟花", null);
    const copy = clone(ev);
    copy.id = randId("evt");
    copy.name = (ev.name || "事件") + " 副本";
    copy.time = snapTime((Number(ev.time) || 0) + 0.5);
    copy.start_offset = coordVec3(ev.start_offset, [0, 0, 0]);
    delete copy.lane;
    state.project.events.push(copy);
    setSingleEventSelection(copy.id);
    renderPadList();
    renderInspector();
    if (!state.drag) renderTimeline();
    scheduleResolve();
    persistLocal();
    syncTimelineScrollToTime(copy.time);
    toast("已复制事件");
  } else if (action === "preview-event") {
    const r = state.resolvedById[ev.id];
    const t = r ? Math.max(0, r.launch_tick / 20 - 0.15) : Math.max(0, ev.time - 0.15);
    seekTo(t);
    state.lastPauseTs = 0;
    state.playing = true;
    state.playbackRole = "driver";
    syncPlayButton();
    broadcastPlayback(true, true);
  } else if (action === "reset-step-override") {
    const si = el.dataset.step;
    if (!ev.step_overrides || ev.step_overrides[si] === undefined) return;
    pushUndo("重置子烟花覆盖", null);
    delete ev.step_overrides[si];
    markEventDirty(ev.id, "step_overrides");
    renderInspector();
    onEventMutated(true);
    toast("已恢复该子烟花的模板默认参数", "", 1600);
  } else if (action === "apply-same-template") {
    const cats = selectedBatchCats();
    if (!cats.length) { toast("请先勾选至少一个要批量应用的参数类别", "error"); return; }
    const tpl = getTemplate(ev.template);
    pushUndo("批量应用到同种烟花", null);
    const n = syncCategoriesToSameTemplate(ev, cats);
    if (n === 0) { state.undoStack.pop(); updateUndoButtons(); toast("没有其它同种烟花可应用", "error"); return; }
    const labels = BATCH_CATEGORIES.filter((c) => cats.includes(c.key)).map((c) => c.label.replace(/（.*?）/g, "").trim()).join("、");
    scheduleResolve(); persistLocal();
    toast(`已同步其余 ${n} 个同种「${tpl?.name || ev.template}」烟花（共 ${n + 1} 个）：${labels}`, "success", 3800);
  }
}

const onEventMutatedDebounced = debounce(() => { scheduleResolve(); }, 40);
function onEventMutated(immediateResolve) {
  onEventMutatedDebounced();
  if (immediateResolve) scheduleResolve();
  persistLocal(); // synchronous write; safe in background windows and keeps cross-window ordering
}

// ============================================================================
// Timeline
// ============================================================================
function showDuration() {
  const d = state.resolved ? state.resolved.duration : 0;
  return Math.max(10, Math.ceil(d + 3));
}
function playEndTime() {
  const d = state.resolved ? state.resolved.duration : 0;
  return Math.max(4, d + 1.2);
}
function eventTimes(ev) {
  const r = state.resolvedById[ev.id];
  if (r) {
    const launch = r.launch_tick / 20;
    const burst = r.burst_tick / 20;
    let lastBurstTick = r.burst_tick;
    for (const a of r.actions || []) {
      if (a.type === "burst" && a.tick > lastBurstTick) lastBurstTick = a.tick;
    }
    const spanEnd = Math.max(burst, lastBurstTick / 20, launch + 0.25);
    return { launch, burst, end: Math.max(spanEnd, burst + 0.18) };
  }
  const launch = Number(ev.time) || 0;
  return { launch, burst: launch + 2.0, end: launch + 2.4 };
}
function timelineColumnStep(pxPerSec) {
  const steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  return steps.find((s) => s * pxPerSec >= 24) || 60;
}
function multiTimeGroups(evs) {
  const map = new Map();
  for (const ev of evs) {
    const t = snapTime(Number(ev.time) || 0);
    if (!map.has(t)) map.set(t, []);
    map.get(t).push(ev.id);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([time, ids]) => ({ time, ids }));
}

function manualLaneOf(ev) {
  const lane = ev && ev.lane;
  return (typeof lane === "number" && Number.isInteger(lane) && lane >= 0 && lane <= 999) ? lane : null;
}
function computeTimelineLayout(rawItems) {
  const sorted = [...rawItems].sort((a, b) => a.t.launch - b.t.launch);
  const pads = (state.project && state.project.launch_points) || [];
  const fits = (intervals, row, launch, end) => intervals[row].every(([s, e]) => launch >= e + 0.05 || end + 0.05 <= s);
  if (pads.length) {
    const padRows = new Map(pads.map((p, i) => [p.id, i]));
    const intervals = Array.from({ length: pads.length }, () => []);
    let rowCount = pads.length;
    const unattached = [];
    for (const it of sorted) {
      if (it.ev.launch_point_id && padRows.has(it.ev.launch_point_id)) {
        it.row = padRows.get(it.ev.launch_point_id);
        it.padRow = true;
        intervals[it.row].push([it.t.launch, it.t.end]);
      } else {
        unattached.push(it);
      }
    }
    for (const it of unattached) {
      let row = pads.length;
      while (row < intervals.length && !fits(intervals, row, it.t.launch, it.t.end)) row++;
      if (row >= intervals.length) intervals.push([]);
      it.row = row;
      intervals[row].push([it.t.launch, it.t.end]);
      rowCount = Math.max(rowCount, row + 1);
    }
    return { items: sorted, rowCount: Math.max(1, rowCount), padCount: pads.length };
  }
  const manual = sorted.filter((it) => manualLaneOf(it.ev) !== null);
  const auto = sorted.filter((it) => manualLaneOf(it.ev) === null);
  let maxManual = -1;
  for (const it of manual) maxManual = Math.max(maxManual, manualLaneOf(it.ev));
  const intervals = Array.from({ length: maxManual + 1 }, () => []);
  for (const it of manual) {
    const row = manualLaneOf(it.ev);
    it.row = row;
    intervals[row].push([it.t.launch, it.t.end]);
  }
  for (const it of auto) {
    let row = 0;
    while (row < intervals.length && !fits(intervals, row, it.t.launch, it.t.end)) row++;
    if (row >= intervals.length) intervals.push([]);
    it.row = row;
    intervals[row].push([it.t.launch, it.t.end]);
  }
  return { items: sorted, rowCount: Math.max(1, intervals.length), padCount: 0 };
}

function updateTimelineSelectionClasses() {
  for (const b of $$(".tl-bar")) {
    b.classList.toggle("selected", state.selectedEventIds.has(b.dataset.evId) || b.dataset.evId === state.selectedId);
  }
}

function renderTimeline() {
  const inner = $("#timeline-inner");
  const rowsEl = $("#tl-rows");
  const dur = showDuration();
  const px = state.pxPerSec;
  const width = dur * px + 40;
  inner.style.width = width + "px";
  const events = state.project.events;
  const pads = state.project.launch_points || [];
  const rawItems = events.map((ev) => ({ ev, t: eventTimes(ev) }));
  const layout = computeTimelineLayout(rawItems);
  const items = layout.items;
  const rowCount = layout.rowCount;
  const padCount = layout.padCount || 0;
  state.timelineRowCount = rowCount;
  state.timelinePadCount = padCount;
  // ruler canvas
  drawRuler(width, dur);
  const colStep = timelineColumnStep(px);
  rowsEl.style.backgroundImage = "linear-gradient(to right, rgba(74,90,135,.18) 1px, transparent 1px)";
  rowsEl.style.backgroundSize = (colStep * px) + "px 100%";
  // row guide lines + labels + bars
  let html = "";
  for (let r = 0; r < rowCount; r++) {
    const isPad = r < pads.length;
    const label = isPad ? escapeHtml(pads[r].name) : "";
    html += `<div class="tl-row" data-row="${r}" style="position:absolute;top:${r * TIMELINE_ROW_H}px;left:0;right:0;border-bottom:1px dashed var(--line-soft);height:${TIMELINE_ROW_H}px;pointer-events:none">${isPad ? `<span class="tl-row-label pad-row">${label}</span>` : ""}</div>`;
  }
  for (const it of items) {
    const { ev, t } = it;
    const tpl = getTemplate(ev.template);
    const color = tpl?.color || "#4dabf7";
    const left = t.launch * px;
    const w = Math.max(26, (t.end - t.launch) * px);
    const burstX = clamp((t.burst - t.launch) * px, 2, w - 2);
    const selected = (state.selectedEventIds.has(ev.id) || ev.id === state.selectedId) ? " selected" : "";
    const disabled = ev.enabled === false ? " disabled" : "";
    const pad = ev.launch_point_id ? padById(ev.launch_point_id) : null;
    const trackText = pad ? `发射点 ${pad.name}` : (manualLaneOf(ev) !== null ? "手动分轨" : `第 ${it.row + 1} 轨`);
    html += `<div class="tl-bar${selected}${disabled}" data-ev-id="${escapeHtml(ev.id)}"
        style="left:${left}px;width:${w}px;top:${it.row * TIMELINE_ROW_H + 5}px;background:${color}33;border-color:${color}"
        title="${escapeHtml(ev.name || tpl?.name || "")} @ 发射 ${fmtNum(t.launch)}s → 爆炸 ${fmtNum(t.burst)}s（时长 ${fmtNum(Math.max(0, t.end - t.launch))}s） · ${escapeHtml(trackText)}（拖动吸附列/爆炸对齐，Alt 临时关闭吸附；上下拖动${padCount ? "换发射点" : "换轨"}）">
        <span class="bar-dot" style="background:${color};color:${color}"></span>
        <span class="bar-text">${escapeHtml(tpl?.icon || "")} ${escapeHtml(ev.name || tpl?.name || "事件")}</span>
        <span class="bar-burst" style="left:${burstX}px" title="爆炸 ${fmtNum(t.burst)}s"></span>
      </div>`;
  }
  rowsEl.style.height = Math.max(1, rowCount * TIMELINE_ROW_H) + "px";
  rowsEl.innerHTML = html;
  // stats
  const total = state.resolved ? state.resolved.events.length : 0;
  const selCount = state.selectedEventIds.size > 1 ? ` · 已选 ${state.selectedEventIds.size}` : "";
  $("#tl-stats").textContent = `事件 ${total} · 演出时长 ${fmtNum(state.resolved ? state.resolved.duration : 0)}s${selCount}`;
  updatePlayheadUI();
}

function drawRuler(width, dur) {
  const canvas = $("#tl-ruler");
  const dpr = window.devicePixelRatio || 1;
  const h = 24;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = width + "px";
  canvas.style.height = h + "px";
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, h);
  ctx.fillStyle = "#171c2e";
  ctx.fillRect(0, 0, width, h);
  const px = state.pxPerSec;
  // choose step so labels don't overlap (>= 44px)
  const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  const step = steps.find((s) => s * px >= 44) || 60;
  const minor = step / 5;
  ctx.font = "10px 'Cascadia Code', Consolas, monospace";
  ctx.textBaseline = "top";
  const nMinor = Math.ceil(dur / minor);
  for (let i = 0; i <= nMinor; i++) {
    const t = i * minor;
    const x = Math.round(t * px) + 0.5;
    const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ctx.strokeStyle = isMajor ? "#3a4670" : "#242c47";
    ctx.beginPath();
    ctx.moveTo(x, isMajor ? 6 : 15);
    ctx.lineTo(x, h);
    ctx.stroke();
    if (isMajor) {
      ctx.fillStyle = "#8e99b8";
      const label = (step < 1 ? t.toFixed(2) : (Math.round(t * 10) / 10)) + "s";
      ctx.fillText(label, x + 3, 3);
    }
  }
  ctx.fillStyle = "#2a3350";
  ctx.fillRect(0, h - 1, width, 1);
}

function updatePlayheadUI() {
  const ph = $("#tl-playhead");
  if (!ph) return;
  const x = state.currentTime * state.pxPerSec;
  ph.style.left = x + "px";
  const label = $("#time-label");
  if (label) label.textContent = `${state.currentTime.toFixed(2)}s / ${fmtNum(state.resolved ? state.resolved.duration : 0)}s`;
}
function seekTo(t, opts = {}) {
  state.currentTime = clamp(t, 0, showDuration());
  state.particles = [];
  updatePlayheadUI();
  updatePreviewInfo();
  if (opts.broadcast !== false) {
    broadcastSync({ type: "seek", t: state.currentTime });
    if (state.playbackRole === "driver" && state.playing) broadcastPlayback(true, false);
  }
}

function initTimelineEvents() {
  const rowsEl = $("#tl-rows");
  const marqueeEl = $("#tl-marquee");
  const seekFromClientX = (clientX) => {
    const rect = $("#timeline-inner").getBoundingClientRect();
    seekTo(clamp((clientX - rect.left) / state.pxPerSec, 0, showDuration()));
  };
  rowsEl.addEventListener("pointerdown", (e) => {
    const bar = e.target.closest(".tl-bar");
    if (bar) {
      const id = bar.dataset.evId;
      const ev = state.project.events.find((x) => x.id === id);
      if (!ev) return;
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (additive) {
        toggleEventSelection(id, true);
        e.preventDefault();
        return;
      }
      if (!state.selectedEventIds.has(id) || state.selectionKind === "pad") {
        setSingleEventSelection(id);
        renderPadList();
        renderInspector();
        updateTimelineSelectionClasses();
      } else if (state.selectedId !== id && state.selectedEventIds.size === 1) {
        state.selectedId = id;
        broadcastSelect();
        renderInspector();
      }
      const selIds = state.selectedEventIds.size ? [...state.selectedEventIds] : [id];
      const dItems = [];
      let primary = null;
      for (const sid of selIds) {
        const sev = state.project.events.find((x) => x.id === sid);
        const sbar = $(`.tl-bar[data-ev-id="${sid}"]`);
        if (!sev || !sbar) continue;
        const baseRow = Math.round((parseFloat(sbar.style.top) - 5) / TIMELINE_ROW_H);
        const row0 = Number.isFinite(baseRow) ? baseRow : 0;
        const itemT = eventTimes(sev);
        const item = {
          id: sid, ev: sev, bar: sbar, startX: e.clientX, startY: e.clientY,
          origTime: Number(sev.time) || 0, origRow: row0, newRow: row0,
          origLaunch: itemT.launch, origBurst: itemT.burst,
          origLane: row0, newLane: row0, origPadId: sev.launch_point_id || null,
        };
        dItems.push(item);
        if (sid === id) primary = item;
      }
      if (!primary) primary = dItems[0];
      if (!primary) return;
      const draggedSet = new Set(dItems.map((it) => it.id));
      const snapTargets = [];
      for (const other of state.project.events) {
        if (draggedSet.has(other.id)) continue;
        const ot = eventTimes(other);
        snapTargets.push({ t: ot.launch, kind: "launch" });
        snapTargets.push({ t: ot.burst, kind: "burst" });
      }
      snapTargets.push({ t: state.currentTime, kind: "playhead" });
      state.drag = {
        items: dItems, primaryId: primary.id, bar: primary.bar,
        startX: e.clientX, startY: e.clientY, moved: false,
        rowCount: state.timelineRowCount || 1, padCount: state.timelinePadCount || 0,
        undoPushed: false, snapTargets,
      };
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
      return;
    }
    // empty row -> start marquee selection (click without drag seeks)
    const innerRect = $("#timeline-inner").getBoundingClientRect();
    const additive = (e.shiftKey || e.ctrlKey || e.metaKey) ? true : (e.altKey ? false : !!state.appendMarquee);
    state.marquee = {
      startX: e.clientX, startY: e.clientY, innerLeft: innerRect.left, innerTop: innerRect.top,
      moved: false, additive,
      base: additive ? new Set(state.selectedEventIds) : new Set(),
      lastIds: null, lastPrimary: null,
    };
    try { rowsEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });

  window.addEventListener("pointermove", (e) => {
    const d = state.drag;
    if (d) {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 4) d.moved = true;
      if (!d.moved) return;
      if (!d.undoPushed) { pushUndo("拖动时间轴", null); d.undoPushed = true; }
      const minOrig = Math.min(...d.items.map((it) => it.origTime));
      let deltaSec = dx / state.pxPerSec;
      if (deltaSec < -minOrig) deltaSec = -minOrig;
      let snapGuide = null;
      if (!e.altKey && d.snapTargets && d.items.length) {
        const pxNow = state.pxPerSec;
        const threshold = 8 / Math.max(0.01, pxNow);
        const gridStep = timelineColumnStep(pxNow);
        let best = null;
        const consider = (candTime, edge, target, priority) => {
          const diff = target.t - candTime;
          const ad = Math.abs(diff);
          if (ad > threshold) return;
          if (!best || ad < best.ad - 1e-9 || (Math.abs(ad - best.ad) < 1e-9 && priority < best.priority)) {
            best = { ad, diff, priority, target, edge };
          }
        };
        for (const it of d.items) {
          const cands = [
            { t: it.origLaunch + deltaSec, edge: "launch" },
            { t: it.origBurst + deltaSec, edge: "burst" },
          ];
          for (const c of cands) {
            if (c.t < -1e-9) continue;
            for (const target of d.snapTargets) {
              const sameKind = target.kind === c.edge;
              consider(c.t, c.edge, target, target.kind === "playhead" ? 1 : (sameKind ? 0 : 2));
            }
            const gT = Math.round(c.t / gridStep) * gridStep;
            if (gT >= 0) consider(c.t, c.edge, { t: gT, kind: "grid" }, 3);
          }
        }
        if (best) {
          deltaSec += best.diff;
          if (deltaSec < -minOrig) deltaSec = -minOrig;
          const t = best.target.t;
          let label;
          const tText = Number(t).toFixed(2);
          if (best.target.kind === "burst") label = best.edge === "burst" ? `爆炸对齐 · ${tText}s` : `发射对齐爆炸点 · ${tText}s`;
          else if (best.target.kind === "launch") label = best.edge === "launch" ? `发射对齐 · ${tText}s` : `爆炸对齐发射点 · ${tText}s`;
          else if (best.target.kind === "playhead") label = `${best.edge === "burst" ? "爆炸" : "发射"}吸附播放头 · ${tText}s`;
          else label = `${best.edge === "burst" ? "爆炸" : "发射"}吸附列 · ${tText}s`;
          snapGuide = { t, label };
        }
      }
      const guideEl = $("#tl-snap-guide");
      if (guideEl) {
        if (snapGuide) {
          guideEl.classList.remove("hidden");
          guideEl.style.left = (snapGuide.t * state.pxPerSec) + "px";
          const lbl = $("#tl-snap-label");
          if (lbl) lbl.textContent = snapGuide.label;
        } else {
          guideEl.classList.add("hidden");
        }
      }
      for (const it of d.items) {
        const newTime = snapTime(Math.max(0, it.origTime + deltaSec));
        it.ev.time = newTime;
        it.newTime = newTime;
        it.bar.style.left = (newTime * state.pxPerSec) + "px";
        it.bar.classList.add("dragging");
        const tpl = getTemplate(it.ev.template);
        let rowText = "";
        if (d.items.length === 1) {
          if (d.padCount > 0 && it.origPadId) {
            const row = clamp(Math.round(it.origRow + dy / TIMELINE_ROW_H), 0, d.padCount);
            it.newRow = row;
            it.bar.style.top = (row * TIMELINE_ROW_H + 5) + "px";
            it.bar.classList.add("dragging");
            const pads = state.project.launch_points || [];
            rowText = row < pads.length ? ` · 发射点 ${pads[row].name}` : " · 自定义起点";
          } else if (d.padCount === 0) {
            const maxLane = Math.max(d.rowCount, 1);
            const lane = clamp(Math.round(it.origLane + dy / TIMELINE_ROW_H), 0, maxLane);
            it.newLane = lane;
            it.newRow = lane;
            it.bar.style.top = (lane * TIMELINE_ROW_H + 5) + "px";
            if (lane >= d.rowCount) rowsEl.style.height = ((lane + 1) * TIMELINE_ROW_H) + "px";
            rowText = ` · 第 ${lane + 1} 轨`;
          }
        }
        it.bar.title = `${it.ev.name || tpl?.name || ""} @ ${newTime.toFixed(2)}s${rowText}`;
      }
      return;
    }
    const m = state.marquee;
    if (!m) return;
    const dx = e.clientX - m.startX, dy = e.clientY - m.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) m.moved = true;
    if (!m.moved) return;
    const x1 = Math.min(e.clientX, m.startX), y1 = Math.min(e.clientY, m.startY);
    const x2 = Math.max(e.clientX, m.startX), y2 = Math.max(e.clientY, m.startY);
    if (marqueeEl) {
      marqueeEl.classList.remove("hidden");
      marqueeEl.style.left = (x1 - m.innerLeft) + "px";
      marqueeEl.style.top = (y1 - m.innerTop) + "px";
      marqueeEl.style.width = (x2 - x1) + "px";
      marqueeEl.style.height = (y2 - y1) + "px";
    }
    const hits = [];
    for (const b of $$(".tl-bar")) {
      const r = b.getBoundingClientRect();
      if (r.right >= x1 && r.left <= x2 && r.bottom >= y1 && r.top <= y2) hits.push(b.dataset.evId);
    }
    const ids = m.additive ? [...new Set([...m.base, ...hits])] : hits;
    m.lastIds = ids;
    m.lastPrimary = hits[hits.length - 1] || (m.additive ? [...m.base][0] : null);
    state.selectedEventIds = new Set(ids);
    state.selectedId = m.lastPrimary || ids[0] || null;
    state.selectionKind = ids.length > 1 ? "multi" : (state.selectedId ? "event" : (state.activePadId ? "pad" : "none"));
    updateTimelineSelectionClasses();
  });

  const endDrag = (e) => {
    const snapGuideEl = $("#tl-snap-guide");
    if (snapGuideEl) snapGuideEl.classList.add("hidden");
    const m = state.marquee;
    if (m) {
      state.marquee = null;
      if (marqueeEl) marqueeEl.classList.add("hidden");
      if (m.moved) {
        const ids = m.lastIds || [];
        if (ids.length) setMultiEventSelection(ids, m.lastPrimary);
        else clearSelection();
        renderTimeline();
      } else {
        seekFromClientX(e ? e.clientX : m.startX);
      }
      return;
    }
    const d = state.drag;
    if (!d) return;
    state.drag = null;
    for (const it of d.items) {
      try { it.bar.classList.remove("dragging"); } catch (err) { /* ignore */ }
    }
    const pending = state.pendingTimelineRender;
    state.pendingTimelineRender = false;
    if (d.moved) {
      let laneChanged = false;
      let padChanged = false;
      for (const it of d.items) {
        markEventDirty(it.id, "time");
        if (d.items.length === 1) {
          if (d.padCount > 0 && it.origPadId) {
            const pads = state.project.launch_points || [];
            if (it.newRow !== it.origRow) {
              if (it.newRow < pads.length) {
                const targetPad = pads[it.newRow];
                it.ev.launch_point_id = targetPad.id;
                const off = coordVec3(it.ev.start_offset, [0, 0, 0]);
                it.ev.start_offset = off;
                it.ev.start = [round4(targetPad.pos[0] + off[0]), round4(targetPad.pos[1] + off[1]), round4(targetPad.pos[2] + off[2])];
                markEventDirty(it.id, "launch_point_id");
                markEventDirty(it.id, "start");
                padChanged = true;
              } else {
                it.ev.start = coordVec3(it.ev.start, [0, 64, 0]);
                it.ev.launch_point_id = null;
                it.ev.start_offset = [0, 0, 0];
                markEventDirty(it.id, "launch_point_id");
                markEventDirty(it.id, "start_offset");
                markEventDirty(it.id, "start");
                padChanged = true;
              }
            }
          } else if (d.padCount === 0 && it.newLane !== it.origLane) {
            it.ev.lane = it.newLane;
            markEventDirty(it.id, "lane");
            laneChanged = true;
          }
        }
      }
      const primaryEv = state.project.events.find((x) => x.id === d.primaryId);
      if (primaryEv) {
        const timeInput = $("#inspector-body [data-bind='time']");
        if (timeInput && state.selectedId === d.primaryId) timeInput.value = primaryEv.time;
      }
      renderPadList();
      renderInspector();
      renderTimeline();
      scheduleResolve();
      persistLocal();
      drawPreviewFrame();
      if (padChanged) {
        const pe = state.project.events.find((x) => x.id === d.primaryId);
        const pp = pe && pe.launch_point_id ? padById(pe.launch_point_id) : null;
        toast(pp ? `已改派到发射点「${pp.name}」` : "已改为自定义起点", "", 1600);
      } else if (laneChanged) {
        toast(`已移动到第 ${d.items[0].newLane + 1} 轨（手动分轨）`, "", 1600);
      }
    } else if (d.items.length > 1) {
      setSingleEventSelection(d.primaryId);
      renderPadList();
      renderInspector();
      renderTimeline();
      drawPreviewFrame();
    } else if (pending) {
      renderTimeline();
    }
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  rowsEl.addEventListener("lostpointercapture", endDrag);

  const ruler = $("#tl-ruler");
  let rulerDrag = false;
  const seekFromEvent = (e) => {
    const rect = ruler.getBoundingClientRect();
    seekTo(clamp((e.clientX - rect.left) / state.pxPerSec, 0, showDuration()));
  };
  ruler.addEventListener("pointerdown", (e) => {
    rulerDrag = true;
    try { ruler.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    seekFromEvent(e);
  });
  ruler.addEventListener("pointermove", (e) => { if (rulerDrag) seekFromEvent(e); });
  ruler.addEventListener("pointerup", () => { rulerDrag = false; });
  ruler.addEventListener("pointercancel", () => { rulerDrag = false; });
}

// ============================================================================
// Preview canvas & particles
// ============================================================================
let previewCanvas = null, previewCtx = null, previewW = 0, previewH = 0;

function initPreviewEvents() {
  previewCanvas = $("#preview");
  previewCtx = previewCanvas.getContext("2d");
  const ro = new ResizeObserver(() => {
    if (!previewCanvas) return;
    const rect = previewCanvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    previewW = Math.max(50, Math.floor(rect.width));
    previewH = Math.max(50, Math.floor(rect.height));
    previewCanvas.width = Math.round(previewW * dpr);
    previewCanvas.height = Math.round(previewH * dpr);
    previewCanvas.style.width = previewW + "px";
    previewCanvas.style.height = previewH + "px";
  });
  ro.observe(previewCanvas.parentElement);

  previewCanvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    state.zoom = clamp(state.zoom * factor, 0.25, 8);
  }, { passive: false });
  let panDrag = null;
  const canvasPoint = (e) => {
    const rect = previewCanvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };
  const hitPad = (e) => {
    const [px, py] = canvasPoint(e);
    let best = null, bestD = 18;
    for (const ps of state.padScreen || []) {
      const d = Math.hypot(ps.x - px, ps.y - py);
      if (d <= bestD) { bestD = d; best = ps.id; }
    }
    return best;
  };
  const hitEndpoint = (e) => {
    const [px, py] = canvasPoint(e);
    let best = null, bestD = 13, bestSelected = false;
    for (const es of state.endScreen || []) {
      const d = Math.hypot(es.x - px, es.y - py);
      if (d > 13) continue;
      const isSel = state.selectedEventIds.has(es.id) || state.selectedId === es.id;
      if (!best || (isSel && !bestSelected) || (isSel === bestSelected && d < bestD)) {
        best = es.id; bestD = d; bestSelected = isSel;
      }
    }
    return best;
  };
  const round2 = (v) => Math.round(v * 100) / 100;
  previewCanvas.addEventListener("pointerdown", (e) => {
    const padId = hitPad(e);
    if (padId) {
      const pad = padById(padId);
      if (pad) {
        selectPad(padId);
        state.snapGuides = [];
        state.padDrag = {
          padId, startX: e.clientX, startY: e.clientY,
          origPos: coordVec3(pad.pos, [0, 64, 0]), moved: false,
          wasSelected: state.selectionKind === "pad" && state.activePadId === padId,
        };
        try { previewCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
        return;
      }
    }
    const endId = hitEndpoint(e);
    if (endId) {
      const ev0 = state.project.events.find((x) => x.id === endId);
      if (ev0) {
        const alreadyMulti = state.selectionKind === "multi" && state.selectedEventIds.has(endId);
        if (!alreadyMulti) {
          setSingleEventSelection(endId);
          renderPadList();
          renderInspector();
          updateTimelineSelectionClasses();
        }
        const useMulti = state.selectionKind === "multi" && state.selectedEventIds.has(endId) && state.selectedEventIds.size > 1;
        const ids = useMulti ? [...state.selectedEventIds] : [endId];
        const origEnds = {};
        const origResolvedEnds = {};
        for (const id of ids) {
          const ev = state.project.events.find((x) => x.id === id);
          if (!ev) continue;
          origEnds[id] = coordVec3(ev.end, [0, 110, 0]);
          const re = state.resolvedById[id];
          if (re) origResolvedEnds[id] = coordVec3(re.end, origEnds[id]);
        }
        state.snapGuides = [];
        state.endDrag = {
          primaryId: endId, ids: Object.keys(origEnds), startX: e.clientX, startY: e.clientY,
          origEnds, origResolvedEnds, moved: false, undoPushed: false,
        };
        try { previewCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        previewCanvas.style.cursor = "grabbing";
        e.preventDefault();
        return;
      }
    }
    panDrag = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY };
    previewCanvas.style.cursor = "grabbing";
    try { previewCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  previewCanvas.addEventListener("pointermove", (e) => {
    const ed = state.endDrag;
    if (ed) {
      const dx = e.clientX - ed.startX, dy = e.clientY - ed.startY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) ed.moved = true;
      if (!ed.moved) return;
      if (!ed.undoPushed) { pushUndo("拖动烟花终点", null); ed.undoPushed = true; }
      const proj = computeProjection();
      const rawD = proj.screenDeltaToWorld(dx, dy);
      let d = rawD;
      const guides = [];
      // 烟花轨迹垂直粘滞：在纵轴为 Y 的侧视图中，终点靠近发射点正上方（同一水平坐标）时吸附为垂直轨迹
      if (!e.altKey && proj.v === 1) {
        const evP = state.project.events.find((x) => x.id === ed.primaryId);
        const origP = ed.origEnds[ed.primaryId];
        if (evP && origP) {
          const start = coordVec3(evP.start, [0, 64, 0]);
          const h = proj.h;
          if (h === 0 || h === 2) {
            const threshold = Math.max(0.25, 10 / Math.max(0.05, proj.scale));
            const rawEndH = origP[h] + rawD[h];
            if (Math.abs(rawEndH - start[h]) <= threshold) {
              const otherH = h === 0 ? 2 : 0;
              d = [...rawD];
              d[h] = start[h] - origP[h];
              d[otherH] = start[otherH] - origP[otherH];
              const axisNames = ["X", "Y", "Z"];
              guides.push({ axis: h, value: round4(start[h]), label: `垂直轨迹 · ${axisNames[h]} = ${fmtNum(start[h], 2)}` });
            }
          }
        }
      }
      state.snapGuides = guides;
      for (const id of ed.ids) {
        const ev = state.project.events.find((x) => x.id === id);
        const orig = ed.origEnds[id];
        if (!ev || !orig) continue;
        ev.end = [round2(orig[0] + d[0]), round2(orig[1] + d[1]), round2(orig[2] + d[2])];
        markEventDirty(id, "end");
        const re = state.resolvedById[id];
        const ro = ed.origResolvedEnds[id];
        if (re && ro) re.end = [round4(ro[0] + d[0]), round4(ro[1] + d[1]), round4(ro[2] + d[2])];
      }
      scheduleResolve();
      return;
    }
    const pd = state.padDrag;
    if (pd) {
      const dx = e.clientX - pd.startX, dy = e.clientY - pd.startY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) pd.moved = true;
      if (!pd.moved) return;
      const pad = padById(pd.padId);
      if (!pad) return;
      if (!pd.undoPushed) { pushUndo("移动发射点", `padmove:${pd.padId}`); pd.undoPushed = true; }
      const proj = computeProjection();
      const d = proj.screenDeltaToWorld(dx, dy);
      const raw = [pd.origPos[0] + d[0], pd.origPos[1] + d[1], pd.origPos[2] + d[2]];
      const np = [round4(raw[0]), round4(raw[1]), round4(raw[2])];
      const guides = [];
      if (!e.altKey) {
        const allPads = state.project.launch_points || [];
        const otherPads = allPads.filter((p) => p.id !== pad.id);
        const threshold = Math.max(0.25, 10 / Math.max(0.05, proj.scale)); // ~10 screen px snapping radius
        const valsByAxis = [0, 1, 2].map((axis) => otherPads.map((p) => coordVec3(p.pos, [0, 64, 0])[axis]));
        const axisNames = ["X", "Y", "Z"];
        for (let axis = 0; axis < 3; axis++) {
          if (Math.abs(d[axis]) < 1e-9) continue; // only snap axes changed by this drag
          const vals = valsByAxis[axis];
          const candidates = [];
          if (vals.length) {
            const minV = Math.min(...vals), maxV = Math.max(...vals);
            const varyingHorizontal = axis !== 1 && (maxV - minV > 0.5);
            let bestVal = null, bestDist = Infinity;
            for (const v of vals) {
              const dist = Math.abs(raw[axis] - v);
              if (dist <= threshold && dist < bestDist) { bestDist = dist; bestVal = v; }
            }
            if (bestVal !== null) {
              let allow = true;
              if (varyingHorizontal) {
                const sameCount = vals.filter((v) => Math.abs(v - bestVal) < 0.01).length;
                if (sameCount < 2) allow = false; // don't jump onto a unique pad position along a row axis
              }
              if (allow) candidates.push({ value: bestVal, kind: "pad" });
            }
          }
          // 发射点垂直中线粘滞 + 关于中线的对称粘滞：当前视图水平地面轴（X/Z）
          if (axis === proj.h && (axis === 0 || axis === 2)) {
            const centerLines = [{ value: 0, layout: false }];
            if (allPads.length >= 2) {
              const layoutVals = allPads.map((p) => coordVec3(p.id === pad.id ? pd.origPos : p.pos, [0, 64, 0])[axis]);
              const minAll = Math.min(...layoutVals), maxAll = Math.max(...layoutVals);
              if (maxAll - minAll > 0.5) centerLines.push({ value: (minAll + maxAll) / 2, layout: true });
            }
            for (const cl of centerLines) {
              if (Math.abs(raw[axis] - cl.value) <= threshold) {
                candidates.push({ value: cl.value, kind: "center", label: `${axisNames[axis]} 中线 = ${fmtNum(cl.value, 2)}` });
              }
              // 关于这条垂直中线对称：把其它发射点的水平坐标镜像到 2*C - v
              for (const v of vals) {
                if (Math.abs(v - cl.value) < 1e-6) continue; // 位于中线上的点由中线吸附处理
                const mirror = 2 * cl.value - v;
                if (Math.abs(raw[axis] - mirror) <= threshold) {
                  candidates.push({
                    value: mirror, kind: "sym",
                    label: `${axisNames[axis]} 对称 = ${fmtNum(mirror, 2)}（关于中线 ${fmtNum(cl.value, 2)}）`,
                  });
                }
              }
            }
          }
          if (!candidates.length) continue;
          const kindRank = (c) => (c && c.kind === "sym" ? 2 : (c && c.kind === "center" ? 1 : 0));
          let best = null, bestDist = Infinity;
          for (const c of candidates) {
            const dist = Math.abs(raw[axis] - c.value);
            if (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && kindRank(c) > kindRank(best))) {
              best = c; bestDist = dist;
            }
          }
          if (!best) continue;
          np[axis] = round4(best.value);
          if (best.kind === "pad") guides.push({ axis, value: round4(best.value) });
          else guides.push({ axis, value: round4(best.value), label: best.label });
        }
      }
      state.snapGuides = guides;
      movePad(pad.id, np, { live: true });
      scheduleResolve();
      return;
    }
    if (!panDrag) {
      previewCanvas.style.cursor = (hitPad(e) || hitEndpoint(e)) ? "grab" : "crosshair";
      return;
    }
    state.panX = panDrag.panX + (e.clientX - panDrag.x);
    state.panY = panDrag.panY + (e.clientY - panDrag.y);
  });
  const endDrag = () => {
    panDrag = null;
    previewCanvas.style.cursor = "crosshair";
    state.snapGuides = [];
    const ed = state.endDrag;
    if (ed) {
      state.endDrag = null;
      if (ed.moved) {
        const pe = state.project.events.find((x) => x.id === ed.primaryId);
        scheduleResolve();
        persistLocal();
        renderTimeline();
        renderInspector();
        drawPreviewFrame();
        if (pe) {
          const n = ed.ids.length;
          toast(`已移动${n > 1 ? " " + n + " 个烟花的" : ""}终点 → (${fmtNum(pe.end[0])}, ${fmtNum(pe.end[1])}, ${fmtNum(pe.end[2])})`, "", 1800);
        }
      }
      return;
    }
    const pd = state.padDrag;
    if (!pd) return;
    state.padDrag = null;
    state.snapGuides = [];
    if (pd.moved) {
      scheduleResolve();
      persistLocal();
      renderTimeline();
      if (state.selectionKind === "pad") renderInspector();
      renderPadManageList();
      const pad = padById(pd.padId);
      if (pad) toast(`发射点「${pad.name}」已移动，所属烟花的起点与终点同步位移`, "", 1800);
      drawPreviewFrame();
    }
  };
  previewCanvas.addEventListener("pointerup", endDrag);
  previewCanvas.addEventListener("pointercancel", endDrag);
  previewCanvas.addEventListener("dblclick", () => resetView());
}
function resetView() { state.zoom = 1; state.panX = 0; state.panY = 0; }

function viewAxes(mode) {
  const names = ["x", "y", "z"];
  const map = { x: 0, y: 1, z: 2 };
  const m = String(mode || "xy").toLowerCase();
  let h = map[m[0]], v = map[m[1]];
  if (h === undefined) h = 0;
  if (v === undefined) v = 1;
  if (h === v) v = h === 1 ? 0 : 1;
  return { h, v, labels: [names[h].toUpperCase(), names[v].toUpperCase()] };
}
function axisVec(h, v, u, w) {
  const a = [0, 0, 0];
  a[h] = u;
  a[v] = w;
  return a;
}
function computeProjection() {
  const W = previewW, H = previewH;
  const ax = viewAxes(state.viewMode);
  const { h, v } = ax;
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  const addPt = (p) => {
    const u = Number(p[h]) || 0;
    const w = Number(p[v]) || 0;
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, w); vMax = Math.max(vMax, w);
  };
  let any = false;
  if (state.resolved) {
    for (const ev of state.resolved.events) {
      addPt(ev.start); addPt(ev.end);
      any = true;
    }
    // include rough burst-effect extents so tall/large effects stay in frame
    for (const a of state.resolved.actions) {
      if (a.type !== "burst") continue;
      const p = a.params || {}, pv = a.preview || {}, pos = a.pos;
      if (pv.type === "helix") {
        const ticks = clamp(Number(p.duration_ticks || 60), 1, 600);
        addPt([pos[0], pos[1] + Number(p.rise_speed || 1.5) * ticks, pos[2]]);
      }
      if (pv.type === "beam") {
        const beamExt = beamPreviewExtent(p);
        addPt([pos[0] + beamExt, pos[1] + beamExt, pos[2] + beamExt]);
        addPt([pos[0] - beamExt, pos[1] - beamExt, pos[2] - beamExt]);
        continue;
      }
      let ext = 9;
      if (pv.type && String(pv.type).startsWith("shape")) ext = Number(p.size || 8) / 2 + 1;
      if (pv.type === "spray") ext = 13;
      addPt(axisVec(h, v, Number(pos[h]) + ext, Number(pos[v]) + ext * 0.6));
      addPt(axisVec(h, v, Number(pos[h]) - ext, Number(pos[v]) - ext * 0.6));
    }
  }
  // include launch points in view extents
  for (const pad of (state.project.launch_points || [])) addPt(coordVec3(pad.pos, [0, 64, 0]));
  if (!any && !(state.project.launch_points || []).length) {
    const d = state.project.defaults || { start: [0, 64, 0], end: [0, 110, 0] };
    addPt(d.start); addPt(d.end);
  }
  if (!Number.isFinite(uMin)) { uMin = -10; uMax = 10; vMin = -10; vMax = 10; }
  const spanU = Math.max(20, uMax - uMin);
  const spanV = Math.max(20, vMax - vMin);
  const marginU = spanU * 0.22 + 8;
  const marginV = spanV * 0.22 + 8;
  uMin -= marginU; uMax += marginU; vMin -= marginV; vMax += marginV;
  const cu = (uMin + uMax) / 2, cvLeft = (vMin + vMax) / 2;
  const scaleBase = Math.min((W - 40) / (uMax - uMin), (H - 70) / (vMax - vMin));
  const scale = Math.max(0.2, scaleBase * state.zoom);
  const cx = W / 2 + state.panX, cy = H / 2 + 20 + state.panY;
  const toScreen = (x, y, z) => {
    const p = [x, y, z];
    const u = p[h], w = p[v];
    return [cx + (u - cu) * scale, cy - (w - cvLeft) * scale];
  };
  const screenDeltaToWorld = (dxPx, dyPx) => axisVec(h, v, dxPx / scale, -dyPx / scale);
  return { toScreen, screenDeltaToWorld, scale, cu, cv: cvLeft, W, H, mode: state.viewMode, h, v, labels: ax.labels };
}

function niceStep(scale) {
  const target = 60 / scale;
  const steps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  return steps.find((s) => s >= target) || 1000;
}

function drawGrid(ctx, proj) {
  const { toScreen, W, H, cv, cu, h, v, labels } = proj;
  // background gradient
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 10, W * 0.5, H * 0.45, Math.max(W, H) * 0.7);
  bg.addColorStop(0, "#0d1324");
  bg.addColorStop(1, "#06080f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const step = niceStep(proj.scale);
  // determine visible world range for u and v
  const left = toWorldU(0), right = toWorldU(W);
  const top = toWorldV(0), bottom = toWorldV(H);
  function toWorldU(sx) { return (sx - W / 2 - state.panX) / proj.scale + cu; }
  function toWorldV(sy) { return -(sy - H / 2 - 20 - state.panY) / proj.scale + cv; }
  ctx.lineWidth = 1;
  ctx.font = "10px 'Cascadia Code', Consolas, monospace";
  ctx.fillStyle = "#4c587a";
  ctx.textBaseline = "top";
  const uStart = Math.floor(left / step) * step;
  for (let u = uStart; u <= right + step; u += step) {
    const [sx] = toScreen(...axisVec(h, v, u, 0));
    const isAxis = Math.abs(u) < 1e-9;
    ctx.strokeStyle = isAxis ? "#3b4a76" : "rgba(74, 90, 135, .22)";
    ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, H); ctx.stroke();
    if (proj.scale * step >= 36) ctx.fillText(fmtNum(u, 1), sx + 3, H - 14);
  }
  const vStart = Math.floor(bottom / step) * step;
  for (let w = vStart; w <= top + step; w += step) {
    const [, sy] = toScreen(...axisVec(h, v, 0, w));
    const isAxis = Math.abs(w) < 1e-9;
    ctx.strokeStyle = isAxis ? "#3b4a76" : "rgba(74, 90, 135, .22)";
    ctx.beginPath(); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(W, Math.round(sy) + 0.5); ctx.stroke();
    if (proj.scale * step >= 36) ctx.fillText(fmtNum(w, 1), 4, sy - 12);
  }
  ctx.fillStyle = "#56628a";
  ctx.textAlign = "right";
  ctx.fillText(`${labels[0]} → / ${labels[1]} ↑`, W - 8, H - 16);
  ctx.textAlign = "left";
}

function flightCurvePoint(action, frac, mode) {
  const s = action.start, e = action.end, p = action.params || {};
  const f = clamp(frac, 0, 1);
  const x = lerp(s[0], e[0], f);
  const y = lerp(s[1], e[1], f);
  const z = lerp(s[2], e[2], f);
  if (mode === "launch" || mode === "launchspark") {
    const dist = Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]);
    const arc = Math.min(10, dist * 0.06) * p.duration; // slight visual arc
    return [x, y + Math.sin(Math.PI * f) * arc * 0.35, z];
  }
  if (mode === "spiral") {
    const r = Number(p.spiral_radius || 3) * (1 - f) ** Number(p.shrink_exponent || 1);
    const ang = f * Math.PI * 2 * Math.max(1, Number(p.spiral_speed || 8) * 0.25);
    return [x + Math.cos(ang) * r, y, z + Math.sin(ang) * r];
  }
  return [x, y, z];
}

function drawSnapGuides(ctx, proj) {
  const guides = state.snapGuides || [];
  if (!guides.length) return;
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 209, 102, .85)";
  ctx.font = "10px 'Cascadia Code', Consolas, monospace";
  const names = ["X", "Y", "Z"];
  for (const g of guides) {
    if (g.axis === proj.v) {
      const [, sy] = proj.toScreen(...axisVec(proj.h, proj.v, 0, g.value));
      ctx.beginPath(); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(proj.W, Math.round(sy) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255, 209, 102, .95)";
      ctx.textBaseline = "bottom";
      ctx.fillText(g.label || `${names[g.axis]} = ${fmtNum(g.value, 2)}`, 8, sy - 4);
      ctx.setLineDash([5, 4]);
    } else if (g.axis === proj.h) {
      const [sx] = proj.toScreen(...axisVec(proj.h, proj.v, g.value, 0));
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, proj.H); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255, 209, 102, .95)";
      ctx.textBaseline = "top";
      ctx.fillText(g.label || `${names[g.axis]} = ${fmtNum(g.value, 2)}`, sx + 4, 6);
      ctx.setLineDash([5, 4]);
    }
  }
  ctx.restore();
}

function drawTrajectories(ctx, proj) {
  state.endScreen = [];
  if (!state.resolved) return;
  const toScreen = proj.toScreen;
  for (const ev of state.resolved.events) {
    const selected = state.selectedEventIds.has(ev.id) || ev.id === state.selectedId;
    const tpl = getTemplate(ev.template);
    const color = tpl?.color || "#4dabf7";
    ctx.save();
    ctx.globalAlpha = selected ? 1 : 0.42;
    ctx.lineWidth = selected ? 1.8 : 1.1;
    ctx.strokeStyle = color;
    if (ev.flight_mode === "spiral") ctx.setLineDash([]);
    else if (ev.flight_mode === "launchspark") ctx.setLineDash([3, 3]);
    else ctx.setLineDash([]);
    if (ev.flight_mode !== "none") {
      const launchAction = (ev.actions || []).find((a) => a.type === "launch");
      ctx.beginPath();
      const N = 36;
      for (let i = 0; i <= N; i++) {
        const p = flightCurvePoint({ start: ev.start, end: ev.end, params: ev.flight }, i / N, ev.flight_mode);
        const [sx, sy] = toScreen(p[0], p[1], p[2]);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // shell marker at end if add_shell false? draw small dot at start
    }
    // start marker
    const [sx, sy] = toScreen(ev.start[0], ev.start[1], ev.start[2]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 5); ctx.lineTo(sx + 4.5, sy + 3.5); ctx.lineTo(sx - 4.5, sy + 3.5); ctx.closePath();
    ctx.fill();
    // end marker
    const [ex, ey] = toScreen(ev.end[0], ev.end[1], ev.end[2]);
    state.endScreen.push({ id: ev.id, x: ex, y: ey });
    ctx.lineWidth = selected ? 2 : 1.3;
    ctx.beginPath(); ctx.arc(ex, ey, selected ? 7 : 5, 0, Math.PI * 2); ctx.stroke();
    if (selected) {
      ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (selected) {
      // labels
      ctx.save();
      ctx.font = "11px 'Microsoft YaHei UI', sans-serif";
      ctx.fillStyle = "#ffd166";
      ctx.textBaseline = "bottom";
      const label = `${tpl?.icon || ""} ${ev.name || ""}`;
      ctx.fillText(label, ex + 11, ey - 6);
      ctx.fillStyle = "#9fb4dd";
      ctx.font = "10px 'Cascadia Code', Consolas, monospace";
      ctx.textBaseline = "top";
      ctx.fillText(`(${fmtNum(ev.end[0])}, ${fmtNum(ev.end[1])}, ${fmtNum(ev.end[2])})`, ex + 11, ey + 2);
      ctx.restore();
    }
  }
}

// ---- preview particle generation ------------------------------------------
function pushParticle(list, p0, v0, c1Hex, c2Hex, born, life, size, opts = {}) {
  list.push({
    p0, v0,
    c1: hexToRgb(c1Hex), c2: hexToRgb(c2Hex),
    born, life: Math.max(0.15, life),
    m: opts.m ?? 2.0, k: opts.k ?? 1.2, g: opts.g ?? 0.0,
    size: size ?? 1.6,
  });
}
function fibDirs(n) {
  const out = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = i * ga;
    out.push([Math.cos(th) * r, y, Math.sin(th) * r]);
  }
  return out;
}
function addSpherePreview(list, center, n, speedVal, c1, c2, born, life, opts = {}) {
  n = clamp(Math.round(n), 8, 220);
  const dirs = fibDirs(n);
  const v0 = clamp(Number(speedVal) * 0.55, 3, 55);
  const m = opts.m ?? 2.0, k = opts.k ?? 1.2;
  for (const d of dirs) {
    const jitter = 0.92 + Math.random() * 0.16;
    pushParticle(list, center,
      [d[0] * v0 * jitter, d[1] * v0 * jitter, d[2] * v0 * jitter],
      c1, c2, born, life * (0.8 + Math.random() * 0.35), 1.5 + Math.random() * 0.7, { m, k, g: 0 });
  }
}
function addClusterPreview(list, center, p, c1, c2, born, life) {
  const dirCount = clamp(Math.round(Number(p.direction_count || 12)), 1, 30);
  const tracks = clamp(Math.round(Number(p.track_count || 6)), 1, 10);
  const total = clamp(dirCount * tracks, 10, 200);
  const baseDirs = fibDirs(dirCount);
  const speed = clamp(Number(p.speed || 20) * 0.55, 3, 55);
  const spread = clamp(Number(p.spread ?? 0.3), 0, 3) * 0.25;
  for (let i = 0; i < total; i++) {
    const d = baseDirs[i % dirCount];
    const ang1 = (Math.random() - 0.5) * spread * 2;
    const ang2 = (Math.random() - 0.5) * spread * 2;
    let dx = d[0] + ang1, dy = d[1] + ang2, dz = d[2] + (Math.random() - 0.5) * spread * 2;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    const v = speed * (0.75 + Math.random() * 0.5);
    pushParticle(list, center, [dx * v, dy * v, dz * v], c1, c2, born, life * (0.75 + Math.random() * 0.4), 1.5 + Math.random() * 0.6, { m: 2.0, k: 1.2 });
  }
}
function spawnBurstPreview(action, target = state.particles) {
  const p = action.params || {};
  const center = action.pos;
  const pv = action.preview || {};
  const born = action.tick / 20;
  const list = [];
  const colorOf = (k, fallback) => p[k] || fallback;
  const fallbackColor = action.color || "#FFD166";
  const c1 = colorOf("color1", fallbackColor);
  const c2 = colorOf("color2", "#FFFFFF");
  const type = pv.type || "sphere";

  switch (type) {
    case "sphere": {
      const n = p[pv.count_key || "particle_count"] || 80;
      const speed = p[pv.speed_key || "speed"] || 15;
      const dur = p[pv.duration_key || "duration"] ?? p.lifetime ?? 1.6;
      const life = clamp(Number(dur) * 0.8, 0.7, 3.0);
      addSpherePreview(list, center, n, speed, c1, c2, born, life);
      break;
    }
    case "double_sphere": {
      const specs = [
        [pv.count_keys?.[0] || "inner_particle_count", pv.speed_keys?.[0] || "inner_speed", pv.color_keys?.[0] || ["inner_color1", "inner_color2"]],
        [pv.count_keys?.[1] || "outer_particle_count", pv.speed_keys?.[1] || "outer_speed", pv.color_keys?.[1] || ["outer_color1", "outer_color2"]],
      ];
      for (const [ck, sk, colk] of specs) {
        addSpherePreview(list, center, p[ck] || 50, p[sk] || 30, p[colk[0]] || c1, p[colk[1]] || c2, born,
          clamp(Number(p[pv.duration_key || "duration"] || 2) * 0.8, 0.7, 3.0));
      }
      break;
    }
    case "clustered":
      addClusterPreview(list, center, p, c1, c2, born, clamp(Number(p.duration || 1.5) * 1.1, 0.7, 3.0));
      break;
    case "directional": {
      const tracks = clamp(Math.round(Number(p.track_count || 30)), 5, 160);
      const h = numOr(p.direction_h_angle, 0) * Math.PI / 180;
      const v = numOr(p.direction_v_angle, 45) * Math.PI / 180;
      const bx = Math.cos(v) * Math.cos(h), by = Math.sin(v), bz = Math.cos(v) * Math.sin(h);
      const spread = clamp(Number(p.spread_angle || 10), 0, 180) * Math.PI / 180;
      const speed = clamp(Number(p.speed || 20) * 0.55, 3, 55);
      for (let i = 0; i < tracks; i++) {
        const a1 = (Math.random() - 0.5) * spread;
        const a2 = (Math.random() - 0.5) * spread;
        let dx = bx + a1 * Math.cos(h) - 0, dy = by + a2, dz = bz + a1 * Math.sin(h);
        const len = Math.hypot(dx, dy, dz) || 1; dx /= len; dy /= len; dz /= len;
        const vv = speed * (0.75 + Math.random() * 0.5);
        pushParticle(list, center, [dx * vv, dy * vv, dz * vv], c1, c2, born, clamp(Number(p.duration || 1.5) * 1.1, 0.7, 3.0) * (0.8 + Math.random() * 0.3), 1.5 + Math.random() * 0.6, { m: 2.0, k: 1.2 });
      }
      break;
    }
    case "nebula": {
      const n = clamp(Math.round(Number(p.particle_count || 100)), 30, 200);
      const sp = clamp(Number(p.expansion_speed || 1.5) * 1.8, 0.8, 16);
      const life = clamp(Number(p.lifetime || 2.0), 0.8, 4.0);
      for (let i = 0; i < n; i++) {
        const th = Math.random() * Math.PI * 2, z = Math.random() * 2 - 1, r = Math.sqrt(Math.max(0, 1 - z * z));
        const d = [Math.cos(th) * r, z, Math.sin(th) * r];
        const vv = sp * (0.25 + Math.random() * 0.85);
        pushParticle(list, center, [d[0] * vv, d[1] * vv, d[2] * vv], c1, c2, born + Math.random() * 0.1, life * (0.7 + Math.random() * 0.4), 2.2 + Math.random() * 1.4, { m: 1.2, k: 1.4 });
      }
      break;
    }
    case "ring": {
      const radius = Number(p.ring_radius || 5);
      const density = clamp(Math.round(Number(p.particle_density || 4)), 1, 20);
      const n = clamp(density * 14, 16, 160);
      const life = clamp(Number(p.duration_ticks || 60) / 20, 0.6, 3.0);
      const rot = Number(p.rotation_speed || 1.0);
      const rv = Number(p.radial_velocity || 0) * 1.5;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        const rr = radius + (Math.random() - 0.5) * Number(p.tube_radius || 0.5) * 1.4;
        const p0 = [center[0] + Math.cos(ang) * rr, center[1] + (Math.random() - 0.5) * Number(p.tube_radius || 0.5), center[2] + Math.sin(ang) * rr];
        const tangential = rot * rr * 0.8;
        const v0 = [-Math.sin(ang) * tangential + Math.cos(ang) * rv, 0, Math.cos(ang) * tangential + Math.sin(ang) * rv];
        pushParticle(list, p0, v0, c1, c2, born, life, 1.5, { m: 1.5, k: 1.0 });
      }
      break;
    }
    case "helix": {
      const radius = Number(p.helix_radius || 6);
      const dens = clamp(Math.round(Number(p.particle_density || 4)), 1, 15);
      const per = clamp(dens * 12, 16, 70);
      const durTicks = clamp(Number(p.duration_ticks || 60), 1, 600);
      const dur = clamp(durTicks / 20, 0.8, 6.0);
      // client rises rise_speed blocks per tick for duration_ticks ticks (not per second)
      const height = Math.max(5, Number(p.rise_speed || 1.5) * durTicks);
      const life = clamp(Number(p.lifetime || 1.0), 0.4, 2.5);
      const cols = [[p.color1, p.color2], [p.color3, p.color4]];
      for (let strand = 0; strand < 2; strand++) {
        for (let i = 0; i < per; i++) {
          const f = i / (per - 1 || 1);
          const ang = f * Math.PI * 4 + strand * Math.PI + Number(p.rotation_speed || 0) * 3;
          const p0 = [center[0] + Math.cos(ang) * radius, center[1] + f * height, center[2] + Math.sin(ang) * radius];
          pushParticle(list, p0, [0, 0, 0], cols[strand][0] || c1, cols[strand][1] || c2, born + f * dur * 0.8, life, 1.7, {});
        }
      }
      break;
    }
    case "beam": {
      const beams = Math.max(1, Math.round(Number(p.beamCount || 4)));
      const per = Math.max(1, Math.round(Number(p.particlesPerBeam || 10)));
      const total = clamp(beams * per, 1, 200);
      const h = numOr(p.horizontalAngle, 0) * Math.PI / 180;
      const v = numOr(p.verticalAngle, 90) * Math.PI / 180;
      const spread = clamp(numOr(p.spreadAngle, 0), 0, 180) * Math.PI / 180;
      const life = clamp(numOr(p.lifetime, 1.0), 0.2, 5.0);
      const minS = numOr(p.minSpeed, 5), maxS = numOr(p.maxSpeed, 10);
      for (let i = 0; i < total; i++) {
        const vv = v + (Math.random() - 0.5) * spread;
        const hh = h + (Math.random() - 0.5) * spread;
        const d = [Math.cos(vv) * Math.cos(hh), Math.sin(vv), Math.cos(vv) * Math.sin(hh)];
        const speed = lerp(minS, maxS, Math.random());
        // match client beam physics (mass 2.0, drag 2.5 -> terminal factor 0.8)
        pushParticle(list, center, [d[0] * speed, d[1] * speed, d[2] * speed], c1, c2, born, life, 1.35, { m: 2.0, k: 2.5 });
      }
      break;
    }
    case "spray": {
      const dur = clamp(Number(p.sprayDuration || 40) / 20, 0.3, 4.0);
      const rate = clamp(Math.round(Number(p.particlesPerTick || 5)), 1, 20);
      const total = clamp(Math.round(dur * rate * 4), 20, 200);
      const life = clamp(Number(p.particleLifetime || 20) / 20, 0.4, 3.0);
      const h = numOr(p.horizontalAngle, 0) * Math.PI / 180;
      const v = numOr(p.verticalAngle, 90) * Math.PI / 180;
      const cone = clamp(numOr(p.coneAngle, 15), 0, 180) * Math.PI / 180;
      for (let i = 0; i < total; i++) {
        const off = Math.random() * dur;
        const vv = clamp(v + (Math.random() - 0.5) * cone, -Math.PI / 2, Math.PI / 2);
        const hh = h + (Math.random() - 0.5) * cone;
        const speed = lerp(Number(p.minSpeed || 5), Number(p.maxSpeed || 10), Math.random()) * 1.1;
        const d = [Math.cos(vv) * Math.cos(hh), Math.sin(vv), Math.cos(vv) * Math.sin(hh)];
        pushParticle(list, center, [d[0] * speed, d[1] * speed, d[2] * speed], c1, c2, born + off, life, 1.5 + Math.random() * 0.4, { m: 1.8, k: 1.2, g: 2.0 });
      }
      break;
    }
    case "secondary": {
      addSpherePreview(list, center, p.main_particle_count || 80, p.main_speed || 20, c1, c2, born,
        clamp(Number(p.main_duration || 3) * 0.8, 0.7, 3.0));
      if (p.secondary_radius !== undefined) {
        addSpherePreview(list, center, Math.max(16, (p.secondary_particle_count || 20) * 2), Math.max(8, (p.secondary_radial_speed || 1) * 12),
          "#FFFFFF", "#FFF3B0", born + 0.45, 1.1);
      } else {
        addSpherePreview(list, center, Math.max(16, (p.secondary_particle_count || 40)), p.secondary_speed || 15,
          p.secondary_color1 || "#FFFFFF", p.secondary_color2 || "#FFD700", born + 0.45, 1.2);
      }
      break;
    }
    case "combo": {
      addSpherePreview(list, center, p.sphere_particle_count || 60, p.clusteredSpeed || 20,
        p.sphere_color1 || "#00E5FF", p.sphere_color2 || "#FFFFFF", born, 1.4);
      addClusterPreview(list, center, { direction_count: p.direction_count, track_count: p.track_count, spread: p.spread, speed: p.clusteredSpeed },
        p.clustered_color1 || "#FFD700", p.clustered_color2 || "#FFFFFF", born + 0.03, 1.6);
      break;
    }
    case "shape_heart":
    case "shape_star":
    case "shape_ring":
    case "shape_sphere": {
      const pts = shapePointsJS(type, p);
      const life = clamp(Number(p.lifetime || 1.5), 0.3, 6.0);
      const cL = p.color1 || "#FF4D6D", cR = p.color2 || "#FFE066";
      const plane = p.plane || "xy";
      for (let i = 0; i < pts.length; i++) {
        const local = pts[i];
        let p0;
        if (type === "shape_sphere" || plane === "xz") p0 = [center[0] + local[0], center[1] + local[2], center[2] + local[1]];
        else p0 = [center[0] + local[0], center[1] + local[1], center[2] + local[2]];
        pushParticle(list, p0, [0, 0, 0], cL, cR, born + (i / pts.length) * 0.18, life, 1.9, {});
      }
      break;
    }
    default: {
      addSpherePreview(list, center, p.particle_count || 60, p.speed || 20, c1, c2, born, 1.6);
    }
  }
  // cap
  const CAP = 5000;
  if (target.length + list.length > CAP) {
    target.splice(0, target.length + list.length - CAP);
  }
  for (const pt of list) target.push(pt);
}

function shapePointsJS(type, p) {
  const size = Number(p.size || 6);
  const count = clamp(Math.round(Number(p.particle_count || 100)), 8, 600);
  const pts = [];
  if (type === "shape_heart") {
    const s = size / 32, rings = [1.0, 0.82, 0.62, 0.4, 0.2], weights = [0.30, 0.18, 0.18, 0.17, 0.17];
    let idx = 0;
    for (let k = 0; k < rings.length; k++) {
      const m = Math.max(1, Math.round(count * weights[k]));
      const ring = rings[k];
      for (let i = 0; i < m; i++) {
        const t = 2 * Math.PI * (i + 0.5) / m;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        pts.push([ring * hx * s, ring * hy * s, Math.sin(idx * 1.7 + ring * 3.1) * 0.05 * size]);
        idx++;
      }
    }
  } else if (type === "shape_star") {
    const R = size / 2, r = R * 0.42, verts = [];
    for (let k = 0; k < 10; k++) {
      const ang = Math.PI / 2 + k * Math.PI / 5;
      const rad = k % 2 === 0 ? R : r;
      verts.push([rad * Math.cos(ang), rad * Math.sin(ang)]);
    }
    const nOut = Math.max(10, Math.round(count * 0.4));
    for (let i = 0; i < nOut; i++) {
      const edge = i % 10;
      const t = (Math.floor(i / 10) + 0.5) / Math.max(1, Math.ceil(nOut / 10));
      const v0 = verts[edge], v1 = verts[(edge + 1) % 10];
      pts.push([v0[0] + (v1[0] - v0[0]) * t, v0[1] + (v1[1] - v0[1]) * t, 0]);
    }
    const nIn = Math.max(0, count - pts.length), perTri = Math.max(1, Math.floor(nIn / 10));
    for (let k = 0; k < 10; k++) {
      const a = verts[k], b = verts[(k + 1) % 10];
      for (let i = 0; i < perTri; i++) {
        const u = (i + 0.5) / perTri;
        const v = ((i * 0.61803398875) % 1) * (1 - u);
        pts.push([a[0] * u + b[0] * v, a[1] * u + b[1] * v, Math.sin(i * 2.3 + k) * 0.04 * size]);
      }
    }
  } else if (type === "shape_ring") {
    const R = size / 2;
    for (let i = 0; i < count; i++) {
      const a = 2 * Math.PI * i / count;
      pts.push([R * Math.cos(a), R * Math.sin(a), 0]);
    }
  } else if (type === "shape_sphere") {
    const R = size / 2, ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = count === 1 ? 0 : 1 - (i / (count - 1)) * 2;
      const rr = Math.sqrt(Math.max(0, 1 - y * y)), th = i * ga;
      pts.push([Math.cos(th) * rr * R, y * R, Math.sin(th) * rr * R]);
    }
  }
  return pts;
}

function particlePos(pt, now) {
  const age = now - pt.born;
  if (age < 0) return null;
  if (age > pt.life) return null;
  if (pt.m && (pt.k || 0) > 0) {
    const expf = Math.exp(-pt.k * age / pt.m);
    const fac = (pt.m / pt.k) * (1 - expf);
    return [
      pt.p0[0] + pt.v0[0] * fac,
      pt.p0[1] - (pt.m * (pt.g || 0) * age / pt.k) + (pt.v0[1] + pt.m * (pt.g || 0) / pt.k) * fac,
      pt.p0[2] + pt.v0[2] * fac,
    ];
  }
  return [
    pt.p0[0] + pt.v0[0] * age,
    pt.p0[1] + pt.v0[1] * age - 0.5 * (pt.g || 0) * age * age,
    pt.p0[2] + pt.v0[2] * age,
  ];
}

function drawParticles(ctx, proj) {
  const now = state.currentTime;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const pt of state.particles) {
    const age = now - pt.born;
    if (age < 0 || age > pt.life) continue;
    const pos = particlePos(pt, now);
    if (!pos) continue;
    const [sx, sy] = proj.toScreen(pos[0], pos[1], pos[2]);
    if (sx < -20 || sy < -20 || sx > proj.W + 20 || sy > proj.H + 20) continue;
    const frac = age / pt.life;
    const rgb = lerpRgb(pt.c1, pt.c2, frac);
    const alpha = clamp(1 - frac * frac, 0, 1) * 0.92;
    const rad = Math.max(1.1, Math.min(4.2, pt.size * Math.sqrt(proj.zoomFactor !== undefined ? proj.zoomFactor : state.zoom) * 1.15));
    const css = `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},`;
    ctx.fillStyle = css + (alpha * 0.16).toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 3.0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css + (alpha * 0.42).toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css + alpha.toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 0.85, 0, Math.PI * 2); ctx.fill();
    if (rad > 1.6) {
      ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.75).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, rad * 0.42, 0, Math.PI * 2); ctx.fill();
    }
  }
  // launch shells
  if (state.resolved) {
    for (const ev of state.resolved.events) {
      if (ev.flight_mode === "none") continue;
      const launchT = ev.launch_tick / 20;
      const burstT = ev.burst_tick / 20;
      if (now < launchT || now > burstT) continue;
      const frac = burstT > launchT ? (now - launchT) / (burstT - launchT) : 1;
      const pos = flightCurvePoint({ start: ev.start, end: ev.end, params: ev.flight }, frac, ev.flight_mode);
      const [sx, sy] = proj.toScreen(pos[0], pos[1], pos[2]);
      const tpl = getTemplate(ev.template);
      const shellHex = ev.flight.shell_color || "#FFFFFF";
      const rgb = hexToRgb(shellHex);
      const rad = 4.5;
      ctx.fillStyle = rgbToCss(rgb, 0.95);
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, 22);
      g.addColorStop(0, rgbToCss(rgb, 0.75)); g.addColorStop(1, rgbToCss(rgb, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, 22, 0, Math.PI * 2); ctx.fill();
      if (!ev.flight.add_shell) {
        // still show subtle tracer when shell disabled
        ctx.fillStyle = "rgba(255,255,255,.5)";
        ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawPreviewFrame() {
  if (!previewCtx || previewW <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const proj = computeProjection();
  drawGrid(previewCtx, proj);
  drawSnapGuides(previewCtx, proj);
  drawTrajectories(previewCtx, proj);
  drawParticles(previewCtx, proj);
  drawLaunchPoints(previewCtx, proj);
}

function updatePreviewInfo() {
  const box = $("#preview-info");
  if (!box) return;
  const n = state.project.events.length;
  const dur = state.resolved ? state.resolved.duration : 0;
  box.textContent = `事件 ${n} 个 · 演出 ${fmtNum(dur)}s · 播放 ${state.currentTime.toFixed(2)}s` + (state.playing ? " · 播放中" : "");
}

function syncPlayButton() {
  const b = $("#btn-play");
  if (b) b.textContent = state.playing ? "‖ 暂停" : "▶ 播放";
}

function frameLoop(ts) {
  if (!state.lastTs) state.lastTs = ts;
  const dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  const standaloneShow = PANEL === "show";
  const showActive = PANEL === "show" || !!state.showActive;
  const previewVisible = PANEL === "" || PANEL === "preview" || standaloneShow;
  const followerStale = state.playing && state.playbackRole === "follower" && (Date.now() - (state.lastDriverMsgTs || 0) > 250);
  if (state.playing && !followerStale && !state.showScrubbing) {
    const prev = state.currentTime;
    let next = prev + dt;
    const end = showActive ? showEndTime() : playEndTime();
    let ended = false;
    let looped = false;
    if (next >= end) {
      if (showActive && state.showLoop) {
        state.currentTime = 0;
        state.particles = [];
        looped = true;
      } else {
        next = end;
        state.playing = false;
        ended = true;
      }
    }
    if (!looped) {
      // trigger bursts crossed in (prev, next]
      if (previewVisible && state.resolved && next > prev) {
        const atStartZero = prev <= 1e-9;
        for (const action of state.resolved.actions) {
          if (action.type !== "burst") continue;
          const t = action.tick / 20;
          const isFirstFromZero = atStartZero && t <= 1e-9;
          if ((t > prev + 1e-9 || isFirstFromZero) && t <= next + 1e-9) {
            if (showActive && standaloneShow) spawnBurstPreview(action);
            else spawnBurstPreview(action);
          }
        }
      }
      state.currentTime = next;
    }
    updatePlayheadUI();
    updatePreviewInfo();
    if (looped) {
      if (showActive) { wakeShowControls(false); }
      if (state.playbackRole === "driver") broadcastPlayback(true, false);
    } else if (ended) {
      syncPlayButton();
      if (showActive) { updateShowUI(); wakeShowControls(true); }
      if (state.playbackRole === "driver") {
        state.lastPauseTs = Date.now();
        state.playbackRole = "idle";
        broadcastPlayback(true, false);
      }
    } else if (state.playbackRole === "driver") {
      broadcastPlayback(false, false);
    }
  }
  if (previewVisible && !showActive) drawPreviewFrame();
  if (showActive) {
    drawShowFrame();
    updateShowUI();
  }
  const tplModal = $("#modal-template");
  if (state.tplDraft && tplModal && !tplModal.classList.contains("hidden")) {
    updateTplPreview(ts);
    drawTplPreviewFrame();
  }
  requestAnimationFrame(frameLoop);
}

// ============================================================================
// Multi-window editing (detached preview / timeline / inspector windows)
// ============================================================================
const PANEL_WINDOW_NAMES = { preview: "预览", timeline: "时间轴", inspector: "参数编辑", library: "模板与发射点", show: "演出预览" };
function desktopApi() {
  try {
    return (typeof window !== "undefined" && window.pywebview && window.pywebview.api) ? window.pywebview.api : null;
  } catch (e) { return null; }
}
function panelUrl(panel) {
  const u = new URL(location.href);
  u.search = "?panel=" + encodeURIComponent(panel);
  u.hash = "";
  return u.toString();
}
function openPanelWindow(panel, silent = false) {
  if (!PANEL_WINDOW_NAMES[panel]) return null;
  if (state.panelWindows && state.panelWindows[panel] && !state.panelWindows[panel].closed) {
    try { state.panelWindows[panel].focus(); return state.panelWindows[panel]; } catch (e) { /* ignore */ }
  }
  const dApi = desktopApi();
  if (dApi && dApi.open_external) {
    try { dApi.open_external(panelUrl(panel)); } catch (e) { /* ignore */ }
    if (!silent) toast(`已在系统浏览器打开「${PANEL_WINDOW_NAMES[panel]}」独立窗口（与桌面主窗口实时同步）`, "success", 3200);
    return null;
  }
  const sw = Math.max(900, Number(window.screen && window.screen.availWidth) || 1600);
  const sh = Math.max(600, Number(window.screen && window.screen.availHeight) || 900);
  const sx = Number.isFinite(window.screen && window.screen.availLeft) ? window.screen.availLeft : 0;
  const sy = Number.isFinite(window.screen && window.screen.availTop) ? window.screen.availTop : 0;
  let w, h, left, top;
  if (panel === "preview") {
    w = Math.floor(sw * 0.56); h = Math.floor(sh * 0.62); left = sx; top = sy;
  } else if (panel === "inspector") {
    w = Math.max(380, Math.floor(sw * 0.41)); h = Math.floor(sh * 0.62);
    left = sx + Math.floor(sw * 0.57); top = sy;
  } else {
    w = Math.floor(sw * 0.97); h = Math.max(220, Math.floor(sh * 0.33)); left = sx; top = sy + Math.floor(sh * 0.63);
  }
  w = Math.min(w, Math.floor(sw * 0.98));
  h = Math.min(h, Math.floor(sh * 0.9));
  const feat = `popup=yes,width=${w},height=${h},left=${Math.max(sx, left)},top=${Math.max(sy, top)},resizable=yes,scrollbars=yes`;
  let win = null;
  try { win = window.open(panelUrl(panel), "dfstudio_panel_" + panel, feat); } catch (e) { win = null; }
  if (!win) {
    if (!silent) toast(`无法打开「${PANEL_WINDOW_NAMES[panel]}」窗口：浏览器拦截了弹出窗口，请允许本站弹窗后重试`, "error", 4800);
    return null;
  }
  if (!state.panelWindows) state.panelWindows = {};
  state.panelWindows[panel] = win;
  try { win.focus(); } catch (e) { /* ignore */ }
  return win;
}
function openAllPanelWindows() {
  const dApi = desktopApi();
  if (dApi && dApi.open_external) {
    for (const p of ["preview", "inspector", "timeline"]) {
      try { dApi.open_external(panelUrl(p)); } catch (e) { /* ignore */ }
    }
    $("#modal-windows").classList.add("hidden");
    toast("已用系统浏览器打开 预览 / 时间轴 / 参数编辑 三个独立窗口，与桌面主窗口实时同步", "success", 4200);
    return;
  }
  let ok = 0, blocked = 0;
  for (const p of ["preview", "inspector", "timeline"]) {
    const w = openPanelWindow(p, true);
    if (w) ok++; else blocked++;
  }
  if (blocked === 0) {
    $("#modal-windows").classList.add("hidden");
    toast("已打开 预览 / 时间轴 / 参数编辑 三个独立窗口，可拖动缩放并实时同步", "success", 4200);
  } else {
    toast(`已打开 ${ok} 个窗口，${blocked} 个被浏览器拦截——请点击上方单个按钮分别打开`, "error", 5200);
  }
}

// ============================================================================
// Global coordinate move (移动原点)
// ============================================================================
function getLaunchAnchor() {
  const evs = state.project.events;
  if (!evs.length) return [0, 64, 0];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const ev of evs) {
    const s = coordVec3(ev.start, [0, 64, 0]);
    minX = Math.min(minX, s[0]); maxX = Math.max(maxX, s[0]);
    minY = Math.min(minY, s[1]); maxY = Math.max(maxY, s[1]);
    minZ = Math.min(minZ, s[2]); maxZ = Math.max(maxZ, s[2]);
  }
  return [round4((minX + maxX) / 2), round4((minY + maxY) / 2), round4((minZ + maxZ) / 2)];
}
function getMoveAnchorPos() {
  if (state.moveAnchorPadId && state.moveAnchorPadId !== "__auto") {
    const pad = padById(state.moveAnchorPadId);
    if (pad) return coordVec3(pad.pos, [0, 64, 0]);
  }
  return getLaunchAnchor();
}
function fillMoveAnchorOptions() {
  const sel = $("#move-anchor-pad");
  if (!sel) return;
  const pads = state.project.launch_points || [];
  if (!pads.length) {
    sel.innerHTML = `<option value="__auto">自动（所有烟花起点包围盒中心）</option>`;
    sel.disabled = true;
    state.moveAnchorPadId = "__auto";
    state.moveAnchorLabel = "自动发射中心";
    return;
  }
  sel.disabled = false;
  if (!state.moveAnchorPadId || state.moveAnchorPadId === "__auto" || !padById(state.moveAnchorPadId)) {
    state.moveAnchorPadId = (state.activePadId && padById(state.activePadId)) ? state.activePadId : pads[0].id;
  }
  sel.innerHTML = pads.map((p) =>
    `<option value="${escapeHtml(p.id)}" ${p.id === state.moveAnchorPadId ? "selected" : ""}>${escapeHtml(p.name)} · (${fmtNum(p.pos[0], 2)}, ${fmtNum(p.pos[1], 2)}, ${fmtNum(p.pos[2], 2)})</option>`
  ).join("") + `<option value="__auto" ${state.moveAnchorPadId === "__auto" ? "selected" : ""}>自动（所有烟花起点包围盒中心）</option>`;
  const pad = padById(state.moveAnchorPadId);
  state.moveAnchorLabel = pad ? `发射点「${pad.name}」` : "自动发射中心";
}
function getMoveDelta() {
  const mode = $("#move-mode").value;
  const num = (id) => {
    const raw = $(id).value;
    if (raw === "" || raw === "-" || raw === ".") return NaN;
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  };
  if (mode === "delta") {
    const dx = num("#move-dx"), dy = num("#move-dy"), dz = num("#move-dz");
    if (![dx, dy, dz].every(Number.isFinite)) return null;
    return { dx, dy, dz };
  }
  const tx = num("#move-tx"), ty = num("#move-ty"), tz = num("#move-tz");
  if (![tx, ty, tz].every(Number.isFinite)) return null;
  const a = state.moveAnchor || [0, 64, 0];
  return { dx: tx - a[0], dy: ty - a[1], dz: tz - a[2] };
}
function updateMovePreview() {
  const box = $("#move-preview");
  const btn = $("#btn-move-apply");
  if (!box || !btn) return false;
  const delta = getMoveDelta();
  const n = state.project.events.length;
  if (!delta) {
    box.innerHTML = `<span class="err">请输入有效的数字坐标</span>`;
    btn.disabled = true;
    return false;
  }
  const dx = round4(delta.dx), dy = round4(delta.dy), dz = round4(delta.dz);
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9 && Math.abs(dz) < 1e-9) {
    box.innerHTML = `平移量为 0（坐标不会改变）`;
    btn.disabled = true;
    return false;
  }
  const a = state.moveAnchor || [0, 64, 0];
  const npads = (state.project.launch_points || []).length;
  box.innerHTML = `将平移所有 <b>${n}</b> 个事件${npads ? `及 <b>${npads}</b> 个发射点` : ""}：<b>Δ = (${fmtNum(dx, 4)}, ${fmtNum(dy, 4)}, ${fmtNum(dz, 4)})</b><br>` +
    `基准点（${escapeHtml(state.moveAnchorLabel || "发射中心")}）：(${fmtNum(a[0], 4)}, ${fmtNum(a[1], 4)}, ${fmtNum(a[2], 4)}) → <b>(${fmtNum(round4(a[0] + dx), 4)}, ${fmtNum(round4(a[1] + dy), 4)}, ${fmtNum(round4(a[2] + dz), 4)})</b><br>` +
    `同时平移每个事件的发射起点、爆炸终点、所有发射点以及左下角“新事件默认坐标”。`;
  btn.disabled = false;
  return true;
}
function updateMoveFields() {
  const mode = $("#move-mode").value;
  $("#move-fields-target").classList.toggle("hidden", mode !== "target");
  $("#move-fields-delta").classList.toggle("hidden", mode !== "delta");
  updateMovePreview();
}
function syncMoveAnchorFields(resetTarget = true) {
  state.moveAnchor = getMoveAnchorPos();
  const [ax, ay, az] = state.moveAnchor;
  const npads = (state.project.launch_points || []).length;
  const pad = state.moveAnchorPadId && state.moveAnchorPadId !== "__auto" ? padById(state.moveAnchorPadId) : null;
  state.moveAnchorLabel = pad ? `发射点「${pad.name}」` : "自动发射中心";
  const summary = $("#move-summary");
  if (summary) {
    summary.innerHTML = `当前共 <b>${state.project.events.length}</b> 个烟花事件、<b>${npads}</b> 个发射点；坐标基准：<b>${escapeHtml(state.moveAnchorLabel)}</b> <code>(${fmtNum(ax, 4)}, ${fmtNum(ay, 4)}, ${fmtNum(az, 4)})</code>。`;
  }
  const anchorEl = $("#move-anchor");
  if (anchorEl) anchorEl.textContent = `(${fmtNum(ax, 4)}, ${fmtNum(ay, 4)}, ${fmtNum(az, 4)})`;
  if (resetTarget) {
    const tx = $("#move-tx"), ty = $("#move-ty"), tz = $("#move-tz");
    if (tx) tx.value = fmtNum(ax, 4);
    if (ty) ty.value = fmtNum(ay, 4);
    if (tz) tz.value = fmtNum(az, 4);
  }
}
function openMoveModal() {
  if (!state.project || !state.project.events.length) {
    toast("当前项目没有烟花事件，无法移动原点", "error");
    return;
  }
  fillMoveAnchorOptions();
  syncMoveAnchorFields(true);
  $("#move-mode").value = "target";
  $("#move-dx").value = 0;
  $("#move-dy").value = 0;
  $("#move-dz").value = 0;
  $("#btn-move-undo").disabled = !state.lastMoveUndo;
  updateMoveFields();
  $("#modal-move").classList.remove("hidden");
}
function applyMove() {
  if (!updateMovePreview()) return;
  const delta = getMoveDelta();
  if (!delta) return;
  const dx = round4(delta.dx), dy = round4(delta.dy), dz = round4(delta.dz);
  const evs = state.project.events;
  if (!state.project.defaults || typeof state.project.defaults !== "object") state.project.defaults = {};
  const d0start = coordVec3(state.project.defaults.start, [0, 64, 0]);
  const d0end = coordVec3(state.project.defaults.end, [0, 110, 0]);
  const undo = {
    coords: {},
    defaults: { start: [...d0start], end: [...d0end] },
    pads: {},
  };
  for (const pad of (state.project.launch_points || [])) {
    const p0 = coordVec3(pad.pos, [0, 64, 0]);
    undo.pads[pad.id] = [...p0];
    pad.pos = [round4(p0[0] + dx), round4(p0[1] + dy), round4(p0[2] + dz)];
  }
  state.dirtyPads = true;
  for (const ev of evs) {
    const s = coordVec3(ev.start, [0, 64, 0]);
    const e = coordVec3(ev.end, [0, 110, 0]);
    undo.coords[ev.id] = {
      hasStart: Object.prototype.hasOwnProperty.call(ev, "start"),
      start: Array.isArray(ev.start) ? [...ev.start] : ev.start,
      hasEnd: Object.prototype.hasOwnProperty.call(ev, "end"),
      end: Array.isArray(ev.end) ? [...ev.end] : ev.end,
    };
    ev.start = [round4(s[0] + dx), round4(s[1] + dy), round4(s[2] + dz)];
    ev.end = [round4(e[0] + dx), round4(e[1] + dy), round4(e[2] + dz)];
  }
  state.project.defaults.start = [round4(d0start[0] + dx), round4(d0start[1] + dy), round4(d0start[2] + dz)];
  state.project.defaults.end = [round4(d0end[0] + dx), round4(d0end[1] + dy), round4(d0end[2] + dz)];
  state.lastMoveUndo = undo;
  markAllCoordsDirty();
  $("#btn-move-undo").disabled = false;
  $("#modal-move").classList.add("hidden");
  syncTopFields();
  renderPadList();
  renderPadManageList();
  renderInspector();
  if (!state.drag) renderTimeline();
  drawPreviewFrame();
  scheduleResolve();
  persistLocal();
  toast(`已按原点移动 ${evs.length} 个事件${(state.project.launch_points || []).length ? "及 " + state.project.launch_points.length + " 个发射点" : ""}：Δ = (${fmtNum(dx, 4)}, ${fmtNum(dy, 4)}, ${fmtNum(dz, 4)})`, "success", 3800);
}
function undoMove() {
  const u = state.lastMoveUndo;
  if (!u) return;
  let restored = 0;
  for (const ev of state.project.events) {
    const c = u.coords[ev.id];
    if (!c) continue;
    if (c.hasStart) ev.start = Array.isArray(c.start) ? [...c.start] : c.start; else delete ev.start;
    if (c.hasEnd) ev.end = Array.isArray(c.end) ? [...c.end] : c.end; else delete ev.end;
    restored++;
  }
  if (u.defaults) state.project.defaults = clone(u.defaults);
  if (u.pads) {
    for (const pad of (state.project.launch_points || [])) {
      if (u.pads[pad.id]) pad.pos = [...u.pads[pad.id]];
    }
    state.dirtyPads = true;
  }
  markAllCoordsDirty();
  state.lastMoveUndo = null;
  $("#btn-move-undo").disabled = true;
  $("#modal-move").classList.add("hidden");
  syncTopFields();
  renderPadList();
  renderPadManageList();
  renderInspector();
  if (!state.drag) renderTimeline();
  drawPreviewFrame();
  scheduleResolve();
  persistLocal();
  toast(`已撤销上一次移动（恢复 ${restored} 个事件坐标）`);
}

// ============================================================================
// Top bar & project actions
// ============================================================================
function syncTopFields() {
  $("#proj-name").value = state.project.name || "";
  $("#proj-ns").value = state.project.namespace || "firework";
  $("#proj-seed").value = state.project.seed ?? 0;
  const mcSel = $("#proj-mc");
  if (mcSel && mcSel.options.length) mcSel.value = state.project.mc_version || "26.4";
  if (!state.project.defaults || typeof state.project.defaults !== "object") state.project.defaults = {};
  const d = state.project.defaults;
  const fallbackDef = { start: [0, 64, 0], end: [0, 110, 0] };
  ["start", "end"].forEach((k) => {
    if (!Array.isArray(d[k]) || d[k].length < 3) d[k] = [...fallbackDef[k]];
    for (let i = 0; i < 3; i++) {
      const el = $("#def-" + k + "-" + ["x", "y", "z"][i]);
      if (!el) continue;
      const v = Number(d[k][i]);
      if (Number.isFinite(v)) el.value = v;
      else { d[k][i] = fallbackDef[k][i]; el.value = d[k][i]; }
    }
  });
}
function bindTopBar() {
  const mcSel = $("#proj-mc");
  mcSel.innerHTML = Object.entries(state.meta.mc_versions).map(([k, v]) =>
    `<option value="${escapeHtml(k)}">${escapeHtml(v.label)}</option>`).join("");
  $("#proj-name").addEventListener("input", (e) => { state.project.name = e.target.value; persistLocal(); });
  $("#proj-ns").addEventListener("input", (e) => {
    state.project.namespace = e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, "_") || "firework";
    persistLocal(); scheduleResolve();
  });
  $("#proj-seed").addEventListener("input", (e) => {
    const n = Number(e.target.value);
    if (!isFinite(n)) return;
    state.project.seed = n;
    persistLocal(); scheduleResolve();
  });
  const noSoundsEl = $("#exp-no-sounds");
  if (noSoundsEl) noSoundsEl.addEventListener("change", () => {
    state.exportPrefs.noSounds = noSoundsEl.checked;
    persistExportPrefs();
  });
  const undoBtn = $("#btn-undo"), redoBtn = $("#btn-redo");
  if (undoBtn) undoBtn.addEventListener("click", doUndo);
  if (redoBtn) redoBtn.addEventListener("click", doRedo);
  $("#btn-reseed").addEventListener("click", () => {
    state.project.seed = Math.floor(Math.random() * 99999999) + 1;
    $("#proj-seed").value = state.project.seed;
    state.particles = [];
    persistLocal(); scheduleResolve();
    if (selectedEvent()) updateInspectorSeedTitle();
    const t = $('#inspector-body .sec-title');
    // update seed text in randomness section title
    for (const el of $$('#inspector-body .sec-title')) {
      if (el.textContent.includes("随机性")) el.textContent = `随机性（种子 ${state.project.seed}）`;
    }
    toast("已更换随机种子: " + state.project.seed);
  });
  mcSel.addEventListener("change", (e) => { state.project.mc_version = e.target.value; persistLocal(); });
  ["start", "end"].forEach((k) => {
    for (let i = 0; i < 3; i++) {
      const el = $("#def-" + k + "-" + ["x", "y", "z"][i]);
      if (!el) continue;
      el.addEventListener("input", () => {
        const v = Number(el.value);
        if (!isFinite(v)) return;
        state.project.defaults[k][i] = v;
        persistLocal();
      });
    }
  });
  $("#btn-new").addEventListener("click", async () => {
    if (state.project.events.length) {
      const ok = await askConfirm("新建空白项目？当前未保存的修改将丢失（可先保存项目）。", { title: "新建空白项目", okText: "新建", danger: true });
      if (!ok) return;
    }
    state.project = { ...clone(state.meta.default_project), defaults: { start: [0, 64, 0], end: [0, 110, 0] }, events: [], custom_templates: [], launch_points: [] };
    state.selectedId = null;
    state.selectedEventIds = new Set();
    state.selectionKind = "none";
    state.activePadId = null;
    state.editScope = "self";
    broadcastSelect();
    state.currentTime = 0;
    state.particles = [];
    state.playing = false;
    syncPlayButton();
    initAllAfterProjectChange();
    toast("已新建空白项目");
  });
  $("#btn-demo").addEventListener("click", async () => {
    if (state.project.events.length) {
      const ok = await askConfirm("载入示例演出？当前项目将被替换。", { title: "载入示例演出", okText: "载入" });
      if (!ok) return;
    }
    state.project = buildDemoProject();
    state.activePadId = null;
    state.selectedId = state.project.events[0]?.id || null;
    state.selectedEventIds = new Set(state.selectedId ? [state.selectedId] : []);
    state.selectionKind = state.selectedId ? "event" : "none";
    state.editScope = "self";
    broadcastSelect();
    state.currentTime = 0;
    state.particles = [];
    state.playing = false;
    syncPlayButton();
    initAllAfterProjectChange();
    toast("已载入示例演出");
  });
  $("#btn-open").addEventListener("click", () => $("#file-open").click());
  $("#file-open").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.events)) throw new Error("不是有效的项目文件（缺少 events 数组）");
      state.project = data;
      state.project.defaults = state.project.defaults || { start: [0, 64, 0], end: [0, 110, 0] };
      state.project.custom_templates = state.project.custom_templates || [];
      state.activePadId = null;
      state.editScope = "self";
      // merge embedded custom templates into library
      for (const t of state.project.custom_templates) {
        if (!t || !t.id) continue;
        const idx = state.customTemplates.findIndex((x) => x.id === t.id);
        if (idx >= 0) state.customTemplates[idx] = t; else state.customTemplates.push(t);
      }
      state.selectedId = state.project.events[0]?.id || null;
      state.selectedEventIds = new Set(state.selectedId ? [state.selectedId] : []);
      state.selectionKind = state.selectedId ? "event" : "none";
      broadcastSelect();
      state.currentTime = 0;
      state.particles = [];
      state.playing = false;
      state.playbackRole = "idle";
      syncPlayButton();
      initAllAfterProjectChange();
      toast("项目已载入: " + (state.project.name || file.name), "success");
    } catch (err) {
      toast("打开项目失败: " + err.message, "error", 4500);
    }
  });
  $("#btn-save").addEventListener("click", async () => {
    const data = { ...projectForApi(), defaults: state.project.defaults };
    const text = JSON.stringify(data, null, 2);
    const filename = safeFileName(state.project.name || "show") + ".dfshow.json";
    const dApi = desktopApi();
    if (dApi && dApi.save_project) {
      try {
        const res = await dApi.save_project(filename, text);
        persistLocal();
        if (res && res.ok) toast("项目已保存: " + res.path, "success", 4200);
        else if (res && res.cancelled) toast("已取消保存", "", 1800);
        else toast("保存失败: " + ((res && res.error) || "未知错误"), "error", 4200);
      } catch (err) {
        toast("保存失败: " + (err && err.message ? err.message : String(err)), "error", 4200);
      }
      return;
    }
    const blob = new Blob([text], { type: "application/json" });
    downloadBlob(blob, filename);
    persistLocal();
    toast("项目已保存（下载 .dfshow.json）", "success");
  });
  $("#btn-multi").addEventListener("click", () => openDockManager());
  const showBtn = $("#btn-show-preview");
  if (showBtn) showBtn.addEventListener("click", openShowPreview);
  $("#btn-templates").addEventListener("click", openTemplateModal);
  $("#btn-move").addEventListener("click", openMoveModal);
  $("#btn-export").addEventListener("click", exportDatapack);
}
function updateInspectorSeedTitle() { /* reserved */ }

function safeFileName(s) {
  return String(s || "show").trim().replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60) || "show";
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 500);
}

function buildExportProject() {
  const prefs = state.exportPrefs || { noSounds: false };
  const out = { ...projectForApi(), defaults: state.project.defaults };
  delete out.announce; // 报幕功能已移除：导出永远不会写入 title/tellraw/actionbar
  if (prefs.noSounds) {
    out.events = (out.events || []).map((ev) => ({
      ...ev,
      sounds: { ...(ev.sounds || {}), launch: false, burst: false },
    }));
  }
  return out;
}

async function exportDatapack() {
  const btn = $("#btn-export");
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = "生成中...";
  const exportPrefs = { ...(state.exportPrefs || {}) };
  try {
    const payload = { project: buildExportProject() };
    const resp = await fetch("/api/export", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      let msg = "HTTP " + resp.status;
      try { const j = await resp.json(); msg = j.error || msg; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await resp.blob();
    const savedPath = decodeURIComponent(resp.headers.get("X-Export-Path") || "");
    let stats = {};
    try { stats = JSON.parse(decodeURIComponent(resp.headers.get("X-Export-Stats") || "%7B%7D")); } catch (e) { /* ignore */ }
    let filename = `${safeFileName(state.project.name)}-${state.project.mc_version}-datapack.zip`;
    const cd = resp.headers.get("Content-Disposition") || "";
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
    if (m) { try { filename = decodeURIComponent(m[1]); } catch (e) { /* ignore */ } }
    const dApi = desktopApi();
    let desktopSavedPath = "";
    if (dApi && dApi.save_export_copy && savedPath) {
      try {
        const r = await dApi.save_export_copy(filename, savedPath);
        if (r && r.ok) desktopSavedPath = r.path || "";
      } catch (e) { /* ignore: keep copy in output dir */ }
    } else {
      downloadBlob(blob, filename);
    }
    showExportResult(stats, desktopSavedPath || savedPath, filename, exportPrefs, !!dApi);
    toast("数据包已导出: " + (desktopSavedPath || filename), "success", 4200);
  } catch (err) {
    toast("导出失败: " + (err.message || err), "error", 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

function showExportResult(stats, savedPath, filename, exportPrefs, isDesktop = false) {
  const body = $("#export-result-body");
  const mc = stats.mc_version || state.project.mc_version;
  const ns = stats.namespace || state.project.namespace;
  const opts = exportPrefs || {};
  const flags = [];
  if (opts.noSounds) flags.push("不含音效（无 playsound）");
  body.innerHTML = `
    <div class="export-ok">
      <div>${isDesktop ? "数据包已生成并保存：" : "数据包已生成并在浏览器下载："}<code>${escapeHtml(filename)}</code></div>
      ${savedPath ? `<div>${isDesktop ? "保存位置" : "同时已保存到服务器目录"}：<code>${escapeHtml(savedPath)}</code></div>` : ""}
      ${isDesktop ? `<div style="margin:6px 0 2px"><button class="small" data-desktop-action="open-output-dir">打开导出目录</button></div>` : ""}
      ${flags.length ? `<div>导出选项：<b>${escapeHtml(flags.join("；"))}</b></div>` : ""}
      <div class="export-stats">
        <div>烟花事件：<b>${stats.events ?? "-"}</b></div>
        <div>演出时长：<b>${stats.duration ?? "-"} 秒</b>（${stats.max_tick ?? "-"} tick）</div>
        <div>函数文件：<b>${stats.functions ?? "-"}</b> 个</div>
        <div>命令总数：<b>${stats.commands ?? "-"}</b> 条</div>
        <div>目标版本：<b>${escapeHtml(mc)}</b></div>
        <div>命名空间：<code>${escapeHtml(ns)}</code></div>
      </div>
      <div>使用方法：</div>
      <ol style="margin:4px 0 0 18px;padding:0;line-height:1.9">
        <li>将 zip（或解压后的文件夹）放入服务端 <code>world/datapacks/</code>，确保没有其它同命名空间 <code>${escapeHtml(ns)}</code> 的数据包。</li>
        <li>重启服务器或执行 <code>/reload</code>（服务端需安装 BetterDynFirework 插件）。</li>
        <li>进服后执行 <code>/function ${escapeHtml(ns)}:0</code> 开始演出。</li>
        <li>客户端需安装对应 MC 版本的 BetterDynFirework Client 伴侣 Mod；插件配置建议 <code>broadcast.radius: 0.0</code>。</li>
      </ol>
    </div>`;
  $("#modal-export").classList.remove("hidden");
}

// ============================================================================
// Template editor modal
// ============================================================================
function draftTemplateForPreview(d) {
  const usesColors = (d.steps || []).some((s) => s.use_event_colors);
  return {
    id: "custom_preview_draft",
    name: d.name || "预览模板",
    category: "自定义模板",
    icon: d.icon || "✦",
    description: d.description || "",
    kind: "composite",
    builtin: false,
    color: d.color || "#FF6B9D",
    params: usesColors ? [
      { key: "color1", label: "事件主色 1（传递给步骤）", type: "color", default: "#FF3B30", group: "" },
      { key: "color2", label: "事件主色 2（传递给步骤）", type: "color", default: "#FFFFFF", group: "" },
    ] : [],
    steps: (d.steps || []).map((s) => ({
      template: s.template,
      delay: Math.max(0, Number(s.delay) || 0),
      offset: [0, 1, 2].map((i) => Number((s.offset || [])[i]) || 0),
      use_event_colors: !!s.use_event_colors,
      params: clone(s.params || {}),
    })),
  };
}
function hideTplPreview() {
  const box = $("#tpl-preview-box");
  if (box) box.classList.add("hidden");
  const tp = state.tplPreview;
  if (tp) { tp.actions = []; tp.particles = []; tp.error = null; tp.token++; }
  const info = $("#tpl-preview-info"); if (info) info.textContent = "";
  const msg = $("#tpl-preview-msg"); if (msg) { msg.textContent = ""; msg.classList.remove("err"); }
}
function syncTplPreviewBox() {
  const box = $("#tpl-preview-box");
  const modal = $("#modal-template");
  if (!box || !modal) return;
  const show = !!state.tplDraft && !modal.classList.contains("hidden");
  box.classList.toggle("hidden", !show);
  if (!show) {
    const tp = state.tplPreview;
    if (tp) tp.particles = [];
  }
}
function setTplPreviewMsg(text, isErr = false) {
  const msg = $("#tpl-preview-msg");
  if (!msg) return;
  msg.textContent = text || "";
  msg.classList.toggle("err", !!isErr);
}
function resetTplPreviewPlayback() {
  const tp = state.tplPreview;
  if (!tp) return;
  tp.time = 0;
  tp.particles = [];
  tp.lastSpawnT = -1e6;
  tp.lastTs = 0;
  spawnTplPreviewBurstsUntil(0);
}
function spawnTplPreviewBurstsUntil(t) {
  const tp = state.tplPreview;
  if (!tp) return;
  if (tp.lastSpawnT === undefined) tp.lastSpawnT = -1e6;
  for (const a of tp.actions) {
    const at = a.tick / 20;
    if (at > tp.lastSpawnT + 1e-9 && at <= t + 1e-9) spawnBurstPreview(a, tp.particles);
  }
  tp.lastSpawnT = Math.max(tp.lastSpawnT, t);
}
async function refreshTplPreview() {
  const d = state.tplDraft;
  const tp = state.tplPreview;
  if (!tp) return;
  const token = ++tp.token;
  if (!d) return;
  if (!d.steps || !d.steps.length) {
    tp.actions = []; tp.particles = []; tp.error = "请先添加至少一个步骤";
    $("#tpl-preview-info").textContent = "";
    setTplPreviewMsg(tp.error, true);
    return;
  }
  const tpl = draftTemplateForPreview(d);
  const usesColors = tpl.params.length > 0;
  const ev = {
    id: "tplpreview", name: "预览", enabled: true, time: 0, template: tpl.id,
    start: [0, 120, 0], end: [0, 120, 0], flight_mode: "none",
    flight: { ...state.meta.default_flight },
    burst_params: usesColors ? { color1: "#FF3B30", color2: "#FFFFFF" } : {},
    burst_delay: 0,
    random: { ...state.meta.default_random, start_jitter: [0, 0, 0], end_offset: [0, 0, 0], end_region: [0, 0, 0], end_mode: "fixed", unique_endpoint: false },
    sounds: { launch: false, burst: false, radius: 100 },
  };
  const project = { name: "tpl_preview", mc_version: "26.4", namespace: "preview", seed: 1, events: [ev], custom_templates: [tpl] };
  try {
    const data = await apiPost("/api/resolve", { project });
    if (token !== tp.token) return;
    const actions = (data.actions || []).filter((a) => a.type === "burst").sort((a, b) => a.tick - b.tick);
    const maxTick = actions.reduce((m, a) => Math.max(m, a.tick), 0);
    tp.actions = actions;
    tp.error = null;
    tp.duration = Math.max(2.4, maxTick / 20 + 2.8);
    resetTplPreviewPlayback();
    const info = $("#tpl-preview-info");
    if (info) info.textContent = `${actions.length} 个效果点 · 循环 ${tp.duration.toFixed(1)}s`;
    setTplPreviewMsg("实时循环预览（X-Y 侧视，Z 轴偏移不显示在画面中）：与导出使用同一解析器计算步骤延迟/偏移，效果为近似演示。");
  } catch (err) {
    if (token !== tp.token) return;
    tp.actions = []; tp.particles = [];
    tp.error = "预览解析失败: " + (err && err.message ? err.message : String(err));
    const info = $("#tpl-preview-info"); if (info) info.textContent = "";
    setTplPreviewMsg(tp.error, true);
  }
}
const scheduleTplPreviewRefresh = debounce(() => { refreshTplPreview(); }, 160);
function updateTplPreview(ts) {
  const tp = state.tplPreview;
  if (!tp) return;
  if (!tp.lastTs) tp.lastTs = ts;
  const dt = Math.min(0.1, Math.max(0, (ts - tp.lastTs) / 1000));
  tp.lastTs = ts;
  if (tp.error || !tp.actions.length) return;
  const next = tp.time + dt;
  if (next >= tp.duration) {
    tp.time = 0;
    tp.particles = [];
    tp.lastSpawnT = -1e6;
    spawnTplPreviewBurstsUntil(0);
  } else {
    spawnTplPreviewBurstsUntil(next);
    tp.time = next;
  }
}
function tplActionExtent(a) {
  const p = a.params || {}, pv = a.preview || {}, type = pv.type || "";
  if (type === "sphere") return Math.max(8, Math.min(120, Number(p[pv.speed_key || "speed"] || 20) * 0.65));
  if (type === "double_sphere") {
    const s0 = Number(p[(pv.speed_keys && pv.speed_keys[0]) || "inner_speed"] || 40);
    const s1 = Number(p[(pv.speed_keys && pv.speed_keys[1]) || "outer_speed"] || 60);
    return Math.max(8, Math.min(120, Math.max(s0, s1) * 0.65));
  }
  if (type === "clustered" || type === "directional") return Math.max(8, Math.min(120, Number(p.speed || 20) * 0.7));
  if (type === "nebula") return Math.max(8, Math.min(100, Number(p.expansion_speed || 1.5) * 26));
  if (type === "ring") return Number(p[pv.radius_key || "ring_radius"] || 5) + 3;
  if (type === "helix") {
    const ticks = clamp(numOr(p.duration_ticks, 60), 1, 600);
    return Math.max(8, numOr(p.helix_radius, 6) + numOr(p.rise_speed, 1.5) * ticks + 3);
  }
  if (type === "beam") return beamPreviewExtent(p);
  if (type === "spray") return Math.max(8, Math.min(80, Number(p.maxSpeed || 10) * 1.5));
  if (type === "secondary") return Math.max(10, Math.min(100, Number(p.main_speed || 20) * 0.65));
  if (type === "combo") return Math.max(10, Math.min(120, Number(p.clusteredSpeed || 20) * 0.7));
  if (type.startsWith("shape")) return Number(p.size || 8) / 2 + 2;
  return 12;
}
function drawTplPreviewFrame() {
  const c = $("#tpl-preview-canvas");
  const box = $("#tpl-preview-box");
  if (!c || !box || box.classList.contains("hidden")) return;
  const rect = c.getBoundingClientRect();
  const W = Math.floor(rect.width), H = Math.floor(rect.height);
  if (W < 4 || H < 4) return;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
  }
  const ctx = c.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bg = ctx.createRadialGradient(W / 2, H * 0.45, 4, W / 2, H * 0.45, Math.max(W, H) * 0.72);
  bg.addColorStop(0, "#0d1324"); bg.addColorStop(1, "#06080f");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(74, 90, 135, .16)"; ctx.lineWidth = 1;
  const gx = Math.max(26, W / 13), gy = Math.max(24, H / 7);
  for (let x = 0; x < W; x += gx) { ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); ctx.stroke(); }
  for (let y = 0; y < H; y += gy) { ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); ctx.stroke(); }
  const tp = state.tplPreview;
  if (!tp) return;
  if (tp.error) {
    ctx.fillStyle = "#ff9b9b";
    ctx.font = "12px 'Microsoft YaHei UI', sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(tp.error, W / 2, H / 2);
    return;
  }
  if (!tp.actions.length) return;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const add = (x, y) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  for (const a of tp.actions) {
    const pos = a.pos || [0, 0, 0];
    const ext = tplActionExtent(a);
    add(pos[0] - ext, pos[1] - ext);
    add(pos[0] + ext, pos[1] + ext);
  }
  if (!Number.isFinite(minX)) { minX = -10; maxX = 10; minY = -10; maxY = 10; }
  const spanX = Math.max(14, maxX - minX), spanY = Math.max(14, maxY - minY);
  const scale = Math.min((W - 28) / spanX, (H - 24) / spanY);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const toScreen = (x, y) => [W / 2 + (x - cx) * scale, H / 2 - (y - cy) * scale];
  // world origin marker
  const [ox, oy] = toScreen(0, 0);
  ctx.strokeStyle = "rgba(110, 130, 180, .4)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ox - 7, oy); ctx.lineTo(ox + 7, oy); ctx.moveTo(ox, oy - 7); ctx.lineTo(ox, oy + 7); ctx.stroke();
  // particles
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const now = tp.time;
  for (const pt of tp.particles) {
    const age = now - pt.born;
    if (age < 0 || age > pt.life) continue;
    const pos = particlePos(pt, now);
    if (!pos) continue;
    const [sx, sy] = toScreen(pos[0], pos[1]);
    if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
    const frac = age / pt.life;
    const rgb = lerpRgb(pt.c1, pt.c2, frac);
    const alpha = clamp(1 - frac * frac, 0, 1) * 0.92;
    const rad = Math.max(1.25, Math.min(4.2, pt.size * 1.25));
    const css = `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},`;
    ctx.fillStyle = css + (alpha * 0.16).toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 2.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css + (alpha * 0.42).toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css + alpha.toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(sx, sy, rad * 0.85, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // progress bar
  ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(8, H - 8, W - 16, 3);
  ctx.fillStyle = "rgba(255,209,102,.78)";
  ctx.fillRect(8, H - 8, (W - 16) * clamp(tp.time / tp.duration, 0, 1), 3);
}

function openTemplateModal() {
  $("#modal-template").classList.remove("hidden");
  renderTemplateEditorLists();
  if (!state.tplDraft) renderTemplateEditorEmpty();
  else {
    syncTplPreviewBox();
    state.tplPreview.lastTs = 0;
    refreshTplPreview();
  }
}
function closeTemplateModal() {
  $("#modal-template").classList.add("hidden");
  const box = $("#tpl-preview-box");
  if (box) box.classList.add("hidden");
  const tp = state.tplPreview;
  if (tp) { tp.particles = []; tp.token++; }
}
function renderTemplateEditorEmpty() {
  hideTplPreview();
  const strip = $("#tpl-step-strip");
  if (strip) strip.innerHTML = "";
  $("#tpl-editor-form").innerHTML = `<div class="empty">从左侧选择“新建自定义烟花”或复制一个内置模板开始编辑。<br>自定义烟花把多个基础烟花按延迟与相对偏移拼接成一个新的烟花模板。<br><br>内置模板只读；复制为自定义模板后可编辑每个子烟花的全部参数。</div>`;
}
function renderTemplateEditorLists() {
  const customEl = $("#custom-tpl-list");
  if (!state.customTemplates.length) {
    customEl.innerHTML = `<div class="hint" style="padding:4px 2px">还没有自定义模板</div>`;
  } else {
    customEl.innerHTML = state.customTemplates.map((t) => `
      <div class="tpl-list-item ${state.tplEditingId === t.id ? "active" : ""}" data-edit-id="${escapeHtml(t.id)}">
        <span>${escapeHtml(t.icon || "✦")}</span>
        <span class="name">${escapeHtml(t.name)}${isLibraryHiddenId(t.id) ? "（已从模板库移除）" : ""}</span>
        <button class="small danger" data-del-tpl="${escapeHtml(t.id)}" title="删除">✕</button>
      </div>`).join("");
  }
  const builtinEl = $("#builtin-comp-list");
  builtinEl.innerHTML = state.meta.composites.filter((t) => !isTemplateHidden(t)).map((t) => `
    <div class="tpl-list-item" data-copy-id="${escapeHtml(t.id)}" title="内置模板只读，点击复制为自定义模板后修改">
      <span>${escapeHtml(t.icon || "✦")}</span>
      <span class="name">${escapeHtml(t.name)}</span>
      <button class="small" data-copy-tpl="${escapeHtml(t.id)}" title="复制为自定义模板">复制</button>
    </div>`).join("");
}

function startNewDraft(category) {
  const cat = (typeof category === "string" && category) ? category : "自定义模板";
  state.tplDraft = {
    id: "custom_" + Date.now().toString(36),
    name: cat === "名场面花形" ? "我的名场面花形" : "我的组合烟花",
    icon: "✦",
    description: "",
    color: "#FF6B9D",
    category: cat,
    steps: [{
      template: "single_layer", delay: 0, offset: [0, 0, 0], use_event_colors: false,
      params: templateDefaults(state.meta.atomic.find((t) => t.id === "single_layer")),
    }],
  };
  state.tplEditingId = state.tplDraft.id;
  state.tplStepIdx = 0;
  renderTemplateEditorLists();
  renderTemplateEditorForm();
}
function copyBuiltinTemplate(id) {
  const src = state.meta.composites.find((t) => t.id === id) || state.meta.atomic.find((t) => t.id === id);
  if (!src) return;
  const tplMap = templateMap();
  const steps = (src.steps || []).map((st) => {
    const t = tplMap[st.template];
    return {
      template: st.template,
      delay: st.delay || 0,
      offset: [...(st.offset || [0, 0, 0])],
      use_event_colors: !!st.use_event_colors,
      params: { ...(t ? templateDefaults(t) : {}), ...(st.params || {}) },
    };
  });
  const srcCat = effectiveTemplateCategory(src);
  state.tplDraft = {
    id: "custom_" + Date.now().toString(36),
    name: src.name + " 副本",
    icon: src.icon || "✦",
    description: src.description || "",
    color: src.color || "#FF6B9D",
    category: (srcCat && srcCat !== "组合模板") ? srcCat : "自定义模板",
    steps,
  };
  state.tplEditingId = state.tplDraft.id;
  state.tplStepIdx = 0;
  renderTemplateEditorLists();
  renderTemplateEditorForm();
}
function editCustomTemplate(id) {
  const t = state.customTemplates.find((x) => x.id === id);
  if (!t) return;
  state.tplDraft = clone(t);
  const effCat = effectiveTemplateCategory(t);
  state.tplDraft.category = (effCat && effCat !== "组合模板") ? effCat : "自定义模板";
  state.tplEditingId = t.id;
  state.tplStepIdx = 0;
  renderTemplateEditorLists();
  renderTemplateEditorForm();
}

function atomicTemplates() { return state.meta.atomic.filter((t) => !isTemplateHidden(t)); }
function atomicFieldsFor(id) {
  const t = state.meta.atomic.find((x) => x.id === id);
  return t ? t.params : [];
}

function renderTemplateEditorForm() {
  const d = state.tplDraft;
  const wrap = $("#tpl-editor-form");
  if (!d) { renderTemplateEditorEmpty(); return; }
  const atomicOpts = (selected) => {
    let html = "";
    for (const t of state.meta.atomic) {
      if (isTemplateHidden(t) && t.id !== selected) continue;
      html += `<option value="${escapeHtml(t.id)}" ${t.id === selected ? "selected" : ""}>${escapeHtml(t.icon)} ${escapeHtml(t.name)}${isTemplateHidden(t) ? (templateHardHidden(t) ? "（旧版，已从模板库移除）" : "（已从模板库移除）") : ""}</option>`;
    }
    return html;
  };
  if (!(state.tplStepIdx >= 0 && state.tplStepIdx < d.steps.length)) state.tplStepIdx = 0;
  let html = `
    <div class="tpl-meta-row">
      <label>名称 <input type="text" id="draft-name" value="${escapeHtml(d.name)}" style="width:160px"></label>
      <label>图标 <input type="text" id="draft-icon" value="${escapeHtml(d.icon)}" style="width:44px;text-align:center"></label>
      <label>颜色 <input type="color" id="draft-color" value="${normHex(d.color || "#FF6B9D")}"></label>
      <label>分类 <select id="draft-category" title="模板在模板库中显示的分类，可选择内置「名场面花形」或自定义分类">${categoryOptionsHtml(d.category || "自定义模板")}</select></label>
      <label style="flex:1;min-width:180px">描述 <input type="text" id="draft-desc" value="${escapeHtml(d.description || "")}" style="flex:1"></label>
    </div>
    <div class="sec-title" style="border-radius:7px;border:1px solid var(--line-soft);margin-bottom:8px;cursor:default">
      <span>步骤列表（按延迟顺序播放，位置相对事件爆炸点偏移）</span>
      <button id="btn-add-step" class="small">＋ 添加步骤</button>
    </div>`;
  if (!d.steps.length) {
    html += `<div class="empty">还没有步骤，点击“添加步骤”开始拼接烟花效果。</div>`;
  }
  d.steps.forEach((st, si) => {
    const fields = atomicFieldsFor(st.template);
    const values = { ...templateDefaults(state.meta.atomic.find((t) => t.id === st.template)), ...(st.params || {}) };
    const paramAttrs = (key) => `data-step-index="${si}" data-param-key="${key}"`;
    html += `
      <div class="step-card${si === state.tplStepIdx ? " active-step" : ""}" data-step-card="${si}">
        <div class="step-head" title="点击选中此步骤">
          <span class="step-no">步骤 ${si + 1}</span>
          <button class="small" data-step-move="-1" data-step-index="${si}" title="上移">↑</button>
          <button class="small" data-step-move="1" data-step-index="${si}" title="下移">↓</button>
          <button class="small" data-step-dup="${si}" title="复制此步骤">⧉</button>
          <button class="small danger" data-step-del="${si}" title="删除步骤">✕</button>
        </div>
        <div class="step-body">
          <div class="row">
            <label class="fld-label">基础模板</label>
            <select data-step-template="${si}">${atomicOpts(st.template)}</select>
          </div>
          <div class="row">
            <label class="fld-label">延迟</label>
            <input type="number" step="0.05" min="0" data-step-index="${si}" data-step-field="delay" value="${st.delay ?? 0}"><span class="unit">秒</span>
          </div>
          <div class="row">
            <label class="fld-label">相对爆炸点偏移</label>
            <div class="vec-row">
              <input type="number" step="0.5" data-step-index="${si}" data-step-field="offset.0" value="${st.offset?.[0] ?? 0}" title="X">
              <input type="number" step="0.5" data-step-index="${si}" data-step-field="offset.1" value="${st.offset?.[1] ?? 0}" title="Y（高度）">
              <input type="number" step="0.5" data-step-index="${si}" data-step-field="offset.2" value="${st.offset?.[2] ?? 0}" title="Z">
            </div>
          </div>
          <div class="row checkbox-row">
            <input type="checkbox" data-step-index="${si}" data-step-field="use_event_colors" ${st.use_event_colors ? "checked" : ""}>
            <label>使用事件颜色（用事件的 color1/color2 覆盖此步骤的对应颜色）</label>
          </div>
          <div class="step-params"><div class="sub-label">步骤完整参数 · ${escapeHtml(state.meta.atomic.find((t) => t.id === st.template)?.name || st.template)}</div>
            <div class="form-grid">${renderFieldRows(fields, values, "", { groupHeaders: true, stepAttrs: paramAttrs })}</div>
          </div>
        </div>
      </div>`;
  });
  html += `
    <div class="insp-actions" style="margin-top:10px">
      <button id="btn-save-template" class="primary">保存模板</button>
      <button id="btn-cancel-template">取消</button>
      ${d.id && state.customTemplates.some((t) => t.id === d.id) ? `<button id="btn-delete-template" class="danger">删除此模板</button>` : ""}
    </div>
    <div class="hint" style="margin-top:6px">保存后会出现在左侧模板库的「自定义模板」分类中，可直接添加到时间轴。模板同时保存在服务器 data/templates.json 与项目文件内。</div>`;
  wrap.innerHTML = html;
  renderTplStepStrip();
  syncTplPreviewBox();
  scheduleTplPreviewRefresh();
}
function renderTplStepStrip() {
  const strip = $("#tpl-step-strip");
  if (!strip) return;
  const d = state.tplDraft;
  if (!d || !d.steps || !d.steps.length) { strip.innerHTML = `<span class="hint">添加步骤后可在这里定位各子烟花</span>`; return; }
  const tmap = templateMap();
  strip.innerHTML = d.steps.map((st, i) => {
    const t = tmap[st.template] || {};
    return `<span class="tpl-step-chip${i === state.tplStepIdx ? " active" : ""}" data-scroll-step="${i}" title="点击定位到步骤 ${i + 1}">${i + 1}. ${escapeHtml(t.icon || "")} ${escapeHtml(t.name || st.template)} · ${fmtNum(st.delay || 0)}s</span>`;
  }).join("");
}
function focusTemplateStep(si, scroll = true) {
  const d = state.tplDraft;
  if (!d || !d.steps || si < 0 || si >= d.steps.length) return;
  state.tplStepIdx = si;
  for (const card of $$("#tpl-editor-form .step-card")) {
    card.classList.toggle("active-step", Number(card.dataset.stepCard) === si);
  }
  for (const chip of $$("#tpl-step-strip .tpl-step-chip")) {
    chip.classList.toggle("active", Number(chip.dataset.scrollStep) === si);
  }
  if (scroll) {
    const card = $(`#tpl-editor-form .step-card[data-step-card="${si}"]`);
    if (card && card.scrollIntoView) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function handleTemplateModalInput(e) {
  const d = state.tplDraft;
  if (!d) return;
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  if (el.dataset.stepIndex !== undefined && el.dataset.paramKey !== undefined) {
    const si = Number(el.dataset.stepIndex);
    const key = el.dataset.paramKey;
    const st = d.steps[si];
    if (!st) return;
    const kind = el.dataset.kind || (el.type === "checkbox" ? "bool" : el.type === "number" ? "number" : "text");
    if (kind === "bool") st.params[key] = !!el.checked;
    else if (kind === "number" || kind === "int") {
      const n = Number(el.value);
      if (!isFinite(n) || el.value === "") return;
      st.params[key] = kind === "int" ? Math.round(n) : n;
    } else if (kind === "color" || kind === "hex") {
      if (kind === "hex" && !HEX_RE.test(el.value.trim())) return;
      const val = normHex(el.value, st.params[key] || "#FFFFFF");
      st.params[key] = val;
      const row = el.closest(".row");
      if (row) {
        const cInp = row.querySelector('input[type="color"]');
        const hInp = row.querySelector("input.hex");
        if (cInp && kind === "hex") cInp.value = val;
        if (hInp && kind === "color") hInp.value = val;
      }
    } else st.params[key] = el.value;
    scheduleTplPreviewRefresh();
    return;
  }
  if (el.dataset.stepIndex !== undefined && el.dataset.stepField) {
    const si = Number(el.dataset.stepIndex);
    const st = d.steps[si];
    if (!st) return;
    const f = el.dataset.stepField;
    if (f === "use_event_colors") { st.use_event_colors = !!el.checked; scheduleTplPreviewRefresh(); return; }
    if (f.startsWith("offset.")) {
      const idx = Number(f.split(".")[1]);
      const n = Number(el.value);
      if (!isFinite(n)) return;
      st.offset = st.offset || [0, 0, 0];
      st.offset[idx] = n;
      scheduleTplPreviewRefresh();
      return;
    }
    if (f === "delay") {
      const n = Number(el.value);
      if (!isFinite(n)) return;
      st.delay = Math.max(0, n);
      scheduleTplPreviewRefresh();
      return;
    }
  }
}
function handleTemplateModalChange(e) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  const d = state.tplDraft;
  if (!d) return;
  if (el.id === "draft-name") { d.name = el.value; return; }
  if (el.id === "draft-icon") { d.icon = el.value; return; }
  if (el.id === "draft-color") { d.color = normHex(el.value); return; }
  if (el.id === "draft-desc") { d.description = el.value; return; }
  if (el.id === "draft-category") { d.category = el.value || "自定义模板"; return; }
  if (el.dataset.stepTemplate !== undefined) {
    const si = Number(el.dataset.stepTemplate);
    const st = d.steps[si];
    if (!st) return;
    st.template = el.value;
    st.params = templateDefaults(state.meta.atomic.find((t) => t.id === el.value));
    renderTemplateEditorForm();
    return;
  }
  if (el.dataset.stepIndex !== undefined) handleTemplateModalInput(e);
}
async function handleTemplateModalClick(e) {
  const el = e.target instanceof HTMLElement ? e.target.closest("button, .tpl-list-item, .tpl-step-chip, .step-head") : null;
  if (!el) return;
  if (el.dataset.close) return;
  if (el.id === "btn-tpl-preview-replay") { state.tplPreview.lastTs = 0; resetTplPreviewPlayback(); return; }
  if (el.dataset.scrollStep !== undefined) { focusTemplateStep(Number(el.dataset.scrollStep), true); return; }
  if (!el.closest("button") && el.closest(".step-head")) {
    const card = el.closest(".step-card");
    if (card) focusTemplateStep(Number(card.dataset.stepCard), false);
    return;
  }
  if (el.id === "btn-new-template") { startNewDraft(); return; }
  if (el.dataset.copyTpl || el.dataset.copyId) { copyBuiltinTemplate(el.dataset.copyTpl || el.dataset.copyId); return; }
  if (el.dataset.delTpl) {
    e.stopPropagation();
    await removeCustomTemplate(el.dataset.delTpl);
    return;
  }
  if (el.dataset.editId && !el.closest("button")) { editCustomTemplate(el.dataset.editId); return; }
  if (el.id === "btn-add-step") {
    const d = state.tplDraft;
    if (!d) return;
    const last = d.steps[d.steps.length - 1];
    d.steps.push({
      template: "expanding", delay: last ? Number(last.delay || 0) + 0.3 : 0, offset: [0, 0, 0], use_event_colors: false,
      params: templateDefaults(state.meta.atomic.find((t) => t.id === "expanding")),
    });
    state.tplStepIdx = d.steps.length - 1;
    renderTemplateEditorForm();
    return;
  }
  if (el.dataset.stepDel !== undefined) {
    const si = Number(el.dataset.stepDel);
    state.tplDraft.steps.splice(si, 1);
    if (state.tplStepIdx >= state.tplDraft.steps.length) state.tplStepIdx = Math.max(0, state.tplDraft.steps.length - 1);
    renderTemplateEditorForm();
    return;
  }
  if (el.dataset.stepDup !== undefined) {
    const si = Number(el.dataset.stepDup);
    const src = state.tplDraft.steps[si];
    if (!src) return;
    const cp = clone(src);
    cp.delay = Number(cp.delay || 0) + 0.15;
    state.tplDraft.steps.splice(si + 1, 0, cp);
    state.tplStepIdx = si + 1;
    renderTemplateEditorForm();
    return;
  }
  if (el.dataset.stepMove !== undefined) {
    const si = Number(el.dataset.stepIndex);
    const dir = Number(el.dataset.stepMove);
    const ni = si + dir;
    const steps = state.tplDraft.steps;
    if (ni < 0 || ni >= steps.length) return;
    [steps[si], steps[ni]] = [steps[ni], steps[si]];
    renderTemplateEditorForm();
    return;
  }
  if (el.id === "btn-cancel-template") {
    state.tplDraft = null; state.tplEditingId = null;
    renderTemplateEditorLists(); renderTemplateEditorEmpty();
    return;
  }
  if (el.id === "btn-delete-template") {
    await removeCustomTemplate(state.tplDraft.id);
    return;
  }
  if (el.id === "btn-save-template") {
    const d = state.tplDraft;
    if (!d) return;
    d.name = ($("#draft-name")?.value || d.name || "自定义烟花").trim() || "自定义烟花";
    d.icon = ($("#draft-icon")?.value || d.icon || "✦").trim() || "✦";
    d.color = normHex($("#draft-color")?.value || d.color || "#FF6B9D");
    d.description = $("#draft-desc")?.value || "";
    d.category = ($("#draft-category")?.value || d.category || "自定义模板").trim() || "自定义模板";
    if (!d.steps.length) { toast("至少需要一个步骤", "error"); return; }
    try {
      const res = await apiPost("/api/templates", { action: "save", template: d });
      const saved = res.template;
      state.customTemplates = res.templates || [];
      state.tplDraft = clone(saved);
      state.tplDraft.category = saved.category || d.category || "自定义模板";
      state.tplEditingId = saved.id;
      if (!(state.tplStepIdx >= 0 && state.tplStepIdx < state.tplDraft.steps.length)) state.tplStepIdx = 0;
      // 模板自身已保存分类，清除旧的分类覆盖；保存后同时恢复模板库可见
      const nextLib = normalizeLibrary(state.library);
      let libChanged = false;
      if (nextLib.template_categories[saved.id]) { delete nextLib.template_categories[saved.id]; libChanged = true; }
      if (nextLib.hidden.includes(saved.id)) { nextLib.hidden = nextLib.hidden.filter((id) => id !== saved.id); libChanged = true; }
      if (libChanged) {
        try { await persistLibrary(nextLib); } catch (err) { toast("模板已保存，但分类设置同步失败: " + err.message, "error", 4200); }
      }
      renderTemplateEditorLists();
      renderTemplateEditorForm();
      renderTemplateLibrary();
      // refresh inspector template dropdown if selected event uses this template
      const ev = selectedEvent();
      if (ev && ev.template === saved.id) renderInspector();
      state.dirtyCustom = true;
      touchRev();
      scheduleResolve();
      persistLocalNow();
      toast("模板已保存: " + saved.name, "success");
    } catch (err) { toast("保存失败: " + err.message, "error", 4500); }
    return;
  }
}

// ============================================================================
// Init
// ============================================================================
async function removeCustomTemplate(id) {
  if (!id) return;
  const usedBy = state.project.events.filter((e) => e.template === id);
  const msg = usedBy.length
    ? `有 ${usedBy.length} 个事件正在使用该模板，删除后这些事件将重置为「单层球形烟花」。仍然删除？`
    : "删除自定义模板？";
  if (!(await askConfirm(msg, { title: "删除自定义模板", okText: "删除", danger: true }))) return;
  try {
    const res = await apiPost("/api/templates", { action: "delete", id });
    state.customTemplates = res.templates || [];
    if (res.library) setLocalLibrary(res.library);
    if (usedBy.length) {
      const defTpl = state.meta.atomic.find((t) => t.id === "single_layer");
      const defs = templateDefaults(defTpl);
      for (const e of usedBy) { e.template = "single_layer"; e.burst_params = { ...defs }; }
      renderInspector();
    }
    if (state.tplEditingId === id) {
      state.tplDraft = null; state.tplEditingId = null;
      renderTemplateEditorEmpty();
    }
    if (!$("#modal-template").classList.contains("hidden")) renderTemplateEditorLists();
    renderTemplateLibrary();
    state.dirtyCustom = true;
    touchRev();
    scheduleResolve();
    persistLocalNow();
    toast("模板已删除");
  } catch (err) { toast("删除失败: " + err.message, "error"); }
}
function initAllAfterProjectChange() {
  state.lastMoveUndo = null;
  normalizeProjectPads(state.project);
  if (state.selectedId && !state.project.events.some((e) => e.id === state.selectedId)) state.selectedId = null;
  state.selectedEventIds = new Set(state.selectedId ? [state.selectedId] : []);
  state.selectionKind = state.selectedId ? "event" : (state.activePadId ? "pad" : "none");
  state.editScope = "self";
  state.undoStack = [];
  state.redoStack = [];
  state.undoKey = "";
  updateUndoButtons();
  syncTopFields();
  renderPadList();
  renderPadManageList();
  renderTemplateLibrary();
  renderInspector();
  renderTimeline();
  state.resolveError = null;
  scheduleResolve();
  persistLocal();
}

async function init() {
  if (PANEL) {
    document.body.dataset.panel = PANEL;
    document.title = "BetterDynFirework Studio — " + PANEL_WINDOW_NAMES[PANEL];
  }
  try {
    const meta = await apiGet("/api/meta");
    if (!meta.ok) throw new Error(meta.error || "meta failed");
    state.meta = meta;
    delete state.meta.ok;
    state.customTemplates = meta.custom || [];
    state.library = normalizeLibrary(meta.library);
    if (!meta.library) {
      try {
        const libRes = await apiGet("/api/library");
        if (libRes && libRes.ok) state.library = normalizeLibrary(libRes);
      } catch (e) { /* ignore */ }
    }
  } catch (err) {
    document.body.innerHTML = `<div style="padding:40px;color:#ff9b9b">无法连接 BetterDynFirework Studio 后端服务: ${escapeHtml(err.message)}</div>`;
    return;
  }
  // restore localStorage or use demo
  let restored = false;
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.project && Array.isArray(saved.project.events)) {
        state.project = saved.project;
        state.project.defaults = state.project.defaults || { start: [0, 64, 0], end: [0, 110, 0] };
        state.project.custom_templates = state.project.custom_templates || [];
        // server templates win by id, then saved library, then project-embedded custom templates
        state.customTemplates = mergeCustomTemplatesPreferFirst(
          state.customTemplates,
          saved.customTemplates,
          state.project.custom_templates
        );
        state.syncRev = Number(saved.rev) || 0;
        state.baseRev = state.syncRev;
        restored = true;
      }
    }
  } catch (e) { /* ignore corrupt local storage */ }
  if (!restored) {
    // 首次打开默认是空白项目：时间轴里不放任何示例事件（示例仍可通过顶栏「示例」手动载入）
    state.project = {
      ...clone(state.meta.default_project),
      defaults: { start: [0, 64, 0], end: [0, 110, 0] },
      events: [],
      custom_templates: [],
      launch_points: [],
    };
  }
  if (!state.project.defaults) state.project.defaults = { start: [0, 64, 0], end: [0, 110, 0] };
  // 模板库 hidden 中且服务端已不存在、项目未引用的自定义模板视为已删除（防止旧 localStorage 把已删模板复活）
  if (state.library && state.library.hidden.length) {
    const serverCustomIds = new Set((state.meta.custom || []).map((t) => t.id));
    const projCustomIds = new Set(((state.project.custom_templates || [])).map((t) => t.id));
    const tomb = new Set(state.library.hidden);
    state.customTemplates = state.customTemplates.filter((t) => !(tomb.has(t.id) && !serverCustomIds.has(t.id) && !projCustomIds.has(t.id)));
  }
  normalizeProjectPads(state.project);
  state.selectedId = (state.project.events[0] && state.project.events[0].id) || null;
  state.selectedEventIds = new Set(state.selectedId ? [state.selectedId] : []);
  state.activePadId = state.activePadId && padById(state.activePadId) ? state.activePadId : (state.project.launch_points[0]?.id || null);
  state.selectionKind = state.selectedId ? "event" : (state.activePadId ? "pad" : "none");
  state.currentTime = 0;
  if (PANEL === "inspector") {
    const emptyEl = $("#inspector-empty");
    if (emptyEl) emptyEl.innerHTML = `<div class="empty-icon">☰</div><div>请在「时间轴」窗口中点击一个烟花事件，<br>或在主窗口 / 模板库添加事件后进行编辑。</div>`;
  }
  // restore UI preferences (offset auto-sync + timeline height)
  try {
    const rawBatch = localStorage.getItem(LS_BATCH_PREFS);
    if (rawBatch) {
      const bp = JSON.parse(rawBatch);
      if (bp && typeof bp === "object") {
        state.syncSameTemplate = !!bp.sync;
        if (bp.cats && typeof bp.cats === "object") {
          state.batchCats = { ...DEFAULT_BATCH_CATS };
          for (const c of BATCH_CATEGORIES) if (typeof bp.cats[c.key] === "boolean") state.batchCats[c.key] = bp.cats[c.key];
        }
      }
    } else if (localStorage.getItem(LS_SYNC_OFFSETS) === "1") {
      // migrate old offset-only auto-sync preference
      state.syncSameTemplate = true;
      state.batchCats = { ...DEFAULT_BATCH_CATS, burst: false, offsets: true };
    }
    const savedH = Number(localStorage.getItem(LS_TIMELINE_HEIGHT));
    if (Number.isFinite(savedH) && savedH >= 120) state.timelineHeight = savedH;
    const savedAppend = localStorage.getItem(LS_MARQUEE_APPEND);
    if (savedAppend !== null) state.appendMarquee = savedAppend !== "0";
    const savedCollapsed = localStorage.getItem(LS_TPL_COLLAPSED);
    if (savedCollapsed) {
      const tc = JSON.parse(savedCollapsed);
      if (tc && typeof tc === "object") state.tplCollapsed = tc;
    }
  } catch (e) { /* ignore */ }
  state.exportPrefs = loadExportPrefs();
  syncExportPrefsDom();
  applyTimelineHeight();
  window.addEventListener("resize", () => {
    if (PANEL) return;
    const before = state.timelineHeight;
    if (state.dockReady) applyDockLayout({ skipSave: true });
    else applyTimelineHeight();
    if (state.timelineHeight !== before) persistPrefs();
  });
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof HTMLElement)) return;
    const dbtn = e.target.closest("[data-desktop-action]");
    if (!dbtn) return;
    const dApi = desktopApi();
    if (!dApi) return;
    if (dbtn.dataset.desktopAction === "open-output-dir" && dApi.open_output_dir) dApi.open_output_dir();
  });
  // clickable checkbox labels (input + sibling label pattern; labels have no for=)
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof HTMLElement)) return;
    const lbl = e.target.closest(".row.checkbox-row > label");
    if (!lbl) return;
    const row = lbl.closest(".row.checkbox-row");
    const cb = row ? row.querySelector('input[type="checkbox"]') : null;
    if (cb && !cb.disabled) { e.preventDefault(); cb.click(); }
  });

  bindTopBar();
  initTimelineEvents();
  initPreviewEvents();
  initDockPanels();

  // sidebar events
  $("#tpl-search").addEventListener("input", (e) => { state.tplSearch = e.target.value; renderTemplateLibrary(); });
  $("#tpl-cat-bar").addEventListener("click", (e) => {
    const chip = e.target.closest(".cat-chip");
    if (!chip) return;
    state.tplCategory = chip.dataset.cat;
    renderTemplateLibrary();
  });
  $("#tpl-list").addEventListener("click", (e) => {
    const head = e.target.closest(".tpl-group-head");
    if (head) { toggleTemplateGroup(head.dataset.groupCat); return; }
    const card = e.target.closest(".tpl-card");
    if (!card) return;
    onAddTemplateClick(card.dataset.tplId);
  });
  $("#btn-library-manage").addEventListener("click", openLibraryManager);
  const libModal = $("#modal-library");
  if (libModal) {
    libModal.addEventListener("click", async (e) => {
      if (e.target === libModal || (e.target instanceof HTMLElement && e.target.closest("[data-close]"))) {
        libModal.classList.add("hidden");
        return;
      }
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (!t) return;
      if (t.closest("#btn-lib-add-category")) {
        const inp = $("#lib-new-category");
        if (inp && await addLibraryCategory(inp.value)) inp.value = "";
        return;
      }
      if (t.closest("#btn-lib-expand-all")) { setAllTemplateGroupsCollapsed(false); toast("已展开全部分类"); return; }
      if (t.closest("#btn-lib-collapse-all")) { setAllTemplateGroupsCollapsed(true); toast("已收起全部分类"); return; }
      if (t.closest("#btn-lib-new-show-template")) {
        libModal.classList.add("hidden");
        openTemplateModal();
        startNewDraft("名场面花形");
        return;
      }
      const delCat = t.closest("[data-lib-del-cat]");
      if (delCat) { await deleteLibraryCategory(delCat.dataset.libDelCat); return; }
      const hideBtn = t.closest("[data-lib-hide]");
      if (hideBtn) { await hideLibraryTemplate(hideBtn.dataset.libHide); return; }
      const restoreBtn = t.closest("[data-lib-restore]");
      if (restoreBtn) { await restoreLibraryTemplate(restoreBtn.dataset.libRestore); return; }
    });
    libModal.addEventListener("change", (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement)) return;
      if (el.classList.contains("lib-cat-select")) {
        assignTemplateCategory(el.dataset.tplId, el.value);
      }
    });
    const libNewInput = $("#lib-new-category");
    if (libNewInput) {
      libNewInput.addEventListener("keydown", async (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        if (await addLibraryCategory(libNewInput.value)) libNewInput.value = "";
      });
    }
  }
  // launch point sidebar + management modal
  $("#pad-list").addEventListener("click", (e) => {
    const chip = e.target.closest(".pad-chip");
    if (!chip) return;
    selectPad(chip.dataset.padId);
  });
  $("#btn-pad-add").addEventListener("click", () => {
    pushUndo("新增发射点", null);
    const active = padById(state.activePadId);
    const pos = active ? [...active.pos] : coordVec3(state.project.defaults?.start, [0, 64, 0]);
    const pad = addPad(pos, nextPadName());
    state.activePadId = pad.id;
    state.selectionKind = "pad";
    state.selectedId = null;
    state.selectedEventIds = new Set();
    touchRev();
    selectPad(pad.id);
    if (!state.drag) renderTimeline();
    drawPreviewFrame();
    scheduleResolve(); persistLocal();
    toast(`已新增发射点「${pad.name}」，点击左侧模板即可在此点创建烟花`, "success", 2400);
  });
  $("#btn-pad-manage").addEventListener("click", openPadModal);
  const padModal = $("#modal-pads");
  if (padModal) {
    padModal.addEventListener("click", (e) => {
      if (e.target === padModal || (e.target instanceof HTMLElement && e.target.closest("[data-close]"))) {
        padModal.classList.add("hidden");
        return;
      }
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (!t) return;
      if (t.closest("#btn-pad-batch-generate")) { generatePadsBatch(); return; }
      if (t.closest("#btn-pad-add-single")) {
        pushUndo("新增发射点", null);
        const active = padById(state.activePadId);
        const pad = addPad(active ? active.pos : state.project.defaults?.start, nextPadName());
        state.activePadId = pad.id;
        touchRev();
        renderPadList(); renderPadManageList(); renderInspector(); if (!state.drag) renderTimeline(); drawPreviewFrame();
        scheduleResolve(); persistLocal(); broadcastSelect();
        return;
      }
      const useBtn = t.closest("[data-pad-use]");
      if (useBtn) { selectPad(useBtn.dataset.padUse); return; }
      const delBtn = t.closest("[data-pad-del]");
      if (delBtn) { deletePadById(delBtn.dataset.padDel); if (!state.drag) renderTimeline(); drawPreviewFrame(); return; }
    });
    const onPadField = (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || !el.dataset.padField) return;
      const row = el.closest("[data-pad-id]");
      if (!row) return;
      const pad = padById(row.dataset.padId);
      if (!pad) return;
      const field = el.dataset.padField;
      pushUndo("编辑发射点", `padmodal:${pad.id}:${field}`);
      if (field.startsWith("pos.")) {
        const idx = Number(field.split(".")[1]);
        const n = Number(el.value);
        if (!isFinite(n) || el.value === "") return;
        const np = coordVec3(pad.pos, [0, 64, 0]);
        np[idx] = n;
        movePad(pad.id, np, { fromModal: true, live: true });
        scheduleResolve(); persistLocal(); drawPreviewFrame();
      } else if (field === "name") {
        pad.name = String(el.value || "").slice(0, 32) || pad.name;
        state.dirtyPads = true; touchRev();
        renderPadList();
        if (state.selectionKind === "pad" && state.activePadId === pad.id) renderInspector();
        persistLocal(); drawPreviewFrame();
      } else if (field === "color") {
        pad.color = normHex(el.value || "#FFD166");
        state.dirtyPads = true; touchRev();
        renderPadList();
        if (state.selectionKind === "pad" && state.activePadId === pad.id) renderInspector();
        persistLocal(); drawPreviewFrame();
      }
    };
    padModal.addEventListener("input", onPadField);
    padModal.addEventListener("change", onPadField);
  }

  // inspector events
  const insp = $("#inspector-body");
  insp.addEventListener("input", handleInspectorInput);
  insp.addEventListener("change", handleInspectorChange);
  insp.addEventListener("click", handleInspectorClick);
  insp.addEventListener("focusout", () => {
    setTimeout(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && insp.contains(active)) return;
      const ev = selectedEvent();
      if (!ev) return;
      if (state.inspectedTemplateId !== ev.template) renderInspector();
      else syncInspectorDomFromState();
    }, 0);
  });

  // template modal events
  const modal = $("#modal-template");
  modal.addEventListener("click", (e) => {
    if (e.target === modal) { closeTemplateModal(); return; }
    if (e.target.closest("[data-close]")) { closeTemplateModal(); return; }
    handleTemplateModalClick(e);
  });
  modal.addEventListener("input", handleTemplateModalInput);
  modal.addEventListener("change", handleTemplateModalChange);
  $("#modal-export").addEventListener("click", (e) => {
    const m = $("#modal-export");
    if (e.target === m || e.target.closest("[data-close]")) m.classList.add("hidden");
  });
  // panel manager modal (docking / floating panels)
  const winModal = $("#modal-windows");
  winModal.addEventListener("click", (e) => {
    if (e.target === winModal || (e.target instanceof HTMLElement && e.target.closest("[data-close]"))) {
      winModal.classList.add("hidden");
      return;
    }
    if (!(e.target instanceof HTMLElement)) return;
    if (e.target.closest("#btn-dock-reset")) { resetDockLayout(); return; }
    const mbtn = e.target.closest("[data-dock-mgr-action]");
    if (mbtn) { handleDockManagerAction(mbtn.dataset.dockMgrAction, mbtn.dataset.panel); return; }
  });
  // global move modal
  const moveModal = $("#modal-move");
  moveModal.addEventListener("click", (e) => {
    if (e.target === moveModal || e.target.closest("[data-close]")) moveModal.classList.add("hidden");
  });
  const moveInputIds = ["move-tx", "move-ty", "move-tz", "move-dx", "move-dy", "move-dz"];
  const onMoveModalInput = (e) => {
    if (!(e.target instanceof HTMLElement)) return;
    if (e.target.id === "move-anchor-pad") {
      state.moveAnchorPadId = e.target.value;
      syncMoveAnchorFields(true);
      updateMovePreview();
    } else if (e.target.id === "move-mode") updateMoveFields();
    else if (moveInputIds.includes(e.target.id)) updateMovePreview();
  };
  moveModal.addEventListener("input", onMoveModalInput);
  moveModal.addEventListener("change", onMoveModalInput);
  $("#btn-move-apply").addEventListener("click", applyMove);
  $("#btn-move-undo").addEventListener("click", undoMove);

  // preview controls
  $("#btn-play").addEventListener("click", () => {
    if (!state.playing) {
      if (state.currentTime >= playEndTime() - 0.05) { seekTo(0); }
      state.lastPauseTs = 0;
      state.lastDriverMsgTs = 0;
      state.playing = true;
      state.playbackRole = "driver";
      broadcastPlayback(true, true);
    } else {
      state.lastPauseTs = Date.now();
      state.lastDriverMsgTs = 0;
      state.playing = false;
      state.playbackRole = "idle";
      broadcastPlayback(true, false);
    }
    syncPlayButton();
  });
  $("#btn-restart").addEventListener("click", () => {
    seekTo(0);
    state.lastPauseTs = 0;
    state.playing = true;
    state.playbackRole = "driver";
    broadcastPlayback(true, true);
    syncPlayButton();
  });
  $("#view-mode").addEventListener("change", (e) => {
    state.viewMode = e.target.value;
    resetView();
    drawPreviewFrame();
  });
  $("#btn-fit").addEventListener("click", resetView);

  // timeline auto lanes / resizer
  $("#tl-auto-lanes").addEventListener("click", () => {
    let n = 0;
    for (const ev of state.project.events) {
      if (ev.lane !== undefined) { delete ev.lane; markEventDirty(ev.id, "lane"); n++; }
    }
    if (!n) { toast("当前已是自动排列轨道"); return; }
    renderTimeline();
    persistLocal();
    toast(`已清除 ${n} 个手动分轨，恢复自动排列`);
  });
  const clearTlBtn = $("#tl-clear");
  if (clearTlBtn) clearTlBtn.addEventListener("click", () => {
    if (!state.project.events.length) { toast("时间轴已经是空的"); return; }
    const n = state.project.events.length;
    pushUndo("清空时间轴", null);
    state.project.events = [];
    state.selectedId = null;
    state.selectedEventIds = new Set();
    state.selectionKind = state.activePadId ? "pad" : "none";
    state.editScope = "self";
    state.lastMoveUndo = null;
    state.particles = [];
    broadcastSelect();
    renderPadList();
    renderInspector();
    renderTimeline();
    scheduleResolve();
    persistLocal();
    drawPreviewFrame();
    toast(`已清空时间轴（${n} 个烟花事件，Ctrl+Z 可撤销）`, "success", 2600);
  });
  const resizer = $("#timeline-resizer");
  let resizeDrag = null;
  resizer.addEventListener("pointerdown", (e) => {
    resizeDrag = { y: e.clientY, h: $("#timeline-wrap").getBoundingClientRect().height };
    resizer.classList.add("active");
    try { resizer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  resizer.addEventListener("pointermove", (e) => {
    if (!resizeDrag) return;
    const maxH = maxTimelineHeight();
    state.timelineHeight = clamp(Math.round(resizeDrag.h - (e.clientY - resizeDrag.y)), 120, Math.max(120, maxH));
    applyTimelineHeight();
  });
  const endResize = () => {
    if (!resizeDrag) return;
    resizeDrag = null;
    resizer.classList.remove("active");
    if (PANEL === "") persistPrefs();
  };
  resizer.addEventListener("pointerup", endResize);
  resizer.addEventListener("pointercancel", endResize);
  resizer.addEventListener("dblclick", () => {
    state.timelineHeight = 208;
    applyTimelineHeight();
    persistPrefs();
  });

  // add-to-selection marquee preference
  const appendChk = $("#tl-append-select");
  if (appendChk) {
    appendChk.checked = state.appendMarquee;
    appendChk.addEventListener("change", () => {
      state.appendMarquee = !!appendChk.checked;
      try { localStorage.setItem(LS_MARQUEE_APPEND, state.appendMarquee ? "1" : "0"); } catch (e) { /* ignore */ }
      toast(state.appendMarquee ? "框选模式：追加选中（Shift/Ctrl 加选 · Alt 替换）" : "框选模式：替换选择（Shift/Ctrl 追加）", "", 2200);
    });
  }
  // timeline zoom
  $("#tl-zoom-out").addEventListener("click", () => {
    state.pxPerSec = clamp(Math.round(state.pxPerSec / 1.25), 12, 240);
    renderTimeline();
  });
  $("#tl-zoom-in").addEventListener("click", () => {
    state.pxPerSec = clamp(Math.round(state.pxPerSec * 1.25), 12, 240);
    renderTimeline();
  });

  // keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (isConfirmModalOpen()) return;
    if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (isShowActive()) {
      if (e.key === "Escape") {
        if (PANEL !== "show") { e.preventDefault(); closeShowPreview(); }
        return;
      }
      if (e.code === "Space") { e.preventDefault(); toggleShowPlay(); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); seekShow(state.currentTime + (e.shiftKey ? 5 : 1)); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); seekShow(state.currentTime - (e.shiftKey ? 5 : 1)); return; }
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const key = (e.key || "").toLowerCase();
    const modalBlocking = ["modal-template", "modal-pads", "modal-move"].some((id) => { const m = $("#" + id); return m && !m.classList.contains("hidden"); });
    if (ctrl && key === "z") { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (ctrl && key === "y") { e.preventDefault(); doRedo(); return; }
    if (ctrl && key === "c" && !modalBlocking) { e.preventDefault(); copySelection(); return; }
    if (ctrl && key === "v" && !modalBlocking) { e.preventDefault(); pasteClipboard(); return; }
    if (e.code === "Space") { e.preventDefault(); $("#btn-play").click(); return; }
    if (e.key === "Escape" && state.selectionKind === "multi") { clearSelection(); return; }
    if (e.key === "Delete") {
      const ids = state.selectedEventIds.size ? [...state.selectedEventIds] : (state.selectedId ? [state.selectedId] : []);
      if (!ids.length) return;
      if (ids.length === 1) {
        const ev = selectedEvent() || state.project.events.find((x) => x.id === ids[0]);
        if (!ev) return;
      }
      pushUndo("删除烟花", null);
      const set = new Set(ids);
      state.project.events = state.project.events.filter((x) => !set.has(x.id));
      state.selectedId = null;
      state.selectedEventIds = new Set();
      state.selectionKind = state.activePadId ? "pad" : "none";
      state.editScope = "self";
      broadcastSelect();
      renderPadList();
      renderInspector();
      renderTimeline();
      scheduleResolve(); persistLocal(); drawPreviewFrame();
    }
  });

  syncTopFields();
  renderPadList();
  renderTemplateLibrary();
  renderInspector();
  renderTimeline();
  updateUndoButtons();
  initShowPlayer();
  initDetachedPanelChrome();
  scheduleResolve();
  requestAnimationFrame(frameLoop);
  initSyncBridge();
  if (restored && !PANEL) toast("已恢复上次编辑的项目「" + (state.project.name || "") + "」");
}


// ============================================================================
// Launch points, selection, undo/redo, clipboard helpers
// ============================================================================
const PAD_COLORS = ["#FFD166", "#4DABF7", "#FF6B9D", "#51CF66", "#FF9F43", "#B197FC", "#22D3EE", "#F472B6", "#A3E635"];

function padById(id) {
  if (!id || !state.project) return null;
  return (state.project.launch_points || []).find((p) => p.id === id) || null;
}
function normalizeProjectPads(project) {
  if (!project) return;
  if (!Array.isArray(project.launch_points)) project.launch_points = [];
  const pads = [];
  for (const raw of project.launch_points) {
    if (!raw || typeof raw !== "object") continue;
    const id = String(raw.id || randId("pad"));
    let pos = coordVec3(raw.pos, project.defaults?.start || [0, 64, 0]);
    pos = [round4(pos[0]), round4(pos[1]), round4(pos[2])];
    pads.push({
      id,
      name: String(raw.name || ("P" + (pads.length + 1))).slice(0, 32),
      pos,
      color: normHex(raw.color || PAD_COLORS[pads.length % PAD_COLORS.length]),
    });
  }
  project.launch_points = pads;
  const byId = new Map(pads.map((p) => [p.id, p]));
  for (const ev of project.events || []) {
    if (!ev || typeof ev !== "object") continue;
    if (!Array.isArray(ev.start) || ev.start.length < 3) ev.start = coordVec3(ev.start, project.defaults?.start || [0, 64, 0]);
    const pad = ev.launch_point_id ? byId.get(ev.launch_point_id) : null;
    if (!ev.step_overrides || typeof ev.step_overrides !== "object" || Array.isArray(ev.step_overrides)) ev.step_overrides = {};
    if (pad) {
      const s = coordVec3(ev.start, pad.pos);
      if (!Array.isArray(ev.start_offset) || ev.start_offset.length < 3) {
        ev.start_offset = [round4(s[0] - pad.pos[0]), round4(s[1] - pad.pos[1]), round4(s[2] - pad.pos[2])];
      } else {
        ev.start_offset = coordVec3(ev.start_offset, [0, 0, 0]);
      }
      ev.start = [round4(pad.pos[0] + ev.start_offset[0]), round4(pad.pos[1] + ev.start_offset[1]), round4(pad.pos[2] + ev.start_offset[2])];
    } else {
      ev.launch_point_id = null;
      if (!Array.isArray(ev.start_offset) || ev.start_offset.length < 3) ev.start_offset = [0, 0, 0];
    }
  }
  if (state.activePadId && !byId.has(state.activePadId)) state.activePadId = pads[0]?.id || null;
  if (!state.activePadId && pads.length) state.activePadId = pads[0].id;
}
function syncEventStartFromPad(ev) {
  const pad = ev && ev.launch_point_id ? padById(ev.launch_point_id) : null;
  if (!pad) return false;
  const off = coordVec3(ev.start_offset, [0, 0, 0]);
  ev.start = [round4(pad.pos[0] + off[0]), round4(pad.pos[1] + off[1]), round4(pad.pos[2] + off[2])];
  return true;
}
function setEventStart(ev, newStart) {
  const s = coordVec3(newStart, [0, 64, 0]);
  const pad = ev.launch_point_id ? padById(ev.launch_point_id) : null;
  ev.start = [round4(s[0]), round4(s[1]), round4(s[2])];
  if (pad) {
    ev.start_offset = [round4(s[0] - pad.pos[0]), round4(s[1] - pad.pos[1]), round4(s[2] - pad.pos[2])];
    markEventDirty(ev.id, "start_offset");
  } else {
    ev.start_offset = [0, 0, 0];
  }
  markEventDirty(ev.id, "start");
}
function movePad(padId, newPos, opts = {}) {
  const pad = padById(padId);
  if (!pad) return;
  const oldPos = coordVec3(pad.pos, [0, 64, 0]);
  const p = coordVec3(newPos, oldPos);
  const newPosR = [round4(p[0]), round4(p[1]), round4(p[2])];
  const delta = [newPosR[0] - oldPos[0], newPosR[1] - oldPos[1], newPosR[2] - oldPos[2]];
  pad.pos = newPosR;
  for (const ev of state.project.events) {
    if (ev.launch_point_id !== padId) continue;
    const off = coordVec3(ev.start_offset, [0, 0, 0]);
    ev.start = [round4(pad.pos[0] + off[0]), round4(pad.pos[1] + off[1]), round4(pad.pos[2] + off[2])];
    const e0 = coordVec3(ev.end, [0, 110, 0]);
    ev.end = [round4(e0[0] + delta[0]), round4(e0[1] + delta[1]), round4(e0[2] + delta[2])];
    markEventDirty(ev.id, "start");
    markEventDirty(ev.id, "end");
  }
  state.dirtyPads = true;
  touchRev();
  renderPadList();
  if (!opts.fromModal) renderPadManageList();
  if (state.selectionKind === "pad" && state.activePadId === padId) syncPadInspectorDom();
  if (!opts.live) { scheduleResolve(); persistLocal(); }
}
function renderPadList() {
  const el = $("#pad-list");
  const countEl = $("#pad-count");
  if (!el) return;
  const pads = (state.project && state.project.launch_points) || [];
  if (countEl) countEl.textContent = pads.length ? `(${pads.length})` : "";
  if (!pads.length) {
    el.innerHTML = `<div class="hint" style="padding:1px 2px">还没有发射点；点「管理」批量生成或「＋」新增</div>`;
    return;
  }
  el.innerHTML = pads.map((p, i) => {
    const n = state.project.events.filter((e) => e.launch_point_id === p.id).length;
    const active = p.id === state.activePadId;
    return `<span class="pad-chip${active ? " active" : ""}" data-pad-id="${escapeHtml(p.id)}" title="${escapeHtml(p.name)} · (${fmtNum(p.pos[0])}, ${fmtNum(p.pos[1])}, ${fmtNum(p.pos[2])}) · ${n} 发">
      <span class="pad-dot" style="background:${normHex(p.color || PAD_COLORS[i % PAD_COLORS.length])}"></span>
      <span>${escapeHtml(p.name)}</span><span class="pad-coord">${n ? n + "发" : ""}</span>
    </span>`;
  }).join("");
}
function renderPadManageList() {
  const el = $("#pad-manage-list");
  if (!el) return;
  const pads = (state.project && state.project.launch_points) || [];
  if (!pads.length) { el.innerHTML = `<div class="hint" style="padding:8px 2px">暂无发射点</div>`; return; }
  el.innerHTML = pads.map((p, i) => {
    const active = p.id === state.activePadId;
    const n = state.project.events.filter((e) => e.launch_point_id === p.id).length;
    return `<div class="pad-manage-row" data-pad-id="${escapeHtml(p.id)}">
      <button class="small pad-use-btn" data-pad-use="${escapeHtml(p.id)}" title="${active ? "当前发射点" : "设为当前发射点"}">${active ? "●" : "○"}</button>
      <input type="text" data-pad-field="name" value="${escapeHtml(p.name)}" title="名称">
      <div class="vec-row">
        <input type="number" step="0.5" data-pad-field="pos.0" value="${p.pos[0]}" title="X">
        <input type="number" step="0.5" data-pad-field="pos.1" value="${p.pos[1]}" title="Y（高度）">
        <input type="number" step="0.5" data-pad-field="pos.2" value="${p.pos[2]}" title="Z">
      </div>
      <span class="hint" title="该发射点上的烟花数量">${n}发</span>
      <button class="small danger" data-pad-del="${escapeHtml(p.id)}" title="删除发射点">✕</button>
    </div>`;
  }).join("");
}
function syncPadInspectorDom() {
  const pad = state.selectionKind === "pad" ? padById(state.activePadId) : null;
  if (!pad) return;
  const active = document.activeElement;
  for (const el of $$("#inspector-body [data-pad-bind]")) {
    if (el === active) continue;
    const path = el.dataset.padBind;
    const val = getPath(pad, path);
    if (path === "color") el.value = normHex(val || "#FFD166");
    else if (val !== undefined) el.value = val;
  }
}
function renderPadInspectorBody(pad) {
  const body = $("#inspector-body");
  const emptyEl = $("#inspector-empty");
  emptyEl.classList.add("hidden");
  body.classList.remove("hidden");
  state.inspectedTemplateId = null;
  const attached = state.project.events.filter((e) => e.launch_point_id === pad.id);
  const p = coordVec3(pad.pos, [0, 64, 0]);
  body.innerHTML = `
    <div class="insp-head">
      <span class="insp-badge">发射点</span>
      <input type="text" class="event-name" data-pad-bind="name" data-pad-kind="text" value="${escapeHtml(pad.name || "")}" placeholder="发射点名称">
    </div>
    <div class="insp-actions">
      <button class="small" data-action="duplicate-pad" title="复制发射点及其上的全部烟花 (Ctrl+C / Ctrl+V)">⧉ 复制发射点</button>
      <button class="small" data-action="select-pad-events" ${attached.length ? "" : "disabled"}>选中此点烟花 (${attached.length})</button>
      <button class="small danger" data-action="delete-pad">删除发射点</button>
    </div>
    <div class="sec"><div class="sec-title">坐标与颜色</div><div class="sec-body">
      <div class="row"><label class="fld-label">坐标 X/Y/Z</label>
        <div class="vec-row">
          <input type="number" step="0.5" data-pad-bind="pos.0" data-pad-kind="number" value="${p[0]}" title="X">
          <input type="number" step="0.5" data-pad-bind="pos.1" data-pad-kind="number" value="${p[1]}" title="Y（高度）">
          <input type="number" step="0.5" data-pad-bind="pos.2" data-pad-kind="number" value="${p[2]}" title="Z">
        </div>
      </div>
      <div class="row"><label class="fld-label">颜色</label><input type="color" data-pad-bind="color" data-pad-kind="color" value="${normHex(pad.color || "#FFD166")}"></div>
      <div class="hint">修改坐标会带动该发射点上的 ${attached.length} 个烟花的起点和终点一起位移；也可直接在预览画布里拖动发射点标记（靠近其它发射点时自动对齐同一水平线，按住 Alt 可暂时关闭吸附）。此发射点也是新增烟花的默认起点。</div>
    </div></div>
    <div class="sec"><div class="sec-title">该发射点上的烟花（${attached.length}）</div><div class="sec-body">
      ${attached.length ? attached.map((e) => `<div class="row"><span class="hint">${fmtNum(e.time)}s</span><a href="javascript:void 0" data-action="select-event" data-ev-id="${escapeHtml(e.id)}" style="color:var(--text)">${escapeHtml(e.name || e.template)}</a></div>`).join("") : `<div class="hint">还没有烟花，点击左侧模板即可在此发射点、当前播放头位置创建。</div>`}
    </div></div>`;
}
function selectPad(padId) {
  const pad = padById(padId);
  if (!pad) return;
  state.activePadId = padId;
  state.selectionKind = "pad";
  state.selectedId = null;
  state.selectedEventIds = new Set();
  state.editScope = "self";
  broadcastSelect();
  renderPadList();
  renderPadManageList();
  renderInspector();
  if (!state.drag) renderTimeline();
  drawPreviewFrame();
}
function clearSelection() {
  state.selectedId = null;
  state.selectedEventIds = new Set();
  state.selectionKind = state.activePadId ? "pad" : "none";
  state.editScope = "self";
  broadcastSelect();
  renderPadList();
  renderInspector();
  if (!state.drag) renderTimeline();
  drawPreviewFrame();
}
function nextPadName() {
  const pads = state.project.launch_points || [];
  let n = pads.length + 1;
  const names = new Set(pads.map((p) => p.name));
  while (names.has("P" + n)) n++;
  return "P" + n;
}
function addPad(pos, name, opts = {}) {
  if (!Array.isArray(state.project.launch_points)) state.project.launch_points = [];
  const pads = state.project.launch_points;
  const p = coordVec3(pos, state.project.defaults?.start || [0, 64, 0]);
  const pad = {
    id: opts.id || randId("pad"),
    name: String(name || nextPadName()).slice(0, 32),
    pos: [round4(p[0]), round4(p[1]), round4(p[2])],
    color: normHex(opts.color || PAD_COLORS[pads.length % PAD_COLORS.length]),
  };
  pads.push(pad);
  state.dirtyPads = true;
  return pad;
}
async function deletePadById(padId, opts = {}) {
  const pad = padById(padId);
  if (!pad) return false;
  const attached = state.project.events.filter((e) => e.launch_point_id === padId);
  if (!opts.silent && attached.length) {
    const ok = await askConfirm(`删除发射点「${pad.name}」？\n其上的 ${attached.length} 个烟花将改为自定义起点并保留当前坐标。`, { title: "删除发射点", okText: "删除", danger: true });
    if (!ok) return false;
  }
  if (!padById(padId)) return false;
  if (!opts.skipUndo) pushUndo("删除发射点", null);
  for (const ev of attached) {
    ev.launch_point_id = null;
    ev.start_offset = [0, 0, 0];
    markEventDirty(ev.id, "launch_point_id");
    markEventDirty(ev.id, "start_offset");
  }
  state.project.launch_points = state.project.launch_points.filter((p) => p.id !== padId);
  state.dirtyPads = true;
  if (state.activePadId === padId) state.activePadId = state.project.launch_points[0]?.id || null;
  if (state.selectionKind === "pad") { state.selectionKind = state.activePadId ? "pad" : "none"; }
  touchRev();
  renderPadList();
  renderPadManageList();
  renderInspector();
  if (!state.drag) renderTimeline();
  scheduleResolve();
  persistLocal();
  return true;
}
function openPadModal() {
  const modal = $("#modal-pads");
  if (!modal) return;
  const d = state.project.defaults || { start: [0, 64, 0] };
  const active = padById(state.activePadId);
  const base = active ? active.pos : (d.start || [0, 64, 0]);
  $("#pad-batch-x").value = base[0];
  $("#pad-batch-y").value = base[1];
  $("#pad-batch-z").value = base[2];
  renderPadManageList();
  modal.classList.remove("hidden");
}
function generatePadsBatch() {
  const count = clamp(Math.round(Number($("#pad-batch-count").value) || 0), 1, 60);
  const spacing = Number($("#pad-batch-spacing").value) || 12;
  const axis = $("#pad-batch-axis").value === "x" ? 0 : 2;
  const start = [
    Number($("#pad-batch-x").value) || 0,
    Number($("#pad-batch-y").value) || 64,
    Number($("#pad-batch-z").value) || 0,
  ];
  const prefix = ($("#pad-batch-prefix").value || "P").trim();
  const clear = $("#pad-batch-clear").checked;
  pushUndo("批量生成发射点", null);
  if (clear) {
    for (const ev of state.project.events) {
      if (ev.launch_point_id) {
        ev.launch_point_id = null;
        ev.start_offset = [0, 0, 0];
        markEventDirty(ev.id, "launch_point_id");
        markEventDirty(ev.id, "start_offset");
      }
    }
    state.project.launch_points = [];
    state.activePadId = null;
  }
  const created = [];
  for (let i = 0; i < count; i++) {
    const pos = [...start];
    pos[axis] = start[axis] + spacing * i;
    const name = `${prefix}${i + 1}`;
    created.push(addPad(pos, name, { color: PAD_COLORS[(i + (clear ? 0 : state.project.launch_points.length)) % PAD_COLORS.length] }));
  }
  state.activePadId = created[0].id;
  state.selectionKind = "pad";
  state.selectedId = null;
  state.selectedEventIds = new Set();
  touchRev();
  renderPadList();
  renderPadManageList();
  renderInspector();
  if (!state.drag) renderTimeline();
  scheduleResolve();
  persistLocal();
  drawPreviewFrame();
  broadcastSelect();
  toast(`已生成 ${count} 个发射点（${prefix}1~${prefix}${count}），当前活动：${created[0].name}`, "success", 3000);
}

function selectedEvents() {
  if (!state.project) return [];
  return state.project.events.filter((e) => state.selectedEventIds.has(e.id));
}
function setSingleEventSelection(id) {
  state.selectedId = id || null;
  state.selectedEventIds = new Set(id ? [id] : []);
  state.selectionKind = id ? "event" : (state.activePadId ? "pad" : "none");
  state.editScope = "self";
  broadcastSelect();
}
function setMultiEventSelection(ids, primaryId) {
  const valid = (ids || []).filter((id) => state.project.events.some((e) => e.id === id));
  state.selectedEventIds = new Set(valid);
  state.selectedId = (primaryId && valid.includes(primaryId)) ? primaryId : (valid[valid.length - 1] || null);
  state.selectionKind = valid.length > 1 ? "multi" : (valid.length === 1 ? "event" : (state.activePadId ? "pad" : "none"));
  state.editScope = "self";
  broadcastSelect();
  renderPadList();
  renderInspector();
  if (!state.drag) renderTimeline();
  drawPreviewFrame();
}
function toggleEventSelection(id, additive) {
  if (!additive) { setSingleEventSelection(id); return; }
  const set = new Set(state.selectedEventIds);
  if (set.has(id)) set.delete(id); else set.add(id);
  if (!set.size) { clearSelection(); return; }
  setMultiEventSelection([...set], set.has(id) ? id : [...set][0]);
}

function currentHistorySnapshot() {
  return {
    project: clone(state.project),
    activePadId: state.activePadId,
    selectedId: state.selectedId,
    selectedIds: [...state.selectedEventIds],
    selectionKind: state.selectionKind,
    editScope: state.editScope,
  };
}
function pushUndo(label, coalesceKey) {
  if (state.restoringHistory || !state.project) return;
  const now = Date.now();
  if (coalesceKey && coalesceKey === state.undoKey && now - (state.undoAt || 0) < 750) {
    state.undoAt = now;
    return;
  }
  state.undoStack.push({ label: label || "编辑", ...currentHistorySnapshot() });
  if (state.undoStack.length > 100) state.undoStack.shift();
  state.redoStack = [];
  state.undoKey = coalesceKey || "";
  state.undoAt = now;
  updateUndoButtons();
}
function updateUndoButtons() {
  const u = $("#btn-undo"), r = $("#btn-redo");
  if (u) { u.disabled = !state.undoStack.length; u.title = state.undoStack.length ? "撤销: " + state.undoStack[state.undoStack.length - 1].label + " (Ctrl+Z，最多100步)" : "撤销 (Ctrl+Z，最多100步)"; }
  if (r) { r.disabled = !state.redoStack.length; r.title = state.redoStack.length ? "重做: " + state.redoStack[state.redoStack.length - 1].label + " (Ctrl+Y)" : "重做 (Ctrl+Y)"; }
}
function applyHistorySnapshot(snap) {
  state.restoringHistory = true;
  state.project = clone(snap.project);
  normalizeProjectPads(state.project);
  state.activePadId = snap.activePadId && padById(snap.activePadId) ? snap.activePadId : (state.project.launch_points[0]?.id || null);
  const evIds = new Set(state.project.events.map((e) => e.id));
  state.selectedEventIds = new Set((snap.selectedIds || []).filter((id) => evIds.has(id)));
  state.selectedId = snap.selectedId && evIds.has(snap.selectedId) ? snap.selectedId : ([...state.selectedEventIds][0] || null);
  state.selectionKind = state.selectedEventIds.size > 1 ? "multi" : (state.selectedId ? "event" : (state.activePadId ? "pad" : "none"));
  state.editScope = snap.editScope || "self";
  state.restoringHistory = false;
  state.undoKey = "";
  state.undoAt = 0;
  state.lastMoveUndo = null;
  syncTopFields();
  renderPadList();
  renderPadManageList();
  renderTemplateLibrary();
  renderInspector();
  renderTimeline();
  drawPreviewFrame();
  broadcastSelect();
  scheduleResolve();
  persistLocal();
  updateUndoButtons();
}
function doUndo() {
  const snap = state.undoStack.pop();
  if (!snap) { toast("没有可撤销的操作"); return; }
  state.redoStack.push({ label: snap.label, ...currentHistorySnapshot() });
  applyHistorySnapshot(snap);
  toast("已撤销: " + snap.label, "", 1400);
}
function doRedo() {
  const snap = state.redoStack.pop();
  if (!snap) { toast("没有可重做的操作"); return; }
  state.undoStack.push({ label: snap.label, ...currentHistorySnapshot() });
  applyHistorySnapshot(snap);
  toast("已重做: " + snap.label, "", 1400);
}

function inferPadPasteOffset(pads) {
  if (!pads.length) return [0, 0, 0];
  const spread = (axis) => {
    const vals = [...new Set(pads.map((p) => round4(p.pos[axis])))].sort((a, b) => a - b);
    if (vals.length < 2) return { span: 0, step: 0 };
    const diffs = [];
    for (let i = 1; i < vals.length; i++) { const d = vals[i] - vals[i - 1]; if (d > 0.01) diffs.push(d); }
    diffs.sort((a, b) => a - b);
    const med = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
    return { span: vals[vals.length - 1] - vals[0], step: med };
  };
  const sx = spread(0), sz = spread(2);
  if (sz.span >= sx.span && sz.span > 0) return [0, 0, round4(sz.step > 0 ? sz.step : 12)];
  if (sx.span > 0) return [round4(sx.step > 0 ? sx.step : 12), 0, 0];
  return [0, 0, 12];
}
function copySelection() {
  if (!state.project) return false;
  if (state.selectionKind === "pad") {
    const pad = padById(state.activePadId);
    if (pad) {
      const evs = state.project.events.filter((e) => e.launch_point_id === pad.id);
      state.clipboard = { type: "pads", pads: [clone(pad)], events: clone(evs) };
      toast(`已复制发射点「${pad.name}」及 ${evs.length} 个烟花 (Ctrl+V 粘贴)`, "", 2000);
      return true;
    }
  }
  const ids = state.selectedEventIds.size ? [...state.selectedEventIds] : (state.selectedId ? [state.selectedId] : []);
  if (ids.length) {
    const evs = state.project.events.filter((e) => ids.includes(e.id)).map((e) => clone(e));
    if (evs.length) {
      state.clipboard = { type: "events", events: evs };
      toast(`已复制 ${evs.length} 个烟花 (Ctrl+V 粘贴到播放头 / 当前发射点)`, "", 2000);
      return true;
    }
  }
  toast("请先选择要复制的烟花或发射点", "error");
  return false;
}
function pasteClipboard() {
  const clip = state.clipboard;
  if (!clip) { toast("剪贴板为空，请先 Ctrl+C 复制", "error"); return false; }
  if (clip.type === "pads") {
    pushUndo("粘贴发射点", null);
    const offset = inferPadPasteOffset(state.project.launch_points || []);
    const padIdMap = new Map();
    const newPads = [];
    const names = new Set(state.project.launch_points.map((p) => p.name));
    for (const oldPad of clip.pads) {
      let nm = (oldPad.name || "P") + " 副本";
      let k = 2;
      while (names.has(nm)) nm = (oldPad.name || "P") + " 副本" + k++;
      names.add(nm);
      const pad = addPad([oldPad.pos[0] + offset[0], oldPad.pos[1] + offset[1], oldPad.pos[2] + offset[2]], nm, { color: oldPad.color });
      padIdMap.set(oldPad.id, pad.id);
      newPads.push(pad);
    }
    const newEvs = [];
    for (const oldEv of clip.events || []) {
      const newPadId = padIdMap.get(oldEv.launch_point_id) || newPads[0].id;
      const pad = padById(newPadId);
      const oldPad = (clip.pads || []).find((p) => p.id === oldEv.launch_point_id);
      const pd = oldPad ? [pad.pos[0] - oldPad.pos[0], pad.pos[1] - oldPad.pos[1], pad.pos[2] - oldPad.pos[2]] : [0, 0, 0];
      const oldEnd = coordVec3(oldEv.end, [0, 110, 0]);
      const ev = clone(oldEv);
      ev.id = randId("evt");
      ev.name = (oldEv.name || "事件") + " 副本";
      ev.launch_point_id = newPadId;
      ev.start_offset = coordVec3(oldEv.start_offset, [0, 0, 0]);
      ev.start = [round4(pad.pos[0] + ev.start_offset[0]), round4(pad.pos[1] + ev.start_offset[1]), round4(pad.pos[2] + ev.start_offset[2])];
      ev.end = [round4(oldEnd[0] + pd[0]), round4(oldEnd[1] + pd[1]), round4(oldEnd[2] + pd[2])];
      delete ev.lane;
      state.project.events.push(ev);
      newEvs.push(ev);
    }
    state.activePadId = newPads[0].id;
    state.selectionKind = "pad";
    state.selectedId = null;
    state.selectedEventIds = new Set();
    touchRev();
    renderPadList(); renderPadManageList(); renderInspector(); renderTimeline(); scheduleResolve(); persistLocal(); drawPreviewFrame(); broadcastSelect();
    toast(`已粘贴 ${newPads.length} 个发射点及 ${newEvs.length} 个烟花`, "success");
    return true;
  }
  if (clip.type === "events" && clip.events && clip.events.length) {
    pushUndo("粘贴烟花", null);
    const activePad = padById(state.activePadId);
    const minT = Math.min(...clip.events.map((e) => Number(e.time) || 0));
    const baseT = snapTime(state.currentTime);
    const added = [];
    for (const oldEv of clip.events) {
      const ev = clone(oldEv);
      ev.id = randId("evt");
      ev.name = (oldEv.name || "事件") + " 副本";
      ev.time = snapTime(Math.max(0, baseT + ((Number(oldEv.time) || 0) - minT)));
      ev.start_offset = coordVec3(oldEv.start_offset, [0, 0, 0]);
      if (activePad) {
        ev.launch_point_id = activePad.id;
        ev.start = [round4(activePad.pos[0] + ev.start_offset[0]), round4(activePad.pos[1] + ev.start_offset[1]), round4(activePad.pos[2] + ev.start_offset[2])];
      } else {
        ev.launch_point_id = oldEv.launch_point_id || null;
        ev.start = coordVec3(oldEv.start, [0, 64, 0]);
      }
      if (!ev.step_overrides || typeof ev.step_overrides !== "object") ev.step_overrides = {};
      delete ev.lane;
      state.project.events.push(ev);
      added.push(ev);
    }
    setMultiEventSelection(added.map((e) => e.id), added[added.length - 1].id);
    touchRev();
    renderPadList(); renderInspector(); renderTimeline(); scheduleResolve(); persistLocal(); drawPreviewFrame();
    toast(`已粘贴 ${added.length} 个烟花 @ ${fmtNum(baseT)}s${activePad ? "（发射点 " + activePad.name + "）" : ""}`, "success");
    return true;
  }
  toast("剪贴板为空", "error");
  return false;
}
function drawLaunchPoints(ctx, proj) {
  const pads = (state.project && state.project.launch_points) || [];
  state.padScreen = [];
  if (!pads.length) return;
  const counts = {};
  for (const ev of state.project.events) if (ev.launch_point_id) counts[ev.launch_point_id] = (counts[ev.launch_point_id] || 0) + 1;
  pads.forEach((pad, idx) => {
    const p = coordVec3(pad.pos, [0, 64, 0]);
    const [sx, sy] = proj.toScreen(p[0], p[1], p[2]);
    state.padScreen.push({ id: pad.id, x: sx, y: sy });
    const active = pad.id === state.activePadId;
    const selected = active && state.selectionKind === "pad";
    const color = normHex(pad.color || PAD_COLORS[idx % PAD_COLORS.length]);
    ctx.save();
    ctx.lineWidth = selected ? 2.2 : 1.4;
    ctx.strokeStyle = color;
    ctx.fillStyle = active ? color : "rgba(10,14,25,.88)";
    ctx.beginPath();
    ctx.arc(sx, sy, selected ? 9 : 7, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = active ? "#0b0e17" : color;
    ctx.font = "bold 9px 'Cascadia Code', Consolas, monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const num = String(pad.name || ("P" + (idx + 1))).replace(/^P/i, "").slice(0, 2) || String(idx + 1);
    ctx.fillText(num, sx, sy + 0.5);
    const label = `${pad.name || ("P" + (idx + 1))}${counts[pad.id] ? " · " + counts[pad.id] + "发" : ""}`;
    ctx.font = "10px 'Microsoft YaHei UI', sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "bottom";
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(8,11,20,.78)";
    ctx.fillRect(sx + 10, sy - 17, tw + 8, 15);
    ctx.fillStyle = active ? "#ffd166" : "#b9c6e6";
    ctx.fillText(label, sx + 14, sy - 4);
    ctx.restore();
  });
}


function scopablePath(path) {
  if (!path) return false;
  if (path === "name" || path === "enabled" || path === "time" || path === "lane" || path === "launch_point_id" || path === "template") return false;
  if (path === "start" || path.startsWith("start.") || path === "start_offset" || path.startsWith("start_offset.") || path === "end" || path.startsWith("end.")) return false;
  return true;
}
function scopeTargets(ev, scope, templateId) {
  if (!ev || !state.project) return [];
  if (scope === "template") {
    const tid = templateId || ev.template;
    return state.project.events.filter((x) => x.template === tid);
  }
  if (scope === "pad") {
    if (!ev.launch_point_id) return [];
    return state.project.events.filter((x) => x.launch_point_id === ev.launch_point_id);
  }
  return [ev];
}
function scopeHintText(ev, scope) {
  if (scope === "template") return "当前范围：所有同模板烟花。修改爆炸/飞行/随机/音效/子烟花参数会同步到全场同模板的烟花；名称、发射时间、坐标、启用状态等布局属性不会批量改。";
  if (scope === "pad") return "当前范围：同发射点烟花。修改效果/飞行/随机/音效/子烟花参数会同步到同一发射点的所有烟花；布局属性保持各自独立。";
  return "改动只写入当前烟花。如需同步到其它烟花，可切换上方修改范围，或使用下方“批量应用”。";
}
function prepareStepOverridePath(ev, path) {
  const m = /^step_overrides\.(\d+)\.(.+)$/.exec(path || "");
  if (!m) return false;
  const si = Number(m[1]);
  const rest = m[2];
  const tpl = getTemplate(ev.template);
  const step = tpl && Array.isArray(tpl.steps) ? tpl.steps[si] : null;
  if (!step) return false;
  if (!ev.step_overrides || typeof ev.step_overrides !== "object" || Array.isArray(ev.step_overrides)) ev.step_overrides = {};
  let ov = ev.step_overrides[String(si)];
  if (!ov || typeof ov !== "object" || Array.isArray(ov)) ov = {};
  if (rest.startsWith("offset.")) {
    if (!Array.isArray(ov.offset) || ov.offset.length < 3) ov.offset = [...(step.offset || [0, 0, 0])];
  }
  if (rest.startsWith("params.")) {
    const stTpl = getTemplate(step.template) || {};
    const base = { ...templateDefaults(stTpl), ...(step.params || {}) };
    ov.params = { ...base, ...(ov.params && typeof ov.params === "object" ? ov.params : {}) };
  }
  if (rest === "delay" && ov.delay === undefined) ov.delay = Number(step.delay || 0);
  if (rest === "use_event_colors" && ov.use_event_colors === undefined) ov.use_event_colors = !!step.use_event_colors;
  ev.step_overrides[String(si)] = ov;
  return true;
}
function renderCompositeStepsHtml(tpl, ev) {
  const steps = (tpl && Array.isArray(tpl.steps)) ? tpl.steps : [];
  if (!steps.length) return "";
  const tmap = templateMap();
  let html = `<div class="sub-label">组合内烟花（可展开并单独覆盖每个子烟花的全部参数，只影响此事件）</div>`;
  steps.forEach((st, si) => {
    const stTpl = tmap[st.template] || {};
    const ov = (ev.step_overrides && typeof ev.step_overrides === "object" && ev.step_overrides[String(si)] && typeof ev.step_overrides[String(si)] === "object") ? ev.step_overrides[String(si)] : {};
    const effDelay = ov.delay !== undefined ? ov.delay : Number(st.delay || 0);
    const effOff = Array.isArray(ov.offset) && ov.offset.length >= 3 ? ov.offset : coordVec3(st.offset, [0, 0, 0]);
    const effUseColors = ov.use_event_colors !== undefined ? !!ov.use_event_colors : !!st.use_event_colors;
    const values = { ...templateDefaults(stTpl), ...(st.params || {}), ...(ov.params && typeof ov.params === "object" ? ov.params : {}) };
    const hasOv = ov.delay !== undefined || ov.offset !== undefined || ov.use_event_colors !== undefined || (ov.params && Object.keys(ov.params).length > 0);
    const fields = templateFields(stTpl);
    const paramAttrs = (key) => `data-bind="step_overrides.${si}.params.${key}"`;
    html += `<details class="substep-card" data-substep="${si}" ${si === 0 ? "open" : ""}>
      <summary>步骤 ${si + 1} · ${escapeHtml(stTpl.icon || "")} ${escapeHtml(stTpl.name || st.template)} <span class="hint">延迟 ${fmtNum(effDelay)}s</span>${hasOv ? ` <span class="substep-tag">已覆盖</span>` : ""}</summary>
      <div class="substep-body">
        <div class="row"><label class="fld-label">延迟</label><input type="number" step="0.05" min="0" data-bind="step_overrides.${si}.delay" data-kind="number" value="${effDelay}"><span class="unit">秒</span></div>
        <div class="row"><label class="fld-label">相对偏移</label><div class="vec-row">
          <input type="number" step="0.5" data-bind="step_overrides.${si}.offset.0" data-kind="number" value="${effOff[0]}" title="X">
          <input type="number" step="0.5" data-bind="step_overrides.${si}.offset.1" data-kind="number" value="${effOff[1]}" title="Y（高度）">
          <input type="number" step="0.5" data-bind="step_overrides.${si}.offset.2" data-kind="number" value="${effOff[2]}" title="Z">
        </div></div>
        <div class="row checkbox-row"><input type="checkbox" data-bind="step_overrides.${si}.use_event_colors" data-kind="bool" ${effUseColors ? "checked" : ""}><label>使用事件颜色覆盖此步骤颜色</label></div>
        ${fields.length ? `<div class="form-grid">${renderFieldRows(fields, values, "", { groupHeaders: false, stepAttrs: paramAttrs })}</div>` : ""}
        <div style="margin-top:6px"><button class="small" data-action="reset-step-override" data-step="${si}">↺ 恢复模板默认</button></div>
      </div>
    </details>`;
  });
  return html;
}

function multiCommonTemplate() {
  const evs = selectedEvents();
  if (!evs.length) return null;
  const tid = evs[0].template;
  return evs.every((e) => e.template === tid) ? getTemplate(tid) : null;
}
function renderMultiInspector() {
  const body = $("#inspector-body");
  const emptyEl = $("#inspector-empty");
  const evs = selectedEvents();
  if (!evs.length) { state.selectionKind = "event"; renderInspector(); return; }
  emptyEl.classList.add("hidden");
  body.classList.remove("hidden");
  state.inspectedTemplateId = "__multi__";
  const primary = evs.find((e) => e.id === state.selectedId) || evs[0];
  ensureDefaults(primary);
  for (const e of evs) ensureDefaults(e);
  const pads = state.project.launch_points || [];
  const firstPad = evs[0].launch_point_id;
  const samePad = evs.every((e) => e.launch_point_id === firstPad);
  const padSelVal = samePad ? (firstPad || "") : "__mixed";
  const padOpts = `<option value="__mixed" ${padSelVal === "__mixed" ? "selected" : ""} disabled>（多个发射点 / 自定义）</option>
    <option value="" ${padSelVal === "" ? "selected" : ""}>自定义起点（不跟随发射点）</option>` +
    pads.map((p) => `<option value="${escapeHtml(p.id)}" ${padSelVal === p.id ? "selected" : ""}>${escapeHtml(p.name)} · (${fmtNum(p.pos[0])}, ${fmtNum(p.pos[1])}, ${fmtNum(p.pos[2])})</option>`).join("");
  const tplCommon = multiCommonTemplate();
  const tplOpts = `<option value="" ${tplCommon ? "" : "selected"} disabled>（多个不同模板）</option>` + buildTemplateOptions(tplCommon ? tplCommon.id : "");
  const modes = evs.map((e) => e.flight_mode || "launch");
  const modeSame = modes.every((m) => m === modes[0]);
  const allEnabled = evs.every((e) => e.enabled !== false);
  const allDisabled = evs.every((e) => e.enabled === false);
  const soundsLaunchAll = evs.every((e) => !!e.sounds.launch);
  const soundsBurstAll = evs.every((e) => !!e.sounds.burst);
  const timeGroups = multiTimeGroups(evs);
  const defaultGap = timeGroups.length > 1
    ? fmtNum(snapTime(Math.max(0, timeGroups[1].time - timeGroups[0].time || 0.5)), 2)
    : "0.5";
  const groupSummary = timeGroups.slice(0, 8).map((g) => `${Number(g.time).toFixed(2)}s×${g.ids.length}`).join(" · ") + (timeGroups.length > 8 ? " …" : "");
  let html = `
    <div class="insp-head">
      <span class="insp-badge">多选</span>
      <b style="font-size:13px">已选中 ${evs.length} 个烟花</b>
    </div>
    <div class="multi-summary">
      模板：${tplCommon ? escapeHtml(tplCommon.icon + " " + tplCommon.name) : "多个不同模板"}
      <div class="hint">修改下方任意共同属性会应用到全部选中的烟花（可一次 Ctrl+Z 撤销）。选中的模板不同时，先统一模板或使用通用属性。<br>继续追加：直接拖动框选新的区域（「追加框选」默认开启）或按住 Shift/Ctrl 框选/点击；按住 Alt 框选可替换选择。</div>
    </div>
    <div class="insp-actions">
      <button class="small" data-action="multi-copy">⧉ 复制 (Ctrl+C)</button>
      <button class="small" data-action="multi-delete" ${""}>删除选中</button>
      <button class="small" data-action="multi-clear">取消选中</button>
    </div>
    <div class="sec"><div class="sec-title">批量共同属性</div><div class="sec-body">
      <div class="row"><label class="fld-label">启用状态</label>
        <div class="inline-btns">
          <button class="small" data-action="multi-enable">全部启用${allEnabled ? " ✓" : ""}</button>
          <button class="small" data-action="multi-disable">全部禁用${allDisabled ? " ✓" : ""}</button>
        </div>
      </div>
      <div class="row"><label class="fld-label">模板</label><select data-multi-action="template">${tplOpts}</select></div>
      <div class="row"><label class="fld-label">所属发射点</label><select data-multi-action="pad">${padOpts}</select></div>
      <div class="row"><label class="fld-label">时间整体偏移</label>
        <input id="multi-time-shift" type="number" step="0.05" value="0.1" style="width:84px"><span class="unit">秒</span>
        <button class="small" data-action="multi-time-shift" style="margin-left:6px">应用</button>
      </div>
      <div class="hint">时间偏移为正数向后移、负数向前移；不会改变各烟花之间的相对时间。</div>
      <div class="sub-label">时间间隔 / 同时发射（按发射时间分成 ${timeGroups.length} 组：${escapeHtml(groupSummary)}）</div>
      <div class="row"><label class="fld-label">组间间隔</label>
        <input id="multi-interval" type="number" step="0.05" min="0" value="${defaultGap}" style="width:84px"><span class="unit">秒</span>
        <button class="small" data-action="multi-apply-interval" style="margin-left:6px" ${timeGroups.length > 1 ? "" : "disabled"}>按间隔排列</button>
      </div>
      <div class="hint">以最早一组发射时间为起点、按设定间隔依次重排各组；同一时间发射的烟花保持完全相同的时间（设为 0 可让全部选中烟花同时发射）。</div>
      <div class="row"><label class="fld-label">飞行模式</label>
        <select data-multi-bind="flight_mode" data-kind="select">
          <option value="" ${modeSame ? "" : "selected"} disabled>（多个不同模式）</option>
          <option value="none" ${modeSame && modes[0] === "none" ? "selected" : ""}>无轨迹（原地引爆）</option>
          <option value="launch" ${modeSame && modes[0] === "launch" ? "selected" : ""}>发射轨迹 (launch)</option>
          <option value="spiral" ${modeSame && modes[0] === "spiral" ? "selected" : ""}>螺旋上升轨迹 (spiral)</option>
          <option value="launchspark" ${modeSame && modes[0] === "launchspark" ? "selected" : ""}>火星轨迹 (launchspark)</option>
        </select>
      </div>
    </div></div>
    <div class="sec"><div class="sec-title">音效（共同属性）</div><div class="sec-body">
      <div class="row checkbox-row"><input type="checkbox" data-multi-bind="sounds.launch" data-kind="bool" ${soundsLaunchAll ? "checked" : ""}><label>发射音效</label></div>
      <div class="row checkbox-row"><input type="checkbox" data-multi-bind="sounds.burst" data-kind="bool" ${soundsBurstAll ? "checked" : ""}><label>爆炸音效</label></div>
      <div class="row"><label class="fld-label">音效半径</label><input type="number" step="10" min="1" data-multi-bind="sounds.radius" data-kind="number" value="${primary.sounds.radius}"><span class="unit">格</span></div>
    </div></div>`;
  if (tplCommon) {
    const fields = templateFields(tplCommon);
    html += `<div class="sec"><div class="sec-title">爆炸效果参数（共同模板 · ${escapeHtml(tplCommon.name)}）</div><div class="sec-body">`;
    if (fields.length) {
      html += `<div class="form-grid">${renderFieldRows(fields, primary.burst_params || {}, "", { groupHeaders: false, stepAttrs: (key) => `data-multi-bind="burst_params.${key}"` })}</div>`;
      if (tplCommon.kind === "composite") html += `<div class="hint">组合步骤的子烟花参数请在单个烟花事件中覆盖编辑。</div>`;
    } else {
      html += `<div class="hint">该模板没有可统一编辑的顶层参数；组合子烟花参数请在单个事件中编辑。</div>`;
    }
    html += `</div></div>`;
  } else {
    html += `<div class="sec"><div class="sec-title">爆炸效果参数</div><div class="sec-body"><div class="hint">选中的烟花使用了不同模板，无法统一显示专属参数。可先把它们改成同一模板，或在单选中编辑。</div></div></div>`;
  }
  html += `<div class="resolved-box" id="resolved-info"></div>`;
  body.innerHTML = html;
  updateResolvedInfo();
}
function applyMultiField(path, value, key) {
  const evs = selectedEvents();
  if (!evs.length || !path) return;
  pushUndo("批量编辑", "multi:" + (key || path));
  for (const ev of evs) {
    ensureDefaults(ev);
    if (path.startsWith("step_overrides.")) prepareStepOverridePath(ev, path);
    setPath(ev, path, clone(value));
    markEventDirty(ev.id, path);
  }
  onEventMutated(false);
}
function applyMultiTemplate(tplId) {
  const tpl = getTemplate(tplId);
  if (!tpl) return;
  const evs = selectedEvents();
  if (!evs.length) return;
  pushUndo("批量修改模板", null);
  for (const ev of evs) {
    ev.template = tpl.id;
    ev.burst_params = templateDefaults(tpl);
    ev.step_overrides = {};
    markEventDirty(ev.id, "template");
    markEventDirty(ev.id, "burst_params");
    markEventDirty(ev.id, "step_overrides");
  }
  renderInspector();
  onEventMutated(true);
  toast(`已将 ${evs.length} 个烟花改为模板「${tpl.name}」`, "success", 2400);
}
function applyMultiPad(padId) {
  const evs = selectedEvents();
  if (!evs.length) return;
  const pad = padId ? padById(padId) : null;
  if (padId && !pad) return;
  pushUndo("批量改派发射点", null);
  for (const ev of evs) {
    if (pad) {
      ev.launch_point_id = pad.id;
      ev.start_offset = [0, 0, 0];
      ev.start = [...pad.pos];
    } else {
      ev.start = coordVec3(ev.start, [0, 64, 0]);
      ev.launch_point_id = null;
      ev.start_offset = [0, 0, 0];
    }
    markEventDirty(ev.id, "launch_point_id");
    markEventDirty(ev.id, "start_offset");
    markEventDirty(ev.id, "start");
  }
  renderPadList();
  renderInspector();
  onEventMutated(true);
  toast(pad ? `已将 ${evs.length} 个烟花改派到发射点「${pad.name}」` : `已将 ${evs.length} 个烟花改为自定义起点`, "success", 2400);
}
function handleMultiActionClick(action, el) {
  const evs = selectedEvents();
  if (!evs.length) return false;
  if (action === "multi-copy") { copySelection(); return true; }
  if (action === "multi-clear") { clearSelection(); return true; }
  if (action === "multi-delete") {
    pushUndo("删除选中烟花", null);
    const ids = new Set(evs.map((e) => e.id));
    state.project.events = state.project.events.filter((e) => !ids.has(e.id));
    clearSelection();
    renderPadList();
    scheduleResolve(); persistLocal();
    toast(`已删除 ${ids.size} 个烟花`);
    return true;
  }
  if (action === "multi-enable" || action === "multi-disable") {
    pushUndo(action === "multi-enable" ? "批量启用" : "批量禁用", null);
    const en = action === "multi-enable";
    for (const ev of evs) { ev.enabled = en; markEventDirty(ev.id, "enabled"); }
    renderInspector(); onEventMutated(true);
    toast(en ? "已启用选中的烟花" : "已禁用选中的烟花", "", 1800);
    return true;
  }
  if (action === "multi-apply-interval") {
    const raw = $("#multi-interval")?.value;
    const interval = Number(raw);
    if (!Number.isFinite(interval) || interval < 0) { toast("请输入 >= 0 的间隔秒数", "error"); return true; }
    const groups = multiTimeGroups(evs);
    if (groups.length < 2) { toast("选中的烟花都在同一发射时间，无需调整间隔", "", 2400); return true; }
    pushUndo("调整时间间隔", null);
    const anchor = groups[0].time;
    const idsByGroup = groups.map((g) => new Set(g.ids));
    groups.forEach((g, idx) => {
      const nt = snapTime(Math.max(0, anchor + idx * interval));
      for (const ev of evs) {
        if (!idsByGroup[idx].has(ev.id)) continue;
        ev.time = nt;
        markEventDirty(ev.id, "time");
      }
    });
    renderTimeline();
    renderInspector();
    onEventMutated(true);
    toast(interval === 0
      ? `已将 ${evs.length} 个烟花合并为同一发射时间 ${fmtNum(anchor, 2)}s（同组保持同步）`
      : `已按 ${fmtNum(interval, 2)}s 间隔重排 ${groups.length} 组（共 ${evs.length} 发），同组烟花保持同时发射`, "success", 3000);
    return true;
  }
  if (action === "multi-time-shift") {
    const raw = $("#multi-time-shift")?.value;
    const delta = Number(raw);
    if (!Number.isFinite(delta) || Math.abs(delta) < 1e-9) { toast("请输入非零的时间平移量", "error"); return true; }
    pushUndo("批量平移时间", null);
    for (const ev of evs) {
      ev.time = snapTime(Math.max(0, (Number(ev.time) || 0) + delta));
      markEventDirty(ev.id, "time");
    }
    renderTimeline(); renderInspector(); onEventMutated(true);
    toast(`已将 ${evs.length} 个烟花时间平移 ${delta > 0 ? "+" : ""}${fmtNum(delta)}s`, "success", 2200);
    return true;
  }
  return false;
}


// ============================================================================
// Dockable / floating panels (PR-style workspace panels)
// ============================================================================
const DOCK_PANEL_IDS = ["library", "preview", "inspector", "timeline"];
const DOCK_META = {
  library: { icon: "▤", label: "模板与发射点" },
  preview: { icon: "▷", label: "预览监视器" },
  inspector: { icon: "☰", label: "属性检查器" },
  timeline: { icon: "▭", label: "演出时间轴" },
};
const DEFAULT_DOCK_COL_WIDTHS = { library: 264, inspector: 420 };
const COMPACT_DOCK_COL_WIDTHS = { library: 220, inspector: 360 };
const MIN_DOCK_COL_WIDTHS = { library: 200, inspector: 340 };
const MAX_DOCK_COL_WIDTHS = { library: 720, inspector: 900 };
const MIN_PREVIEW_WIDTH = 300;
let dockDrag = null;
let colResizeDrag = null;

function defaultDockState() {
  const out = {};
  for (const name of DOCK_PANEL_IDS) out[name] = { open: true, floating: false, detached: false, x: null, y: null, w: null, h: null };
  return out;
}
function defaultDockColWidth(name) {
  const compact = (window.innerWidth || 1280) <= 1180;
  return compact ? COMPACT_DOCK_COL_WIDTHS[name] : DEFAULT_DOCK_COL_WIDTHS[name];
}
function normalizeColWidths(raw) {
  const out = { library: null, inspector: null };
  if (raw && typeof raw === "object") {
    for (const name of ["library", "inspector"]) {
      if (raw[name] === null || raw[name] === undefined || raw[name] === "") continue;
      const n = Number(raw[name]);
      if (Number.isFinite(n) && n > 0) out[name] = clamp(Math.round(n), MIN_DOCK_COL_WIDTHS[name], MAX_DOCK_COL_WIDTHS[name]);
    }
  }
  return out;
}
function dockBaseWidth(name) {
  const raw = state.colWidths && state.colWidths[name] != null ? state.colWidths[name] : defaultDockColWidth(name);
  return clamp(Math.round(raw), MIN_DOCK_COL_WIDTHS[name], MAX_DOCK_COL_WIDTHS[name]);
}
function dockGridColumnsFor(visible, totalWidth) {
  const W = Math.max(200, Math.round(totalWidth || window.innerWidth || 1200));
  if (!visible.length) return { template: "", libW: 0, inspW: 0 };
  const hasPreview = visible.includes("preview");
  if (visible.length === 1 || !hasPreview) {
    return { template: visible.map(() => "minmax(0,1fr)").join(" "), libW: 0, inspW: 0 };
  }
  const libVisible = visible.includes("library");
  const inspVisible = visible.includes("inspector");
  let libW = libVisible ? dockBaseWidth("library") : 0;
  let inspW = inspVisible ? dockBaseWidth("inspector") : 0;
  // 保证预览区至少有可用宽度；窗口过窄时先收缩较宽的一侧，必要时再压到硬下限
  const minPrev = Math.min(MIN_PREVIEW_WIDTH, Math.max(120, W - (libVisible ? 140 : 0) - (inspVisible ? 220 : 0)));
  let overflow = (libW + inspW) - (W - minPrev);
  if (overflow > 0) {
    const order = [
      { name: "inspector", w: inspW, min: MIN_DOCK_COL_WIDTHS.inspector },
      { name: "library", w: libW, min: MIN_DOCK_COL_WIDTHS.library },
    ].sort((a, b) => b.w - a.w);
    for (const o of order) {
      if (overflow <= 0 || o.w <= 0) continue;
      const cut = Math.min(overflow, Math.max(0, o.w - o.min));
      if (o.name === "inspector") inspW -= cut; else libW -= cut;
      overflow -= cut;
    }
    if (overflow > 0) {
      for (const o of order) {
        if (overflow <= 0) continue;
        const hardMin = o.name === "inspector" ? 240 : 150;
        const cur = o.name === "inspector" ? inspW : libW;
        const cut = Math.min(overflow, Math.max(0, cur - hardMin));
        if (o.name === "inspector") inspW -= cut; else libW -= cut;
        overflow -= cut;
      }
    }
  }
  const template = visible.map((n) => {
    if (n === "preview") return "minmax(0,1fr)";
    return (n === "library" ? libW : inspW) + "px";
  }).join(" ");
  return { template, libW, inspW };
}
function ensureDockSplittersLayer(cols) {
  let layer = document.getElementById("dock-splitters");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "dock-splitters";
    layer.innerHTML = `<div class="dock-splitter" data-splitter="library" title="拖动调整「模板与发射点」面板宽度（双击恢复默认）"></div><div class="dock-splitter" data-splitter="inspector" title="拖动调整「属性检查器」面板宽度（双击恢复默认）"></div>`;
    cols.appendChild(layer);
  }
  return layer;
}
function updateDockSplitters(visible) {
  if (PANEL || !state.dockReady) return;
  const layer = document.getElementById("dock-splitters");
  const cols = document.getElementById("dock-columns");
  if (!layer || !cols) return;
  const rect = cols.getBoundingClientRect();
  const libSplit = layer.querySelector('[data-splitter="library"]');
  const inspSplit = layer.querySelector('[data-splitter="inspector"]');
  const dockedVisible = (name) => !!(state.dock && state.dock[name] && state.dock[name].open && !state.dock[name].floating && !state.dock[name].detached);
  const hasPreview = visible.includes("preview");
  let showLib = false, showInsp = false;
  if (hasPreview && libSplit && dockedVisible("library")) {
    const libEl = dockPanelEl("library");
    if (libEl) {
      const r = libEl.getBoundingClientRect();
      if (r.width > 0) { libSplit.style.left = Math.round(r.right - rect.left) + "px"; showLib = true; }
    }
  }
  if (hasPreview && inspSplit && dockedVisible("preview") && dockedVisible("inspector")) {
    const inspEl = dockPanelEl("inspector");
    if (inspEl) {
      const r = inspEl.getBoundingClientRect();
      if (r.width > 0) { inspSplit.style.left = Math.round(r.left - rect.left) + "px"; showInsp = true; }
    }
  }
  if (libSplit) libSplit.classList.toggle("hidden", !showLib);
  if (inspSplit) inspSplit.classList.toggle("hidden", !showInsp);
  layer.classList.toggle("hidden", !showLib && !showInsp);
}
function applyDockGridColumns(cols, visible) {
  const W = cols.clientWidth || (window.innerWidth || 1200);
  const res = dockGridColumnsFor(visible, W);
  cols.style.gridTemplateColumns = res.template;
  updateDockSplitters(visible);
  return res;
}

function normalizeDockPrefs(raw) {
  const base = defaultDockState();
  if (!raw || typeof raw !== "object" || !raw.panels) return base;
  for (const name of DOCK_PANEL_IDS) {
    const p = raw.panels[name];
    if (!p || typeof p !== "object") continue;
    base[name].open = p.open !== false;
    base[name].floating = !!p.floating;
    base[name].detached = false; // real child/popup windows are not restored across reloads; dock it back instead
    for (const k of ["x", "y", "w", "h"]) {
      const n = Number(p[k]);
      if (p[k] !== null && p[k] !== undefined && Number.isFinite(n)) base[name][k] = n;
    }
  }
  return base;
}
function loadDockPrefs() {
  try {
    const raw = localStorage.getItem(LS_DOCK);
    const parsed = raw ? JSON.parse(raw) : null;
    state.dock = parsed ? normalizeDockPrefs(parsed) : defaultDockState();
    state.colWidths = normalizeColWidths(parsed && parsed.widths);
  } catch (e) {
    state.dock = defaultDockState();
    state.colWidths = normalizeColWidths(null);
  }
}
function saveDockPrefs() {
  if (PANEL || !state.dock || !state.dockReady) return;
  try { localStorage.setItem(LS_DOCK, JSON.stringify({ panels: state.dock, widths: state.colWidths || { library: null, inspector: null } })); } catch (e) { /* ignore */ }
}
const saveDockPrefsDebounced = debounce(() => saveDockPrefs(), 250);
function dockPanelEl(name) {
  return document.querySelector(`[data-dock-panel="${name}"]`);
}
function ensureFloatRect(name) {
  const cfg = state.dock[name];
  if (!cfg) return;
  const vw = Math.max(420, window.innerWidth || 1200);
  const vh = Math.max(320, window.innerHeight || 800);
  const defaults = {
    library: { w: 330, h: Math.min(620, vh - 80) },
    preview: { w: Math.min(980, vw - 80), h: Math.min(620, vh - 100) },
    inspector: { w: Math.min(430, vw - 60), h: Math.min(700, vh - 80) },
    timeline: { w: Math.min(980, vw - 80), h: 300 },
  };
  const d = defaults[name] || { w: 500, h: 400 };
  if (![cfg.w, cfg.h].every((v) => Number.isFinite(v) && v > 0)) {
    cfg.w = Math.max(280, Math.min(d.w, vw - 20));
    cfg.h = Math.max(180, Math.min(d.h, vh - 20));
  } else {
    cfg.w = clamp(cfg.w, 260, Math.max(260, vw - 12));
    cfg.h = clamp(cfg.h, 170, Math.max(170, vh - 12));
  }
  if (![cfg.x, cfg.y].every((v) => Number.isFinite(v))) {
    const idx = Math.max(0, DOCK_PANEL_IDS.indexOf(name));
    cfg.x = Math.round((vw - cfg.w) / 2 + (idx - 1) * 26);
    cfg.y = Math.round((vh - cfg.h) / 2 + (idx - 1) * 22);
  }
  cfg.x = clamp(Math.round(cfg.x), 6, Math.max(6, vw - cfg.w - 6));
  cfg.y = clamp(Math.round(cfg.y), 6, Math.max(6, vh - cfg.h - 6));
}
function placeDockPanel(name) {
  const el = dockPanelEl(name);
  if (!el) return;
  if (name === "timeline") {
    const bottom = $("#dock-bottom");
    if (bottom && el.parentElement !== bottom) bottom.appendChild(el);
    return;
  }
  const cols = $("#dock-columns");
  if (!cols) return;
  const order = ["library", "preview", "inspector"];
  let ref = null;
  for (const other of order.slice(order.indexOf(name) + 1)) {
    const o = dockPanelEl(other);
    if (o && o.parentElement === cols) { ref = o; break; }
  }
  if (el.parentElement !== cols) {
    if (ref) cols.insertBefore(el, ref); else cols.appendChild(el);
  } else if (ref && el.nextElementSibling !== ref) {
    cols.insertBefore(el, ref);
  } else if (!ref && cols.lastElementChild !== el) {
    cols.appendChild(el);
  }
}
function updateDockButtons() {
  if (!state.dock) return;
  for (const btn of $$("[data-dock-action='float'][data-panel]")) {
    const name = btn.dataset.panel;
    const cfg = state.dock[name];
    if (!cfg) continue;
    btn.textContent = cfg.floating ? "⇲" : "⧉";
    btn.title = cfg.floating ? "停靠回主界面" : "独立为窗口（可拖到副屏；若弹窗被拦截则回退为主窗口内浮动）";
    btn.classList.toggle("dock-active", !!cfg.floating);
  }
}
function applyDockLayout(opts = {}) {
  if (PANEL || !state.dock) return;
  const skipSave = !!opts.skipSave;
  const cols = $("#dock-columns");
  const bottom = $("#dock-bottom");
  const floatLayer = $("#float-layer");
  if (!cols || !bottom || !floatLayer) return;
  state.dockApplying = true;
  for (const name of DOCK_PANEL_IDS) {
    const cfg = state.dock[name];
    const el = dockPanelEl(name);
    if (!el || !cfg) continue;
    if (cfg.open && cfg.detached) {
      el.classList.remove("floating");
      placeDockPanel(name);
      el.style.left = "";
      el.style.top = "";
      el.style.width = "";
      el.style.height = "";
      el.style.zIndex = "";
      el.classList.add("dock-hidden");
      el.style.display = "none";
    } else if (cfg.open && cfg.floating) {
      if (el.parentElement !== floatLayer) floatLayer.appendChild(el);
      el.classList.add("floating");
      el.classList.remove("dock-hidden");
      ensureFloatRect(name);
      el.style.display = "flex";
      el.style.left = cfg.x + "px";
      el.style.top = cfg.y + "px";
      el.style.width = cfg.w + "px";
      el.style.height = cfg.h + "px";
      el.style.zIndex = String(85 + Math.max(0, DOCK_PANEL_IDS.indexOf(name)));
    } else {
      el.classList.remove("floating");
      placeDockPanel(name);
      el.style.left = "";
      el.style.top = "";
      el.style.width = "";
      el.style.height = "";
      el.style.zIndex = "";
      if (cfg.open) {
        el.classList.remove("dock-hidden");
        el.style.display = "flex";
      } else {
        el.classList.add("dock-hidden");
        el.style.display = "none";
      }
    }
  }
  const visible = ["library", "preview", "inspector"].filter((n) => state.dock[n].open && !state.dock[n].floating && !state.dock[n].detached);
  cols.style.display = visible.length ? "grid" : "none";
  ensureDockSplittersLayer(cols);
  if (visible.length) {
    applyDockGridColumns(cols, visible);
  } else {
    updateDockSplitters(visible);
  }
  const tlDock = state.dock.timeline.open && !state.dock.timeline.floating && !state.dock.timeline.detached;
  bottom.style.display = tlDock ? "flex" : "none";
  const empty = $("#dock-empty");
  if (empty) empty.classList.toggle("hidden", !(visible.length === 0 && !tlDock));
  if (tlDock) applyTimelineHeight();
  updateDockButtons();
  renderDockManager();
  state.dockApplying = false;
  if (!skipSave) saveDockPrefs();
  if (previewCanvas && previewCtx) {
    requestAnimationFrame(() => {
      try { drawPreviewFrame(); } catch (e) { /* ignore */ }
    });
  }
}
function renderDockManager() {
  const list = $("#dock-manager-list");
  if (!list || !state.dock) return;
  list.innerHTML = DOCK_PANEL_IDS.map((name) => {
    const cfg = state.dock[name];
    const meta = DOCK_META[name];
    const status = !cfg.open ? "已关闭" : (cfg.detached ? "独立窗口中" : (cfg.floating ? "窗口内浮动中" : "已停靠"));
    const cls = !cfg.open ? "closed" : (cfg.detached || cfg.floating ? "floating" : "");
    let btns = "";
    if (!cfg.open) {
      btns = `<button data-dock-mgr-action="open" data-panel="${name}">打开</button><button data-dock-mgr-action="float" data-panel="${name}">独立窗口打开</button>`;
    } else if (cfg.detached || cfg.floating) {
      btns = `<button data-dock-mgr-action="dock" data-panel="${name}">⇲ 停靠回主界面</button><button data-dock-mgr-action="close" data-panel="${name}">关闭</button>`;
    } else {
      btns = `<button data-dock-mgr-action="float" data-panel="${name}">⧉ 独立窗口</button><button data-dock-mgr-action="close" data-panel="${name}">关闭</button>`;
    }
    return `<div class="dock-manager-row" data-dock-row="${name}">
      <span class="name">${meta.icon} ${escapeHtml(meta.label)}</span>
      <span class="state ${cls}">${status}</span>
      <span class="dock-manager-btns">${btns}</span>
    </div>`;
  }).join("");
}
function openDockManager() {
  const m = $("#modal-windows");
  if (!m) return;
  renderDockManager();
  m.classList.remove("hidden");
}
function toggleFloatPanel(name) {
  if (!state.dock || !state.dock[name]) return;
  const cfg = state.dock[name];
  const meta = DOCK_META[name];
  if (!cfg.open) { cfg.open = true; cfg.floating = true; }
  else cfg.floating = !cfg.floating;
  if (cfg.floating) {
    ensureFloatRect(name);
    state.topDockZ = Math.max(90, state.topDockZ || 90) + 1;
  }
  applyDockLayout();
  toast(cfg.floating ? `「${meta.label}」已浮动：拖动标题栏移动、拖右下角缩放；点 ⇲ 停靠回主界面` : `「${meta.label}」已停靠回主界面`, "", 2400);
}
function setPanelFloating(name, floating) {
  if (!state.dock || !state.dock[name]) return;
  const cfg = state.dock[name];
  cfg.open = true;
  cfg.floating = !!floating;
  if (cfg.floating) ensureFloatRect(name);
  applyDockLayout();
  if (cfg.floating) toast(`「${DOCK_META[name].label}」已浮动，可在标题栏点 ⇲ 或到面板管理停靠回来`, "", 2200);
}
function setPanelOpen(name, open) {
  if (!state.dock || !state.dock[name]) return;
  state.dock[name].open = !!open;
  if (!open) state.dock[name].floating = false;
  applyDockLayout();
}
function resetDockLayout() {
  state.dock = defaultDockState();
  state.colWidths = normalizeColWidths(null);
  applyDockLayout();
  toast("已恢复默认四面板布局与面板宽度", "success", 2000);
}
function handleDockManagerAction(action, name) {
  if (!state.dock || !state.dock[name]) return;
  const cfg = state.dock[name];
  if (action === "open") {
    if (cfg.detached) dockDetachedPanel(name, { open: true });
    else setPanelOpen(name, true);
  } else if (action === "close") {
    if (cfg.detached) dockDetachedPanel(name, { open: false, toast: false });
    else setPanelOpen(name, false);
  } else if (action === "float") {
    detachPanelToWindow(name);
  } else if (action === "dock") {
    if (cfg.detached) dockDetachedPanel(name, { open: true });
    else setPanelFloating(name, false);
  }
}
function dockDragStart(e) {
  if (PANEL || !state.dockReady || !(e.target instanceof HTMLElement)) return;
  if (e.target.closest("button, input, select, textarea, a, label")) return;
  const handle = e.target.closest("[data-dock-handle]");
  if (!handle) return;
  const panel = handle.closest("[data-dock-panel]");
  if (!panel || !panel.classList.contains("floating")) return;
  const name = panel.dataset.dockPanel;
  const cfg = state.dock[name];
  if (!cfg) return;
  const r = panel.getBoundingClientRect();
  dockDrag = { name, panel, startX: e.clientX, startY: e.clientY, origX: r.left, origY: r.top, w: r.width, h: r.height };
  cfg.x = Math.round(r.left); cfg.y = Math.round(r.top); cfg.w = Math.round(r.width); cfg.h = Math.round(r.height);
  state.topDockZ = Math.max(90, state.topDockZ || 90) + 1;
  panel.style.zIndex = String(state.topDockZ);
  try { panel.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  e.preventDefault();
}
function dockDragMove(e) {
  if (!dockDrag) return;
  const dx = e.clientX - dockDrag.startX, dy = e.clientY - dockDrag.startY;
  const maxX = Math.max(6, (window.innerWidth || 1200) - dockDrag.w - 6);
  const maxY = Math.max(6, (window.innerHeight || 800) - 36);
  const x = clamp(Math.round(dockDrag.origX + dx), 6, maxX);
  const y = clamp(Math.round(dockDrag.origY + dy), 6, maxY);
  dockDrag.panel.style.left = x + "px";
  dockDrag.panel.style.top = y + "px";
  const cfg = state.dock[dockDrag.name];
  if (cfg) { cfg.x = x; cfg.y = y; }
}
function dockDragEnd() {
  if (!dockDrag) return;
  const d = dockDrag;
  dockDrag = null;
  const cfg = state.dock[d.name];
  const r = d.panel.getBoundingClientRect();
  if (cfg) {
    cfg.x = Math.round(r.left);
    cfg.y = Math.round(r.top);
    cfg.w = Math.round(r.width);
    cfg.h = Math.round(r.height);
  }
  saveDockPrefs();
}
function dockDoubleClick(e) {
  if (PANEL || !state.dockReady || !(e.target instanceof HTMLElement)) return;
  if (e.target.closest("button, input, select, textarea, a, label")) return;
  const handle = e.target.closest("[data-dock-handle]");
  if (!handle) return;
  const panel = handle.closest("[data-dock-panel]");
  if (!panel) return;
  const name = panel.dataset.dockPanel;
  const cfg = state.dock && state.dock[name];
  if (cfg && cfg.detached) dockDetachedPanel(name, { open: true });
  else if (cfg && cfg.floating) setPanelFloating(name, false);
  else detachPanelToWindow(name);
}
function dockActionClick(e) {
  if (PANEL || !state.dockReady || !(e.target instanceof HTMLElement)) return;
  const btn = e.target.closest("[data-dock-action]");
  if (!btn) return;
  const action = btn.dataset.dockAction;
  const name = btn.dataset.panel;
  if (action === "float" && name) {
    e.preventDefault();
    const cfg = state.dock[name];
    if (cfg && cfg.detached) dockDetachedPanel(name, { open: true });
    else if (cfg && cfg.floating) setPanelFloating(name, false);
    else detachPanelToWindow(name);
  } else if (action === "close" && name) {
    e.preventDefault();
    setPanelOpen(name, false);
    toast(`已关闭「${DOCK_META[name].label}」面板，可在顶栏「面板」重新打开`, "", 2200);
  } else if (action === "reset") {
    e.preventDefault();
    resetDockLayout();
  } else if (action === "open-manager") {
    e.preventDefault();
    openDockManager();
  }
}
function dockDockedColumnsVisible() {
  return ["library", "preview", "inspector"].filter((n) => state.dock && state.dock[n] && state.dock[n].open && !state.dock[n].floating && !state.dock[n].detached);
}
function dockSplitterPointerDown(e) {
  if (PANEL || !state.dockReady || !(e.target instanceof HTMLElement)) return;
  const sp = e.target.closest(".dock-splitter");
  if (!sp) return;
  const name = sp.dataset.splitter;
  if (name !== "library" && name !== "inspector") return;
  const visible = dockDockedColumnsVisible();
  if (!visible.includes("preview") || !visible.includes(name)) return;
  const cols = document.getElementById("dock-columns");
  const panelEl = dockPanelEl(name);
  if (!cols || !panelEl) return;
  const r = panelEl.getBoundingClientRect();
  if (!(r.width > 0)) return;
  e.preventDefault();
  e.stopPropagation();
  colResizeDrag = { name, startX: e.clientX, startW: r.width, pointerId: e.pointerId, sp, cols, visible };
  sp.classList.add("dragging");
  document.body.classList.add("dock-col-resizing");
  try { sp.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
}
function dockSplitterPointerMove(e) {
  if (!colResizeDrag) return;
  const d = colResizeDrag;
  const W = d.cols.clientWidth || (window.innerWidth || 1200);
  const cur = dockGridColumnsFor(d.visible, W);
  const otherName = d.name === "library" ? "inspector" : "library";
  const otherW = d.visible.includes(otherName) ? (otherName === "inspector" ? cur.inspW : cur.libW) : 0;
  const maxAllowed = Math.min(MAX_DOCK_COL_WIDTHS[d.name], W - MIN_PREVIEW_WIDTH - otherW);
  const maxW = Math.max(MIN_DOCK_COL_WIDTHS[d.name], maxAllowed);
  const dx = e.clientX - d.startX;
  const raw = d.name === "library" ? d.startW + dx : d.startW - dx;
  const nw = clamp(Math.round(raw), MIN_DOCK_COL_WIDTHS[d.name], maxW);
  if (!state.colWidths) state.colWidths = { library: null, inspector: null };
  state.colWidths[d.name] = nw;
  applyDockGridColumns(d.cols, d.visible);
  if (previewCanvas && previewCtx) {
    requestAnimationFrame(() => { try { drawPreviewFrame(); } catch (err) { /* ignore */ } });
  }
}
function dockSplitterPointerUp() {
  if (!colResizeDrag) return;
  const d = colResizeDrag;
  colResizeDrag = null;
  d.sp.classList.remove("dragging");
  document.body.classList.remove("dock-col-resizing");
  saveDockPrefs();
}
function dockSplitterDoubleClick(e) {
  if (PANEL || !state.dockReady || !(e.target instanceof HTMLElement)) return;
  const sp = e.target.closest(".dock-splitter");
  if (!sp) return;
  const name = sp.dataset.splitter;
  if (name !== "library" && name !== "inspector") return;
  e.preventDefault();
  if (!state.colWidths) state.colWidths = { library: null, inspector: null };
  state.colWidths[name] = null;
  applyDockLayout();
  saveDockPrefs();
  toast(`「${DOCK_META[name].label}」宽度已恢复默认`, "", 1600);
}
function initDockPanels() {
  if (PANEL) return;
  loadDockPrefs();
  state.dockReady = true;
  applyDockLayout({ skipSave: true });
  document.addEventListener("click", dockActionClick);
  document.addEventListener("pointerdown", dockDragStart);
  document.addEventListener("pointerdown", dockSplitterPointerDown);
  document.addEventListener("dblclick", dockDoubleClick);
  document.addEventListener("dblclick", dockSplitterDoubleClick);
  window.addEventListener("pointermove", dockDragMove);
  window.addEventListener("pointermove", dockSplitterPointerMove);
  window.addEventListener("pointerup", dockDragEnd);
  window.addEventListener("pointerup", dockSplitterPointerUp);
  window.addEventListener("pointercancel", dockDragEnd);
  window.addEventListener("pointercancel", dockSplitterPointerUp);
  setInterval(() => {
    if (PANEL || !state.dockWindows || !state.dock) return;
    for (const [name, win] of Object.entries(state.dockWindows)) {
      if (win && win.closed) {
        delete state.dockWindows[name];
        if (state.dock[name] && state.dock[name].detached) window.__onDetachedPanelClosed(name);
      }
    }
  }, 700);
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver((entries) => {
      if (state.dockApplying || dockDrag || PANEL) return;
      let changed = false;
      for (const en of entries) {
        const el = en.target;
        if (!el || !el.classList || !el.classList.contains("floating")) continue;
        const name = el.dataset.dockPanel;
        const cfg = state.dock && state.dock[name];
        if (!cfg || !cfg.floating) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const nx = Math.round(r.left), ny = Math.round(r.top), nw = Math.round(r.width), nh = Math.round(r.height);
        if (cfg.x !== nx || cfg.y !== ny || cfg.w !== nw || cfg.h !== nh) {
          cfg.x = nx; cfg.y = ny; cfg.w = nw; cfg.h = nh;
          changed = true;
        }
      }
      if (changed) saveDockPrefsDebounced();
    });
    for (const name of DOCK_PANEL_IDS) {
      const el = dockPanelEl(name);
      if (el) ro.observe(el);
    }
  }
}


// ============================================================================
// Clean show preview (full-screen overlay + standalone ?panel=show page)
// ============================================================================
let showCanvas = null, showCtx = null, showW = 0, showH = 0;

function showLayerEl() { return $("#show-layer"); }
function isShowActive() { return PANEL === "show" || !!state.showActive; }
function showEndTime() {
  const dur = state.resolved ? Number(state.resolved.duration) || 0 : 0;
  const hasActions = !!(state.resolved && Array.isArray(state.resolved.actions) && state.resolved.actions.length);
  return hasActions ? Math.max(1.5, dur + 3.0) : Math.max(1.0, dur + 0.5);
}
function chooseShowView() {
  if (state.viewMode && state.viewMode !== "xy") return state.viewMode;
  const pts = [];
  for (const p of (state.project?.launch_points || [])) pts.push(coordVec3(p.pos, [0, 64, 0]));
  for (const ev of (state.project?.events || [])) {
    if (ev.enabled === false) continue;
    pts.push(coordVec3(ev.start, [0, 64, 0]));
    pts.push(coordVec3(ev.end, [0, 110, 0]));
  }
  if (pts.length >= 2) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
    }
    if ((maxZ - minZ) > Math.max(4, (maxX - minX) * 1.4)) return "zy";
  }
  return "xy";
}
function resizeShowCanvas() {
  if (!showCanvas) return;
  const layer = showLayerEl();
  const r = layer ? layer.getBoundingClientRect() : null;
  const dpr = window.devicePixelRatio || 1;
  showW = Math.max(50, Math.floor((r && r.width) || window.innerWidth || 800));
  showH = Math.max(50, Math.floor((r && r.height) || window.innerHeight || 600));
  showCanvas.width = Math.round(showW * dpr);
  showCanvas.height = Math.round(showH * dpr);
  showCanvas.style.width = showW + "px";
  showCanvas.style.height = showH + "px";
}
function computeShowProjection() {
  const W = showW, H = showH;
  const ax = viewAxes(state.showViewMode);
  const { h, v } = ax;
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  let any = false;
  const addPt = (p) => {
    const u = Number(p[h]) || 0;
    const w = Number(p[v]) || 0;
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, w); vMax = Math.max(vMax, w);
  };
  if (state.resolved) {
    for (const ev of state.resolved.events) {
      addPt(ev.start); addPt(ev.end);
      any = true;
    }
    for (const a of state.resolved.actions) {
      if (a.type !== "burst") continue;
      const p = a.params || {}, pv = a.preview || {}, pos = a.pos;
      if (pv.type === "helix") {
        const ticks = clamp(Number(p.duration_ticks || 60), 1, 600);
        addPt([pos[0], pos[1] + Number(p.rise_speed || 1.5) * ticks, pos[2]]);
      }
      if (pv.type === "beam") {
        const beamExt = beamPreviewExtent(p);
        addPt(axisVec(h, v, Number(pos[h]) + beamExt, Number(pos[v]) + beamExt));
        addPt(axisVec(h, v, Number(pos[h]) - beamExt, Number(pos[v]) - beamExt));
        continue;
      }
      let ext = 9;
      if (pv.type && String(pv.type).startsWith("shape")) ext = Number(p.size || 8) / 2 + 1;
      if (pv.type === "spray") ext = 13;
      addPt(axisVec(h, v, Number(pos[h]) + ext, Number(pos[v]) + ext * 0.7));
      addPt(axisVec(h, v, Number(pos[h]) - ext, Number(pos[v]) - ext * 0.7));
    }
  }
  if (!any) {
    const d = (state.project && state.project.defaults) || { start: [0, 64, 0], end: [0, 110, 0] };
    addPt(d.start); addPt(d.end);
  }
  const spanU = Math.max(16, uMax - uMin);
  const spanV = Math.max(16, vMax - vMin);
  const marginU = spanU * 0.10 + 5;
  const marginV = spanV * 0.10 + 5;
  uMin -= marginU; uMax += marginU; vMin -= marginV; vMax += marginV;
  const cu = (uMin + uMax) / 2, cv = (vMin + vMax) / 2;
  const topPad = 22, bottomPad = 72, sidePad = 22;
  const usableW = Math.max(40, W - sidePad * 2);
  const usableH = Math.max(40, H - topPad - bottomPad);
  const scaleBase = Math.min(usableW / (uMax - uMin), usableH / (vMax - vMin));
  const scale = Math.max(0.2, scaleBase);
  const cx = W / 2, cy = topPad + usableH / 2;
  const toScreen = (x, y, z) => {
    const p = [x, y, z];
    return [cx + (p[h] - cu) * scale, cy - (p[v] - cv) * scale];
  };
  return { toScreen, scale, cu, cv, W, H, mode: state.showViewMode, h, v, labels: ax.labels, zoomFactor: 1.08, clean: true };
}
function drawCleanFlightTrails(ctx, proj) {
  if (!state.resolved) return;
  const now = state.currentTime;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const ev of state.resolved.events) {
    if (ev.flight_mode === "none") continue;
    const lt = ev.launch_tick / 20;
    const bt = ev.burst_tick / 20;
    if (now < lt || now > bt + 0.12) continue;
    const fracNow = clamp((now - lt) / Math.max(0.001, bt - lt), 0, 1);
    const N = ev.flight_mode === "launchspark" ? 9 : 13;
    const step = ev.flight_mode === "launchspark" ? 0.020 : 0.016;
    const c1 = hexToRgb((ev.flight && ev.flight.color1) || "#FFFFFF");
    const c2 = hexToRgb((ev.flight && ev.flight.color2) || "#FFD166");
    for (let k = 1; k <= N; k++) {
      const f = fracNow - k * step;
      if (f < 0) continue;
      const pos = flightCurvePoint({ start: ev.start, end: ev.end, params: ev.flight }, f, ev.flight_mode);
      const [sx, sy] = proj.toScreen(pos[0], pos[1], pos[2]);
      const t = k / (N + 1);
      const col = lerpRgb(c1, c2, t);
      const alpha = Math.pow(1 - t, 1.4) * 0.62;
      ctx.fillStyle = rgbToCss(col, alpha);
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.7, 3.6 * (1 - t)), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
function drawShowFrame() {
  if (!showCtx || showW <= 0 || showH <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  showCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = showW, H = showH;
  const bg = showCtx.createRadialGradient(W * 0.5, H * 0.42, 20, W * 0.5, H * 0.45, Math.max(W, H) * 0.78);
  bg.addColorStop(0, "#0b1224");
  bg.addColorStop(0.55, "#050812");
  bg.addColorStop(1, "#010207");
  showCtx.fillStyle = bg;
  showCtx.fillRect(0, 0, W, H);
  if (!state.resolved) return;
  const proj = computeShowProjection();
  drawCleanFlightTrails(showCtx, proj);
  drawParticles(showCtx, proj);
}
function wakeShowControls(forceShow = false) {
  const layer = showLayerEl();
  if (!layer) return;
  layer.classList.remove("show-idle");
  if (state.showIdleTimer) { clearTimeout(state.showIdleTimer); state.showIdleTimer = null; }
  if (!forceShow && isShowActive() && state.playing) {
    state.showIdleTimer = setTimeout(() => {
      const l = showLayerEl();
      if (l && isShowActive() && state.playing) l.classList.add("show-idle");
    }, 2400);
  }
}
function updateShowUI() {
  if (!isShowActive()) return;
  const end = showEndTime();
  const t = clamp(state.currentTime, 0, end);
  // 固定两位小数 + 固定宽度，避免时间文本宽度随尾随零变化导致控制条抖动
  const timeEl = $("#show-time");
  if (timeEl) {
    const txt = `${t.toFixed(2)}s / ${end.toFixed(2)}s`;
    if (timeEl.textContent !== txt) timeEl.textContent = txt;
  }
  const prog = $("#show-progress");
  if (prog && !state.showScrubbing) {
    const val = String(Math.round((t / Math.max(0.001, end)) * 1000));
    if (prog.value !== val) prog.value = val;
  }
  const playBtn = $("#show-play");
  if (playBtn) {
    const txt = state.playing ? "‖" : (t >= end - 0.05 ? "↺" : "▶");
    if (playBtn.textContent !== txt) playBtn.textContent = txt;
  }
  const loopEl = $("#show-loop");
  if (loopEl && loopEl.checked !== !!state.showLoop) loopEl.checked = !!state.showLoop;
  const viewEl = $("#show-view");
  if (viewEl && document.activeElement !== viewEl && viewEl.value !== state.showViewMode) viewEl.value = state.showViewMode;
}
function startShowPlayback(reset = true) {
  if (!isShowActive()) return;
  state.showScrubbing = false;
  if (reset) { state.currentTime = 0; state.particles = []; }
  state.lastTs = 0;
  state.playing = true;
  state.playbackRole = "driver";
  state.lastPauseTs = 0;
  state.lastDriverMsgTs = 0;
  state.showStarted = true;
  state.showPendingAutoplay = false;
  resizeShowCanvas();
  syncPlayButton();
  updateShowUI();
  wakeShowControls(false);
  broadcastPlayback(true, true);
}
function pauseShowPlayback() {
  state.playing = false;
  state.playbackRole = "idle";
  state.lastPauseTs = Date.now();
  state.lastDriverMsgTs = 0;
  syncPlayButton();
  updateShowUI();
  wakeShowControls(true);
  broadcastPlayback(true, false);
}
function restartShowPlayback() {
  state.currentTime = 0;
  state.particles = [];
  state.showScrubbing = false;
  state.lastTs = 0;
  state.playing = true;
  state.playbackRole = "driver";
  state.lastPauseTs = 0;
  state.showStarted = true;
  syncPlayButton();
  updateShowUI();
  wakeShowControls(false);
  broadcastPlayback(true, true);
}
function toggleShowPlay() {
  if (state.showScrubbing) state.showScrubbing = false;
  if (state.playing) { pauseShowPlayback(); return; }
  if (state.currentTime >= showEndTime() - 0.05) { state.currentTime = 0; state.particles = []; }
  state.lastTs = 0;
  state.playing = true;
  state.playbackRole = "driver";
  state.lastPauseTs = 0;
  state.showStarted = true;
  syncPlayButton();
  updateShowUI();
  wakeShowControls(false);
  broadcastPlayback(true, true);
}
function seekShow(t) {
  const end = showEndTime();
  state.currentTime = clamp(Number(t) || 0, 0, end);
  state.particles = [];
  updateShowUI();
  try { drawShowFrame(); } catch (e) { /* ignore */ }
  updatePlayheadUI();
  updatePreviewInfo();
  if (state.playbackRole === "driver" && state.playing) broadcastPlayback(true, false);
}
function toggleShowFullscreen() {
  const layer = showLayerEl();
  if (!layer) return;
  try {
    if (!document.fullscreenElement) {
      if (layer.requestFullscreen) layer.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  } catch (e) { /* ignore */ }
}
function popoutShowPage() {
  const u = new URL(location.href);
  u.search = "?panel=show";
  u.hash = "";
  const dApi = desktopApi();
  if (dApi && dApi.open_external) {
    dApi.open_external(u.toString());
    toast("已在独立页面打开纯净演出预览", "success", 2600);
    return;
  }
  let w = null;
  try { w = window.open(u.toString(), "dfstudio_show_preview", "popup=yes,width=1400,height=880,resizable=yes"); } catch (e) { w = null; }
  if (!w) toast("无法打开独立预览页面：请允许本站弹窗后再试", "error", 3200);
}
function openShowPreview() {
  if (PANEL) return;
  const layer = showLayerEl();
  if (!layer) return;
  state.showPrev = { time: state.currentTime };
  state.showActive = true;
  state.showMode = "overlay";
  state.showViewMode = chooseShowView();
  state.showLoop = false;
  state.showPendingAutoplay = false;
  state.showScrubbing = false;
  const loopEl = $("#show-loop");
  if (loopEl) loopEl.checked = false;
  layer.classList.remove("hidden", "show-idle");
  document.body.classList.add("show-overlay-open");
  resizeShowCanvas();
  requestAnimationFrame(() => { try { resizeShowCanvas(); } catch (e) { /* ignore */ } });
  if (state.resolved) {
    startShowPlayback(true);
  } else {
    state.currentTime = 0;
    state.particles = [];
    state.playing = false;
    state.showPendingAutoplay = true;
    updateShowUI();
    scheduleResolve();
  }
}
function closeShowPreview() {
  if (!isShowActive()) return;
  const wasPage = PANEL === "show";
  const layer = showLayerEl();
  if (state.showIdleTimer) { clearTimeout(state.showIdleTimer); state.showIdleTimer = null; }
  state.playing = false;
  state.playbackRole = "idle";
  state.lastPauseTs = Date.now();
  state.particles = [];
  state.showActive = false;
  state.showMode = "";
  state.showPendingAutoplay = false;
  state.showScrubbing = false;
  document.body.classList.remove("show-overlay-open");
  if (layer) { layer.classList.add("hidden"); layer.classList.remove("show-idle"); }
  syncPlayButton();
  broadcastPlayback(true, false);
  if (wasPage) {
    const u = new URL(location.href);
    u.search = "";
    u.hash = "";
    location.href = u.toString();
    return;
  }
  if (state.showPrev) {
    state.currentTime = Number.isFinite(Number(state.showPrev.time)) ? Number(state.showPrev.time) : 0;
    state.showPrev = null;
  }
  updatePlayheadUI();
  updatePreviewInfo();
  try { drawPreviewFrame(); } catch (e) { /* ignore */ }
}
function initShowPlayer() {
  const layer = showLayerEl();
  showCanvas = $("#show-canvas");
  if (!layer || !showCanvas) return;
  showCtx = showCanvas.getContext("2d");
  const bind = (id, evt, fn) => { const el = $("#" + id); if (el) el.addEventListener(evt, fn); };
  bind("show-play", "click", toggleShowPlay);
  bind("show-restart", "click", restartShowPlayback);
  const showProg = $("#show-progress");
  if (showProg) {
    const endScrub = () => {
      if (!state.showScrubbing) return;
      state.showScrubbing = false;
      updateShowUI();
      if (state.playbackRole === "driver" && state.playing) broadcastPlayback(true, false);
    };
    showProg.addEventListener("pointerdown", () => {
      state.showScrubbing = true;
      state.particles = [];
      wakeShowControls(false);
    });
    showProg.addEventListener("input", (e) => {
      const v = Number(e.target.value) || 0;
      seekShow((v / 1000) * showEndTime());
    });
    showProg.addEventListener("change", endScrub);
    window.addEventListener("pointerup", endScrub);
    window.addEventListener("pointercancel", endScrub);
    window.addEventListener("blur", endScrub);
  }
  bind("show-loop", "change", (e) => { state.showLoop = !!e.target.checked; });
  bind("show-view", "change", (e) => { state.showViewMode = e.target.value; try { drawShowFrame(); } catch (err) { /* ignore */ } updateShowUI(); });
  bind("show-popout", "click", popoutShowPage);
  bind("show-fullscreen", "click", toggleShowFullscreen);
  bind("show-exit", "click", closeShowPreview);
  bind("show-canvas", "click", toggleShowPlay);
  layer.addEventListener("pointermove", () => wakeShowControls(false));
  window.addEventListener("resize", () => { if (isShowActive()) resizeShowCanvas(); });
  document.addEventListener("fullscreenchange", () => { if (isShowActive()) resizeShowCanvas(); });
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => { if (isShowActive()) resizeShowCanvas(); });
    ro.observe(layer);
  }
  if (PANEL === "show") {
    state.showActive = true;
    state.showMode = "page";
    state.showViewMode = chooseShowView();
    layer.classList.remove("hidden");
    state.currentTime = 0;
    state.particles = [];
    state.playing = false;
    state.showPendingAutoplay = true;
    resizeShowCanvas();
    updateShowUI();
  }
}


// ============================================================================
// Independent panel windows (detach to real OS/popup windows, movable to other monitors)
// ============================================================================
function panelWindowUrl(name) {
  const u = new URL(location.href);
  u.search = "?panel=" + encodeURIComponent(name) + "&detached=1";
  u.hash = "";
  return u.toString();
}
async function detachPanelToWindow(name) {
  if (!state.dock || !state.dock[name]) return;
  const cfg = state.dock[name];
  const meta = DOCK_META[name];
  if (cfg.detached) return;
  cfg.open = true;
  const sw = Math.max(800, Number(window.screen && window.screen.availWidth) || 1600);
  const sh = Math.max(600, Number(window.screen && window.screen.availHeight) || 900);
  const sx = Number.isFinite(window.screen && window.screen.availLeft) ? window.screen.availLeft : 0;
  const sy = Number.isFinite(window.screen && window.screen.availTop) ? window.screen.availTop : 0;
  const sizes = {
    library: { w: 360, h: Math.min(720, sh - 80) },
    preview: { w: Math.min(1020, sw - 80), h: Math.min(660, sh - 100) },
    inspector: { w: 440, h: Math.min(780, sh - 80) },
    timeline: { w: Math.min(1080, sw - 80), h: 340 },
  };
  const size = sizes[name] || { w: 800, h: 600 };
  const w = Math.max(320, Math.min(size.w, sw - 20));
  const h = Math.max(220, Math.min(size.h, sh - 20));
  const baseX = Number.isFinite(window.screenX) ? window.screenX : sx;
  const baseY = Number.isFinite(window.screenY) ? window.screenY : sy;
  const winX = Math.max(sx + 10, Math.round(baseX + Math.max(20, ((window.outerWidth || 1500) - w) * 0.5)));
  const winY = Math.max(sy + 10, Math.round(baseY + 60));
  const url = panelWindowUrl(name);
  const dApi = desktopApi();
  if (dApi && dApi.open_panel_window) {
    try {
      const res = await dApi.open_panel_window(name, url, winX, winY, Math.round(w), Math.round(h));
      if (res && res.ok) {
        cfg.open = true;
        cfg.floating = false;
        cfg.detached = true;
        cfg.winName = null;
        applyDockLayout();
        toast(`「${meta.label}」已独立为窗口，可直接拖到副屏或其它显示器；在窗口内点「⇲ 停靠回主界面」即可放回`, "success", 3800);
        return;
      }
      toast("打开独立面板窗口失败: " + ((res && res.error) || "未知错误"), "error", 4200);
      return;
    } catch (err) {
      toast("打开独立面板窗口失败: " + (err && err.message ? err.message : String(err)), "error", 4200);
      return;
    }
  }
  // browser: open a real popup window (can be moved to another monitor by its title bar)
  let win = null;
  try {
    const feat = `popup=yes,width=${Math.round(w)},height=${Math.round(h)},left=${winX},top=${winY},resizable=yes,scrollbars=yes`;
    win = window.open(url, "dfstudio_panel_" + name, feat);
  } catch (e) { win = null; }
  if (!win) {
    // popup blocked -> keep previous in-app floating fallback so panel can still be used
    cfg.open = true;
    cfg.floating = true;
    cfg.detached = false;
    ensureFloatRect(name);
    applyDockLayout();
    toast("浏览器拦截了独立窗口，已回退为主窗口内浮动面板（允许本站弹窗后可重试独立窗口）", "error", 4200);
    return;
  }
  if (!state.dockWindows) state.dockWindows = {};
  state.dockWindows[name] = win;
  cfg.open = true;
  cfg.floating = false;
  cfg.detached = true;
  cfg.winName = "dfstudio_panel_" + name;
  applyDockLayout();
  toast(`「${meta.label}」已独立为窗口，可直接拖到副屏或其它显示器；在窗口内点「⇲ 停靠回主界面」即可放回`, "success", 3800);
}
function dockDetachedPanel(name, opts = {}) {
  const cfg = state.dock && state.dock[name];
  if (!cfg) return;
  const wasDetached = !!cfg.detached;
  const isOpen = opts.open !== false;
  cfg.detached = false;
  cfg.floating = false;
  cfg.open = isOpen;
  cfg.winName = null;
  if (wasDetached) {
    const dApi = desktopApi();
    if (dApi && dApi.close_panel_window) {
      try {
        const r = dApi.close_panel_window(name);
        if (r && typeof r.catch === "function") r.catch(() => {});
      } catch (e) { /* ignore */ }
    } else if (state.dockWindows && state.dockWindows[name]) {
      try { if (!state.dockWindows[name].closed) state.dockWindows[name].close(); } catch (e) { /* ignore */ }
      delete state.dockWindows[name];
    }
  }
  applyDockLayout();
  if (opts.toast !== false && isOpen) toast(`「${DOCK_META[name].label}」已停靠回主界面`, "", 1800);
}
window.__dockPanelFromWindow = function (name) {
  if (PANEL) return;
  const cfg = state.dock && state.dock[name];
  if (!cfg) return;
  if (!cfg.detached && !cfg.floating) return;
  cfg.detached = false;
  cfg.floating = false;
  cfg.open = true;
  cfg.winName = null;
  if (state.dockWindows && state.dockWindows[name]) {
    try { if (!state.dockWindows[name].closed) state.dockWindows[name].close(); } catch (e) { /* ignore */ }
    delete state.dockWindows[name];
  }
  applyDockLayout();
  toast(`「${DOCK_META[name].label}」已停靠回主界面`, "", 1800);
};
window.__onDetachedPanelClosed = function (name) {
  if (PANEL) return;
  const cfg = state.dock && state.dock[name];
  if (!cfg || !cfg.detached) return;
  cfg.detached = false;
  cfg.floating = false;
  cfg.open = false;
  cfg.winName = null;
  if (state.dockWindows) delete state.dockWindows[name];
  applyDockLayout();
  toast(`「${DOCK_META[name].label}」独立窗口已关闭，可在顶栏「面板」重新打开`, "", 2600);
};
function initDetachedPanelChrome() {
  if (!PANEL || PANEL === "show") return;
  let params = null;
  try { params = new URLSearchParams(location.search); } catch (e) { params = null; }
  if (!params || params.get("detached") !== "1") return;
  if (document.getElementById("detached-panel-bar")) return;
  const meta = DOCK_META[PANEL] || { icon: "▢", label: PANEL };
  document.body.classList.add("detached-panel");
  const bar = document.createElement("div");
  bar.id = "detached-panel-bar";
  bar.innerHTML = `<span class="detached-title">${escapeHtml(meta.icon)} ${escapeHtml(meta.label)} — 独立面板窗口</span><span class="spacer"></span>` +
    `<button id="detached-dock-back" class="small primary" title="停靠回主界面">⇲ 停靠回主界面</button>` +
    `<button id="detached-close" class="small" title="关闭面板窗口">✕</button>`;
  document.body.appendChild(bar);
  const dockBtn = document.getElementById("detached-dock-back");
  if (dockBtn) dockBtn.addEventListener("click", () => {
    const dApi = desktopApi();
    if (dApi && typeof dApi.request_dock === "function") {
      try {
        const r = dApi.request_dock();
        if (r && typeof r.catch === "function") r.catch(() => {});
      } catch (e) { /* ignore */ }
      return;
    }
    broadcastSync({ type: "dock-request", panel: PANEL });
    setTimeout(() => { try { window.close(); } catch (e) { /* ignore */ } }, 90);
  });
  const closeBtn = document.getElementById("detached-close");
  if (closeBtn) closeBtn.addEventListener("click", () => {
    const dApi = desktopApi();
    if (dApi && typeof dApi.close_self === "function") {
      try {
        const r = dApi.close_self();
        if (r && typeof r.catch === "function") r.catch(() => {});
      } catch (e) { /* ignore */ }
      return;
    }
    try { window.close(); } catch (e) { /* ignore */ }
  });
  window.addEventListener("pagehide", () => {
    if (PANEL) {
      try { broadcastSync({ type: "detached-closed", panel: PANEL }); } catch (e) { /* ignore */ }
    }
  });
}

document.addEventListener("DOMContentLoaded", init);
