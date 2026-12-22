import { t, applyStatic, setLang, getLang, locale } from "./i18n.js";
import { sparkline, lineChart } from "./charts.js";
import { initSus, rerenderSus } from "./sus.js";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const PROFILES = ["Conservative", "Balanced", "Aggressive"];
const STRATEGIES = ["Aggressive", "Balanced", "Conservative", "Equal Weight", "Mean–Variance"];
const REGIMES = ["Bullish", "Sideways", "Bearish"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

const state = {
  meta: null,
  backtest: null,
  days: new Map(),
  profile: "Conservative",
  btProfile: "Conservative",
  capital: 10_000_000,
  regFilter: "all",
  regSearch: "",
  regSort: { key: "proyeksi", dir: -1 },
};

// ------------------------------------------------------------------ format
const fmtDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
const fmtPct = (v, d = 1, sign = false) => v == null ? "–" : `${sign && v > 0 ? "+" : ""}${(v * 100).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d })}%`;
const fmtNum = (v, d = 3) => v == null ? "–" : v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtIdr = (v) => new Intl.NumberFormat(locale(), { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(v);
const signClass = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");
const stName = (s) => t(`st_${s}`);
const assetName = (a) => (a === "Kas" ? t("cash") : a === "Emas" ? t("gold") : a);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const regimeKey = (r) => (REGIMES.includes(r) ? r : "none");
const FORMATS = {
  pct0: (v) => fmtPct(v, 0),
  pct1s: (v) => fmtPct(v, 1, true),
  pct2s: (v) => fmtPct(v, 2, true),
  pct2: (v) => fmtPct(v, 2),
  int: (v) => Math.round(v).toLocaleString(locale()),
  idr: (v) => fmtIdr(v),
};

// ------------------------------------------------------------------ motion helpers
// Angka menghitung dari 0 ke nilai akhir. Dengan reduced motion langsung ke nilai akhir.
function countUp(root = document) {
  for (const node of $$("[data-count]", root)) {
    const to = Number(node.dataset.count);
    const fmt = FORMATS[node.dataset.fmt] || FORMATS.int;
    if (reduced.matches) { node.textContent = fmt(to); continue; }
    const start = performance.now();
    const dur = 1100;
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      node.textContent = fmt(to * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// Lebar elemen tumbuh dari 0 ke data-w (persen).
function growBars(root) {
  const bars = $$("[data-w]", root);
  requestAnimationFrame(() => requestAnimationFrame(() => bars.forEach((b) => { b.style.width = `${b.dataset.w}%`; })));
}

let revealObserver;
function observeReveal(root = document) {
  for (const node of $$(".reveal, .chart, .regime-board, .step, .tiles, .centers", root)) {
    if (!node.dataset.observed) { node.dataset.observed = "1"; revealObserver.observe(node); }
  }
}

function setupObservers() {
  revealObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("is-in");
      if (e.target.classList.contains("tiles") || e.target.classList.contains("centers")) e.target.classList.add("drawn");
      if (e.target.id === "bt-callouts" || e.target.classList.contains("regime-board")) countUp(e.target);
      revealObserver.unobserve(e.target);
    }
  }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
  observeReveal();

  // Menu aktif mengikuti bagian yang sedang dibaca.
  const links = new Map($$(".nav a").map((a) => [a.getAttribute("href").slice(1), a]));
  const navObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      links.forEach((a, id) => a.setAttribute("aria-current", String(id === e.target.id)));
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  $$("main > section").forEach((s) => navObserver.observe(s));

  // Garis progres langkah metode mengikuti scroll.
  const steps = $("#steps");
  const header = $(".site-header");
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    header.classList.toggle("scrolled", scrollY > 8);
    const r = steps.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight * 0.6 - r.top) / r.height));
    steps.style.setProperty("--p", p.toFixed(3));
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
}

// Judul utama dipecah per kata agar bisa muncul bergantian.
function splitHeadline() {
  for (const h of $$(".split")) {
    const words = h.textContent.trim().split(/\s+/);
    h.setAttribute("aria-label", h.textContent.trim());
    h.innerHTML = words.map((w, i) => `<span class="w" aria-hidden="true"><span style="--i:${i}">${esc(w)}</span></span>`).join(" ");
  }
}

// ------------------------------------------------------------------ data
async function getJSON(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function loadDay(date) {
  if (!state.days.has(date)) state.days.set(date, getJSON(`data/d/${date}.json`));
  try {
    return await state.days.get(date);
  } catch (err) {
    state.days.delete(date);
    throw err;
  }
}

function showStatus(msg, retry = false) {
  const box = $("#status");
  box.innerHTML = msg ? `<p>${esc(msg)}</p>` : "";
  if (retry) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ghost"; b.textContent = t("retry");
    b.addEventListener("click", () => location.reload());
    box.appendChild(b);
  }
}

function chosenSettings(profile) {
  return state.meta.tuning.find((r) => r.profil === profile && r.terpilih);
}

function candidates(day, profile) {
  const minAsr = chosenSettings(profile)?.min_asr ?? 0;
  return day.saham.filter((s) => s.rezim === "Bullish" && s.proyeksi > day.kas_63 && (s.asr ?? -Infinity) > minAsr);
}

// ------------------------------------------------------------------ date selects
function fillDateSelects() {
  const list = state.meta.tanggal;
  for (const sel of [$("#date-select"), $("#reg-date")]) {
    const keep = sel.value;
    sel.innerHTML = "";
    for (const d of [...list].reverse()) {
      const o = document.createElement("option");
      o.value = d.tanggal;
      o.textContent = `${fmtDate(d.tanggal)} · ${t(`kind_${d.jenis}`)}`;
      sel.appendChild(o);
    }
    sel.value = keep && list.some((d) => d.tanggal === keep) ? keep : list[list.length - 1].tanggal;
  }
}

function dateHint(day) {
  if (day.selesai) return t("hint_done", fmtDate(day.akhir_periode));
  if (day.sesi_berjalan > 0) return t("hint_running", day.sesi_berjalan, fmtDate(day.akhir_periode));
  return t("hint_new");
}

// ------------------------------------------------------------------ 1. recommendation
const STOCK_SHADES = ["--ink", "--ink-2"];
function assetColor(asset, idx) {
  if (asset === "Kas") return "var(--cash)";
  if (asset === "Emas") return "var(--gold)";
  // Saham memakai warna tinta dengan opasitas menurun agar tetap satu keluarga.
  const alpha = Math.max(0.35, 1 - idx * 0.12);
  return `color-mix(in srgb, var(${STOCK_SHADES[0]}) ${Math.round(alpha * 100)}%, transparent)`;
}

function updateProfileUI() {
  const idx = PROFILES.indexOf(state.profile);
  $("#profile-seg").style.setProperty("--seg", idx);
  $$('input[name="profile"]').forEach((r) => { r.checked = r.value === state.profile; });
  $("#profile-desc").textContent = t(`desc_${state.profile}`);
  const bidx = PROFILES.indexOf(state.btProfile);
  $("#bt-seg").style.setProperty("--seg", bidx);
  $$('input[name="bt-profile"]').forEach((r) => { r.checked = r.value === state.btProfile; });
}

let recToken = 0;
async function renderRec() {
  const out = $("#rec-result");
  const date = $("#date-select").value;
  const token = ++recToken;
  let day;
  try { day = await loadDay(date); } catch { showStatus(t("load_err"), true); return; }
  if (token !== recToken) return;
  $("#date-hint").textContent = dateHint(day);

  const profile = state.profile;
  const weights = day.bobot[profile];
  const cands = candidates(day, profile);
  const counts = REGIMES.map((r) => day.saham.filter((s) => s.rezim === r).length);
  const entries = weights
    ? Object.entries(weights).filter(([, w]) => w >= 0.0005)
    : [["Kas", 1]];
  const stocks = entries.filter(([a]) => a !== "Kas" && a !== "Emas").sort((a, b) => b[1] - a[1]);
  const defensive = entries.filter(([a]) => a === "Kas" || a === "Emas").sort((a, b) => b[1] - a[1]);
  const ordered = [...stocks, ...defensive];
  const stockShare = stocks.reduce((a, [, w]) => a + w, 0);

  let verdict, sub, mark = "";
  if (!stocks.length && (!weights || defensive.length === 1)) {
    verdict = t("verdict_wait");
    sub = t("verdict_wait_sub", fmtDate(day.tanggal), counts[0]);
    mark = `<svg class="wait-mark" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" pathLength="1" fill="none" stroke="currentColor" stroke-width="3" transform="rotate(-90 32 32)"/><path d="M32 18v15l9 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
  } else if (!stocks.length) {
    verdict = t("verdict_def");
    sub = t("verdict_wait_sub", fmtDate(day.tanggal), counts[0]);
  } else {
    verdict = t("verdict_mix", stockShare, 1 - stockShare);
    sub = t("verdict_mix_sub", stocks.length);
  }

  const perf = day.kinerja?.[profile] ?? (weights ? null : day.kinerja?.Conservative && null);
  const lq = day.kinerja?.LQ45;
  let realized = "";
  if (day.sesi_berjalan > 0 && perf && lq) {
    realized = `<div class="realized">
      <h3>${day.selesai ? t("done_title") : t("so_far", day.sesi_berjalan)}</h3>
      <dl class="kv">
        <dt>${stName(profile)}</dt><dd class="${signClass(perf.return)}">${fmtPct(perf.return, 2, true)}</dd>
        <dt>${stName("LQ45")}</dt><dd class="${signClass(lq.return)}">${fmtPct(lq.return, 2, true)}</dd>
        <dt>${t("value_now")}</dt><dd>${fmtIdr(state.capital * (1 + perf.return))}</dd>
      </dl>
      <div class="chart" id="rec-chart" role="img"></div>
    </div>`;
  }

  out.innerHTML = `
    <p class="res-meta">${t("profile_on", esc(stName(profile)), fmtDate(day.tanggal))}</p>
    ${mark}
    <p class="verdict">${verdict}</p>
    <p class="verdict-sub">${esc(sub)}</p>
    <div class="stack" role="img" aria-label="${esc(ordered.map(([a, w]) => `${assetName(a)} ${fmtPct(w)}`).join(", "))}">
      ${ordered.map(([a, w], i) => `<span style="--i:${i};background:${assetColor(a, i)}" data-w="${(w * 100).toFixed(2)}"></span>`).join("")}
    </div>
    <ul class="alloc">
      ${ordered.map(([a, w], i) => `<li style="--i:${i}">
        <span class="sw" style="background:${assetColor(a, i)}" aria-hidden="true"></span>
        <span class="name">${esc(assetName(a))}</span>
        <span class="pct">${fmtPct(w)}</span>
        <span class="idr">${fmtIdr(w * state.capital)}</span></li>`).join("")}
    </ul>
    <dl class="mini-stats">
      <div><dt>${t("m_candidates")}</dt><dd><span data-count="${cands.length}" data-fmt="int">0</span></dd></div>
      <div><dt>${t("m_regimes")}</dt><dd>${counts.join(" / ")}</dd>
        <div class="regime-mini" aria-hidden="true">${REGIMES.map((r, i) => `<span class="bg-${r}" style="flex-grow:${counts[i]}"></span>`).join("")}</div></div>
      <div><dt>${t("m_cash")}</dt><dd><span data-count="${day.kas_63}" data-fmt="pct2">0</span></dd></div>
    </dl>
    ${realized}`;

  growBars(out);
  countUp(out);
  if (realized) {
    const chart = $("#rec-chart");
    const toSeries = (pts) => pts.map(([d, v]) => [d, v * 100]);
    lineChart(chart, [
      { name: stName("LQ45"), values: toSeries(day.kurva.LQ45), color: "var(--ink-2)", dash: "4 4" },
      { name: stName(profile), values: toSeries(day.kurva[profile]), color: "var(--ink)", width: 2.5 },
    ], { xLabel: (d) => (d ? fmtDate(d) : ""), ariaLabel: `${stName(profile)} vs ${stName("LQ45")}`, endLabels: true });
    requestAnimationFrame(() => chart.classList.add("is-in"));
  }
}

function parseCapital() {
  const input = $("#capital");
  const value = Number(input.value.replace(/[^\d]/g, ""));
  const ok = Number.isFinite(value) && value >= 100_000;
  input.setAttribute("aria-invalid", String(!ok));
  $("#capital-err").hidden = ok;
  if (ok) state.capital = value;
  return ok;
}

// ------------------------------------------------------------------ 2. regimes
let regToken = 0;
async function renderRegime({ animateAll = false } = {}) {
  const date = $("#reg-date").value;
  const token = ++regToken;
  let day;
  try { day = await loadDay(date); } catch { showStatus(t("load_err"), true); return; }
  if (token !== regToken) return;
  $("#reg-lede").textContent = t("reg_lede", fmtDate(day.tanggal), day.saham.length);

  const counts = REGIMES.map((r) => day.saham.filter((s) => s.rezim === r).length);
  const board = $(".regime-board");
  $("#reg-summary").innerHTML = REGIMES.map((r, i) => `<div class="rc"><span class="n c-${r}" data-count="${counts[i]}" data-fmt="int">${board.classList.contains("is-in") ? counts[i] : 0}</span><span class="l c-${r}">${r}</span></div>`).join("");
  const sorted = [...day.saham].sort((a, b) => REGIMES.indexOf(a.rezim) - REGIMES.indexOf(b.rezim));
  $("#reg-strip").innerHTML = sorted.map((s, i) => `<span class="bg-${regimeKey(s.rezim)}" style="--i:${i}"></span>`).join("");
  if (board.classList.contains("is-in")) countUp(board);

  const q = state.regSearch.trim().toUpperCase();
  const rows = day.saham.filter((s) => (state.regFilter === "all" || s.rezim === state.regFilter) && (!q || s.ticker.includes(q)));
  const { key, dir } = state.regSort;
  rows.sort((a, b) => {
    const va = a[key], vb = b[key];
    if (va == null) return 1;
    if (vb == null) return -1;
    return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * dir;
  });

  renderTiles(rows, day, animateAll);
  renderRegTable(rows, day);
}

// FLIP: ubin yang tetap ada bergeser ke posisi barunya, ubin baru muncul.
function renderTiles(rows, day, animateAll) {
  const list = $("#reg-tiles");
  const before = new Map($$("li[data-t]", list).map((li) => [li.dataset.t, li.getBoundingClientRect()]));
  if (!rows.length) {
    list.innerHTML = `<li class="tiles-empty"><p>${t("reg_empty")}</p><button type="button" class="ghost" id="reset-filter">${t("reset_filter")}</button></li>`;
    $("#reset-filter").addEventListener("click", resetFilter);
    return;
  }
  list.innerHTML = "";
  rows.forEach((s, i) => {
    const li = document.createElement("li");
    li.dataset.t = s.ticker;
    const rk = regimeKey(s.rezim);
    li.innerHTML = `<button type="button" class="tile" data-ticker="${esc(s.ticker)}" aria-label="${esc(t("tile_label", s.ticker, s.rezim, fmtPct(s.proyeksi, 1, true)))}">
      <span class="tile-top"><span class="tk">${esc(s.ticker)}</span><span class="pr ${signClass(s.proyeksi)}">${fmtPct(s.proyeksi, 1, true)}</span></span>
      <span class="spark-slot"></span>
      <span class="rg c-${rk}">${esc(s.rezim)}</span></button>`;
    const color = rk === "none" ? "var(--ink-2)" : `var(--${rk === "Bullish" ? "bull" : rk === "Sideways" ? "side" : "bear"})`;
    li.querySelector(".spark-slot").replaceWith(sparkline(s.lintasan, { color, i: Math.min(i, 40) }));
    if (animateAll || !before.has(s.ticker)) { li.classList.add("enter"); li.style.setProperty("--i", Math.min(i, 40)); }
    list.appendChild(li);
  });
  if (reduced.matches) return;
  for (const li of $$("li[data-t]", list)) {
    const prev = before.get(li.dataset.t);
    if (!prev || animateAll) continue;
    const now = li.getBoundingClientRect();
    const dx = prev.left - now.left, dy = prev.top - now.top;
    if (!dx && !dy) continue;
    li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 550, easing: "cubic-bezier(.16,1,.3,1)" });
  }
}

function renderRegTable(rows, day) {
  const showReal = day.selesai;
  $$(".realized-col").forEach((c) => { c.hidden = !showReal; });
  const { key, dir } = state.regSort;
  $$("#reg-table .sort").forEach((b) => {
    if (b.dataset.key === key) b.setAttribute("aria-sort", dir > 0 ? "ascending" : "descending");
    else b.removeAttribute("aria-sort");
  });
  $("#reg-table tbody").innerHTML = rows.map((s) => {
    const [pb, ps, pe] = s.p.map((v) => v ?? 0);
    return `<tr><td><button type="button" class="row-btn" data-ticker="${esc(s.ticker)}">${esc(s.ticker)}</button></td>
      <td><span class="c-${regimeKey(s.rezim)}"><strong>${esc(s.rezim)}</strong></span></td>
      <td class="num ${signClass(s.proyeksi)}">${fmtPct(s.proyeksi, 1, true)}</td>
      <td class="num">${fmtNum(s.asr, 2)}</td>
      <td><div class="prob-wrap"><span class="prob" aria-hidden="true"><span class="bg-Bullish" style="width:${pb * 100}%"></span><span class="bg-Sideways" style="width:${ps * 100}%"></span><span class="bg-Bearish" style="width:${pe * 100}%"></span></span>
        <span class="prob-text">${fmtPct(pb, 0)} / ${fmtPct(ps, 0)} / ${fmtPct(pe, 0)}</span></div></td>
      <td class="num realized-col ${signClass(s.realisasi)}" ${showReal ? "" : "hidden"}>${fmtPct(s.realisasi, 1, true)}</td></tr>`;
  }).join("");
}

function resetFilter() {
  state.regFilter = "all"; state.regSearch = ""; $("#reg-search").value = "";
  $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.filter === "all")));
  renderRegime();
}

async function openStock(ticker) {
  let day;
  try { day = await loadDay($("#reg-date").value); } catch { showStatus(t("load_err"), true); return; }
  const s = day.saham.find((x) => x.ticker === ticker);
  if (!s) return;
  const center = state.meta.rezim_pusat.DTW[s.klaster_dtw];
  const meanRv = s.rv.reduce((a, b) => a + b, 0) / s.rv.length;
  $("#stock-title").textContent = ticker;
  $("#stock-body").innerHTML = `<dl class="kv">
      <dt>${t("detail_regime")}</dt><dd class="c-${regimeKey(s.rezim)}">${esc(s.rezim)} · ${t("detail_cluster", s.klaster_dtw)}</dd>
      <dt>${t("detail_proj")}</dt><dd class="${signClass(s.proyeksi)}">${fmtPct(s.proyeksi, 2, true)}</dd>
      <dt>ASR</dt><dd>${fmtNum(s.asr, 3)}</dd>
      <dt>${t("detail_rv")}</dt><dd>${fmtNum(meanRv, 2)}</dd>
      ${s.realisasi != null ? `<dt>${t("detail_real")}</dt><dd class="${signClass(s.realisasi)}">${fmtPct(s.realisasi, 2, true)} (${esc(s.rezim_aktual ?? "–")})</dd>` : ""}
    </dl>
    <h3>${t("detail_vs")}</h3>
    <div class="chart" id="stock-chart" role="img"></div>`;
  const dlg = $("#stock");
  dlg.showModal();
  const idx = (arr) => arr.map((v, i) => [String(i + 1), v * 100]);
  const chart = $("#stock-chart");
  lineChart(chart, [
    { name: t("detail_center"), values: idx(center.lintasan), color: "var(--ink-2)", dash: "4 4" },
    { name: ticker, values: idx(s.lintasan), color: "var(--ink)", width: 2.5 },
  ], { format: (v) => `${v.toFixed(0)}%`, xLabel: (i) => t("session", i), ariaLabel: t("detail_vs"), endLabels: true });
  requestAnimationFrame(() => chart.classList.add("is-in"));
}

// ------------------------------------------------------------------ 3. backtest
function renderBacktest() {
  const bt = state.backtest;
  const focus = state.btProfile;
  $("#bt-lede").textContent = t("bt_lede", fmtDate(bt.mulai), fmtDate(bt.akhir));
  const fp = bt.kinerja[focus], lq = bt.kinerja.LQ45;
  const box = $("#bt-callouts");
  const live = box.classList.contains("is-in");
  box.innerHTML = `
    <div class="callout main"><span class="big ${signClass(fp.return)}" data-count="${fp.return}" data-fmt="pct2s">${live ? fmtPct(fp.return, 2, true) : "0%"}</span><p>${t("co_profile", esc(stName(focus)))}</p></div>
    <div class="callout"><span class="big ${signClass(lq.return)}" data-count="${lq.return}" data-fmt="pct2s">${live ? fmtPct(lq.return, 2, true) : "0%"}</span><p>${t("co_lq45")}</p></div>
    <div class="callout"><span class="big" data-count="${fp.mdd}" data-fmt="pct2">${live ? fmtPct(fp.mdd, 2) : "0%"}</span><p>${t("co_mdd", esc(stName(focus)))} (${fmtPct(lq.mdd, 2)})</p></div>`;
  if (live) countUp(box);

  const order = ["LQ45", ...STRATEGIES];
  const series = order.filter((s) => bt.kurva[s]).map((s) => {
    const isFocus = s === focus;
    const isProfile = PROFILES.includes(s);
    return {
      name: stName(s),
      values: bt.kurva[s].map(([d, v]) => [d, v * 100]),
      // Profil lain dan tolok ukur dibuat redup supaya cerita profil yang disorot terbaca.
      color: isFocus ? "var(--ink)" : s === "LQ45" ? "var(--bear)"
        : isProfile ? "var(--ink-2)" : "color-mix(in srgb, var(--ink-2) 45%, transparent)",
      width: isFocus ? 3 : s === "LQ45" ? 2 : 1.2,
      dash: s === "LQ45" ? "" : isProfile ? "" : "3 4",
      label: isFocus || s === "LQ45" || isProfile,
    };
  });
  series.sort((a, b) => (a.name === stName(focus)) - (b.name === stName(focus)));
  lineChart($("#bt-chart"), series, { xLabel: (d) => (d ? fmtDate(d) : ""), ariaLabel: t("bt_lede", fmtDate(bt.mulai), fmtDate(bt.akhir)), endLabels: true });

  $("#bt-table tbody").innerHTML = order.filter((s) => bt.kinerja[s]).map((s) => {
    const p = bt.kinerja[s];
    return `<tr class="${s === focus ? "focus-row" : ""}"><td>${esc(stName(s))}</td>
      <td class="num ${signClass(p.return)}">${fmtPct(p.return, 2, true)}</td>
      <td class="num">${fmtPct(p.mdd, 2)}</td><td class="num">${fmtPct(p.cvar, 2)}</td>
      <td class="num">${fmtNum(p.sharpe)}</td><td class="num">${fmtNum(p.sortino)}</td><td class="num">${fmtNum(p.starr)}</td></tr>`;
  }).join("");
}

async function renderQuality() {
  try {
    const days = await Promise.all(state.meta.tanggal.map((d) => loadDay(d.tanggal)));
    $("#q-table tbody").innerHTML = days.map((d) => {
      const q = (model, metric) => d.kualitas.find((r) => r.model === model && r.jarak === "DTW")?.[metric];
      const m = d.metrik_proyeksi;
      return `<tr><td>${fmtDate(d.tanggal)}</td><td>${t(`kind_${d.jenis}`)}</td>
        <td class="num">${fmtNum(q("DTW", "silhouette"))}</td><td class="num">${fmtNum(q("Euclidean", "silhouette"))}</td>
        <td class="num">${fmtNum(q("DTW", "db"))}</td><td class="num">${fmtNum(q("Euclidean", "db"))}</td>
        <td class="num">${m ? fmtNum(m.mae) : "–"}</td><td class="num">${m ? fmtNum(m.brier) : "–"}</td></tr>`;
    }).join("");
    const ms = (v) => `${v.toLocaleString(locale(), { maximumFractionDigits: 0 })} ms`;
    $("#lat-table tbody").innerHTML = days.map((d) => `<tr><td>${fmtDate(d.tanggal)}</td>
      <td class="num">${ms(d.latensi.klaster_knn_ms)}</td><td class="num">${ms(d.latensi.proyeksi_ms)}</td>
      <td class="num">${ms(d.latensi.optimasi_ms)}</td><td class="num">${ms(d.latensi.total_ms)}</td></tr>`).join("");
  } catch {
    showStatus(t("load_err"), true);
  }
}

// ------------------------------------------------------------------ 4. method
function renderMethod() {
  const m = state.meta;
  const p = m.parameter;
  const prof = PROFILES.map((pr) => {
    const s = chosenSettings(pr);
    return s ? `${esc(stName(pr))}: ${fmtPct(s.maks_saham, 0)} / ${fmtPct(s.min_defensif, 0)}–${fmtPct(s.maks_defensif, 0)} / ASR > ${s.min_asr}` : "";
  }).join("<br>");
  $("#facts").innerHTML = `
    <dt>${t("f_window")}</dt><dd>${t("f_window_v", p.H)}</dd>
    <dt>${t("f_dtw")}</dt><dd>${t("f_dtw_v", p.W)}</dd>
    <dt>${t("f_k")}</dt><dd>${t("f_k_v", m.k)}</dd>
    <dt>${t("f_split")}</dt><dd>${t("f_split_v")}</dd>
    <dt>${t("f_data")}</dt><dd>${t("f_data_v", fmtDate(m.data_awal), fmtDate(m.data_akhir))}</dd>
    <dt>${t("f_missing")}</dt><dd>${m.saham_tanpa_data.join(", ") || t("f_none")}</dd>
    <dt>${t("f_profiles")}</dt><dd>${prof}</dd>
    <dt>${t("f_built")}</dt><dd>${new Date(m.dibuat).toLocaleString(locale())}</dd>`;
  $("#train-latency").textContent = t("train_lat", m.latensi_latih);

  const centers = $("#centers");
  const drawn = centers.classList.contains("drawn");
  centers.innerHTML = "";
  m.rezim_pusat.DTW.forEach((c, i) => {
    const card = document.createElement("div");
    card.className = "center-card";
    const rk = regimeKey(c.Rezim);
    const color = rk === "none" ? "var(--ink-2)" : `var(--${rk === "Bullish" ? "bull" : rk === "Sideways" ? "side" : "bear"})`;
    card.innerHTML = `<strong class="c-${rk}">${esc(c.Rezim)}</strong>`;
    card.appendChild(sparkline(c.lintasan, { color, i: i * 6, label: t("center_label", c.Rezim, fmtPct(c["Return akhir"], 1, true)) }));
    const note = document.createElement("span");
    note.className = "hint";
    note.textContent = fmtPct(c["Return akhir"], 1, true);
    card.appendChild(note);
    centers.appendChild(card);
  });
  if (drawn) { centers.classList.remove("drawn"); requestAnimationFrame(() => requestAnimationFrame(() => centers.classList.add("drawn"))); }
}

// ------------------------------------------------------------------ quiz
function buildQuiz() {
  $("#quiz-body").innerHTML = t("quiz").map(([q, opts], i) => `<fieldset class="q"><legend>${i + 1}. ${esc(q)}</legend>
    ${opts.map((o, j) => `<label><input type="radio" name="q${i}" value="${j + 1}">${esc(o)}</label>`).join("")}</fieldset>`).join("")
    + `<p id="quiz-result" class="verdict-sub" aria-live="polite"></p>`;
}

function quizScore() {
  const vals = [0, 1, 2, 3, 4].map((i) => Number($(`#quiz-form input[name="q${i}"]:checked`)?.value || 0));
  if (vals.includes(0)) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return sum <= 8 ? "Conservative" : sum <= 11 ? "Balanced" : "Aggressive";
}

// ------------------------------------------------------------------ wiring
function setProfile(p) {
  state.profile = p;
  state.btProfile = p;
  updateProfileUI();
  renderRec();
  renderBacktest();
}

function rerenderAll() {
  applyStatic();
  splitHeadline();
  $("#lang-btn").textContent = t("lang_btn");
  $("#lang-btn").setAttribute("aria-label", t("lang_label"));
  rerenderSus();
  if (!state.meta) return;
  fillDateSelects();
  updateProfileUI();
  $("#updated").textContent = t("updated", fmtDate(state.meta.data_akhir), new Date(state.meta.dibuat).toLocaleDateString(locale()));
  renderRec();
  renderRegime();
  renderBacktest();
  renderQuality();
  renderMethod();
}

function drawBrand() {
  const pts = state.backtest.kurva.LQ45.slice(-63).map((p) => p[1]);
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  $("#brand-line").setAttribute("points", pts.map((v, i) => `${i},${(18 - ((v - min) / span) * 16).toFixed(1)}`).join(" "));
}

function bind() {
  $("#rec-form").addEventListener("submit", (e) => e.preventDefault());
  $$('input[name="profile"]').forEach((r) => r.addEventListener("change", () => setProfile(r.value)));
  $$('input[name="bt-profile"]').forEach((r) => r.addEventListener("change", () => {
    state.btProfile = r.value;
    updateProfileUI();
    renderBacktest();
  }));
  $("#date-select").addEventListener("change", renderRec);
  let capTimer;
  $("#capital").addEventListener("input", () => {
    clearTimeout(capTimer);
    capTimer = setTimeout(() => { if (parseCapital()) renderRec(); }, 350);
  });
  $("#capital").addEventListener("blur", () => {
    if (parseCapital()) $("#capital").value = state.capital.toLocaleString("id-ID");
  });

  $("#reg-date").addEventListener("change", () => renderRegime({ animateAll: true }));
  $("#reg-search").addEventListener("input", (e) => { state.regSearch = e.target.value; renderRegime(); });
  $$(".chip").forEach((c) => c.addEventListener("click", () => {
    state.regFilter = c.dataset.filter;
    $$(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
    renderRegime();
  }));
  $$("#reg-table .sort").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.key;
    state.regSort = { key, dir: state.regSort.key === key ? -state.regSort.dir : key === "ticker" || key === "rezim" ? 1 : -1 };
    renderRegime();
  }));
  const openFrom = (e) => { const b = e.target.closest("[data-ticker]"); if (b) openStock(b.dataset.ticker); };
  $("#reg-tiles").addEventListener("click", openFrom);
  $("#reg-table tbody").addEventListener("click", openFrom);
  $("#stock-close").addEventListener("click", () => $("#stock").close());
  $("#stock").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  $("#quiz-open").addEventListener("click", () => { buildQuiz(); $("#quiz-err").hidden = true; $("#quiz").showModal(); });
  $("#quiz-cancel").addEventListener("click", () => $("#quiz").close());
  $("#quiz").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $("#quiz-form").addEventListener("change", () => {
    const p = quizScore();
    $("#quiz-result").textContent = p ? t("quiz_result", stName(p)) : "";
    if (p) $("#quiz-err").hidden = true;
  });
  $("#quiz-form").addEventListener("submit", (e) => {
    const p = quizScore();
    if (!p) { e.preventDefault(); $("#quiz-err").hidden = false; return; }
    setProfile(p);
  });

  // Menu hamburger (layar sempit)
  const menuBtn = $("#menu-btn");
  const nav = $("#site-nav");
  const setMenu = (open, returnFocus = false) => {
    nav.classList.toggle("open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) nav.querySelector("a")?.focus({ preventScroll: true });
    else if (returnFocus) menuBtn.focus();
  };
  menuBtn.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.classList.contains("open")) setMenu(false, true); });
  document.addEventListener("click", (e) => {
    if (nav.classList.contains("open") && !nav.contains(e.target) && !menuBtn.contains(e.target)) setMenu(false);
  });
  matchMedia("(min-width: 861px)").addEventListener("change", (e) => { if (e.matches) setMenu(false); });

  $("#lang-btn").addEventListener("click", () => { setLang(getLang() === "en" ? "id" : "en"); rerenderAll(); });
  $("#theme-btn").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
  });
  let resizeTimer, lastW = innerWidth;
  addEventListener("resize", () => {
    if (innerWidth === lastW) return;
    lastW = innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.meta) { renderBacktest(); renderRec(); } }, 250);
  });
}

async function init() {
  applyStatic();
  splitHeadline();
  setupObservers();
  bind();
  initSus();
  $("#lang-btn").textContent = t("lang_btn");
  try {
    [state.meta, state.backtest] = await Promise.all([getJSON("data/meta.json"), getJSON("data/backtest.json")]);
  } catch {
    $("#rec-result").innerHTML = "";
    showStatus(t("load_err"), true);
    return;
  }
  drawBrand();
  rerenderAll();
  observeReveal();
}

init();
