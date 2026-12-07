// EMID prototype (static GitHub Pages demo, 2026-12-07). Everything runs in the browser: uploaded images never leave
// it, and every search returns the same pre-computed result (data/predict.json = MSAT / SwinV2-B, 30K references,
// on one test protein with 11 class averages), adapted to the number of selected images and the chosen options.
const $ = (s) => document.querySelector(s);
const DATA = "data/";
let images = [];                                   // [{name, url|null, on}]
let pred = null, sample = null;
const players = [];
let raf = null, last = 0;

const loadJSON = (f) => fetch(DATA + f).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- upload ----------
const OK_EXT = ["png", "jpg", "jpeg", "tif", "tiff", "mrc", "mrcs", "gif", "bmp", "webp"];
function canShow(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => res(url);
    im.onerror = () => { URL.revokeObjectURL(url); res(null); };
    im.src = url;
  });
}
async function addFiles(files) {
  const bad = [];
  for (const f of files) {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!OK_EXT.includes(ext) && !f.type.startsWith("image/")) { bad.push(f.name); continue; }
    images.push({ name: f.name, url: await canShow(f), on: true });
  }
  if (bad.length) alert(`Skipped (unsupported format): ${bad.join(", ")}`);
  clearResults(); paintThumbs();
}
async function loadExample() {
  sample ??= (await loadJSON("options.json")).samples[0];
  images.forEach((im) => im.url?.startsWith("blob:") && URL.revokeObjectURL(im.url));
  images = sample.images.map((im, i) => ({ name: `example_class_${String(i + 1).padStart(2, "0")}.png`, url: im.url, on: true }));
  clearResults(); paintThumbs();
}
function paintThumbs() {
  const box = $("#thumbs"), on = images.filter((i) => i.on).length;
  $("#uploads").hidden = !images.length;
  $("#search").disabled = !on;
  $("#up-count").textContent = `${images.length} image${images.length === 1 ? "" : "s"} · ${on} selected`;
  box.innerHTML = images.map((im, i) =>
    `<div class="thumb${im.on ? "" : " off"}" data-i="${i}" title="${esc(im.name)}">` +
    (im.url ? `<img src="${im.url}" alt="">` : `<div class="ph">${esc(im.name.split(".").pop().toUpperCase())}<br>preview n/a</div>`) +
    `<span class="nm">${esc(im.name)}</span><span class="x" data-x="${i}" title="Remove">✕</span></div>`).join("");
}
$("#thumbs").addEventListener("click", (e) => {
  const x = e.target.closest("[data-x]");
  if (x) { const [im] = images.splice(Number(x.dataset.x), 1); if (im.url?.startsWith("blob:")) URL.revokeObjectURL(im.url); clearResults(); paintThumbs(); return; }
  const t = e.target.closest(".thumb");
  if (t) { images[Number(t.dataset.i)].on ^= true; paintThumbs(); }
});
$("#up-all").addEventListener("click", () => { images.forEach((i) => (i.on = true)); paintThumbs(); });
$("#up-clear").addEventListener("click", () => { images.forEach((im) => im.url?.startsWith("blob:") && URL.revokeObjectURL(im.url)); images = []; clearResults(); paintThumbs(); });
$("#browse").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });
$("#example").addEventListener("click", loadExample);
const drop = $("#drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => addFiles([...e.dataTransfer.files]));
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

// ---------- search ----------
function clearResults() { players.length = 0; $("#results").hidden = true; $("#results").innerHTML = ""; }
$("#search").addEventListener("click", async () => {
  const sel = images.filter((i) => i.on);
  if (!sel.length) return;
  $("#busy-msg").textContent = `Searching ${sel.length} image${sel.length === 1 ? "" : "s"}…`;
  $("#busy").hidden = false;
  pred ??= await loadJSON("predict.json");
  await sleep(900 + 50 * sel.length);
  $("#busy").hidden = true;
  const strategy = document.querySelector("input[name=strategy]:checked").value;
  render(sel, strategy, Number($("#topk").value));
  $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("#down").addEventListener("click", () => {
  if (!$("#results").hidden) $("#results").scrollIntoView({ behavior: "smooth" });
  else window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
});

const rcsb = (id) => `https://www.rcsb.org/structure/${id}`;
const sprite = (src, id) => src === "PDB" ? `${DATA}sprite/PDB_${id}_e1_s2.png` : `${DATA}sprite/EMDB_${id}_ownBoxApix_e1_o0.png`;

function render(sel, strategy, k) {
  players.length = 0;
  const n = sel.length, N = pred.n_images, kk = Math.min(k, pred.top_k);
  const model = $("#model").selectedOptions[0].textContent;
  const more = k > kk ? ` (demo data holds ${kk})` : "";
  let h = "";
  if (strategy === "combined") {
    const cands = pred.candidates.slice(0, kk).map((c) => {
      const votes = Math.max(1, Math.min(n, Math.round(c.votes * n / N)));
      return { ...c, votes, pct: 100 * votes / n };
    });
    h += `<div class="res-head"><h2>Top ${kk} candidate molecules${more}</h2>` +
      `<span class="res-meta">${model} · combined evidence from ${n} image${n === 1 ? "" : "s"}</span></div>` +
      `<div class="res-ctrl"><button class="pill" id="play">▶ Play</button><button class="pill" id="pause">⏸ Pause</button></div>` +
      `<div class="colhead"><div></div><div>PDB render</div><div>EMDB projection</div><div class="s3">PDB structure</div><div class="s4">EMDB map</div><div>Molecule</div></div>`;
    cands.forEach((c, i) => {
      const en = c.emd ? c.emd.toUpperCase().replace("EMD-", "") : null;
      h += `<div class="cand${i === 0 ? " top1" : ""}"><div class="rk">${c.rank}</div>` +
        `<canvas data-src="PDB" data-id="${c.id}" width="192" height="192"></canvas>` +
        `<canvas data-src="EMDB" data-id="${c.id}" width="192" height="192"></canvas>` +
        `<img class="st s3" loading="lazy" alt="${c.id}" src="https://cdn.rcsb.org/images/structures/pdb/${c.id.toLowerCase()}_assembly-1.jpeg">` +
        (en ? `<img class="st s4" loading="lazy" alt="EMD-${en}" src="${DATA}emdb_img/EMD-${en}.png">` : `<div class="na s4">no EMDB map</div>`) +
        `<div class="info"><a class="id" href="${rcsb(c.id)}" target="_blank" rel="noopener">${c.id}</a>` +
        `<div class="ev">Found in ${c.votes} of ${n} image${n === 1 ? "" : "s"}</div><div class="bar"><i style="width:${c.pct.toFixed(0)}%"></i></div>` +
        `<div class="links"><a href="${rcsb(c.id)}" target="_blank" rel="noopener">PDB</a>` +
        (en ? `<a href="https://www.ebi.ac.uk/emdb/EMD-${en}" target="_blank" rel="noopener">EMD-${en}</a>` : "") + `</div></div></div>`;
    });
  } else {
    h += `<div class="res-head"><h2>Independent identification${more}</h2>` +
      `<span class="res-meta">${model} · top ${kk} per image · ${n} image${n === 1 ? "" : "s"}</span></div><div style="height:10px"></div>`;
    sel.forEach((im, i) => {
      const r = pred.per_image[i % pred.per_image.length];
      h += `<div class="indep">` + (im.url ? `<img src="${im.url}" alt="">` : `<div class="ph">preview n/a</div>`) +
        `<div><div class="nm">${esc(im.name)}</div><div class="chips">` +
        r.top.slice(0, kk).map((t, j) => `<a class="chip${j === 0 ? " first" : ""}" href="${rcsb(t.id)}" target="_blank" rel="noopener">` +
          `${j + 1}. <b>${t.id}</b><small>${(100 * t.prob).toFixed(1)}%</small></a>`).join("") + `</div></div></div>`;
    });
  }
  const out = $("#results");
  out.innerHTML = h; out.hidden = false;
  out.querySelectorAll("img.st").forEach((im) => im.addEventListener("error", () => {
    im.replaceWith(Object.assign(document.createElement("div"), { className: im.className.replace("st", "na"), textContent: "image n/a" }));
  }));
  out.querySelectorAll("canvas[data-src]").forEach((cv) => addPlayer(cv));
  $("#play")?.addEventListener("click", () => { playing = true; tickStart(); });
  $("#pause")?.addEventListener("click", () => { playing = false; });
  playing = true; tickStart();
}

// ---------- animated training views (one sprite strip per molecule and source) ----------
let playing = true, frame = 0;
function addPlayer(cv) {
  const p = { cv, img: null, n: 1, size: 192 };
  const im = new Image();
  im.onload = () => { p.img = im; p.size = im.height; p.n = Math.max(1, Math.round(im.width / im.height)); draw(p); };
  im.onerror = () => cv.replaceWith(Object.assign(document.createElement("div"), { className: "na", textContent: "not available" }));
  im.src = sprite(cv.dataset.src, cv.dataset.id);
  players.push(p);
}
function draw(p) { if (p.img) p.cv.getContext("2d").drawImage(p.img, (frame % p.n) * p.size, 0, p.size, p.size, 0, 0, p.cv.width, p.cv.height); }
function tickStart() { if (raf == null) { last = 0; raf = requestAnimationFrame(tick); } }
function tick(ts) {
  if (!playing || !players.length) { raf = null; return; }
  if (!last || ts - last > 220) { last = ts; frame++; players.forEach(draw); }
  raf = requestAnimationFrame(tick);
}

// ---------- header links ----------
const MODAL = {
  about: "<h3>About EMID</h3><p>EMID identifies the molecule behind cryo-EM 2D class averages by comparing them with " +
    "projections of known structures from the PDB and EMDB. This page is an early prototype for collecting feedback.</p>",
  help: "<h3>Help</h3><p>1. Drag and drop (or browse) one or more 2D class averages, or click <b>Try an example</b>.<br>" +
    "2. Click an image to exclude it; ✕ removes it.<br>3. Choose a search strategy: <b>Combined evidence</b> if all images " +
    "show the same molecule, <b>Independent identification</b> to get a separate answer per image.<br>4. Press <b>Search EMID</b>.</p>",
  signin: "<h3>Sign in</h3><p>Accounts are not available in this prototype.</p>",
};
document.querySelectorAll("[data-modal]").forEach((a) => a.addEventListener("click", (e) => {
  e.preventDefault(); $("#modal-body").innerHTML = MODAL[a.dataset.modal]; $("#modal").hidden = false;
}));
$("#modal-close").addEventListener("click", () => { $("#modal").hidden = true; });
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") $("#modal").hidden = true; });
