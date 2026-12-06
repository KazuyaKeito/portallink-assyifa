import { timingSafeEqual, randomUUID } from "node:crypto";

// Penyimpanan: Upstash Redis (REST) dari Vercel Marketplace.
// Nama variabel dibuat otomatis saat database dihubungkan ke proyek.
const DB_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "portal_config";
const GAMES = ["snake", "bean", "cat", "chess"];
const DB_TIMEOUT = 4500; // ms: jangan biarkan request menggantung sampai batas Vercel

const same = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && timingSafeEqual(x, y);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Request ke Redis dengan batas waktu + 1x ulang untuk gangguan jaringan / 5xx sesaat.
// (Aman diulang: GET dan SET bersifat idempoten.)
async function redis(path, opts = {}) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(DB_URL + path, {
        ...opts,
        headers: { Authorization: "Bearer " + DB_TOKEN },
        signal: AbortSignal.timeout(DB_TIMEOUT),
      });
      if (r.status >= 500 && i === 0) { last = new Error("db " + r.status); await sleep(150); continue; }
      return r;
    } catch (e) {
      last = e;
      if (i === 0) await sleep(150);
    }
  }
  throw last || new Error("db");
}

export default async function handler(req, res) {
  const pass = (process.env.ADMIN_PASSWORD || "").trim();
  const authed = !!pass && same(String(req.headers["x-admin-password"] || "").trim(), pass);

  // Publik: semua pengunjung membaca konfigurasi terbaru.
  // Dibuat cache di CDN Vercel selama 10 detik (+ stale-while-revalidate) sehingga
  // mayoritas pengunjung dilayani tanpa membangunkan function / menyentuh Redis.
  // Admin memakai ?t=<timestamp> dari browser sehingga selalu mendapat data terbaru.
  if (req.method === "GET") {
    const fresh = !!(req.query && req.query.t);
    res.setHeader(
      "Cache-Control",
      fresh ? "no-store" : "public, s-maxage=10, stale-while-revalidate=59"
    );
    if (!DB_URL || !DB_TOKEN) return res.status(200).json({});
    try {
      const r = await redis("/get/" + KEY);
      const j = await r.json();
      return res.status(200).json(j.result ? JSON.parse(j.result) : {});
    } catch {
      // Jangan simpan respons gagal di cache CDN
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({});
    }
  }

  res.setHeader("Cache-Control", "no-store");

  // Cek password admin (dipakai saat login)
  if (req.method === "POST") {
    if (!pass) return res.status(503).json({ error: "ADMIN_PASSWORD belum diatur" });
    if (authed) return res.status(200).json({ ok: true });
    await sleep(400); // memperlambat tebak-tebakan password
    return res.status(401).json({ error: "unauthorized" });
  }

  // Simpan perubahan: hanya admin
  if (req.method === "PUT") {
    if (!authed) return res.status(401).json({ error: "unauthorized" });
    if (!DB_URL || !DB_TOKEN) return res.status(500).json({ error: "database belum dihubungkan" });
    let body = req.body;
    try { if (typeof body === "string") body = JSON.parse(body); } catch { return res.status(400).json({ error: "bad json" }); }
    if (!body || !Array.isArray(body.items)) return res.status(400).json({ error: "invalid" });

    const items = body.items
      .slice(0, 100)
      .filter((i) => i && typeof i.name === "string" && typeof i.url === "string" && /^https?:\/\//i.test(i.url))
      .map((i) => ({
        id: String(i.id || "").slice(0, 40) || randomUUID(),
        name: i.name.slice(0, 40),
        url: i.url.slice(0, 500),
        icon: String(i.icon || "🌐").slice(0, 8),
        desc: String(i.desc || "").slice(0, 90),
      }));
    const locks = {};
    if (body.locks && typeof body.locks === "object")
      for (const k of GAMES) if (body.locks[k]) locks[k] = true;

    try {
      const r = await redis("/set/" + KEY, { method: "POST", body: JSON.stringify({ items, locks }) });
      if (!r.ok) return res.status(502).json({ error: "gagal menyimpan" });
    } catch {
      return res.status(502).json({ error: "gagal menyimpan" });
    }
    return res.status(200).json({ ok: true });
  }

  res.setHeader("Allow", "GET, POST, PUT");
  return res.status(405).json({ error: "method not allowed" });
}
