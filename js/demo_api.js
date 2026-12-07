// Static demo backend (GitHub Pages prototype, 2026-12-07): answers the /api/app/* calls of the Application tab
// from pre-computed files under data/. Uploads stay in the browser (object URLs); every prediction returns the
// same pre-computed Top-10 (SwinV2-B · 30K · our LS, test protein with 11 images), adapted to the chosen settings.
import { splitMontage } from "./montage.js?v=demo4";
const DATA = "data/";
const cache = {};
const load = (f) => (cache[f] ??= fetch(DATA + f).then((r) => r.json()));
const realFetch = window.fetch.bind(window);
let uploads = [];                                   // [{name,url}] of this page (gone on reload)
let nextId = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

async function predict(q) {
  const base = await load("predict.json");
  const names = (q.get("images") || "").split(",").filter(Boolean);
  const isUp = (q.get("sample") || "").startsWith("upload:");
  const pool = isUp ? uploads : (await load("options.json")).samples[0].images;
  const urlOf = Object.fromEntries(pool.map((im) => [im.name, im.url]));
  const n = names.length, N = base.n_images;
  const k = Math.min(Number(q.get("top_k")) || 10, base.top_k);
  const candidates = base.candidates.slice(0, k).map((c) => {
    const votes = Math.max(1, Math.min(n, Math.round(c.votes * n / N)));
    return { ...c, votes, n, vote_pct: 100 * votes / n };
  });
  const per_image = names.map((name, i) => {
    const r = base.per_image[i % base.per_image.length];
    return { ...r, image: name, url: urlOf[name] || r.url, top: r.top.slice(0, k) };
  });
  await sleep(900 + 60 * n);                        // feel of a real model call
  return { ...base, model: q.get("model"), engine: q.get("engine"), trained: q.get("trained") || "30k",
    vote: q.get("vote") || "count", top_k: k, n_images: n, sample: isUp ? q.get("sample") : base.sample, candidates, per_image };
}

async function postUploads(body) {
  const files = body.getAll("files");
  const saved = [], rejected = [], info = [];
  const replaced = uploads.length > 0;
  uploads.forEach((u) => URL.revokeObjectURL(u.url));
  uploads = []; nextId = 1;                         // a new upload replaces the previous images (names restart at 1.png)
  for (const f of files) {
    const img = await new Promise((res) => {
      const im = new Image(), url = URL.createObjectURL(f);
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); res(null); };
      im.src = url;
    });
    if (!img) { rejected.push(`${f.name}: not an image this browser can show`); continue; }
    const panels = await splitMontage(img);         // montage -> single panels, single image -> [itself]
    panels.forEach((b) => {
      const name = `${nextId++}.png`;
      uploads.push({ name, url: URL.createObjectURL(b) });
      saved.push(name);
    });
    info.push({ name: f.name, panels: panels.length });
  }
  return { images: uploads, saved, rejected, files: info, replaced };
}

window.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === "string" ? input : input.url, location.href);
  const i = u.pathname.indexOf("/api/app/");
  if (i < 0) return realFetch(input, init);
  const ep = u.pathname.slice(i + 9), q = u.searchParams, method = (init.method || "GET").toUpperCase();
  try {
    if (ep === "options") return json(await load("options.json"));
    if (ep === "uploads" && method === "GET") return json({ images: uploads });
    if (ep === "uploads" && method === "POST") { await sleep(400); return json(await postUploads(init.body)); }
    if (ep === "uploads" && method === "DELETE") {
      const del = (q.get("name") || "").split(",");
      uploads = uploads.filter((x) => { const gone = del.includes("*") || del.includes(x.name); if (gone) URL.revokeObjectURL(x.url); return !gone; });
      return json({ images: uploads });
    }
    if (ep === "predict") return json(await predict(q));
    if (ep === "suspect" || ep === "seqsim") {
      const key = (q.get("query") || "").trim().toUpperCase();
      const d = (await load(ep + ".json"))[key];
      return d ? json(d) : json({ error: "demo: only the 10 demo candidate ids can be checked" }, 400);
    }
    if (ep === "export_gif") { await sleep(800); return realFetch(DATA + "demo_candidates.gif"); }
    return json({ error: `demo: ${ep} not available` }, 404);
  } catch (e) {
    return json({ error: e.message }, 500);
  }
};
