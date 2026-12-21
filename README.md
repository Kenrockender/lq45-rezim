# Rezim LQ45

Web untuk mencoba model skripsi *Klasterisasi Rezim Saham LQ45 dengan DTW Multivariat dan Optimasi Portofolio Berdasarkan Profil Risiko*.

## Cara kerja

1. `pipeline/build.py` menjalankan logika yang sama dengan notebook `LQ45 - DTW dan Optimasi Portofolio.ipynb`, dengan data yfinance sampai sesi terakhir. Hasilnya ditulis ke `site/data/`:
   - `meta.json`: daftar tanggal, k terpilih, tuning profil, pusat klaster, latensi pelatihan.
   - `backtest.json`: backtest bergulir sejak sesi pertama 2026.
   - `d/<tanggal>.json`: rezim, proyeksi, bobot 5 strategi, kinerja, kualitas klaster, dan latensi inferensi per tanggal evaluasi.
2. `site/` adalah web statis (HTML, CSS, JavaScript tanpa framework) yang membaca JSON tersebut.
3. GitHub Actions (`.github/workflows/update-data.yml`) menjalankan pipeline setiap hari bursa pukul 18:00 WIB dan meng-commit data baru. Vercel otomatis deploy ulang setiap ada commit.

## Menjalankan lokal

```
pip install -r pipeline/requirements.txt
python pipeline/build.py
python -m http.server 8000 --bind 127.0.0.1 --directory site
```

Buka http://127.0.0.1:8000.

## Yang perlu dicek tim

- Daftar anggota LQ45 setelah Februari 2026 di `pipeline/build.py` (bagian `august_2026` dan snapshot 18 Nov 2026) disusun dari Wikipedia dan berita. Cocokkan dengan pengumuman BEI.
- BI-Rate Juni sampai Desember 2026 diambil dari bi.go.id pada 21 Des 2026.
- Kuesioner profil risiko di web adalah panduan skor sederhana, bukan instrumen tervalidasi.
