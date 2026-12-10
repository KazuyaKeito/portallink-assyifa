# Portal Link (Vercel Functions + Upstash Redis)

Struktur:
- public/index.html -> halaman portal
- api/config.js     -> API /api/config (baca publik, tulis hanya admin)
- api/scores.js     -> API /api/scores (papan skor 10 besar; hapus hanya admin)
- vercel.json, package.json (tanpa dependency)

Cara deploy:
1. Upload folder ini ke repo GitHub, lalu di Vercel: Add New > Project > Import repo.
   Framework Preset: "Other". Biarkan Build Command kosong (Output Directory sudah diatur di vercel.json).
   (Alternatif: npm i -g vercel, lalu `vercel --prod` di folder ini.)
2. Hubungkan database: di proyek Vercel buka tab Storage (atau Marketplace), pilih
   Upstash > Redis (paket gratis cukup), lalu Connect ke proyek ini.
   Variabel KV_REST_API_URL dan KV_REST_API_TOKEN akan ditambahkan otomatis.
3. Project Settings > Environment Variables > tambahkan
   ADMIN_PASSWORD = password admin kamu (Production, Preview, Development).
4. Redeploy. Klik logo 5x, masukkan password, lalu edit link / kunci game.
   Perubahan tersimpan di Redis dan terlihat semua pengunjung
   (halaman memuat ulang konfigurasi tiap 30 detik).

Catatan: tidak ada password bawaan di kode. Jika ADMIN_PASSWORD belum diisi,
login admin akan selalu ditolak.

Papan skor 10 besar:
- Game Snake, Bean, Cat, Chess, dan Kartu Asmaul Husna punya papan skor sendiri (disimpan di Redis yang sama, key portal_scores_<game>).
- Saat game over dan skor masuk 10 besar, pemain diminta mengisi nama. Skor di luar 10 besar otomatis terhapus.
- Admin melihat tombol 🗑️ di tiap baris skor dan tombol "Hapus semua skor".
- Tidak ada dependensi baru dan tidak ada perubahan di vercel.json / package.json.

Password admin: isi variabel ADMIN_PASSWORD di Vercel (Settings > Environment Variables),
lalu Redeploy. Jangan menuliskannya di source code.

---

## Pembaruan (optimasi, karakter game CSS, database)

File yang berubah: `public/index.html`, `api/config.js`, `api/scores.js`, `README.md`.
Tidak berubah: `vercel.json`, `package.json`, `.git`, struktur folder. Tidak ada dependensi baru, tidak ada secret di kode.

Performa:
- Tidak ada lagi animasi yang memicu repaint layar penuh (gradasi body, blur 60px, backdrop-filter, teks gradasi).
- Satu loop latar yang hemat (sprite gelembung, 30 fps, berhenti saat tab tersembunyi / saat bermain / saat layar masuk).
- Kursor & efek klik hanya berjalan selama ada partikel. Skor terbaik di-cache (tidak lagi membaca localStorage tiap frame).
- Render kartu tidak diulang bila data server tidak berubah. Polling berhenti saat tab tidak aktif.
- Mode hemat otomatis bila perangkat lemah (bisa diubah lewat tombol di footer).

Database:
- Semua panggilan Redis punya batas waktu (4,5 dtk) dan 1x ulang otomatis.
- GET /api/config di-cache CDN Vercel 10 dtk (admin selalu mendapat data terbaru). GET /api/scores semua game = 1 panggilan Redis (sebelumnya 3 berurutan).
- Saran Vercel: Project Settings > Functions > Function Region = Singapore (sin1), dan buat database Upstash di region Singapore juga.
- Pengiriman skor ganda (akibat retry) tidak tercatat dua kali; nama game tak dikenal (mis. "constructor") ditolak.

---

## Pembaruan v4: Chess berwaktu + skin, Kartu Asmaul Husna

File yang berubah: `public/index.html`, `api/config.js`, `api/scores.js`, `README.md`.
Tidak berubah: `vercel.json`, `package.json`, `.git`, struktur folder. Tidak ada dependensi baru, tidak ada secret di kode.

Royal Chess:
- Timer mulai saat langkah pertama Putih. Rekor = waktu menang (skakmat) tercepat. Kalah/remis tidak dicatat.
- Undo tetap ada, tetapi menambah penalti 30 detik (dan dinonaktifkan setelah menang).
- Dua skin: Classic (lama) dan Mechanic (neon futuristik, bidak robot SVG). Pilihan skin diingat di browser.

Kartu Asmaul Husna (key game: `memory`):
- Level: lihat pembaruan v4.3 di bawah (kini 3x3 sampai 10x10).
- Setiap level diawali pratinjau hafalan; waktu dihitung setelah kartu ditutup dan berhenti saat tab disembunyikan.
- Mode Kejuaraan: total waktu semua level masuk papan 10 tercepat. Mode Latihan: pilih level, tidak dicatat.

Database (papan skor):
- `GET /api/scores` kini mengembalikan 5 game. Key Redis baru: `portal_scores_chess`, `portal_scores_memory` (dibuat otomatis).
- Game waktu disimpan dalam milidetik, urut dari terkecil. Hanya 10 tercepat disimpan; di luar 10 otomatis terhapus.
- Batas wajar di server: chess 5 dtk - 4 jam, memory 60 dtk - 6 jam (sejak v4.3). Waktu di luar batas ditolak (HTTP 400).
- Admin: tombol kunci game dan hapus skor (satu / semua) otomatis berlaku untuk kedua game baru.

---

## Pembaruan v4.3: Kartu Asmaul Husna maksimal 10x10, layout tidak terpotong, tampilan glossy

File yang berubah: `public/index.html`, `api/scores.js`, `README.md`. Tidak berubah: `api/config.js`, `vercel.json`, `package.json`, `.git`, struktur folder.

- Level kini 8: 3x3, 4x4, 5x5, 6x6, 7x7, 8x8, 9x9, 10x10 (papan ganjil punya 1 kartu hias di tengah). Ubah daftar `MLV` di `public/index.html` bila ingin menambah/mengurangi level.
- Ukuran kartu dihitung otomatis agar seluruh papan muat di lebar DAN tinggi layar (tanpa gulir / terpotong), dihitung ulang saat layar diputar. Ukuran huruf Arab diukur nyata. Pada kartu yang sangat kecil (HP), awalan "ال" disembunyikan; nama lengkap + arti tampil di bar bawah papan saat kartu dibuka.
- Tampilan baru: kartu glossy (kilap kaca, bingkai emas), papan zamrud berpola, HUD dan panel glossy, efek kilau pada pasangan yang cocok.
- Batas minimal waktu server untuk game kartu diturunkan ke 60 dtk karena jumlah level berkurang.
- Papan skor Kartu Asmaul Husna yang sudah terisi dari versi 8-10 level tidak sebanding dengan aturan baru. Disarankan login admin lalu "Hapus semua skor" pada game ini sekali.
