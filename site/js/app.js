import { t, applyStatic, setLang, getLang, locale } from "./i18n.js";
import { sparkline, lineChart } from "./charts.js";
import { initSus, rerenderSus } from "./sus.js";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const VIEWS = ["rekomendasi", "rezim", "backtest", "metode", "uat"];
const PROFILES = ["Aggressive", "Balanced", "Conservative"];
const STRATEGIES = ["Aggressive", "Balanced", "Conservative", "Equal Weight", "Mean–Variance"];

const state = {
  meta: null,
  backtest: null,
  days: new Map(),
  profile: "Conservative",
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

function showStatus(msg, isError = false, retry = false) {
  const box = $("#status");
  box.className = `status${isError ? " error" : ""}`;
  box.innerHTML = msg ? `<p>${esc(msg)}</p>` : "";
  if (retry) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ghost"; b.textContent = t("retry");
    b.addEventListener("click", () => location.reload());
    box.appendChild(b);
  }
}

// ------------------------------------------------------------------ routing
function route() {
  const id = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "rekomendasi";
  VIEWS.forEach((v) => { $(`#${v}`).hidden = v !== id; });
  $$(".nav a").forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("href") === `#${id}`));
  $$(".nav a").forEach((a) => { if (a.hasAttribute("aria-current")) a.setAttribute("aria-current", "page"); });
  if (!state.meta) return;
  if (id === "rezim") renderRegime();
  if (id === "backtest") renderBacktest();
  if (id === "metode") renderMethod();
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

// ------------------------------------------------------------------ recommendation
function chosenSettings(profile) {
  const row = state.meta.tuning.find((r) => r.profil === profile && r.terpilih);
  return row;
}

function candidates(day, profile) {
  const minAsr = chosenSettings(profile)?.min_asr ?? 0;
  return day.saham.filter((s) => s.rezim === "Bullish" && s.proyeksi > day.kas_63 && (s.asr ?? -Infinity) > minAsr);
}

function parseCapital() {
  const input = $("#capital");
  const value = Number(input.value.replace(/[^\d]/g, ""));
  const ok = Number.isFinite(value) && value >= 100_000;
  input.setAttribute("aria-invalid", String(!ok));
  $("#capital-err").hidden = ok;
  if (ok) { state.capital = value; input.value = value.toLocaleString("id-ID"); }
  return ok;
}

async function renderRec() {
  const out = $("#rec-result");
  const date = $("#date-select").value;
  out.innerHTML = `<p class="loading">${t("loading")}</p>`;
  let day;
  try {
    day = await loadDay(date);
  } catch {
    out.innerHTML = "";
    showStatus(t("load_err"), true, true);
    return;
  }
  $("#date-hint").textContent = dateHint(day);
  const profile = state.profile;
  const weights = day.bobot[profile];
  const cands = candidates(day, profile);
  const bullish = day.saham.filter((s) => s.rezim === "Bullish").length;
  const settings = chosenSettings(profile);

  let alloc;
  if (!weights) {
    const alt = PROFILES.find((p) => day.bobot[p]);
    alloc = `<div class="empty-box">
      <h3>${t("infeasible_t")}</h3>
      <p>${t("infeasible_d", cands.length, bullish)}</p>
      ${alt && alt !== profile ? `<p>${t("infeasible_alt")}</p>` : ""}
    </div>`;
  } else {
    // Bobot di bawah 0,05% adalah sisa numerik solver; tidak ditampilkan.
    const entries = Object.entries(weights).filter(([, w]) => w >= 0.0005);
    const stocks = entries.filter(([a]) => a !== "Kas" && a !== "Emas").sort((a, b) => b[1] - a[1]);
    const defensive = entries.filter(([a]) => a === "Kas" || a === "Emas").sort((a, b) => b[1] - a[1]);
    const row = ([a, w], def) => `<li>
      <span class="name">${esc(assetName(a))}</span>
      <span class="bar${def ? " def" : ""}" aria-hidden="true"><span style="width:${(w * 100).toFixed(1)}%"></span></span>
      <span class="pct">${fmtPct(w)}</span>
      <span class="idr">${fmtIdr(w * state.capital)}</span>
    </li>`;
    alloc = `<ul class="alloc" aria-label="${t("alloc_title")}">
      ${stocks.map((e) => row(e, false)).join("")}${defensive.map((e) => row(e, true)).join("")}
    </ul>
    ${stocks.length ? `<p class="note">${t("why_d")}</p>` : `<p class="note">${t("no_stocks")}</p>`}`;
  }

  const perf = day.kinerja?.[profile];
  const lq = day.kinerja?.LQ45;
  let realized = "";
  if (day.sesi_berjalan > 0 && perf && lq) {
    realized = `<h3>${day.selesai ? t("done_title") : t("so_far", day.sesi_berjalan)}</h3>
      <dl class="kv">
        <dt>${stName(profile)}</dt><dd class="${signClass(perf.return)}">${fmtPct(perf.return, 2, true)}</dd>
        <dt>${stName("LQ45")}</dt><dd class="${signClass(lq.return)}">${fmtPct(lq.return, 2, true)}</dd>
        <dt>${t("value_now")}</dt><dd>${fmtIdr(state.capital * (1 + perf.return))}</dd>
        <dt>Max drawdown</dt><dd>${fmtPct(perf.mdd, 2)}</dd>
      </dl>
      <div class="chart" id="rec-chart" role="img"></div>
      <p class="legend"><span><i style="border-color:var(--accent)"></i>${stName(profile)}</span><span><i style="border-color:var(--ink);border-top-style:dashed"></i>${stName("LQ45")}</span></p>`;
  }

  out.innerHTML = `<div class="result-head">
      <h2>${t("rec_for", stName(profile))}</h2>
      <span class="hint">${fmtDate(day.tanggal)}</span>
    </div>
    <div class="result-grid">
      <div>${alloc}</div>
      <div>
        <dl class="kv">
          <dt>${t("candidates")}</dt><dd>${cands.length}</dd>
          <dt>Bullish / Sideways / Bearish</dt><dd>${["Bullish", "Sideways", "Bearish"].map((r) => day.saham.filter((s) => s.rezim === r).length).join(" / ")}</dd>
          <dt>${t("cash_yield")}</dt><dd>${fmtPct(day.kas_63, 2)}</dd>
          <dt>${t("bi_rate")}</dt><dd>${fmtPct(day.bi_rate, 2)}</dd>
          ${settings ? `<dt>${t("f_profiles")}</dt><dd>${fmtPct(settings.maks_saham, 0)}, ${fmtPct(settings.min_defensif, 0)}–${fmtPct(settings.maks_defensif, 0)}</dd>` : ""}
        </dl>
        ${realized}
      </div>
    </div>`;

  if (realized) {
    const toSeries = (pts) => pts.map(([d, v]) => [d, v * 100]);
    lineChart($("#rec-chart"), [
      { name: stName("LQ45"), values: toSeries(day.kurva.LQ45), color: "var(--ink)", dash: "4 3" },
      { name: stName(profile), values: toSeries(day.kurva[profile]), color: "var(--accent)", width: 2.5 },
    ], { xLabel: (d) => (d ? fmtDate(d) : ""), ariaLabel: `${stName(profile)} vs ${stName("LQ45")}` });
  }
}

// ------------------------------------------------------------------ regime view
async function renderRegime() {
  const date = $("#reg-date").value;
  const tbody = $("#reg-table tbody");
  tbody.innerHTML = `<tr><td colspan="7" class="loading">${t("loading")}</td></tr>`;
  let day;
  try { day = await loadDay(date); } catch { tbody.innerHTML = ""; showStatus(t("load_err"), true, true); return; }
  $("#reg-lede").textContent = t("reg_lede", fmtDate(day.tanggal), day.saham.length);

  const counts = Object.fromEntries(["Bullish", "Sideways", "Bearish"].map((r) => [r, day.saham.filter((s) => s.rezim === r).length]));
  $("#reg-summary").innerHTML = Object.entries(counts).map(([r, n]) => `<span><strong>${n}</strong><span class="tag r-${r}">${r}</span></span>`).join("");

  const showReal = day.selesai;
  $$(".realized-col").forEach((c) => { c.hidden = !showReal; });

  const q = state.regSearch.trim().toUpperCase();
  let rows = day.saham.filter((s) => (state.regFilter === "all" || s.rezim === state.regFilter) && (!q || s.ticker.includes(q)));
  const { key, dir } = state.regSort;
  rows.sort((a, b) => {
    const va = a[key], vb = b[key];
    if (va == null) return 1;
    if (vb == null) return -1;
    return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * dir;
  });
  $$("#reg-table .sort").forEach((b) => {
    if (b.dataset.key === key) b.setAttribute("aria-sort", dir > 0 ? "ascending" : "descending");
    else b.removeAttribute("aria-sort");
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7"><p>${t("reg_empty")}</p><button type="button" class="ghost" id="reset-filter">${t("reset_filter")}</button></td></tr>`;
    $("#reset-filter").addEventListener("click", () => {
      state.regFilter = "all"; state.regSearch = ""; $("#reg-search").value = "";
      $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.filter === "all")));
      renderRegime();
    });
    return;
  }

  tbody.innerHTML = "";
  for (const s of rows) {
    const tr = document.createElement("tr");
    const [pb, ps, pe] = s.p.map((v) => v ?? 0);
    tr.innerHTML = `<td><button type="button" class="row-btn" data-ticker="${esc(s.ticker)}">${esc(s.ticker)}</button></td>
      <td class="spark-cell"></td>
      <td><span class="tag r-${s.rezim in counts ? s.rezim : "none"}">${esc(s.rezim)}</span></td>
      <td class="num ${signClass(s.proyeksi)}">${fmtPct(s.proyeksi, 1, true)}</td>
      <td class="num">${fmtNum(s.asr, 2)}</td>
      <td><div class="prob-wrap"><span class="prob" aria-hidden="true"><span class="b" style="width:${pb * 100}%"></span><span class="s" style="width:${ps * 100}%"></span><span class="e" style="width:${pe * 100}%"></span></span>
        <span class="prob-text">${fmtPct(pb, 0)} / ${fmtPct(ps, 0)} / ${fmtPct(pe, 0)}</span></div></td>
      <td class="num realized-col ${signClass(s.realisasi)}" ${showReal ? "" : "hidden"}>${fmtPct(s.realisasi, 1, true)}</td>`;
    const color = s.rezim === "Bullish" ? "var(--bull)" : s.rezim === "Bearish" ? "var(--bear)" : s.rezim === "Sideways" ? "var(--side)" : "var(--ink-2)";
    tr.querySelector(".spark-cell").appendChild(sparkline(s.lintasan, { color, label: `${s.ticker} ${fmtPct(s.lintasan.at(-1), 1, true)}` }));
    tbody.appendChild(tr);
  }
}

function openStock(ticker) {
  const date = $("#reg-date").value;
  loadDay(date).then((day) => {
    const s = day.saham.find((x) => x.ticker === ticker);
    if (!s) return;
    const center = state.meta.rezim_pusat.DTW[s.klaster_dtw];
    const meanRv = s.rv.reduce((a, b) => a + b, 0) / s.rv.length;
    $("#stock-title").textContent = ticker;
    $("#stock-body").innerHTML = `<dl class="kv">
        <dt>${t("detail_regime")}</dt><dd><span class="tag r-${esc(s.rezim)}">${esc(s.rezim)}</span> · ${t("detail_cluster", s.klaster_dtw)}</dd>
        <dt>${getLang() === "en" ? "63-session projection" : "Proyeksi 63 sesi"}</dt><dd class="${signClass(s.proyeksi)}">${fmtPct(s.proyeksi, 2, true)}</dd>
        <dt>ASR</dt><dd>${fmtNum(s.asr, 3)}</dd>
        <dt>${t("detail_rv")}</dt><dd>${fmtNum(meanRv, 2)}</dd>
        ${s.realisasi != null ? `<dt>${getLang() === "en" ? "Realised" : "Realisasi"}</dt><dd class="${signClass(s.realisasi)}">${fmtPct(s.realisasi, 2, true)} (${esc(s.rezim_aktual ?? "–")})</dd>` : ""}
      </dl>
      <h3>${t("detail_vs")}</h3>
      <div class="chart" id="stock-chart" role="img"></div>
      <p class="legend"><span><i style="border-color:var(--accent)"></i>${t("detail_stock")}</span><span><i style="border-color:var(--ink);border-top-style:dashed"></i>${t("detail_center")} (${esc(center.Rezim)})</span></p>`;
    const dlg = $("#stock");
    dlg.showModal();
    const idx = (arr) => arr.map((v, i) => [String(i + 1), v * 100]);
    lineChart($("#stock-chart"), [
      { name: t("detail_center"), values: idx(center.lintasan), color: "var(--ink)", dash: "4 3" },
      { name: ticker, values: idx(s.lintasan), color: "var(--accent)", width: 2.5 },
    ], { format: (v) => `${v.toFixed(0)}%`, xLabel: (i) => (getLang() === "en" ? `day ${i}` : `sesi ${i}`), ariaLabel: t("detail_vs") });
  }).catch(() => showStatus(t("load_err"), true, true));
}

// ------------------------------------------------------------------ backtest view
let backtestDrawn = false;
async function renderBacktest() {
  const bt = state.backtest;
  $("#bt-lede").textContent = t("bt_lede", fmtDate(bt.mulai), fmtDate(bt.akhir));
  const order = ["LQ45", ...STRATEGIES];
  const colors = { LQ45: "var(--ink)", "Equal Weight": "var(--muted-line)", "Mean–Variance": "var(--muted-line)" };
  const series = order.filter((s) => bt.kurva[s]).map((s) => ({
    name: stName(s),
    values: bt.kurva[s].map(([d, v]) => [d, v * 100]),
    color: s === state.profile ? "var(--accent)" : colors[s] || "var(--ink-2)",
    width: s === state.profile ? 3 : s === "LQ45" ? 2 : 1.25,
    dash: s === "LQ45" ? "" : s === "Equal Weight" ? "2 3" : s === "Mean–Variance" ? "6 3" : s === state.profile ? "" : "1 0",
  }));
  // profil terpilih digambar terakhir agar berada di atas
  series.sort((a, b) => (a.name === stName(state.profile)) - (b.name === stName(state.profile)));
  lineChart($("#bt-chart"), series, { xLabel: (d) => (d ? fmtDate(d) : ""), ariaLabel: t("bt_lede", fmtDate(bt.mulai), fmtDate(bt.akhir)) });
  $("#bt-legend").innerHTML = series.map((s) => `<span><i style="border-color:${s.color};border-top-width:${s.width}px;${s.dash && s.dash !== "1 0" ? "border-top-style:dashed" : ""}"></i>${esc(s.name)}</span>`).join("") + `<span>${t("focus_note")}</span>`;

  $("#bt-table tbody").innerHTML = order.filter((s) => bt.kinerja[s]).map((s) => {
    const p = bt.kinerja[s];
    return `<tr class="${s === state.profile ? "focus-row" : ""}"><td>${esc(stName(s))}</td>
      <td class="num ${signClass(p.return)}">${fmtPct(p.return, 2, true)}</td>
      <td class="num">${fmtPct(p.mdd, 2)}</td><td class="num">${fmtPct(p.cvar, 2)}</td>
      <td class="num">${fmtNum(p.sharpe)}</td><td class="num">${fmtNum(p.sortino)}</td><td class="num">${fmtNum(p.starr)}</td></tr>`;
  }).join("");

  const tbody = $("#q-table tbody");
  if (!backtestDrawn) tbody.innerHTML = `<tr><td colspan="8" class="loading">${t("loading")}</td></tr>`;
  try {
    const days = await Promise.all(state.meta.tanggal.map((d) => loadDay(d.tanggal)));
    tbody.innerHTML = days.map((d) => {
      const q = (model, metric) => d.kualitas.find((r) => r.model === model && r.jarak === "DTW")?.[metric];
      const m = d.metrik_proyeksi;
      return `<tr><td>${fmtDate(d.tanggal)}</td><td>${t(`kind_${d.jenis}`)}</td>
        <td class="num">${fmtNum(q("DTW", "silhouette"))}</td><td class="num">${fmtNum(q("Euclidean", "silhouette"))}</td>
        <td class="num">${fmtNum(q("DTW", "db"))}</td><td class="num">${fmtNum(q("Euclidean", "db"))}</td>
        <td class="num">${m ? fmtNum(m.mae) : "–"}</td><td class="num">${m ? fmtNum(m.brier) : "–"}</td></tr>`;
    }).join("");
    backtestDrawn = true;
  } catch {
    tbody.innerHTML = "";
    showStatus(t("load_err"), true, true);
  }
}

// ------------------------------------------------------------------ method view
async function renderMethod() {
  const m = state.meta;
  const p = m.parameter;
  const prof = PROFILES.map((pr) => {
    const s = chosenSettings(pr);
    return s ? `${stName(pr)}: ${fmtPct(s.maks_saham, 0)}, ${fmtPct(s.min_defensif, 0)}–${fmtPct(s.maks_defensif, 0)}, ASR > ${s.min_asr}` : "";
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
  const tbody = $("#lat-table tbody");
  try {
    const days = await Promise.all(m.tanggal.map((d) => loadDay(d.tanggal)));
    const ms = (v) => `${v.toLocaleString(locale(), { maximumFractionDigits: 0 })} ms`;
    tbody.innerHTML = days.map((d) => `<tr><td>${fmtDate(d.tanggal)}</td>
      <td class="num">${ms(d.latensi.klaster_knn_ms)}</td><td class="num">${ms(d.latensi.proyeksi_ms)}</td>
      <td class="num">${ms(d.latensi.optimasi_ms)}</td><td class="num">${ms(d.latensi.total_ms)}</td></tr>`).join("");
  } catch {
    showStatus(t("load_err"), true, true);
  }
}

// ------------------------------------------------------------------ quiz
function buildQuiz() {
  const body = $("#quiz-body");
  body.innerHTML = t("quiz").map(([q, opts], i) => `<fieldset class="q"><legend>${i + 1}. ${esc(q)}</legend>
    ${opts.map((o, j) => `<label><input type="radio" name="q${i}" value="${j + 1}">${esc(o)}</label>`).join("")}</fieldset>`).join("")
    + `<p id="quiz-result" class="p-name" aria-live="polite"></p>`;
}

function quizScore() {
  const vals = [0, 1, 2, 3, 4].map((i) => Number($(`#quiz-form input[name="q${i}"]:checked`)?.value || 0));
  if (vals.includes(0)) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return sum <= 8 ? "Conservative" : sum <= 11 ? "Balanced" : "Aggressive";
}

// ------------------------------------------------------------------ init
function setProfile(p) {
  state.profile = p;
  $$('input[name="profile"]').forEach((r) => { r.checked = r.value === p; });
}

function rerenderAll() {
  applyStatic();
  $("#lang-btn").textContent = t("lang_btn");
  $("#lang-btn").setAttribute("aria-label", t("lang_label"));
  rerenderSus();
  if (!state.meta) return;
  fillDateSelects();
  $("#updated").textContent = t("updated", fmtDate(state.meta.data_akhir), new Date(state.meta.dibuat).toLocaleDateString(locale()));
  renderRec();
  route();
}

function drawBrand() {
  const pts = state.backtest.kurva.LQ45.slice(-63).map((p) => p[1]);
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  $("#brand-line").setAttribute("points", pts.map((v, i) => `${i},${(18 - ((v - min) / span) * 16).toFixed(1)}`).join(" "));
}

function bind() {
  $("#rec-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!parseCapital()) { $("#capital").focus(); return; }
    renderRec();
  });
  $("#capital").addEventListener("blur", parseCapital);
  $$('input[name="profile"]').forEach((r) => r.addEventListener("change", () => { state.profile = r.value; }));
  $("#date-select").addEventListener("change", async () => {
    try { $("#date-hint").textContent = dateHint(await loadDay($("#date-select").value)); } catch { /* ditangani saat hitung */ }
  });
  $("#reg-date").addEventListener("change", renderRegime);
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
  $("#reg-table tbody").addEventListener("click", (e) => {
    const b = e.target.closest(".row-btn");
    if (b) openStock(b.dataset.ticker);
  });
  $("#stock-close").addEventListener("click", () => $("#stock").close());
  $("#stock").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  $("#quiz-open").addEventListener("click", () => { buildQuiz(); $("#quiz-err").hidden = true; $("#quiz").showModal(); });
  $("#quiz-cancel").addEventListener("click", () => $("#quiz").close());
  $("#quiz-form").addEventListener("change", () => {
    const p = quizScore();
    $("#quiz-result").textContent = p ? t("quiz_result", stName(p)) : "";
    if (p) $("#quiz-err").hidden = true;
  });
  $("#quiz-form").addEventListener("submit", (e) => {
    const p = quizScore();
    if (!p) { e.preventDefault(); $("#quiz-err").hidden = false; return; }
    setProfile(p);
    renderRec();
  });

  $("#lang-btn").addEventListener("click", () => { setLang(getLang() === "en" ? "id" : "en"); rerenderAll(); });
  $("#theme-btn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    route();
    renderRec();
  });
  window.addEventListener("hashchange", route);
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.meta) { route(); if (!$("#rekomendasi").hidden) renderRec(); } }, 200);
  });
}

async function init() {
  applyStatic();
  bind();
  // Kuesioner tidak butuh data model, jadi tetap bisa dipakai walau data gagal dimuat.
  initSus();
  route();
  showStatus(t("loading"));
  try {
    [state.meta, state.backtest] = await Promise.all([getJSON("data/meta.json"), getJSON("data/backtest.json")]);
  } catch {
    showStatus(t("load_err"), true, true);
    return;
  }
  showStatus("");
  drawBrand();
  rerenderAll();
}

init();
