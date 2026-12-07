// Browser port of backend/montage.py (2026-12-07, static demo): split an uploaded 2D-class montage into single panels.
// A montage = >= 2 panels separated by white / transparent gutters (or thin 1-px grid lines); otherwise the image is
// kept whole. Coloured overlay text (cryoSPARC green labels) and a left-edge vertical scale bar are filled in from
// their surroundings, so only those pixels change. Returns a list of grayscale panels as PNG blobs.

function runs(m, minLen) {                         // spans of false values that are >= minLen long
  const r = []; let s = null;
  for (let i = 0; i < m.length; i++) {
    if (!m[i] && s === null) s = i;
    if (m[i] && s !== null) { if (i - s >= minLen) r.push([s, i]); s = null; }
  }
  if (s !== null && m.length - s >= minLen) r.push([s, m.length]);
  return r;
}
const median = (arr) => { const a = Float64Array.from(arr).sort(); const n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };

function lineCuts(gray, W, H, axis, minPanel) {    // thin separator lines (rows if axis 0, columns if axis 1)
  const n = axis === 0 ? H : W, len = axis === 0 ? W : H;
  const at = (i, j) => (axis === 0 ? gray[i * W + j] : gray[j * W + i]);
  const med = new Float64Array(n), flat = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = new Float64Array(len); for (let j = 0; j < len; j++) v[j] = at(i, j);
    med[i] = median(v);
    let c = 0; for (let j = 0; j < len; j++) if (Math.abs(v[j] - med[i]) <= 6) c++;
    flat[i] = c / len >= 0.9;
  }
  const line = new Array(n);
  for (let i = 0; i < n; i++) {
    const nb = [i - 3, i + 3].filter((j) => j >= 0 && j < n).map((j) => Math.abs(med[i] - med[j]));
    line[i] = flat[i] && nb.length > 0 && Math.min(...nb) >= 6;
  }
  return runs(line, minPanel);
}

function dilate(mask, w, h, it) {
  let m = mask;
  for (let k = 0; k < it; k++) {
    const o = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      o[i] = m[i] || (x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w]) ? 1 : 0;
    }
    m = o;
  }
  return m;
}

function scalebarMask(gray, w, h) {                // thin (<= 8 px), tall (>= 20 % of h), bright, in the left quarter
  const band = Math.floor(w * 0.25), out = new Uint8Array(w * h), seen = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < band; x++) {
    const i0 = y * w + x;
    if (seen[i0] || gray[i0] < 140) continue;
    let x0 = x, x1 = x, y0 = y, y1 = y; const st = [i0]; seen[i0] = 1;
    while (st.length) {
      const i = st.pop(), cx = i % w, cy = (i - cx) / w;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || nx >= band || ny < 0 || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && gray[j] >= 140) { seen[j] = 1; st.push(j); }
      }
    }
    if (x1 - x0 + 1 <= 8 && y1 - y0 + 1 >= 0.2 * h) {
      for (let yy = Math.max(0, y0 - 4); yy < Math.min(h, y1 + 5); yy++)
        for (let xx = 0; xx < Math.min(w, x1 + 4); xx++) out[yy * w + xx] = 1;
    }
  }
  return out;
}

function inpaint(gray, mask, w, h) {               // fill masked pixels from the unmasked neighbours, outside-in
  let left = 0; for (let i = 0; i < mask.length; i++) left += mask[i];
  const m = Uint8Array.from(mask);
  for (let pass = 0; left > 0 && pass < 500; pass++) {
    const fill = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!m[i]) continue;
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if ((!dx && !dy) || nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const j = ny * w + nx; if (!m[j]) { s += gray[j]; c++; }
      }
      if (c) fill.push([i, s / c]);
    }
    if (!fill.length) break;
    fill.forEach(([i, v]) => { gray[i] = v; m[i] = 0; });
    left -= fill.length;
  }
}

function toBlob(gray, w, h) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d"), id = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, Math.round(gray[i]))); id.data.set([v, v, v, 255], i * 4); }
  g.putImageData(id, 0, 0);
  return new Promise((res) => cv.toBlob(res, "image/png"));
}

export async function splitMontage(img, minPanel = 40) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"); ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data;
  const gap = new Uint8Array(W * H), gray0 = new Float64Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = px[4 * i], g = px[4 * i + 1], b = px[4 * i + 2], a = px[4 * i + 3];
    gap[i] = a === 0 || (r >= 245 && g >= 245 && b >= 245) ? 1 : 0;
    gray0[i] = (r + g + b) / 3;
  }
  const rowGap = Array.from({ length: H }, (_, y) => { let s = 0; for (let x = 0; x < W; x++) s += gap[y * W + x]; return s / W > 0.98; });
  let cells = [];
  for (const [r0, r1] of runs(rowGap, minPanel)) {
    const colGap = Array.from({ length: W }, (_, x) => { let s = 0; for (let y = r0; y < r1; y++) s += gap[y * W + x]; return s / (r1 - r0) > 0.98; });
    for (const [c0, c1] of runs(colGap, minPanel)) {
      let s = 0; for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) s += gap[y * W + x];
      if (s / ((r1 - r0) * (c1 - c0)) < 0.5) cells.push([r0, r1, c0, c1]);
    }
  }
  if (cells.length < 2) {                          // thin grid lines instead of white gutters
    const rows = lineCuts(gray0, W, H, 0, minPanel), cols = lineCuts(gray0, W, H, 1, minPanel);
    cells = rows.flatMap(([r0, r1]) => cols.map(([c0, c1]) => [r0, r1, c0, c1]));
    if (!cells.every(([r0, r1, c0, c1]) => { const q = (r1 - r0) / (c1 - c0); return q >= 0.8 && q <= 1.25; })) cells = [];
    if (!cells.length) cells = [[0, H, 0, W]];
  }
  const out = [];
  for (let [r0, r1, c0, c1] of cells) {
    let y0 = r1, y1 = -1, x0 = c1, x1 = -1;        // trim residual white border
    for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) if (!gap[y * W + x]) {
      if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x;
    }
    if (y1 >= 0) { r0 = y0; r1 = y1 + 1; c0 = x0; c1 = x1 + 1; }
    const w = c1 - c0, h = r1 - r0, gray = new Float64Array(w * h), col = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 4 * ((r0 + y) * W + c0 + x), r = px[i], g = px[i + 1], b = px[i + 2];
      gray[y * w + x] = Math.floor((r + g + b) / 3);
      col[y * w + x] = Math.max(r, g, b) - Math.min(r, g, b) > 40 ? 1 : 0;
    }
    const sb = scalebarMask(gray, w, h), cm = dilate(col, w, h, 2), mask = new Uint8Array(w * h);
    let any = false; for (let i = 0; i < w * h; i++) { mask[i] = cm[i] | sb[i]; any ||= !!mask[i]; }
    if (any) inpaint(gray, mask, w, h);
    out.push(await toBlob(gray, w, h));
  }
  return out;
}
