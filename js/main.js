import "./demo_api.js?v=demo7";
import { Part0 } from "./part0.js?v=demo7";

const $ = (s) => document.querySelector(s);
const pick = (value) => { $("#p0-sample").value = value; $("#p0-sample").dispatchEvent(new Event("change")); };

// Demo notice: every Predict first shows a 5 s countdown saying the result is synthetic, then runs the prediction.
let notified = false;
function syntheticNotice() {
  return new Promise((done) => {
    const ov = document.createElement("div");
    ov.id = "app-keep";
    ov.innerHTML = `<div class="app-busy-box"><div class="app-busy-msg">Demo prototype</div>` +
      `<div class="app-keep-sub">The candidates shown are <b>synthetic</b>: a pre-computed example result, not a prediction ` +
      `for your images. This page only demonstrates the interface.</div>` +
      `<div class="app-countdown">Showing the result in <b>5</b> s…</div></div>`;
    document.body.appendChild(ov);
    let n = 5;
    const t = setInterval(() => {
      n -= 1;
      if (n > 0) { ov.querySelector(".app-countdown b").textContent = n; return; }
      clearInterval(t); ov.remove(); done();
    }, 1000);
  });
}

// "Search model" = model · trained dataset · engine in one select (drives the three hidden selects Part0 reads)
const ENG = { ours: "Our LS 0.1", hard: "Hard LS 0.1", none: "No label smoothing" };
const REC = "SwinV2-B|30k|ours";
async function buildCombo() {
  const o = await fetch("data/options.json").then((r) => r.json());
  const combos = [];
  o.models.forEach((m) => Object.entries(m.trained || { "30k": m.engines }).forEach(([t, engs]) =>
    ["ours", "hard", "none"].filter((e) => engs.includes(e)).forEach((e) => combos.push([m.name, t, e]))));
  // model groups: SwinV2-B (recommended) first, the rest Z -> A (one <optgroup> + a horizontal rule per model), inside a group: 30K then 66K, ours/hard/none
  const sel = $("#p0-combo");
  const models = [...new Set(combos.map((c) => c[0]))].sort((a, b) => (b === "SwinV2-B") - (a === "SwinV2-B") || b.localeCompare(a));   // recommended SwinV2-B first
  models.forEach((m, gi) => {
    if (gi) sel.appendChild(document.createElement("hr"));
    const g = document.createElement("optgroup");
    g.label = m;
    combos.filter((c) => c[0] === m).forEach(([, t, e]) => {
      const key = [m, t, e].join("|");
      g.appendChild(new Option(`${m} · ${t.toUpperCase()} trained dataset · ${ENG[e]}${key === REC ? " (Recommended)" : ""}`, key));
    });
    sel.appendChild(g);
  });
  const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event("change")); };
  sel.addEventListener("change", () => {
    const [m, t, e] = sel.value.split("|");
    set("#p0-model", m); set("#p0-trained", t); set("#p0-engine", e);
  });
  sel.value = REC; sel.dispatchEvent(new Event("change"));
  // "Search strategy" radios = the voting mode
  document.querySelectorAll("input[name=p0-strategy]").forEach((r) =>
    r.addEventListener("change", () => r.checked && set("#p0-vote", r.value)));
}

Part0.init().then(async () => {
  await buildCombo();
  pick("__upload__");                               // start on "Your upload" (empty) - the drop zone fills it
  $("#p0-example").addEventListener("click", () => pick($("#p0-sample").options[0].value));
  // drag & drop onto the drop zone = the same path as "＋ Add your images"
  const drop = $("#p0-drop"), input = $("#p0-file");
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => {
    if (!e.dataTransfer.files.length) return;
    input.files = e.dataTransfer.files;
    input.dispatchEvent(new Event("change"));
  });
  // after a prediction, bring the candidate grid into view
  new MutationObserver(() => { if ($("#p0-results .app-grid")) $("#p0-results").scrollIntoView({ behavior: "smooth", block: "start" }); })
    .observe($("#p0-results"), { childList: true });
  // Predict: synthetic-result notice first (capture phase, before Part0's own click handler)
  const run = $("#p0-run");
  run.addEventListener("click", async (e) => {
    if (notified) { notified = false; return; }                 // second, programmatic click -> Part0 predicts
    if (!$("#p0-images .p5-thumb.sel")) return;                  // nothing selected: let Part0 say so
    e.stopImmediatePropagation();
    run.disabled = true;
    await syntheticNotice();
    run.disabled = false;
    notified = true; run.click();
  }, true);
  // Export2GIF only after a prediction (disabled + greyed out while there is no candidate grid)
  const gif = $("#p0-gif");
  const syncGif = () => { gif.disabled = !$("#p0-results .app-grid"); gif.title = gif.disabled ? "Run ▶ Predict first" : "Download the candidate grid of the current prediction as one animated GIF"; };
  new MutationObserver(syncGif).observe($("#p0-results"), { childList: true });
  syncGif();
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());
}).catch((e) => { console.error(e); alert("Error: " + e.message); });
