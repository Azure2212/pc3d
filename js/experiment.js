// Experiment tab: renders data/exp/{testset,strategies}.json and data/exp/detail/<key>.json (static, no backend).
const V = "?v=exp1";
const J = (p) => fetch(p + V, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null));
const pct = (a, n) => `${a}/${n} <span class="note">(${((100 * a) / n).toFixed(1)}%)</span>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---- view player (GIF-like loop with pause and < >)
const players = [];
export function player(files, info = {}) {
  if (!files.length) return `<span class="vp-none">—</span>`;
  const id = players.push({ files, info, i: 0, play: true }) - 1;
  return `<div class="vp" data-vp="${id}"><img alt=""><div class="vp-ctl">
    <button data-a="prev" title="previous view">‹</button><button data-a="pp" title="pause / play">❚❚</button>
    <button data-a="next" title="next view">›</button><span class="vp-idx"></span></div><div class="vp-cap"></div></div>`;
}
function show(el, p) {
  const f = p.files[p.i], extra = p.info[f] ? ` · ${p.info[f]}` : "";
  const img = el.querySelector("img");
  img.src = `data/exp/img/${f}`; img.title = f + extra;
  el.querySelector(".vp-cap").textContent = f.replace(/^TBA_/, "");
  el.querySelector(".vp-cap").title = f + extra;
  el.querySelector(".vp-idx").textContent = `${p.i + 1}/${p.files.length}`;
  el.querySelector('[data-a="pp"]').textContent = p.play ? "❚❚" : "▶";
}
export function startPlayers(root = document) {
  root.querySelectorAll(".vp").forEach((el) => {
    const p = players[+el.dataset.vp];
    show(el, p);
    el.addEventListener("click", (e) => {
      const a = e.target.dataset.a || (e.target.tagName === "IMG" ? "pp" : null);
      if (!a) return;
      if (a === "pp") p.play = !p.play;
      if (a === "prev" || a === "next") { p.play = false; p.i = (p.i + (a === "next" ? 1 : p.files.length - 1)) % p.files.length; }
      show(el, p);
    });
  });
  setInterval(() => {
    root.querySelectorAll(".vp").forEach((el) => {
      const p = players[+el.dataset.vp];
      if (p.play && p.files.length > 1) { p.i = (p.i + 1) % p.files.length; show(el, p); }
    });
  }, 900);
}

// ---- strategy table (overview and detail header share it)
export function strategyTable(rows, withLink = true) {
  const best = {};
  for (const k of ["prev.ex", "prev.seq", "cur.ex", "cur.seq"]) {
    const [a, b] = k.split(".");
    best[k] = Math.max(...rows.filter((r) => r[a]).map((r) => r[a][b]));
  }
  const cell = (r, a, b) =>
    r[a] ? `<td class="${r[a][b] === best[`${a}.${b}`] ? "best" : ""}">${pct(r[a][b], r[a].n)}</td>`
         : `<td class="pending">pending</td>`;
  const curN = rows.find((r) => r.cur)?.cur.n ?? 290;
  // rows with the same strategy name are grouped: one merged Strategy cell (rowspan) + a white gap row after each group
  const groups = [];
  for (const r of rows) (groups.length && groups.at(-1)[0].name === r.name ? groups.at(-1) : (groups.push([]), groups.at(-1))).push(r);
  const ncol = withLink ? 10 : 9;
  // inside a group, a gap row follows every row with β = 2 (end of a β sweep), unless it is the group's last row
  const brk = (g, i) => i > 0 && /β = 2$/.test(g[i - 1].params);
  const row = (r, first, span) => `<tr><td>${r.no}</td>
      ${first ? `<td class="l grp" rowspan="${span}"><b>${esc(r.name)}</b><div class="note">${esc(r.desc)}</div></td>` : ""}
      <td class="l">${esc(r.params) || "—"}</td>${cell(r, "prev", "ex")}${cell(r, "prev", "seq")}<td class="gap"></td>
      ${cell(r, "cur", "ex")}${cell(r, "cur", "seq")}
      ${withLink ? `<td><a class="detail" href="experiment_detail.html?s=${r.key}">details →</a></td>` : ""}</tr>`;
  const body = groups.map((g, gi) => {
    const nInner = g.filter((r, i) => brk(g, i)).length;
    return g.map((r, i) => (brk(g, i) ? `<tr class="grp-gap sub"><td></td><td colspan="${ncol - 2}"></td></tr>` : "")
      + row(r, i === 0, g.length + nInner)).join("")
      + (gi < groups.length - 1 ? `<tr class="grp-gap"><td colspan="${ncol}"></td></tr>` : "");
  }).join("");
  return `<table class="xt"><thead>
    <tr><th rowspan="2">#</th><th rowspan="2">Strategy</th><th rowspan="2">Parameters</th>
      <th colspan="2">Real testing phase 1 (232 images)</th><th class="gap" rowspan="2"></th>
      <th colspan="2">Real testing phase 2 (${curN} images)</th>${withLink ? '<th rowspan="2">Experiment details</th>' : ""}</tr>
    <tr><th>exact prediction</th><th>sequence similarity</th><th>exact prediction</th><th>sequence similarity</th></tr></thead><tbody>
    ${body}
    </tbody></table>`;
}

export const srcClass = (s) => (s === "EMPIAR" ? "src-emp" : "src-su");
export const legend = () => `<div class="legend"><span><span class="sw" style="background:#e9f7ec"></span>ProfessorSu/William</span>
  <span><span class="sw" style="background:#e8f1fd"></span>EMPIAR</span></div>`;
export { J, pct, esc };

// click a row to toggle-highlight it (multi-select per table, others dimmed) — same behaviour as the old site's summary heatmaps
document.addEventListener("click", (e) => {
  if (e.target.closest("a, button, .vp")) return;
  const tr = e.target.closest("table.xt:not(.tsT) tbody tr");
  if (!tr || tr.classList.contains("grp-gap")) return;
  tr.classList.toggle("hm-selected");
  const t = tr.closest("table");
  t.classList.toggle("has-selected", !!t.querySelector("tr.hm-selected"));
});
