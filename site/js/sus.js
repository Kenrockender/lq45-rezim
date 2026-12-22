import { getLang, locale } from "./i18n.js";
import { SHEETS_URL } from "./config.js";

const $ = (s) => document.querySelector(s);
const KEY = "sus-responses";
const N = 10;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// Pernyataan ganjil bernada positif, genap bernada negatif (urutan asli SUS).
const ITEMS = {
  id: [
    "Saya berpikir akan menggunakan sistem ini lagi.",
    "Saya merasa sistem ini rumit untuk digunakan.",
    "Saya merasa sistem ini mudah digunakan.",
    "Saya membutuhkan bantuan dari orang lain atau teknisi dalam menggunakan sistem ini.",
    "Saya merasa fitur-fitur sistem ini berjalan dengan semestinya.",
    "Saya merasa ada banyak hal yang tidak konsisten (tidak serasi) pada sistem ini.",
    "Saya merasa orang lain akan memahami cara menggunakan sistem ini dengan cepat.",
    "Saya merasa sistem ini membingungkan.",
    "Saya merasa tidak ada hambatan dalam menggunakan sistem ini.",
    "Saya perlu membiasakan diri terlebih dahulu sebelum menggunakan sistem ini.",
  ],
  en: [
    "I think that I would like to use this system frequently.",
    "I found the system unnecessarily complex.",
    "I thought the system was easy to use.",
    "I think that I would need the support of a technical person to be able to use this system.",
    "I found the various functions in this system were well integrated.",
    "I thought there was too much inconsistency in this system.",
    "I would imagine that most people would learn to use this system very quickly.",
    "I found the system very cumbersome to use.",
    "I felt very confident using the system.",
    "I needed to learn a lot of things before I could get going with this system.",
  ],
};

const TXT = {
  id: {
    scale: ["Sangat tidak setuju", "Tidak setuju", "Netral", "Setuju", "Sangat setuju"],
    count: (i) => `Pertanyaan ${i} dari ${N}`,
    count_final: "Terakhir",
    count_done: "Selesai",
    final_title: "Hampir selesai. Siapa yang mengisi?",
    name: "Nama atau kode responden (opsional)",
    role: "Peran",
    comment: "Saran atau kendala (opsional)",
    save: "Simpan jawaban",
    score_title: "Skor SUS Anda",
    above: "Di atas rata-rata acuan 68 (Sauro, 2011).",
    below: "Di bawah rata-rata acuan 68 (Sauro, 2011).",
    avg: "rata-rata 68",
    thanks: "Terima kasih.",
    consent: "Jawaban dipakai untuk evaluasi skripsi dan dikirim ke tim peneliti. Isi kode (misalnya R01) jika tidak ingin menulis nama.",
    send_local: "Jawaban tersimpan di perangkat ini.",
    send_sending: "Mengirim jawaban ke tim…",
    send_sent: "Jawaban sudah terkirim ke tim.",
    send_queued: "Belum terkirim karena koneksi. Jawaban disimpan di perangkat dan dikirim ulang otomatis.",
    send_failed: "Jawaban gagal dikirim dan browser ini tidak bisa menyimpannya. Coba lagi nanti.",
    st_sent: "Terkirim", st_pending: "Belum terkirim", st_col: "Ke Google Sheets",
    next: "Isi untuk responden berikutnya",
    empty: "Belum ada jawaban di perangkat ini.",
    summary: (n) => `rata-rata skor SUS dari ${n} responden`,
    anon: "Tanpa nama",
    del: (i) => `Hapus jawaban nomor ${i}`,
    confirm_clear: (n) => `Hapus ${n} jawaban dari perangkat ini? Unduh CSV dulu jika masih diperlukan. Tindakan ini tidak bisa dibatalkan.`,
    confirm_one: "Hapus jawaban ini?",
    roles: { investor: "Investor ritel", dosen: "Dosen atau penguji", mahasiswa: "Mahasiswa", lainnya: "Lainnya" },
    storage_err: "Browser ini tidak mengizinkan penyimpanan lokal, jadi jawaban tidak bisa disimpan. Coba browser lain atau matikan mode privat.",
  },
  en: {
    scale: ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"],
    count: (i) => `Question ${i} of ${N}`,
    count_final: "Last step",
    count_done: "Done",
    final_title: "Almost done. Who is answering?",
    name: "Name or respondent code (optional)",
    role: "Role",
    comment: "Suggestions or problems (optional)",
    save: "Save answers",
    score_title: "Your SUS score",
    above: "Above the reference average of 68 (Sauro, 2011).",
    below: "Below the reference average of 68 (Sauro, 2011).",
    avg: "average 68",
    thanks: "Thank you.",
    consent: "Answers are used for the thesis evaluation and sent to the research team. Enter a code (for example R01) if you prefer not to write your name.",
    send_local: "Answer saved on this device.",
    send_sending: "Sending your answer to the team…",
    send_sent: "Your answer has been sent to the team.",
    send_queued: "Not sent yet because of the connection. It is saved on this device and will be resent automatically.",
    send_failed: "The answer could not be sent and this browser cannot store it. Please try again later.",
    st_sent: "Sent", st_pending: "Not sent", st_col: "To Google Sheets",
    next: "Start for the next respondent",
    empty: "No answers on this device yet.",
    summary: (n) => `mean SUS score from ${n} respondents`,
    anon: "Anonymous",
    del: (i) => `Delete answer ${i}`,
    confirm_clear: (n) => `Delete ${n} answers from this device? Download the CSV first if you still need them. This cannot be undone.`,
    confirm_one: "Delete this answer?",
    roles: { investor: "Retail investor", dosen: "Lecturer or examiner", mahasiswa: "Student", lainnya: "Other" },
    storage_err: "This browser does not allow local storage, so answers cannot be saved. Try another browser or turn off private mode.",
  },
};

const tx = () => TXT[getLang()];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (v) => v.toLocaleString(locale(), { maximumFractionDigits: 1 });

// step: 0..9 = pertanyaan, 10 = data responden, 11 = hasil
const s = { step: 0, answers: Array(N).fill(0), name: "", role: "investor", comment: "", score: null, sendState: "" };
let advanceTimer;

export function susScore(answers) {
  // Butir ganjil: nilai - 1. Butir genap: 5 - nilai. Jumlah dikali 2,5.
  return answers.reduce((sum, v, i) => sum + (i % 2 === 0 ? v - 1 : 5 - v), 0) * 2.5;
}

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}

function save(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

function stageHTML() {
  const t = tx();
  if (s.step < N) {
    const i = s.step;
    return `<fieldset class="sus-q" id="sus-q" tabindex="-1">
      <legend>${esc(ITEMS[getLang()][i])}</legend>
      <div class="sus-opts">
        ${t.scale.map((label, j) => `<label class="sus-opt"><input type="radio" name="sus-a" value="${j + 1}"${s.answers[i] === j + 1 ? " checked" : ""}>
          <span class="n">${j + 1}</span><span class="l">${esc(label)}</span></label>`).join("")}
      </div></fieldset>`;
  }
  if (s.step === N) {
    return `<form class="sus-form-final" id="sus-final" novalidate>
      <h3 class="sus-final-title">${t.final_title}</h3>
      <div class="two">
        <div class="field"><label for="sus-name">${t.name}</label><input id="sus-name" type="text" autocomplete="off" maxlength="60" value="${esc(s.name)}"></div>
        <div class="field"><label for="sus-role">${t.role}</label><select id="sus-role">
          ${Object.entries(t.roles).map(([k, v]) => `<option value="${k}"${s.role === k ? " selected" : ""}>${esc(v)}</option>`).join("")}
        </select></div>
      </div>
      <div class="field"><label for="sus-comment">${t.comment}</label><textarea id="sus-comment" rows="3" maxlength="1000">${esc(s.comment)}</textarea></div>
      <div class="hp" aria-hidden="true"><label for="sus-website">Website</label><input id="sus-website" type="text" tabindex="-1" autocomplete="off"></div>
      <p class="note">${t.consent}</p>
      <p class="error" id="sus-err" hidden></p>
      <div><button type="submit" class="primary">${t.save}</button></div>
    </form>`;
  }
  const above = s.score >= 68;
  return `<div class="sus-result-view">
    <p class="hint">${t.score_title}</p>
    <p class="big-number" id="sus-score-num">0</p>
    <div class="gauge" role="img" aria-label="${fmt(s.score)} / 100">
      <span class="fill" id="sus-gauge-fill"></span>
      <span class="avg" style="left:68%"><span>${t.avg}</span></span>
      <span class="ticks" aria-hidden="true"><span>0</span><span>50</span><span>100</span></span>
    </div>
    <p>${above ? t.above : t.below}</p>
    <p class="note">${t.thanks} <span id="sus-send-note" aria-live="polite">${t[`send_${s.sendState}`] || ""}</span></p>
    <button type="button" class="primary" id="sus-again">${t.next}</button>
  </div>`;
}

function renderChrome() {
  const t = tx();
  const answered = s.answers.filter(Boolean).length;
  $("#sus-count").textContent = s.step < N ? t.count(s.step + 1) : s.step === N ? t.count_final : t.count_done;
  $("#sus-bar-fill").style.width = `${(s.step >= N ? 1 : answered / N) * 100}%`;
  $("#sus-back").hidden = s.step === 0 || s.step > N;
  $("#sus-nav").hidden = s.step > N;
  document.querySelector(".sus-keys").hidden = s.step >= N;
}

function wireStage() {
  if (s.step < N) {
    for (const input of document.querySelectorAll('#sus-q input[name="sus-a"]')) {
      input.addEventListener("change", () => choose(Number(input.value)));
    }
  } else if (s.step === N) {
    $("#sus-name").addEventListener("input", (e) => { s.name = e.target.value; });
    $("#sus-role").addEventListener("change", (e) => { s.role = e.target.value; });
    $("#sus-comment").addEventListener("input", (e) => { s.comment = e.target.value; });
    $("#sus-final").addEventListener("submit", submit);
  } else {
    $("#sus-again").addEventListener("click", restart);
    countScore();
  }
}

// dir: 1 maju, -1 mundur, 0 tanpa animasi
function go(step, dir = 1, focus = true) {
  clearTimeout(advanceTimer);
  const stage = $("#sus-stage");
  const swap = () => {
    s.step = step;
    stage.innerHTML = stageHTML();
    renderChrome();
    wireStage();
    if (focus) {
      // Fokus ke pertanyaan, bukan ke pilihan pertama, agar tidak terlihat sudah terpilih.
      const target = stage.querySelector("input:checked") || stage.querySelector("#sus-q, #sus-name, #sus-again");
      target?.focus({ preventScroll: true });
    }
  };
  if (!dir || reduced.matches || !stage.firstElementChild) { swap(); return; }
  const out = stage.firstElementChild.animate(
    [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-40 * dir}px)` }],
    { duration: 180, easing: "ease-in", fill: "forwards" });
  out.onfinish = () => {
    swap();
    stage.firstElementChild?.animate(
      [{ opacity: 0, transform: `translateX(${40 * dir}px)` }, { opacity: 1, transform: "none" }],
      { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
  };
}

function choose(v) {
  s.answers[s.step] = v;
  const r = document.querySelector(`#sus-q input[value="${v}"]`);
  if (r) r.checked = true;
  renderChrome();
  // Jeda singkat agar pilihan terlihat sebelum pindah.
  clearTimeout(advanceTimer);
  advanceTimer = setTimeout(() => go(s.step + 1, 1), reduced.matches ? 0 : 260);
}

function countScore() {
  const num = $("#sus-score-num");
  const fill = $("#sus-gauge-fill");
  const to = s.score;
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${to}%`; }));
  if (reduced.matches) { num.textContent = fmt(to); return; }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / 1200);
    num.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3)) * 2) / 2);
    if (p < 1) requestAnimationFrame(step); else num.textContent = fmt(to);
  };
  requestAnimationFrame(step);
}

function submit(e) {
  e.preventDefault();
  const missing = s.answers.findIndex((v) => !v);
  if (missing >= 0) { go(missing, -1); return; }
  s.score = susScore(s.answers);
  const record = {
    id: newId(), time: new Date().toISOString(), name: s.name.trim(), role: s.role,
    answers: [...s.answers], score: s.score, comment: s.comment.trim(), lang: getLang(),
    sent: false,
  };
  const website = $("#sus-website")?.value || "";
  let storedLocally = true;
  try {
    save([...load(), record]);
  } catch {
    storedLocally = false;
  }
  if (!storedLocally && !SHEETS_URL) {
    const err = $("#sus-err");
    err.textContent = tx().storage_err;
    err.hidden = false;
    return;
  }
  s.sendState = SHEETS_URL ? "sending" : "local";
  renderSaved();
  go(N + 1, 1);
  if (SHEETS_URL) {
    send(record, website).then((ok) => {
      if (ok && storedLocally) markSent(record.id);
      s.sendState = ok ? "sent" : storedLocally ? "queued" : "failed";
      updateSendNote();
      renderSaved();
    });
  }
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Body dikirim sebagai text/plain supaya browser tidak mengirim preflight CORS ke Apps Script.
async function send(record, website = "") {
  try {
    const res = await fetch(SHEETS_URL, {
      method: "POST",
      body: JSON.stringify({ ...record, sent: undefined, website }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data.ok === true;
  } catch {
    return false;
  }
}

function markSent(id) {
  const list = load();
  const r = list.find((x) => x.id === id);
  if (r) { r.sent = true; save(list); }
}

// Jawaban yang belum terkirim (misalnya karena offline) dikirim ulang saat halaman dibuka.
async function retryPending() {
  if (!SHEETS_URL) return;
  for (const r of load().filter((x) => x.id && !x.sent)) {
    if (await send(r)) markSent(r.id);
  }
  renderSaved();
}

function updateSendNote() {
  const note = $("#sus-send-note");
  if (note) note.textContent = tx()[`send_${s.sendState}`] || "";
}

function restart() {
  // Peran dipertahankan karena satu sesi UAT biasanya berisi satu kelompok responden.
  s.answers = Array(N).fill(0);
  s.name = ""; s.comment = ""; s.score = null;
  go(0, 1);
}

function renderSaved() {
  const list = load();
  const t = tx();
  const sc = $("#sus-status-col");
  if (sc) sc.textContent = t.st_col;
  const tbody = $("#sus-table tbody");
  $("#sus-csv").disabled = !list.length;
  $("#sus-clear").disabled = !list.length;
  if (!list.length) {
    $("#sus-summary").innerHTML = `<p class="hint">${t.empty}</p>`;
    tbody.innerHTML = "";
    $("#sus-table").hidden = true;
    return;
  }
  $("#sus-table").hidden = false;
  const avg = list.reduce((a, r) => a + r.score, 0) / list.length;
  $("#sus-summary").innerHTML = `<p><strong class="sus-avg">${fmt(avg)}</strong> ${t.summary(list.length)}</p>`;
  tbody.innerHTML = list.map((r, i) => `<tr>
    <td>${i + 1}</td>
    <td>${new Date(r.time).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })}</td>
    <td>${esc(r.name || t.anon)}</td>
    <td>${esc(t.roles[r.role] || r.role)}</td>
    <td class="num">${fmt(r.score)}</td>
    ${SHEETS_URL ? `<td>${r.sent ? t.st_sent : t.st_pending}</td>` : ""}
    <td><button type="button" class="ghost sus-del" data-i="${i}" aria-label="${esc(t.del(i + 1))}">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6"/></svg></button></td>
  </tr>`).join("");
}

function csvCell(v) {
  const str = String(v ?? "");
  return /[",\n;]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function downloadCsv() {
  const list = load();
  if (!list.length) return;
  const head = ["no", "waktu", "responden", "peran", ...ITEMS.id.map((_, i) => `Q${i + 1}`), "skor_sus", "saran"];
  const rows = list.map((r, i) => [i + 1, r.time, r.name, r.role, ...r.answers, r.score, r.comment]);
  const csv = "\ufeff" + [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  const now = new Date();
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  a.href = url;
  a.download = `sus-lq45-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function rerenderSus() {
  // Dipanggil saat bahasa berganti: gambar ulang langkah yang sama tanpa animasi.
  go(s.step, 0, false);
  renderSaved();
}

export function initSus() {
  $("#sus-back").addEventListener("click", () => go(Math.max(0, s.step - 1), -1));

  // Tombol 1-5 memilih jawaban saat fokus ada di kartu atau tidak ada di kolom isian.
  document.addEventListener("keydown", (e) => {
    if (s.step >= N || e.altKey || e.ctrlKey || e.metaKey) return;
    if (!/^[1-5]$/.test(e.key)) return;
    const a = document.activeElement;
    const typing = a && (a.matches("input[type=text], input[type=search], input[inputmode], textarea, select"));
    if (typing) return;
    const card = $("#sus-card").getBoundingClientRect();
    const onScreen = card.top < innerHeight * 0.8 && card.bottom > innerHeight * 0.2;
    if (!onScreen && !$("#sus-card").contains(a)) return;
    e.preventDefault();
    choose(Number(e.key));
  });

  $("#sus-table tbody").addEventListener("click", (e) => {
    const b = e.target.closest(".sus-del");
    if (!b || !confirm(tx().confirm_one)) return;
    const list = load();
    list.splice(Number(b.dataset.i), 1);
    save(list);
    renderSaved();
  });
  $("#sus-csv").addEventListener("click", downloadCsv);
  $("#sus-clear").addEventListener("click", () => {
    const n = load().length;
    if (!n || !confirm(tx().confirm_clear(n))) return;
    save([]);
    renderSaved();
  });

  if (SHEETS_URL) {
    const th = document.createElement("th");
    th.scope = "col";
    th.id = "sus-status-col";
    $("#sus-table thead tr").insertBefore(th, $("#sus-table thead th:last-child"));
  }
  go(0, 0, false);
  renderSaved();
  retryPending();
}
