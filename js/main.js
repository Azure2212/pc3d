import "./demo_api.js?v=demo3";
import { Part0 } from "./part0.js?v=demo3";

const $ = (s) => document.querySelector(s);
const pick = (value) => { $("#p0-sample").value = value; $("#p0-sample").dispatchEvent(new Event("change")); };

Part0.init().then(() => {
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
