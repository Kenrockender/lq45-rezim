/**
 * Penerima jawaban kuesioner SUS dari web Rezim LQ45.
 * Tempel di Extensions > Apps Script pada Google Sheet tim, lalu deploy sebagai Web app.
 * Panduan lengkap: apps-script/PANDUAN.md
 */

const SHEET_NAME = "Jawaban SUS";
const HEADER = [
  "diterima", "dikirim_browser", "id", "responden", "peran",
  "Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "Q10",
  "skor_sus", "saran", "bahasa",
];
const ROLES = ["investor", "dosen", "mahasiswa", "lainnya"];

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADER);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Teks dari pengguna dibersihkan dan diawali tanda kutip jika diawali =, +, - atau @,
// supaya tidak dibaca Sheets sebagai rumus.
function clean_(value, max) {
  let s = String(value == null ? "" : value).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: "bad_json" });
  }

  // Kolom jebakan: diisi oleh bot, tidak terlihat oleh manusia.
  if (body.website) return json_({ ok: true });

  const answers = body.answers;
  if (!Array.isArray(answers) || answers.length !== 10 ||
      !answers.every((v) => Number.isInteger(v) && v >= 1 && v <= 5)) {
    return json_({ ok: false, error: "bad_answers" });
  }
  const role = ROLES.indexOf(body.role) >= 0 ? body.role : "lainnya";
  const id = clean_(body.id, 64);
  if (!id) return json_({ ok: false, error: "bad_id" });

  // Skor dihitung ulang di server, tidak memakai angka dari browser.
  const score = answers.reduce((sum, v, i) => sum + (i % 2 === 0 ? v - 1 : 5 - v), 0) * 2.5;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = sheet_();
    // Kirim ulang dengan id yang sama tidak menambah baris ganda.
    const last = sh.getLastRow();
    if (last > 1) {
      const ids = sh.getRange(2, 3, last - 1, 1).getValues().flat();
      if (ids.indexOf(id) >= 0) return json_({ ok: true, duplicate: true });
    }
    sh.appendRow([
      new Date(), clean_(body.time, 40), id, clean_(body.name, 60), role,
      ...answers, score, clean_(body.comment, 1000), clean_(body.lang, 5),
    ]);
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true });
}

function doGet() {
  return json_({ ok: true, service: "sus-lq45" });
}

// Jalankan sekali dari editor untuk membuat sheet dan header.
function setup() {
  sheet_();
}
