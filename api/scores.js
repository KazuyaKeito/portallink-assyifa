import { timingSafeEqual, randomUUID } from "node:crypto";

// Papan skor 10 besar per game, disimpan di Upstash Redis (database yang sama dengan config.js).
// GET    /api/scores?game=snake  -> publik, baca 10 besar (tanpa ?game= : semua game, 1x panggilan Redis)
// POST   /api/scores             -> publik, kirim {game, name, score}; hanya disimpan bila masuk 10 besar
//                                   (game waktu: score = milidetik, 10 tercepat; di luar 10 otomatis terhapus)
// DELETE /api/scores             -> khusus admin, {game, id} hapus satu skor atau {game, all:true} hapus semua
const DB_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PREFIX = "portal_scores_";
const MAX = 10;
const DB_TIMEOUT = 4500; // ms: jangan biarkan request menggantung sampai batas Vercel
// Aturan tiap game (pagar sederhana terhadap kiriman palsu):
//  - skor biasa: makin BESAR makin baik, batas wajar min..max
//  - asc:true  : game berbasis WAKTU (milidetik), makin KECIL makin baik
//    chess  = waktu menang catur tercepat
//    memory = total waktu menamatkan semua level (3x3 sampai 10x10) Kartu Asmaul Husna
const RULES = {
  snake: { min: 1, max: 384 },
  bean: { min: 1, max: 10000 },
  cat: { min: 1, max: 100000 },
  chess: { asc: true, min: 5000, max: 4 * 3600 * 1000 },
  memory: { asc: true, min: 60000, max: 6 * 3600 * 1000 },
};
const GAME_KEYS = Object.keys(RULES);
const isGame = (g) => typeof g === "string" && Object.hasOwn(RULES, g); // "constructor" dsb. ditolak
const emptyAll = () => Object.fromEntries(GAME_KEYS.map((g) => [g, []]));
// true bila skor `a` lebih baik dari skor `b` pada game tsb
const better = (game, a, b) => (RULES[game].asc ? a < b : a > b);

const same = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && timingSafeEqual(x, y);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Request ke Redis dengan batas waktu + 1x ulang untuk gangguan jaringan / 5xx sesaat.
// (Aman diulang: GET, MGET, dan SET bersifat idempoten.)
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

const parse = (s) => {
  if (!s) return [];
  try {
    const a = JSON.parse(s);
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

async function load(game) {
  const r = await redis("/get/" + PREFIX + game);
  if (!r.ok) throw new Error("db");
  const j = await r.json();
  return parse(j.result);
}
// Semua game sekaligus dalam SATU round-trip (sebelumnya 3 panggilan berurutan).
async function loadAll() {
  const names = GAME_KEYS;
  const r = await redis("/mget/" + names.map((g) => PREFIX + g).join("/"));
  if (!r.ok) throw new Error("db");
  const j = await r.json();
  const out = {};
  names.forEach((g, i) => (out[g] = parse(Array.isArray(j.result) ? j.result[i] : null)));
  return out;
}
async function store(game, list) {
  const r = await redis("/set/" + PREFIX + game, { method: "POST", body: JSON.stringify(list) });
  if (!r.ok) throw new Error("db");
}
const rank = (list, game) =>
  list.sort((a, b) => (RULES[game].asc ? a.score - b.score : b.score - a.score) || a.ts - b.ts).slice(0, MAX);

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
    if (game && !isGame(game)) return res.status(400).json({ error: "game tidak dikenal" });
    try {
      if (game) return res.status(200).json({ game, scores: hasDb ? await load(game) : [] });
      const all = hasDb ? await loadAll() : emptyAll();
      return res.status(200).json({ scores: all });
    } catch {
      return res.status(200).json(game ? { game, scores: [] } : { scores: emptyAll() });
    }
  }

  if (req.method === "POST") {
    if (!hasDb) return res.status(503).json({ error: "database belum dihubungkan" });
    const body = readBody(req);
    if (!body) return res.status(400).json({ error: "bad json" });
    const game = String(body.game || "");
    if (!isGame(game)) return res.status(400).json({ error: "game tidak dikenal" });
    const score = body.score;
    if (!Number.isInteger(score) || score < RULES[game].min || score > RULES[game].max)
      return res.status(400).json({ error: "skor tidak valid" });
    const name = String(body.name || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
    if (!name) return res.status(400).json({ error: "nama wajib diisi" });

    try {
      const list = rank(await load(game), game);
      // Kiriman ganda (mis. browser mengulang request yang timeout) tidak dicatat dua kali
      const dup = list.find((e) => e.name === name && e.score === score && Date.now() - e.ts < 30000);
      if (dup)
        return res.status(200).json({ ok: true, saved: true, id: dup.id, rank: list.indexOf(dup) + 1, scores: list });
      // Hanya masuk bila 10 besar belum penuh atau skor mengalahkan peringkat terakhir
      if (list.length >= MAX && !better(game, score, list[list.length - 1].score))
        return res.status(200).json({ ok: true, saved: false, scores: list });
      const entry = { id: randomUUID(), name, score, ts: Date.now() };
      const next = rank([...list, entry], game); // skor di luar 10 besar otomatis terhapus
      await store(game, next);
      return res.status(200).json({ ok: true, saved: true, id: entry.id, rank: next.findIndex((e) => e.id === entry.id) + 1, scores: next });
    } catch {
      return res.status(502).json({ error: "gagal menyimpan" });
    }
  }

  if (req.method === "DELETE") {
    if (!authed) { await sleep(400); return res.status(401).json({ error: "unauthorized" }); }
    if (!hasDb) return res.status(503).json({ error: "database belum dihubungkan" });
    const body = readBody(req);
    const game = body && String(body.game || "");
    if (!body || !isGame(game)) return res.status(400).json({ error: "bad request" });
    try {
      const list = body.all === true ? [] : (await load(game)).filter((e) => e.id !== String(body.id || ""));
      await store(game, rank(list, game));
      return res.status(200).json({ ok: true, scores: list });
    } catch {
      return res.status(502).json({ error: "gagal menyimpan" });
    }
  }

  res.setHeader("Allow", "GET, POST, DELETE");
  return res.status(405).json({ error: "method not allowed" });
}
