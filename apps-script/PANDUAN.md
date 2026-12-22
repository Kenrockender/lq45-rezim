# Menyambungkan kuesioner ke Google Sheets

Sekitar 5 menit. Dikerjakan sekali dengan akun Google pribadi Kenneth.

## 1. Buat sheet
1. Buka [sheets.new](https://sheets.new). Beri nama, misalnya **UAT Rezim LQ45**.
2. Bagikan ke Hillal, Werren, dan dosen pembimbing lewat tombol **Share** (cukup akses Viewer atau Editor).

## 2. Tempel skrip
1. Di sheet itu, buka **Extensions > Apps Script**.
2. Hapus isi `Code.gs`, lalu tempel seluruh isi file `apps-script/Code.gs` dari repo ini.
3. Klik ikon simpan.
4. Di daftar fungsi di toolbar, pilih **setup**, lalu klik **Run**.
5. Google akan meminta izin. Pilih akun Anda, klik **Advanced > Go to project (unsafe)**, lalu **Allow**. Peringatan ini muncul karena skripnya buatan sendiri dan belum diverifikasi Google. Skrip ini hanya bisa mengubah sheet tempat ia dipasang.
6. Kembali ke sheet. Tab baru **Jawaban SUS** dengan baris judul sudah ada.

## 3. Deploy
1. Di Apps Script, klik **Deploy > New deployment**.
2. Klik ikon roda gigi di sebelah *Select type*, pilih **Web app**.
3. Isi:
   - Description: `SUS LQ45`
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Klik **Deploy**, lalu salin **Web app URL** (diakhiri `/exec`).

"Anyone" diperlukan supaya responden bisa mengirim tanpa login Google. Orang lain tetap tidak bisa membaca sheet. Mereka hanya bisa menambah baris lewat alamat itu, dan skrip menolak isian yang formatnya tidak sesuai.

## 4. Kirim alamatnya
Kirim Web app URL tadi ke chat. Alamat itu akan dimasukkan ke `site/js/config.js`, lalu web di-deploy ulang.

## Kalau skrip diubah
Setiap kali isi `Code.gs` diubah, buka **Deploy > Manage deployments**, klik ikon pensil, pilih **Version: New version**, lalu **Deploy**. Alamat `/exec` tidak berubah.

## Kolom di sheet
| Kolom | Isi |
|---|---|
| diterima | Waktu server Google menerima jawaban |
| dikirim_browser | Waktu responden menekan Simpan (UTC) |
| id | Kode unik per jawaban, mencegah baris ganda |
| responden, peran | Diisi responden |
| Q1–Q10 | Jawaban 1 sampai 5 |
| skor_sus | Dihitung ulang di server: butir ganjil (nilai − 1), butir genap (5 − nilai), jumlah × 2,5 |
| saran | Teks bebas |
| bahasa | `id` atau `en` |
