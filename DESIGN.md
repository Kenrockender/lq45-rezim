# DESIGN.md (draf 3)

Disusun dari jawaban Kenneth pada 22 Des 2026. Bagian yang masih kosong ditandai `[menunggu]`.

## Identitas
Rezim LQ45 terasa seperti aplikasi investasi konsumen: tenang, jelas, dan langsung memberi jawaban. Isinya hasil riset skripsi, jadi setiap angka punya tanggal dan sumber. Tidak meniru satu produk atau template tertentu.

## Referensi
- Disukai: [Syntra](https://webflow.com/templates/html/syntra-tec-website-template) dan [Vantee](https://webflow.com/templates/html/vantee-website-template).
- Kurang disukai: [Cognira](https://webflow.com/templates/html/cognira-website-template), karena terlalu panjang.

Yang diambil dari kedua referensi (hasil membaca halaman demonya, bukan menyalin):
- Hampir monokrom. Vantee memakai abu batu hangat `#f5f5f4` dengan tinta cokelat tua `#2b2824`, Syntra memakai hitam `#09090b` dengan putih `#f9fafc`. Mode terang mengikuti Vantee, mode gelap mengikuti Syntra.
- Judul besar dengan bobot sedang (400 sampai 500) dan jarak huruf rapat (sekitar -0,04em), bukan judul tebal.
- Tombol berbentuk kapsul, isi gelap atau bergaris tipis.
- Hero Vantee menaruh kartu UI produk di samping judul. Di sini kartu itu adalah hasil rekomendasi yang asli.
- Banyak ruang kosong, satu hal penting per layar.

Yang tidak diambil: logo bar perusahaan, testimoni, bagian FAQ, foto stok, dan halaman yang panjang (pelajaran dari Cognira). Halaman dibatasi lima bagian.

## Pembaca dan layar pertama
- Pengguna: investor ritel. Penilai: dosen dan penguji.
- Dalam 5 detik pertama, yang terlihat adalah **rekomendasi alokasi untuk profil yang dipilih**, berupa satu kalimat hasil yang besar dan satu batang alokasi.
- Struktur: **satu halaman panjang** dengan lima bagian: Rekomendasi, Rezim saham, Uji 2026, Metode, Kuesioner. Menu atas melompat ke setiap bagian dan menandai bagian yang sedang dibaca.

## Kondisi "100% kas"
Ditampilkan apa adanya sebagai sinyal: "Model menyarankan menunggu." Disertai penjelasan dan hitungan rezim. Layar ini dirancang sama rapinya dengan layar yang alokasinya berisi saham.

## Tema
Mengikuti pengaturan perangkat. Ada tombol untuk mengganti tema. Kedua mode diuji.

## Palet
| Peran | Terang | Gelap | Alasan |
|---|---|---|---|
| Latar | `#f5f5f4` | `#09090b` | Mengikuti referensi |
| Permukaan | `#ffffff` | `#141417` | Kartu hasil dan bagian berselang |
| Teks | `#2b2824` | `#f9fafc` | Kontras tinggi |
| Teks kedua | `#645e54` | `#a3a3ab` | Keterangan, kontras minimal 4.5:1 |
| Aksen | sama dengan teks | sama dengan teks | Monokrom seperti referensi. Dengan begitu satu-satunya warna di halaman adalah warna data |
| Bullish | `#1f8a5b` | `#4cc38a` | Hijau giok |
| Sideways | `#b7791f` | `#e0a84a` | Kuning kunyit |
| Bearish | `#c8432b` | `#f07a62` | Merah cabai. Juga dipakai untuk garis LQ45 di grafik uji |
| Kas | `#8a847a` | `#8e8e96` | Abu netral |
| Emas | `#a8842f` | `#d4b25c` | Warna aset itu sendiri |

Saham di batang alokasi memakai warna tinta dengan opasitas yang menurun, supaya tetap satu keluarga dan tidak menambah warna baru. Tidak ada gradien, glow, atau latar berpola.

## Tipografi
- Judul dan angka besar: **Plus Jakarta Sans**, bobot 500, jarak huruf rapat. Huruf ini dibuat foundry Indonesia (Tokotype) untuk identitas Jakarta. File font disimpan sendiri di situs.
- Isi, label, dan tabel: huruf sistem dengan angka tabular.

## Gerak (MOTION 3)
- Judul utama muncul per kata dari bawah.
- Garis kecil di logo tergambar dari 63 sesi terakhir indeks LQ45.
- Batang alokasi tumbuh dari nol, dan angka utama menghitung naik.
- Pilihan profil adalah kontrol bergeser: penanda hitamnya meluncur ke pilihan baru.
- Bagian halaman muncul saat di-scroll.
- 46 kotak saham muncul bergantian, garis 63 sesinya tergambar, dan kotak bergeser ke posisi baru saat disaring atau diurutkan.
- Kurva uji 2026 tergambar dari kiri ke kanan, lalu label di ujung garis muncul.
- Di bagian Metode, garis progres di samping empat langkah terisi mengikuti scroll, dan nomor langkah menyala saat dilewati.

Batas: tidak ada gerakan lebih dari 5 detik tanpa tombol jeda. Semua gerakan mati jika `prefers-reduced-motion` aktif.

## Dial
ENERGY 2 / RHYTHM 2 / MOTION 3

## Nama dan logo
`[menunggu]` Sementara memakai teks "Rezim LQ45" dan garis 63 sesi LQ45 sebagai tanda.
