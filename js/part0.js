// Tab 1 — Application (biologist demo, 2026-11-12; static GitHub Pages demo build 2026-12-07). Model (6) x Engine (none / hard LS /
// our LS) -> pick the 2D class images of ONE unknown protein -> each image is predicted
// Top-k and the candidates are ranked by a vote across images (backend/application.py).
// Each candidate shows PDB render / EMDB projection players (synced ⏮ ⏸ ⏭) + the RCSB structure and EMDB entry images.
const $ = (s, r = document) => r.querySelector(s);

let OPTS = null;
let images = [];
const selected = new Set();
const UPLOAD = "__upload__";                       // "Your upload" entry of the Unknown-protein select
let uploads = [];                                   // [{name,url}] of this browser session

// one id per browser tab session: uploads live server-side under _uploads/<sid>/ (auto-removed after 24 h)
function sessionId() {
  let sid = sessionStorage.getItem("pc3d_app_sid");
  if (!sid) {
    sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem("pc3d_app_sid", sid);
  }
  return sid;
}
const isUpload = () => $("#p0-sample").value === UPLOAD;

// Full-screen "busy" overlay with a spinner: blocks clicks while the server works (upload / delete / predict)
// so the user sees that the computer is busy instead of a frozen page.
function busy(msg) {
  let ov = document.getElementById("app-busy");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "app-busy";
    ov.innerHTML = `<div class="app-busy-box"><div class="app-spinner"></div><div class="app-busy-msg"></div>` +
      `<div class="app-busy-time"></div></div>`;
    document.body.appendChild(ov);
  }
  ov.querySelector(".app-busy-msg").textContent = msg;
  ov.classList.add("on");
  const t0 = performance.now();
  clearInterval(ov._t);
  ov._t = setInterval(() => { ov.querySelector(".app-busy-time").textContent = `${((performance.now() - t0) / 1000).toFixed(0)} s`; }, 500);
  ov.querySelector(".app-busy-time").textContent = "0 s";
}
function idle() {
  const ov = document.getElementById("app-busy");
  if (ov) { ov.classList.remove("on"); clearInterval(ov._t); }
}

async function getJSON(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

function opt(v, label) {
  const o = document.createElement("option");
  o.value = v; o.textContent = label ?? v;
  return o;
}

async function init() {
  OPTS = await getJSON("/api/app/options");
  const mSel = $("#p0-model");
  OPTS.models.forEach((m) => mSel.appendChild(opt(m.name)));
  mSel.value = OPTS.models.some((m) => m.name === "SwinV2-B") ? "SwinV2-B" : OPTS.models[0]?.name;
  mSel.addEventListener("change", fillTrained);
  $("#p0-trained").addEventListener("change", fillEngines);
  fillTrained();
  const sSel = $("#p0-sample");
  OPTS.samples.forEach((s) => sSel.appendChild(opt(s.name, `${s.name} (${s.count} images)`)));
  sSel.appendChild(opt(UPLOAD, "★ Your upload (0 images)"));
  sSel.addEventListener("change", loadImages);
  $("#p0-upload").addEventListener("click", () => $("#p0-file").click());
  $("#p0-file").addEventListener("change", onUpload);
  try { uploads = (await getJSON(`/api/app/uploads?session=${sessionId()}`)).images; } catch (e) { uploads = []; }
  labelUpload();
  $("#p0-select-all").addEventListener("click", () => {
    const on = selected.size < images.length;
    selected.clear();
    if (on) images.forEach((im) => selected.add(im.name));
    paint();
  });
  $("#p0-run").addEventListener("click", run);
  $("#p0-gif").addEventListener("click", exportGif);
  $("#p0-suspect")?.addEventListener("change", () => { checkSuspect(); applySuspect(); });   // Enter / leaving the box re-checks, no re-predict
  ["#p0-model", "#p0-trained", "#p0-engine", "#p0-topk", "#p0-vote"].forEach((s) => $(s).addEventListener("change", () => status()));
  ["#p0-model", "#p0-trained", "#p0-engine"].forEach((s) => $(s).addEventListener("change", checkSuspect));
  loadImages();
}

// 2026-11-21 "Trained dataset": 30K (default, every model) / 66K (only models that have a 66K checkpoint).
function curTrained() { return $("#p0-trained")?.value || "30k"; }

function fillTrained() {
  const tSel = $("#p0-trained");
  const prev = tSel.value || "30k";
  const m = OPTS.models.find((x) => x.name === $("#p0-model").value);
  const have = m?.trained ? Object.keys(m.trained) : ["30k"];
  tSel.innerHTML = "";
  (OPTS.trained || [{ value: "30k", label: "30K" }]).filter((t) => have.includes(t.value))
    .forEach((t) => tSel.appendChild(opt(t.value, t.label)));
  tSel.value = [...tSel.options].some((o) => o.value === prev) ? prev : "30k";
  fillEngines();
}

function fillEngines() {
  const eSel = $("#p0-engine");
  const prev = eSel.value || "ours";
  const m = OPTS.models.find((x) => x.name === $("#p0-model").value);
  const engs = m?.trained ? (m.trained[curTrained()] || []) : (m?.engines || []);
  eSel.innerHTML = "";
  OPTS.engines.filter((e) => engs.includes(e.value))
    .forEach((e) => eSel.appendChild(opt(e.value, e.label)));
  if ([...eSel.options].some((o) => o.value === prev)) eSel.value = prev;
  status();
}

function labelUpload() {
  const o = [...$("#p0-sample").options].find((x) => x.value === UPLOAD);
  if (o) o.textContent = `★ Your upload (${uploads.length} images)`;
}

async function onUpload(ev) {
  const files = [...ev.target.files];
  ev.target.value = "";
  if (!files.length) return;
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  status(`uploading ${files.length} file(s)…`);
  busy(`Uploading ${files.length} file(s)… (montages are split into single images)`);
  try {
    const r = await fetch(`/api/app/uploads?session=${sessionId()}&keep=0`, { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    uploads = j.images;
    labelUpload();
    $("#p0-sample").value = UPLOAD;                 // jump to "Your upload" so the user sees the new images
    loadImages();
    players.length = 0; lastResult = null;          // drop the prediction of the previous images
    $("#p0-results").innerHTML = "";
    const split = (j.files || []).filter((x) => x.panels > 1).map((x) => `${x.name} → ${x.panels} images`);
    // (loadImages() above already selected every new image; the old selection is gone with the replaced images)
    status(`${j.replaced ? "replaced the previous images with" : "added"} ${j.saved.length} image(s)` + (split.length ? ` (montage split: ${split.join(", ")})` : "") +
      (j.rejected.length ? ` · skipped: ${j.rejected.join("; ")}` : ""));
  } catch (e) {
    status(`upload failed: ${e.message}`);
  } finally {
    idle();
  }
}

// names: array of "<n>.png", or ["*"] for every upload of this session
async function removeUploads(names) {
  if (!names.length) { status("nothing selected"); return; }
  busy(names[0] === "*" ? "Deleting all uploaded images…" : `Deleting ${names.length} image(s)…`);
  try {
    const r = await fetch(`/api/app/uploads?session=${sessionId()}&name=${encodeURIComponent(names.join(","))}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    const before = uploads.length;
    uploads = j.images;
    const keep = new Set(uploads.map((u) => u.name));
    [...selected].forEach((n) => { if (!keep.has(n)) selected.delete(n); });
    labelUpload();
    images = uploads;
    paint();
    status(`removed ${before - uploads.length} image(s)`);
  } catch (e) {
    status(`delete failed: ${e.message}`);
  } finally {
    idle();
  }
}
const removeUpload = (name) => removeUploads([name]);

function loadImages() {
  const s = OPTS.samples.find((x) => x.name === $("#p0-sample").value);
  images = isUpload() ? uploads : (s ? s.images : []);
  selected.clear();
  images.forEach((im) => selected.add(im.name));      // default: all images of the protein
  paint();
}

function paint() {
  const box = $("#p0-images");
  if (!images.length) {
    box.innerHTML = isUpload()
      ? `<div class="empty">No uploaded images yet — click “＋ Add your images” to upload 2D class images of one protein.</div>`
      : `<div class="empty">no images</div>`;
    status(); return;
  }
  box.innerHTML = "";
  if (isUpload()) {                                  // bulk tools for the user's own images
    const bar = document.createElement("div");
    bar.className = "app-upbar";
    bar.innerHTML = `<span>${selected.size}/${images.length} selected — click an image to (de)select</span>` +
      `<button data-a="all">Select all</button><button data-a="none">Clear selection</button>` +
      `<button data-a="delsel" class="app-danger">🗑 Delete selected (${selected.size})</button>` +
      `<button data-a="delall" class="app-danger">🗑 Delete all</button>`;
    bar.addEventListener("click", (e) => {
      const a = e.target.closest("button")?.dataset.a;
      if (a === "all") { images.forEach((im) => selected.add(im.name)); paint(); }
      if (a === "none") { selected.clear(); paint(); }
      if (a === "delsel" && selected.size && confirm(`Delete ${selected.size} selected image(s)?`)) removeUploads([...selected]);
      if (a === "delall" && confirm(`Delete all ${images.length} uploaded image(s)?`)) removeUploads(["*"]);
    });
    box.appendChild(bar);
  }
  images.forEach((im) => {
    const t = document.createElement("button");
    t.className = "p5-thumb" + (selected.has(im.name) ? " sel" : "");
    t.innerHTML = `<img src="${im.url}" alt="${im.name}" loading="lazy"><span class="p5-thumb-name">${im.name}</span>` +
      (isUpload() ? `<span class="app-del" title="Remove this image">✕</span>` : "");
    t.querySelector(".app-del")?.addEventListener("click", (e) => { e.stopPropagation(); removeUpload(im.name); });
    t.addEventListener("click", () => {
      if (selected.has(im.name)) selected.delete(im.name); else selected.add(im.name);
      paint();
    });
    box.appendChild(t);
  });
  status();
}

function status(msg) {
  $("#p0-status").textContent = msg ??
    `${selected.size}/${images.length} image(s) · ${$("#p0-model").value} · ${curTrained().toUpperCase()} · ${$("#p0-engine").selectedOptions[0]?.textContent || ""}`;
}

// Export2GIF clicked before any prediction -> small modal (OK / Enter / Esc / click outside closes it)
function noResultDialog() {
  const ov = document.createElement("div");
  ov.id = "app-keep";
  ov.innerHTML = `<div class="app-busy-box"><div class="app-busy-msg">No prediction result yet</div>` +
    `<div class="app-keep-sub">Select the 2D class images, then click <b>▶ Predict</b>. ` +
    `<b>⤓ Export2GIF</b> exports the candidates of that prediction as an animated GIF.</div>` +
    `<div class="app-keep-btns"><button class="app-keep-no">OK</button></div></div>`;
  document.body.appendChild(ov);
  const close = () => { document.removeEventListener("keydown", key); ov.remove(); };
  const key = (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); close(); } };
  document.addEventListener("keydown", key);
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  ov.querySelector(".app-keep-no").addEventListener("click", close);
  ov.querySelector(".app-keep-no").focus();
}

// Export2GIF (2026-11-23): server renders the current candidate grid (same display settings) as an animated GIF
async function exportGif() {
  if (!lastResult) { noResultDialog(); return; }
  const d = lastResult;
  const eng = OPTS.engines.find((e) => e.value === d.engine)?.label || d.engine;
  const who = d.sample.startsWith("upload:") ? "your upload" : d.sample;
  const opt = (sel, v) => [...($(sel)?.options || [])].find((o) => o.value === v)?.textContent || v;
  const txt = (sel) => $(sel)?.selectedOptions[0]?.textContent || "";
  const voteLbl = opt("#p0-vote", d.vote || "count").replace(/\s*\(default\)/, "");
  // footer lines = exactly what cardHtml() prints under each candidate
  const cands = d.candidates.map((c) => {
    const o = { id: c.id, rank: c.rank };
    if (c.median_prob != null) {
      o.l1 = `median p ${c.median_prob.toFixed(4)}`;
      o.l2 = `in Top-${d.top_k} of ${c.votes}/${c.n} images${c.best_rank ? ` · best rank ${c.best_rank}` : ""}`;
    } else if (c.family) {
      o.l1 = `${c.votes}/${c.n} images (Top-${d.pool})`;
      o.l2 = `best rank ${c.best_rank} · Σp ${c.sum_prob.toFixed(3)}`;
      if (c.family.length) o.l3 = `+${c.family.length} same family: ${c.family.slice(0, 3).map((m) => m.id).join(", ")}${c.family.length > 3 ? ", …" : ""}`;
    } else {
      o.l1 = `${c.votes}/${c.n} images (${c.vote_pct.toFixed(0)}%)`;
      o.l2 = `best rank ${c.best_rank} · Σp ${c.sum_prob.toFixed(3)}`;
    }
    return o;
  });
  const info = [
    `Model: ${d.model}  ·  Data (trained on): ${(d.trained || "30k").toUpperCase()}${d.n_classes ? ` (${d.n_classes.toLocaleString()} proteins)` : ""}` +
      `  ·  Engine: ${eng}  ·  Voting: ${voteLbl}  ·  Top-${d.top_k}  ·  ${d.n_images} image(s) of ${who}`,
    `Display: ${txt("#p0-enh")}  ·  PDB sharpening: ${txt("#p0-sharp")}  ·  EMDB dataset: ${txt("#p0-dataset") || dsPref}` +
      `  ·  EMDB solvent removal: ${txt("#p0-solvent")}  ·  ${$("#p0-speed")?.value ?? 300} ms/frame  ·  checkpoint: ${d.run}`,
  ];
  const body = { info, cands,
    enhance: Number($("#p0-enh")?.value ?? 1), solvent: Number($("#p0-solvent")?.value ?? 0),
    sharp: Number($("#p0-sharp")?.value ?? 2), ds: $("#p0-dataset")?.value ?? dsPref, ms: Number($("#p0-speed")?.value ?? 300) };
  busy(`Building GIF of ${d.candidates.length} candidates…`);
  try {
    const r = await fetch("/api/app/export_gif", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const blob = await r.blob();
    const a = document.createElement("a");
    const tag = (who === "your upload" ? "upload" : who).replace(/[^A-Za-z0-9_-]+/g, "_");
    a.href = URL.createObjectURL(blob);
    a.download = `PC3D_${tag}_${d.model}_${d.engine}_${d.trained || "30k"}_${d.vote || "count"}.gif`.replace(/[^A-Za-z0-9_.-]+/g, "_");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status(`GIF exported (${(blob.size / 2 ** 20).toFixed(1)} MB)`);
  } catch (e) {
    status(`GIF export failed: ${e.message}`);
  } finally {
    idle();
  }
}

async function run() {
  if (!selected.size) { status("select at least one image"); return; }
  const names = images.map((im) => im.name).filter((n) => selected.has(n));
  const q = new URLSearchParams({ model: $("#p0-model").value, engine: $("#p0-engine").value, trained: curTrained(),
    sample: isUpload() ? `upload:${sessionId()}` : $("#p0-sample").value, images: names.join(","), top_k: $("#p0-topk").value,
    vote: $("#p0-vote")?.value || "count" });
  const out = $("#p0-results");
  out.innerHTML = `<div class="loading">predicting ${names.length} image(s)… (first use of a model loads it, ~10-30 s)</div>`;
  $("#p0-run").disabled = true;
  busy(`Predicting ${names.length} image(s) with ${$("#p0-model").value}… (the first use of a model loads it, ~10-30 s)`);
  const t0 = performance.now();
  try {
    render(await getJSON(`/api/app/predict?${q}`));
    status(`done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    out.innerHTML = `<div class="err">${e.message}</div>`;
    status("error");
  } finally {
    $("#p0-run").disabled = false;
    idle();
  }
}

// --- candidate players (display only) ---------------------------------------------------------
// Each candidate is one column of 4 cells: PDB render (top), EMDB map projection, RCSB structure image, EMDB entry image
// (bottom). The two view players share one ⏮ ⏸ ⏭ control and the same view index (both stacks are in the same
// tilt-ring order); one requestAnimationFrame loop drives every playing column (like the Visualization tab).
// "Enhanced" = server-side display filter: PDB -> Wiener de-blur of the filter12 lowpass, EMDB -> solvent removal.
// A missing source shows a white crossed box.
const SRCS = ["PDB", "EMDB"];
const players = [];
let rafId = null, rafLast = 0;

function stripUrl(id, src) {
  const enh = $("#p0-enh")?.value ?? "1";
  const sol = $("#p0-solvent")?.value ?? "0";
  const shp = $("#p0-sharp")?.value ?? "2";
  const ds = $("#p0-dataset")?.value ?? dsPref;
  // v = frame-set version (bump when the stored frames change; sprites are browser-cached for 1 day)
  // demo build: pre-rendered sprites under data/sprite/ (raw view = enhance 0; sharpening / solvent only apply when enhanced)
  return src === "PDB" ? `data/sprite/PDB_${id}_e${enh}_s${enh === "0" ? 2 : shp}.png`
    : `data/sprite/EMDB_${id}_${ds}_e${enh}_o${enh === "0" ? 0 : sol}.png`;
}

function crossOut(el) { el.replaceWith(Object.assign(document.createElement("div"), { className: "app-cross", title: "not available" })); }

function loadLayer(p, src) {
  const L = p.layers[src];
  if (!L) return;
  const im = new Image();
  L.ready = false;
  L.cvs.classList.add("app-loading");
  im.onload = () => {
    L.img = im; L.size = im.height; L.n = Math.max(1, Math.round(im.width / im.height));
    if (L.cvs.width !== L.size) { L.cvs.width = L.size; L.cvs.height = L.size; }   // draw 1:1, no browser rescale
    L.ready = true; L.cvs.classList.remove("app-loading"); draw(p);
  };
  im.onerror = () => { crossOut(L.cvs); delete p.layers[src]; draw(p); };
  im.src = stripUrl(p.id, src);
}

function nFrames(p) { return Math.max(1, ...Object.values(p.layers).map((L) => (L.ready ? L.n : 1))); }

function draw(p) {
  const n = nFrames(p);
  p.idx = Math.min(p.idx, n - 1);
  Object.values(p.layers).forEach((L) => {
    if (!L.ready) return;
    const g = L.cvs.getContext("2d");
    g.drawImage(L.img, (p.idx % L.n) * L.size, 0, L.size, L.size, 0, 0, L.cvs.width, L.cvs.height);
  });
  p.count.textContent = Object.keys(p.layers).length ? `${p.idx + 1}/${n}` : "–";
}

function stepP(p, d) { const n = nFrames(p); p.idx = (p.idx + d + n) % n; draw(p); }
function setPlay(p, on) { p.playing = on; p.pp.textContent = on ? "⏸" : "▶"; if (on) ensureTick(); }

function ensureTick() { if (rafId == null) { rafLast = 0; rafId = requestAnimationFrame(tick); } }
function tick(ts) {
  const dt = rafLast ? ts - rafLast : 0; rafLast = ts;
  const speed = Number($("#p0-speed")?.value || 300);
  let any = false;
  players.forEach((p) => {
    if (!p.playing) return;
    any = true;
    p.acc += dt;
    if (p.acc >= speed) { p.acc = 0; stepP(p, 1); }
  });
  rafId = any ? requestAnimationFrame(tick) : null;
}

function makePlayer(col, c) {
  const p = { id: c.id, idx: 0, acc: 0, playing: true, layers: {},
    count: col.querySelector(".frame-count"), pp: col.querySelector(".pp") };
  col.querySelectorAll("canvas[data-src]").forEach((cv) => { p.layers[cv.dataset.src] = { cvs: cv, ready: false }; });
  col.querySelector(".prev").addEventListener("click", () => { setPlay(p, false); stepP(p, -1); });
  col.querySelector(".next").addEventListener("click", () => { setPlay(p, false); stepP(p, 1); });
  p.pp.addEventListener("click", () => setPlay(p, !p.playing));
  players.push(p);
  Object.keys(p.layers).forEach((src) => loadLayer(p, src));
  draw(p);
  setPlay(p, true);
}

// keep the left row labels (PDB render / EMDB projection / PDB structure / EMDB structure) the same height as the cells
function alignRowLabels() {
  const grid = $(".app-grid"); const cell = grid?.querySelector(".app-card > canvas, .app-card > .app-cross, .app-card > a");
  if (grid && cell) grid.style.setProperty("--app-cell", `${cell.getBoundingClientRect().width}px`);
}
window.addEventListener("resize", alignRowLabels);

// one candidate column (also used for the suspected-protein reference card, i = "ref")
function cardHtml(c, i) {
  const isEmd = /^EMD-/i.test(c.id);
  const link = isEmd ? `https://www.ebi.ac.uk/emdb/${c.id.toUpperCase()}` : `https://www.rcsb.org/structure/${c.id}`;
  const have = new Set(c.sources || []);
  const cell = (src) => have.has(src)
    ? `<canvas width="192" height="192" data-src="${src}" title="${src === "PDB" ? "PDB render" : "EMDB map projection"}"></canvas>`
    : `<div class="app-cross" title="${src === "EMDB" ? "No EMDB map exists for this entry (e.g. an X-ray / NMR structure), so there are no map projections. The model learned it from the PDB render only." : "No PDB atomic model for this id (map-only EMDB entry), so there is no PDB render."}">` +
      `<span class="app-cross-note">${src === "EMDB" ? "no EMDB map<br>(e.g. X-ray entry)" : "no PDB model"}</span></div>`;
  const struct = isEmd ? `<div class="app-cross" title="no PDB structure"></div>`
    : `<a href="${link}" target="_blank" rel="noopener" class="app-structlink"><img class="app-struct" loading="lazy" alt="${c.id}" ` +
      `title="RCSB PDB structure (assembly 1)" src="https://cdn.rcsb.org/images/structures/pdb/${c.id.toLowerCase()}_assembly-1.jpeg"></a>`;
  const en = c.emd ? c.emd.toUpperCase().replace("EMD-", "") : null;
  const emdStruct = !en ? `<div class="app-cross" title="No EMDB map for this entry (e.g. an X-ray / NMR structure)"></div>`
    : `<a href="https://www.ebi.ac.uk/emdb/EMD-${en}" target="_blank" rel="noopener" class="app-structlink"><img class="app-struct app-emdstruct" ` +
      `alt="EMD-${en}" title="EMDB entry image of EMD-${en}" src="data/emdb_img/EMD-${en}.png"></a>`;
  const foot = i === "ref"
    ? `<div class="app-id">Suspected <a href="${link}" target="_blank" rel="noopener">${c.id}</a></div>` +
      `<div class="app-sub">${c.note || ""}</div>`
    : `<div class="app-id">#${c.rank} <a href="${link}" target="_blank" rel="noopener">${c.id}</a></div>` +
      (c.median_prob != null
        ? `<div class="app-votes">median p ${c.median_prob.toFixed(4)}</div>` +
          `<div class="app-sub">in Top-${lastResult?.top_k ?? ""} of ${c.votes}/${c.n} images${c.best_rank ? ` · best rank ${c.best_rank}` : ""}</div>`
        : c.family
        ? `<div class="app-votes">${c.votes}/${c.n} images (Top-${lastResult?.pool ?? ""})</div>` +
          `<div class="app-sub">best rank ${c.best_rank} · Σp ${c.sum_prob.toFixed(3)}</div>` +
          (c.family.length ? `<button class="app-family-btn" data-i="${i}" title="Show the views of the ${c.family.length} id(s) folded into ` +
            `this slot (≥ 30 % sequence identity): ${c.family.map((m) => m.id).join(", ")}">▸ +${c.family.length} same family: ` +
            `${c.family.slice(0, 3).map((m) => m.id).join(", ")}${c.family.length > 3 ? ", …" : ""}</button>` : "")
        : `<div class="app-votes">${c.votes}/${c.n} images (${c.vote_pct.toFixed(0)}%)</div>` +
          `<div class="app-sub">best rank ${c.best_rank} · Σp ${c.sum_prob.toFixed(3)}</div>`);
  return `<div class="app-card player${i === "ref" ? " app-ref" : ""}" data-i="${i}">${cell("PDB")}${cell("EMDB")}${struct}${emdStruct}` +
    `<div class="player-ctrl"><button class="prev" title="Previous">⏮</button><button class="pp" title="Play/Pause">⏸</button>` +
    `<button class="next" title="Next">⏭</button><span class="frame-count">…</span></div>${foot}</div>`;
}

function crossBrokenStruct(root) {
  // 2026-11-17: RCSB moved the images to /images/structures/pdb/<id>_assembly-1.jpeg; the old flat path is tried once as fallback
  root.querySelectorAll("img.app-struct").forEach((im) => im.addEventListener("error", () => {
    if (im.src.includes("/structures/pdb/")) { im.src = im.src.replace("/structures/pdb/", "/structures/"); return; }
    const a = im.closest("a"); (a || im).replaceWith(Object.assign(document.createElement("div"), { className: "app-cross", title: im.src.includes("rcsb.org") ? "no PDB structure image" : "no EMDB entry image" }));
  }));
}

// Reference card of the suspected protein (its own training views + structure), placed first, before the candidates.
function setRefCard(info) {
  const box = $(".app-cands");
  if (!box) return;
  const old = box.querySelector(".app-ref");
  if (old) { const k = players.findIndex((p) => p.col === old); if (k >= 0) players.splice(k, 1); old.remove(); }
  if (!info) return;
  const note = info.in_dataset ? (info.display_id !== info.query ? `${info.query} → class ${info.display_id}` : "training class")
    : "not in this model's dataset";
  box.insertAdjacentHTML("afterbegin", cardHtml({ id: info.display_id, sources: info.sources, emd: info.emd, note }, "ref"));
  const col = box.querySelector(".app-ref");
  if ($(".app-rowlabels .app-seqlabel"))           // keep rows aligned with the identity cells of the candidates
    col.querySelector(".player-ctrl").insertAdjacentHTML("beforebegin", `<div class="app-seq"><small>reference</small></div>`);
  makePlayer(col, { id: info.display_id });
  players[players.length - 1].col = col;
  crossBrokenStruct(col);
}

let dsPref = "ownBoxApix";                          // EMDB dataset choice (default ownBoxApix), kept across predictions
let lastResult = null;

function render(d) {
  lastResult = d;
  famOpen = null;
  const out = $("#p0-results");
  players.length = 0;
  const eng = OPTS.engines.find((e) => e.value === d.engine)?.label || d.engine;
  let h = `<div class="p5-block"><div class="p5-block-title">Top-${d.top_k} candidates for <b>${d.sample.startsWith("upload:") ? "your upload" : d.sample}</b> — ` +
    `${d.model} · trained on ${(d.trained || "30k").toUpperCase()}${d.n_classes ? ` (${d.n_classes.toLocaleString()} proteins)` : ""} · ${eng} · ${d.vote === "median" ? "median probability" : d.vote === "family" ? "family-grouped Top-" + d.pool + " vote (≥ 30 % seq. identity = 1 slot)" : "Top-" + d.top_k + " appearance vote"} over ${d.n_images} image(s)</div>` +
    `<div class="controls app-view-ctrl">` +
    `<div class="ctrl-group"><label>Display</label><select id="p0-enh">` +
    `<option value="1" selected>Enhanced (display only)</option><option value="0">Raw training views</option></select></div>` +
    `<div class="ctrl-group"><label>PDB sharpening</label><select id="p0-sharp">` +
    `<option value="1">Normal</option><option value="2" selected>Strong</option></select></div>` +
    ((OPTS.datasets || []).length > 1 ? `<div class="ctrl-group"><label>EMDB dataset</label><select id="p0-dataset" ` +
      `title="Which EMDB training render the candidates show (display only - the prediction does not change)">` +
      OPTS.datasets.map((x) => `<option value="${x.value}"${x.value === dsPref ? " selected" : ""}>${x.label}</option>`).join("") +
      `</select></div>` : "") +
    `<div class="ctrl-group"><label>EMDB solvent removal</label><select id="p0-solvent">` +
    `<option value="0" selected>Off</option><option value="1">Normal</option><option value="2">Strong</option></select></div>` +
    `<button id="p0-play-all">▶ Play all</button><button id="p0-pause-all">⏸ Pause all</button>` +
    `<div class="ctrl-group"><label>Speed (ms/frame)</label><input id="p0-speed" type="range" min="80" max="1500" step="20" value="300"></div>` +
    `</div><div class="app-grid"><div class="app-rowlabels"><div>PDB render</div><div>EMDB projection</div><div>PDB structure</div><div>EMDB structure</div></div><div class="app-cands">`;
  d.candidates.forEach((c, i) => { h += cardHtml(c, i); });
  h += `</div></div><div class="table-note">Each candidate: <b>PDB render</b> (top) and <b>EMDB map projection</b> (middle) = the ` +
    `training views, played in sync; <b>EMDB dataset</b> picks which EMDB render is shown (ownBoxApix = each map in its own box/apix, default; ` +
    `box256 = fixed 256 px box used to train these models, large maps overflow it; both shown as the full training frame) - display only, the ` +
    `prediction is the same; <b>PDB structure</b> = RCSB image of biological assembly 1; <b>EMDB structure</b> (bottom) = EMDB entry ` +
    `image of the map fitted by this PDB model (click either to open the entry; crossed = no EMDB map, e.g. X-ray / NMR). ` +
    `Crossed box = views not loaded on this server yet (the id is a training class; only its display frames are missing). <b>Enhanced</b> is a display-only filter: PDB = Wiener de-blur of the 12 Å Gaussian ` +
    `lowpass used for training, EMDB = optional solvent/background removal. It restores contrast, it does not add resolution. ` +
    `Checkpoint: <code>${d.run}</code></div></div>`;
  // per-image detail
  h += `<details class="p5-block app-detail"><summary>Per-image Top-${d.top_k} (${d.n_images} images)</summary>` +
    `<div class="table-wrap"><table class="app-table"><thead><tr><th>Image</th>` +
    Array.from({ length: d.top_k }, (_, i) => `<th>#${i + 1}</th>`).join("") + `</tr></thead><tbody>`;
  const top = new Set(d.candidates.slice(0, 3).map((c) => c.id));
  d.per_image.forEach((r) => {
    h += `<tr><td><img class="app-mini" src="${r.url}" alt=""> ${r.image}</td>` +
      r.top.map((t) => `<td class="${top.has(t.id) ? "app-hit" : ""}">${t.id}<br><small>${t.prob.toFixed(3)}</small></td>`).join("") + `</tr>`;
  });
  h += `</tbody></table></div><div class="table-note">Highlighted = one of the 3 best candidates.</div></details>`;
  out.innerHTML = h;
  out.querySelectorAll(".app-card").forEach((col) => makePlayer(col, d.candidates[Number(col.dataset.i)]));
  alignRowLabels();
  applySuspect();
  crossBrokenStruct(out);
  const reloadSrc = (src) => players.forEach((p) => { if (p.layers[src]) loadLayer(p, src); });
  $("#p0-enh").addEventListener("change", () => SRCS.forEach(reloadSrc));
  $("#p0-solvent").addEventListener("change", () => reloadSrc("EMDB"));
  // re-render (not just reload) so a column crossed out for one dataset gets its canvas back for the other
  $("#p0-dataset")?.addEventListener("change", (e) => {
    dsPref = e.target.value;
    const keep = { enh: $("#p0-enh").value, sharp: $("#p0-sharp").value, sol: $("#p0-solvent").value, speed: $("#p0-speed").value };
    render(lastResult);
    $("#p0-enh").value = keep.enh; $("#p0-sharp").value = keep.sharp; $("#p0-solvent").value = keep.sol; $("#p0-speed").value = keep.speed;
    players.forEach((p) => Object.keys(p.layers).forEach((src) => loadLayer(p, src)));
  });
  out.querySelectorAll(".app-family-btn").forEach((b) => b.addEventListener("click", () => toggleFamily(Number(b.dataset.i))));
  $("#p0-sharp").addEventListener("change", () => reloadSrc("PDB"));
  $("#p0-play-all").addEventListener("click", () => players.forEach((p) => setPlay(p, true)));
  $("#p0-pause-all").addEventListener("click", () => players.forEach((p) => setPlay(p, false)));
}

// --- family-grouped vote (2026-11-21): the ids folded into a candidate slot, opened under the grid on click -----------
let famOpen = null;
function closeFamily() {
  const old = $(".app-family-panel");
  if (!old) return;
  for (let k = players.length - 1; k >= 0; k--) if (old.contains(players[k].count)) players.splice(k, 1);
  old.remove();
  document.querySelectorAll(".app-family-btn").forEach((b) => { b.textContent = b.textContent.replace("▾", "▸"); b.classList.remove("open"); });
}
function toggleFamily(i) {
  const was = famOpen;
  closeFamily(); famOpen = null;
  if (was === i || !lastResult) return;
  const c = lastResult.candidates[i], grid = $(".app-grid");
  const fam = c.family.map((m, k) => ({ ...m, rank: `${c.rank}.${k + 1}` }));
  let h = `<div class="p5-block app-family-panel"><div class="p5-block-title">Family of <b>#${c.rank} ${c.id}</b> — ${fam.length} id(s) ` +
    `with ≥ 30 % sequence identity, folded into its slot (votes over each image's Top-${lastResult.pool}) ` +
    `<button class="app-family-close" title="Close">✕</button></div>` +
    `<div class="app-grid"><div class="app-rowlabels"><div>PDB render</div><div>EMDB projection</div><div>PDB structure</div><div>EMDB structure</div></div><div class="app-cands">` +
    fam.map((m, k) => cardHtml(m, `f${k}`)).join("") + `</div></div></div>`;
  grid.insertAdjacentHTML("afterend", h);
  const panel = $(".app-family-panel");
  panel.querySelector(".app-grid").style.setProperty("--app-cell", grid.style.getPropertyValue("--app-cell"));
  panel.querySelectorAll(".app-card").forEach((col, k) => makePlayer(col, fam[k]));
  crossBrokenStruct(panel);
  panel.querySelector(".app-family-close").addEventListener("click", () => { closeFamily(); famOpen = null; });
  const b = document.querySelector(`.app-family-btn[data-i="${i}"]`);
  if (b) { b.textContent = b.textContent.replace("▸", "▾"); b.classList.add("open"); }
  famOpen = i;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// --- suspected protein (2026-11-16): % sequence identity of every candidate to a user-given id --------------------
// Empty box -> nothing extra. Otherwise each candidate gets a 4th cell with its identity to the suspected protein
// (backend/seqsim.py, project definition: Biopython global 1/0/-1/-0.5). If one candidate IS the suspected id it is
// outlined green; if none is, every candidate with identity >= 30 % is outlined red.
let suspectSeq = 0, checkSeq = 0;

// Is the suspected id one of the selected model's classes? Not in the dataset / bad id -> box + label turn red.
async function checkSuspect() {
  const box = $("#p0-suspect"), lab = box?.closest(".ctrl-group")?.querySelector("label");
  if (!box) return;
  const q = box.value.trim(), my = ++checkSeq;
  const set = (cls, tag, tip) => {
    box.classList.remove("suspect-bad", "suspect-ok");
    if (cls) box.classList.add(cls);
    if (lab) lab.innerHTML = `Suspected protein (optional)${tag ? ` <span class="suspect-tag ${cls}">${tag}</span>` : ""}`;
    box.title = tip || box.dataset.tip || "";
  };
  box.dataset.tip ??= box.title;
  if (!q) { set("", "", ""); return; }
  let d;
  try {
    d = await getJSON(`/api/app/suspect?query=${encodeURIComponent(q)}&model=${encodeURIComponent($("#p0-model").value)}` +
                      `&engine=${encodeURIComponent($("#p0-engine").value)}&trained=${encodeURIComponent(curTrained())}`);
  } catch (e) {
    if (my !== checkSeq) return;
    set("suspect-bad", "✕ invalid id", e.message);
    status(`suspected protein: ${e.message}`);
    return;
  }
  if (my !== checkSeq) return;
  if (d.in_dataset) {
    const via = d.query.startsWith("EMD-") ? ` (as class ${d.classes.join(", ")})` : "";
    set("suspect-ok", "✓ in dataset", `${d.query}${via} is one of the ${d.n_classes.toLocaleString()} classes of this model`);
  } else {
    const why = d.query.startsWith("EMD-")
      ? (d.fitted_pdb.length ? `its fitted model(s) ${d.fitted_pdb.join(", ")} are not among the classes` : "no fitted PDB model known for this map")
      : "it is not one of the classes";
    const msg = `${d.query} is NOT in this model's dataset (${d.n_classes.toLocaleString()} classes): ${why}. ` +
                `The model can never predict it; only the sequence identity of the candidates to it is shown.`;
    set("suspect-bad", "✕ not in dataset", msg);
    status(msg);
  }
}

async function applySuspect() {
  const grid = $(".app-grid");
  if (!grid || !lastResult) return;
  const q = ($("#p0-suspect")?.value || "").trim();
  grid.querySelectorAll(".app-seq").forEach((e) => e.remove());
  grid.querySelectorAll(".app-card").forEach((c) => c.classList.remove("app-same", "app-similar"));
  // (the reference card is rebuilt below; it gets no identity cell)
  grid.querySelector(".app-rowlabels .app-seqlabel")?.remove();
  if (!q) { setRefCard(null); return; }
  const my = ++suspectSeq;
  getJSON(`/api/app/suspect?query=${encodeURIComponent(q)}&model=${encodeURIComponent(lastResult.model)}` +
          `&engine=${encodeURIComponent(lastResult.engine)}&trained=${encodeURIComponent(lastResult.trained || "30k")}`)
    .then((info) => { if (my === suspectSeq) setRefCard(info); })
    .catch(() => { if (my === suspectSeq) setRefCard(null); });
  const cards = [...grid.querySelectorAll(".app-card:not(.app-ref)")];
  grid.querySelector(".app-rowlabels").insertAdjacentHTML("beforeend",
    `<div class="app-seqlabel">Seq. identity vs ${q.toUpperCase()}</div>`);
  cards.forEach((c) => c.querySelector(".player-ctrl").insertAdjacentHTML("beforebegin", `<div class="app-seq">…</div>`));
  const ids = lastResult.candidates.map((c) => c.id);
  let d;
  try {
    d = await getJSON(`/api/app/seqsim?query=${encodeURIComponent(q)}&ids=${encodeURIComponent(ids.join(","))}`);
  } catch (e) {
    if (my !== suspectSeq) return;
    cards.forEach((c) => { c.querySelector(".app-seq").textContent = "–"; });
    status(`suspected protein: ${e.message}`);
    return;
  }
  if (my !== suspectSeq) return;                     // a newer query replaced this one
  grid.querySelector(".app-seqlabel").textContent = `Seq. identity vs ${d.query}`;
  cards.forEach((c, i) => {
    const r = d.results[i], cell = c.querySelector(".app-seq");
    if (r.identity == null) { cell.textContent = "n/a"; cell.title = r.error || "no sequence"; return; }
    cell.innerHTML = r.same ? `<b>${d.query}</b><br><small>same id</small>`
      : `<b>${r.identity.toFixed(1)}%</b>${r.approx ? "<small> ≈</small>" : ""}`;
    cell.title = `${r.id} vs ${d.query}: ${r.identity.toFixed(2)} % identity` + (r.approx ? " (parasail, very long sequences)" : "");
    if (r.same) c.classList.add("app-same");
    else if (!d.any_same && r.similar) c.classList.add("app-similar");
  });
  const nSim = d.results.filter((r) => r.similar && !r.same).length;
  const outside = $("#p0-suspect").classList.contains("suspect-bad") ? " · ⚠ it is NOT in this model's dataset" : "";
  status(d.any_same ? `${d.query} is among the candidates (green)`
    : `${d.query} is not among the candidates${outside} · ${nSim} candidate(s) with ≥ ${d.threshold} % sequence identity (red)`);
}

export const Part0 = { init };
