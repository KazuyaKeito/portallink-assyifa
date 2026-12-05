import { timingSafeEqual, randomUUID } from "node:crypto";

// Papan skor 10 besar per game, disimpan di Upstash Redis (database yang sama dengan config.js).
// GET    /api/scores?game=snake  -> publik, baca 10 besar (tanpa ?game= : semua game)
// POST   /api/scores             -> publik, kirim {game, name, score}; hanya disimpan bila masuk 10 besar
// DELETE /api/scores             -> khusus admin, {game, id} hapus satu skor atau {game, all:true} hapus semua
const DB_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PREFIX = "portal_scores_";
const MAX = 10;
// Batas skor wajar per game (pagar sederhana terhadap kiriman palsu)
const CAP = { snake: 384, bean: 10000, cat: 100000 };

const same = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && timingSafeEqual(x, y);
};
const redis = (path, opts = {}) =>
  fetch(DB_URL + path, { ...opts, headers: { Authorization: "Bearer " + DB_TOKEN } });

async function load(game) {
  const r = await redis("/get/" + PREFIX + game);
  if (!r.ok) throw new Error("db");
  const j = await r.json();
  if (!j.result) return [];
  try {
    const a = JSON.parse(j.result);
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
async function store(game, list) {
  const r = await redis("/set/" + PREFIX + game, { method: "POST", body: JSON.stringify(list) });
  if (!r.ok) throw new Error("db");
}
const rank = (list) =>
  list.sort((a, b) => b.score - a.score || a.ts - b.ts).slice(0, MAX);

function readBody(req) {
  let b = req.body;
  try { if (typeof b === "string") b = JSON.parse(b); } catch { return null; }
  return b && typeof b === "object" ? b : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const pass = (process.env.ADMIN_PASSWORD || "").trim();
  const authed = !!pass && same(String(req.headers["x-admin-password"] || "").trim(), pass);
  const hasDb = !!DB_URL && !!DB_TOKEN;

  if (req.method === "GET") {
    const game = new URL(req.url, "http://x").searchParams.get("game");
    const names = game ? [game] : Object.keys(CAP);
    if (game && !(game in CAP)) return res.status(400).json({ error: "game tidak dikenal" });
    const out = {};
    for (const g of names) {
      try { out[g] = hasDb ? await load(g) : []; } catch { out[g] = []; }
    }
    return res.status(200).json(game ? { game, scores: out[game] } : { scores: out });
  }

  if (req.method === "POST") {
    if (!hasDb) return res.status(503).json({ error: "database belum dihubungkan" });
    const body = readBody(req);
    if (!body) return res.status(400).json({ error: "bad json" });
    const game = String(body.game || "");
    if (!(game in CAP)) return res.status(400).json({ error: "game tidak dikenal" });
    const score = body.score;
    if (!Number.isInteger(score) || score < 1 || score > CAP[game])
      return res.status(400).json({ error: "skor tidak valid" });
    const name = String(body.name || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
    if (!name) return res.status(400).json({ error: "nama wajib diisi" });

    try {
      const list = rank(await load(game));
      // Hanya masuk bila 10 besar belum penuh atau skor mengalahkan peringkat terakhir
      if (list.length >= MAX && score <= list[list.length - 1].score)
        return res.status(200).json({ ok: true, saved: false, scores: list });
      const entry = { id: randomUUID(), name, score, ts: Date.now() };
      const next = rank([...list, entry]); // skor di luar 10 besar otomatis terhapus
      await store(game, next);
      return res.status(200).json({ ok: true, saved: true, id: entry.id, rank: next.findIndex((e) => e.id === entry.id) + 1, scores: next });
    } catch {
      return res.status(502).json({ error: "gagal menyimpan" });
    }
  }

  if (req.method === "DELETE") {
    if (!authed) return res.status(401).json({ error: "unauthorized" });
    if (!hasDb) return res.status(503).json({ error: "database belum dihubungkan" });
    const body = readBody(req);
    const game = body && String(body.game || "");
    if (!body || !(game in CAP)) return res.status(400).json({ error: "bad request" });
    try {
      const list = body.all === true ? [] : (await load(game)).filter((e) => e.id !== String(body.id || ""));
      await store(game, rank(list));
      return res.status(200).json({ ok: true, scores: list });
    } catch {
      return res.status(502).json({ error: "gagal menyimpan" });
    }
  }

  res.setHeader("Allow", "GET, POST, DELETE");
  return res.status(405).json({ error: "method not allowed" });
}
