import "./demo_api.js?v=demo4";
import { Part0 } from "./part0.js?v=demo4";

const $ = (s) => document.querySelector(s);
const pick = (value) => { $("#p0-sample").value = value; $("#p0-sample").dispatchEvent(new Event("change")); };

// "Search model" = model · trained dataset · engine in one select (drives the three hidden selects Part0 reads)
const ENG = { ours: "Our LS 0.1", hard: "Hard LS 0.1", none: "No label smoothing" };
const REC = "SwinV2-B|30k|ours";
async function buildCombo() {
  const o = await fetch("data/options.json").then((r) => r.json());
  const combos = [];
  o.models.forEach((m) => Object.entries(m.trained || { "30k": m.engines }).forEach(([t, engs]) =>
    ["ours", "hard", "none"].filter((e) => engs.includes(e)).forEach((e) => combos.push([m.name, t, e]))));
  combos.sort((a, b) => (b.join("|") === REC) - (a.join("|") === REC));
  const sel = $("#p0-combo");
  combos.forEach(([m, t, e]) => {
    const key = [m, t, e].join("|");
    sel.add(new Option(`${m} · ${t.toUpperCase()} trained dataset · ${ENG[e]}${key === REC ? " (Recommended)" : ""}`, key));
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
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());
}).catch((e) => { console.error(e); alert("Error: " + e.message); });
