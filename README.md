# Portal Link (Vercel Functions + Upstash Redis)

Struktur:
- public/index.html -> halaman portal
- api/config.js     -> API /api/config (baca publik, tulis hanya admin)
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
