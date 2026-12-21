import { getLang, locale } from "./i18n.js";

const $ = (s) => document.querySelector(s);
const KEY = "sus-responses";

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
    missing: (list) => `Pernyataan nomor ${list} belum dijawab.`,
    score_title: "Skor SUS Anda",
    above: "Di atas rata-rata acuan 68 (Sauro, 2011).",
    below: "Di bawah rata-rata acuan 68 (Sauro, 2011).",
    thanks: "Jawaban tersimpan. Terima kasih. Formulir sudah dikosongkan untuk responden berikutnya.",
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
    missing: (list) => `Statement ${list} has not been answered.`,
    score_title: "Your SUS score",
    above: "Above the reference average of 68 (Sauro, 2011).",
    below: "Below the reference average of 68 (Sauro, 2011).",
    thanks: "Answer saved. Thank you. The form has been cleared for the next respondent.",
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

function fmt(v) {
  return v.toLocaleString(locale(), { maximumFractionDigits: 1 });
}

function renderItems() {
  const keep = readAnswers();
  const scale = tx().scale;
  $("#sus-items").innerHTML = ITEMS[getLang()].map((text, i) => `<li>
    <fieldset class="sus-q" id="sus-q${i}">
      <legend>${esc(text)}</legend>
      <div class="sus-scale">
        ${scale.map((label, j) => `<label><input type="radio" name="s${i}" value="${j + 1}"${keep[i] === j + 1 ? " checked" : ""}>
          <span class="sus-n">${j + 1}</span><span class="sus-l">${esc(label)}</span></label>`).join("")}
      </div>
    </fieldset></li>`).join("");
}

function readAnswers() {
  return ITEMS.id.map((_, i) => Number(document.querySelector(`#sus-form input[name="s${i}"]:checked`)?.value || 0));
}

function renderSaved() {
  const list = load();
  const t = tx();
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
    <td><button type="button" class="ghost sus-del" data-i="${i}" aria-label="${esc(t.del(i + 1))}">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6"/></svg></button></td>
  </tr>`).join("");
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv() {
  const list = load();
  if (!list.length) return;
  const head = ["no", "waktu", "responden", "peran", ...ITEMS.id.map((_, i) => `Q${i + 1}`), "skor_sus", "saran"];
  const rows = list.map((r, i) => [i + 1, r.time, r.name, r.role, ...r.answers, r.score, r.comment]);
  const csv = "\ufeff" + [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  const now = new Date();
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  a.download = `sus-lq45-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function rerenderSus() {
  renderItems();
  renderSaved();
}

export function initSus() {
  const form = $("#sus-form");
  const err = $("#sus-err");

  form.addEventListener("change", (e) => {
    const q = e.target.closest(".sus-q");
    if (q) q.removeAttribute("aria-invalid");
    if (!readAnswers().includes(0)) err.hidden = true;
  });

  form.addEventListener("reset", () => {
    err.hidden = true;
    $("#sus-result").innerHTML = "";
    document.querySelectorAll(".sus-q").forEach((q) => q.removeAttribute("aria-invalid"));
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = tx();
    const answers = readAnswers();
    const missing = answers.map((v, i) => (v ? null : i + 1)).filter(Boolean);
    document.querySelectorAll(".sus-q").forEach((q, i) => q.toggleAttribute("aria-invalid", !answers[i]));
    if (missing.length) {
      err.textContent = t.missing(missing.join(", "));
      err.hidden = false;
      document.querySelector(`#sus-q${missing[0] - 1} input`).focus();
      return;
    }
    const score = susScore(answers);
    const record = {
      time: new Date().toISOString(),
      name: $("#sus-name").value.trim(),
      role: $("#sus-role").value,
      answers, score,
      comment: $("#sus-comment").value.trim(),
    };
    try {
      save([...load(), record]);
    } catch {
      err.textContent = t.storage_err;
      err.hidden = false;
      return;
    }
    const role = $("#sus-role").value;
    form.reset();
    $("#sus-role").value = role;
    $("#sus-result").innerHTML = `<div class="sus-score">
      <p class="hint">${t.score_title}</p>
      <p class="big-number">${fmt(score)}</p>
      <p>${score >= 68 ? t.above : t.below}</p>
      <p class="note">${t.thanks}</p></div>`;
    renderSaved();
    $("#sus-result").scrollIntoView({ block: "nearest" });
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

  rerenderSus();
}
