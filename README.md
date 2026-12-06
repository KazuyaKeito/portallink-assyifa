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
- Game Snake, Bean, dan Cat punya papan skor sendiri (disimpan di Redis yang sama, key portal_scores_<game>).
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
