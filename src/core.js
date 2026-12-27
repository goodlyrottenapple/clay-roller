// Geometry core: greyscale image + settings -> watertight roller mesh.
// Plain functions with no DOM access, so it runs in a Web Worker and in Node tests.
//
//  1. Sample the crop onto a grid wrapped round the roller (all lengths in mm).
//  2. Gaussian blur, then threshold: smooths jagged pixels into clean curves.
//  3. Trace the outline with sub-cell accuracy, compute exact distance to it.
//  4. Wall height is a function of that distance, which gives a true draft angle.
//  5. Cut the grid triangles along the top and foot of each wall, so edges are
//     crisp lines in the mesh instead of stair-steps.

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Sizes derived from the settings. Shared by the UI and the builder. */
function dims(p) {
  const R = p.diameter / 2, low = R - p.depth;
  const turn = TAU * R;                       // clay covered by one revolution
  const band = Math.max(0.01, p.length - 2 * p.border);
  const hole = Math.min(p.bore / 2, low - 1.2);
  const run = p.depth * Math.tan(p.draft * Math.PI / 180);      // wall footprint
  const blendU = p.seam === 'blend' ? p.blend / 100 : 0;
  const blendV = p.rows > 1 ? blendU : 0;
  return { R, low, turn, band, hole, run, blendU, blendV };
}

const DIAMETER = [25, 120], IDEAL = 40;                         // mm; thinner rollers do not suit the handle
/** Picture lengths covered by n repeats. */
const span = (p, n) => n * (p.seam === 'mirror' ? 2 : p.seam === 'blend' ? 1 - p.blend / 100 : 1);
/**
 * Roller size from its height and the picture; `shape` is height / width of the crop. The picture is never
 * stretched, so the diameter follows. It repeats around as often as brings the diameter closest to ideal.
 */
function rollerSize(p, shape) {
  const border = Math.min(p.border, (p.height - 5) / 2), along = p.rows > 1 ? span(p, p.rows) : 1;
  let band = p.height - 2 * border;
  const each = () => band / along / shape * span(p, 1) / Math.PI;               // diameter added by one repeat
  if (each() > DIAMETER[1]) band *= DIAMETER[1] / each();                       // even one repeat is too much: lower the roller
  const around = Math.max(1, Math.ceil(DIAMETER[0] / each() - 1e-9), Math.round(IDEAL / each()));
  return { diameter: around * each(), length: band + 2 * border, border, around, tile: band / along };
}

/** Successive half-size copies, so shrinking a big image does not alias. */
function pyramid(img) {
  const out = [img];
  while (Math.min(img.w, img.h) > 8) {
    const w = img.w >> 1, h = img.h >> 1, d = new Float32Array(w * h), s = img.d, W = img.w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 2 * y * W + 2 * x;
      d[y * w + x] = (s[i] + s[i + 1] + s[i + W] + s[i + W + 1]) / 4;
    }
    out.push(img = { w, h, d });
  }
  return out;
}

/** Bilinear lookup; x and y run 0..1 over the whole image. */
function look(img, x, y) {
  const { w, h, d } = img;
  x = clamp(x * w - 0.5, 0, w - 1); y = clamp(y * h - 0.5, 0, h - 1);
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
  const fx = x - x0, fy = y - y0;
  return (d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx) * (1 - fy) +
         (d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx) * fy;
}

/** Position in a repeating strip -> one or two places to sample, with a mix weight. */
function tile(t, seam, b) {
  let f = t - Math.floor(t);
  if (seam === 'mirror') { f *= 2; return [f > 1 ? 2 - f : f, 0, 0]; }
  if (b > 0) { const x = f * (1 - b); return x < b ? [x, x + 1 - b, 1 - x / b] : [x, 0, 0]; }
  return [f, 0, 0];
}

function sampleField(p, pyr, D, nu, nv) {
  const c = p.crop, f = new Float32Array(nu * (nv + 1)), dv = p.length / nv;
  const perCell = Math.max(pyr[0].w * c.w * p.around, 1) / nu;
  const img = pyr[clamp(Math.floor(Math.log2(Math.max(perCell, 1))), 0, pyr.length - 1)];
  const cols = [];
  for (let i = 0; i < nu; i++) {
    let u = i / nu; if (p.mirror) u = 1 - u;
    cols.push(tile(u * p.around, p.seam, D.blendU));
  }
  for (let j = 0; j <= nv; j++) {
    const v = clamp((p.length - p.border - j * dv) / D.band, 0, 1 - 1e-6);   // 0 = top of image
    const [y0, y1, wy] = p.rows > 1 ? tile(v * p.rows, p.seam, D.blendV) : [v, 0, 0];
    for (let i = 0; i < nu; i++) {
      const [x0, x1, wx] = cols[i];
      const at = y => {
        const a = look(img, c.x + x0 * c.w, c.y + y * c.h);
        return wx ? a * (1 - wx) + wx * look(img, c.x + x1 * c.w, c.y + y * c.h) : a;
      };
      const a = at(y0);
      f[j * nu + i] = wy ? a * (1 - wy) + wy * at(y1) : a;
    }
  }
  return f;
}

function blur(f, nu, rows, su, sv) {
  const kernel = s => {
    const r = Math.ceil(s * 3), k = []; let t = 0;
    for (let i = -r; i <= r; i++) { const e = Math.exp(-i * i / (2 * s * s)); k.push(e); t += e; }
    return k.map(x => x / t);
  };
  if (su < 0.2) return f;
  const ku = kernel(su), ru = ku.length >> 1, kv = kernel(sv), rv = kv.length >> 1;
  const a = new Float32Array(f.length), b = new Float32Array(f.length);
  const pad = new Float32Array(nu + 2 * ru);
  for (let j = 0; j < rows; j++) {
    const o = j * nu;
    for (let i = 0; i < pad.length; i++) pad[i] = f[o + (((i - ru) % nu) + nu) % nu];
    for (let i = 0; i < nu; i++) { let s = 0; for (let k = 0; k < ku.length; k++) s += ku[k] * pad[i + k]; a[o + i] = s; }
  }
  for (let j = 0; j < rows; j++) for (let k = 0; k < kv.length; k++) {
    const q = clamp(j + k - rv, 0, rows - 1) * nu, w = kv[k], o = j * nu;
    for (let i = 0; i < nu; i++) b[o + i] += w * a[q + i];
  }
  return b;
}

/** Remove raised islands and recessed pinholes smaller than `min` grid cells. */
function despeckle(f, nu, rows, min) {
  const n = f.length, seen = new Uint8Array(n), q = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const up = f[s] > 0; let head = 0, tail = 0; q[tail++] = s; seen[s] = 1;
    while (head < tail) {
      const k = q[head++], i = k % nu, j = (k / nu) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const y = j + dj; if (y < 0 || y >= rows) continue;
        const m = y * nu + (i + di + nu) % nu;
        if (!seen[m] && (f[m] > 0) === up) { seen[m] = 1; q[tail++] = m; }
      }
    }
    if (tail < min) for (let k = 0; k < tail; k++) f[q[k]] = up ? -1e-3 : 1e-3;
  }
}

// Cell diagonals alternate, which keeps the mesh free of directional bias.
// Calls fn with the grid indices of both triangles of cell (i, j), counter-clockwise.
function cellTris(i, j, nu, fn) {
  const i1 = (i + 1) % nu, a = j * nu + i, b = j * nu + i1, c = a + nu, d = b + nu;
  if ((i + j) & 1) { fn(a, b, c, i, j); fn(b, d, c, i, j); }
  else { fn(a, b, d, i, j); fn(a, d, c, i, j); }
}

/** Signed distance (mm) to the outline of f > 0, exact out to `reach`. Negative inside. */
function distance(f, nu, rows, hu, hv, reach) {
  const d2 = new Float32Array(f.length).fill(reach * reach);
  const px = [0, 0], py = [0, 0];
  const seg = (a, b, c, i, j) => {
    const A = f[a] > 0, B = f[b] > 0, C = f[c] > 0;
    if (A === B && B === C) return;
    let n = 0;
    const X = k => { const x = k % nu; return (x === 0 && i === nu - 1 ? nu : x) * hu; }, Y = k => ((k / nu) | 0) * hv;
    const cut = (k, l) => {
      if ((f[k] > 0) === (f[l] > 0)) return;
      const t = f[k] / (f[k] - f[l]);
      px[n] = X(k) + (X(l) - X(k)) * t; py[n++] = Y(k) + (Y(l) - Y(k)) * t;
    };
    cut(a, b); cut(b, c); cut(c, a);
    const x0 = px[0], y0 = py[0], ex = px[1] - x0, ey = py[1] - y0, L = ex * ex + ey * ey || 1e-12;
    const i0 = Math.ceil((Math.min(x0, px[1]) - reach) / hu), i1 = Math.floor((Math.max(x0, px[1]) + reach) / hu);
    const j0 = Math.max(0, Math.ceil((Math.min(y0, py[1]) - reach) / hv)), j1 = Math.min(rows - 1, Math.floor((Math.max(y0, py[1]) + reach) / hv));
    for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) {
      const qx = x * hu - x0, qy = y * hv - y0;
      let t = (qx * ex + qy * ey) / L; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const rx = qx - t * ex, ry = qy - t * ey, r = rx * rx + ry * ry;
      const k = y * nu + (x < 0 ? x + nu : x >= nu ? x - nu : x);
      if (r < d2[k]) d2[k] = r;
    }
  };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < nu; i++) cellTris(i, j, nu, seg);
  for (let k = 0; k < d2.length; k++) d2[k] = f[k] > 0 ? -Math.sqrt(d2[k]) : Math.sqrt(d2[k]);
  return d2;
}

/** Growable typed array. */
class Buf {
  constructor(T, n) { this.T = T; this.a = new T(n); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new this.T((this.a.length + k) * 1.6 | 0); b.set(this.a); this.a = b; } }
  push3(x, y, z) { this.room(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  done() { return this.a.slice(0, this.n); }
}

function build(p, pyr) {
  const D = dims(p), warnings = [];
  // Wall profile: height fraction against distance outward from the outline.
  // Rounding bends a straight ramp towards an S-curve; widening it by the same
  // proportion keeps the steepest part at the requested draft angle.
  const round = p.round / 100, width = Math.max(D.run * (1 + round / 2), 0.02);
  const steps = round > 0.02 ? 5 : 1, off = p.weight;
  const levels = [], heights = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, s = t * t * (3 - 2 * t);
    levels.push(off + width * t); heights.push(1 - (t + (s - t) * round));
  }
  // Keep very large rollers inside a workable mesh size.
  let h = p.detail; const cells = D.turn * p.length / (h * h), MAX = 1.6e6;
  if (cells > MAX) h *= Math.sqrt(cells / MAX);
  const nu = Math.max(48, 2 * Math.ceil(D.turn / h / 2)), nv = Math.max(4, Math.ceil(p.length / h));
  const hu = D.turn / nu, hv = p.length / nv, rows = nv + 1;

  let f = blur(sampleField(p, pyr, D, nu, nv), nu, rows, p.smooth / hu, p.smooth / hv);
  const sign = p.raise === 'dark' ? -1 : 1;
  for (let k = 0; k < f.length; k++) f[k] = sign * (f[k] - p.threshold) || -1e-6;
  // The pattern stops at the plain borders; the outline closes there, so it gets a wall too.
  if (p.border > 0) for (let j = 0; j < rows; j++) {
    const z = j * hv; if (z >= p.border && z <= p.length - p.border) continue;
    for (let i = 0; i < nu; i++) { const k = j * nu + i; f[k] = -Math.max(Math.abs(f[k]), 1e-3); }
  }
  if (p.specks > 0) despeckle(f, nu, rows, p.specks / (hu * hv));
  let up = 0; for (let k = 0; k < f.length; k++) if (f[k] > 0) up++;
  if (!up || up === f.length) warnings.push('Nothing to emboss: move the cut-off or the crop.');

  const reach = Math.max(Math.abs(off), Math.abs(off + width)) + 2 * Math.max(hu, hv);
  const sd = distance(f, nu, rows, hu, hv, reach);

  // Nudge grid points that sit almost on a level onto it: avoids sliver triangles.
  const nL = levels.length, eps = Math.min(0.06 * hu, width / steps / 4);
  const top = levels[0], foot = levels[nL - 1];
  for (let k = 0; k < sd.length; k++) for (let l = 0; l < nL; l++)
    if (Math.abs(sd[k] - levels[l]) < eps) { sd[k] = levels[l]; break; }
  for (let l = 0; l < nL; l++) levels[l] = Math.fround(levels[l]);

  const height = d => {
    if (d <= top) return 1; if (d >= foot) return 0;
    let l = 1; while (d > levels[l]) l++;
    const t = (d - levels[l - 1]) / (levels[l] - levels[l - 1]);
    return heights[l - 1] + (heights[l] - heights[l - 1]) * t;
  };

  const pos = new Buf(Float32Array, f.length * 5), idx = new Buf(Uint32Array, f.length * 9);
  const cos = new Float64Array(nu), sin = new Float64Array(nu);
  for (let i = 0; i < nu; i++) { cos[i] = Math.cos(i / nu * TAU); sin[i] = Math.sin(i / nu * TAU); }
  const relief = new Float32Array(f.length);
  for (let j = 0; j < rows; j++) for (let i = 0; i < nu; i++) {
    const k = j * nu + i, t = relief[k] = height(sd[k]), r = D.low + p.depth * t;
    pos.push3(r * cos[i], r * sin[i], j === nv ? p.length : j * hv);
  }

  // New points where a grid edge crosses a level. Each edge is cut once and shared
  // by both neighbouring triangles, which is what keeps the mesh watertight.
  const cutsAt = new Int32Array(f.length * 3).fill(-1);
  const tri = (a, b, c) => { if (a !== b && b !== c && c !== a) idx.push3(a, b, c); };
  const cuts = (a, b, i) => {                       // requires sd[a] < sd[b]
    const lo = Math.min(a, b), hi = Math.max(a, b), ja = (lo / nu) | 0, jb = (hi / nu) | 0;
    // slot 0: along the row, 1: up the column, 2: diagonal
    const type = ja === jb ? 0 : lo % nu === hi % nu ? 1 : 2;
    let slot;
    if (type === 0) slot = (ja * nu + i) * 3; else if (type === 1) slot = lo * 3 + 1; else slot = (ja * nu + i) * 3 + 2;
    if (cutsAt[slot] < 0) {
      cutsAt[slot] = pos.n / 3;
      const X = k => { const x = k % nu; return x === 0 && i === nu - 1 ? nu : x; };
      const va = sd[a], vb = sd[b], xa = X(a), xb = X(b), ya = (a / nu) | 0, yb = (b / nu) | 0;
      for (let l = 0; l < nL; l++) if (levels[l] > va && levels[l] < vb) {
        const t = (levels[l] - va) / (vb - va), th = (xa + (xb - xa) * t) / nu * TAU, r = D.low + p.depth * heights[l];
        const y = ya + (yb - ya) * t;
        pos.push3(r * Math.cos(th), r * Math.sin(th), y >= nv ? p.length : y * hv);
      }
    }
    return cutsAt[slot];
  };

  const emit = (a, b, c, i) => {
    let va = sd[a], vb = sd[b], vc = sd[c];
    if ((va <= top && vb <= top && vc <= top) || (va >= foot && vb >= foot && vc >= foot)) { idx.push3(a, b, c); return; }
    // sort by distance, remembering whether that flips the winding
    let flip = false, t;
    if (va > vb) { t = a; a = b; b = t; t = va; va = vb; vb = t; flip = !flip; }
    if (vb > vc) { t = b; b = c; c = t; t = vb; vb = vc; vc = t; flip = !flip; }
    if (va > vb) { t = a; a = b; b = t; t = va; va = vb; vb = t; flip = !flip; }
    const T = flip ? (x, y, z) => tri(x, z, y) : tri;
    let long = -1, ab = -1, bc = -1, side = a, prev = a, crossedB = false;
    for (let l = 0; l < nL; l++) {
      const L = levels[l]; if (L <= va) continue; if (L >= vc) break;
      if (long < 0) long = cuts(a, c, i);
      const q = long++;
      let s;
      if (L < vb) { if (ab < 0) ab = cuts(a, b, i); s = ab++; }
      else if (L === vb) s = b;
      else { if (bc < 0) bc = cuts(b, c, i); s = bc++; }
      // strip between the previous level (prev on the long side, side on the short side) and this one
      if (L > vb && !crossedB) { T(prev, side, b); T(prev, b, s); T(prev, s, q); crossedB = true; }
      else { T(prev, side, s); T(prev, s, q); if (L === vb) crossedB = true; }
      prev = q; side = s;
    }
    if (!crossedB) { T(prev, side, b); T(prev, b, c); } else T(prev, side, c);
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) cellTris(i, j, nu, emit);

  // Everything that is not pattern is a revolved outline running from the bottom rim to the top rim.
  const ch = Math.min(0.6, (D.low - D.hole) / 3);
  const rim = [[D.hole + ch, 0], [D.hole, ch], [D.hole, p.length - ch], [D.hole + ch, p.length]];   // [radius, z]
  const ringOf = (r, z) => { const s = pos.n / 3; for (let i = 0; i < nu; i++) pos.push3(r * cos[i], r * sin[i], z); return s; };
  const strip = (s, e) => { for (let i = 0; i < nu; i++) { const n = (i + 1) % nu; tri(s + i, e + i, e + n); tri(s + i, e + n, s + n); } };
  // Flat ring joining the patterned edge to a circle, using every point the pattern cut on that edge.
  const cap = (j, ring, isTop) => {
    for (let i = 0; i < nu; i++) {
      const n = (i + 1) % nu, a = j * nu + i, b = j * nu + n, line = [a];
      const count = levels.filter(L => L > Math.min(sd[a], sd[b]) && L < Math.max(sd[a], sd[b])).length;
      if (count) {
        const s = sd[a] < sd[b] ? cuts(a, b, i) : cuts(b, a, i);
        for (let k = 0; k < count; k++) line.push(s + (sd[a] < sd[b] ? k : count - 1 - k));
      }
      line.push(b);
      const T = isTop ? tri : (x, y, z) => tri(x, z, y);
      for (let k = 0; k + 1 < line.length; k++) T(ring + i, line[k], line[k + 1]);
      T(ring + i, b, ring + n);
    }
  };
  const rings = rim.map(([r, z]) => ringOf(r, z));
  cap(0, rings[0], false); cap(nv, rings[3], true);
  for (let k = 0; k < 3; k++) strip(rings[k], rings[k + 1]);

  const P = pos.done(), I = idx.done();
  let vol = 0;
  for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
    vol += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return { pos: P, idx: I, relief, nu, nv, hu, hv, warnings, volume: vol / 6000, coverage: up / f.length };
}

/** Lit picture of the flat clay after rolling: what was raised becomes a groove. */
function imprint(m, p) {
  const { nu, nv, relief, hu, hv } = m, out = new Uint8ClampedArray(nu * (nv + 1) * 4);
  for (let y = 0; y <= nv; y++) {
    const j = nv - y, u = Math.min(nv, j + 1), d = Math.max(0, j - 1);
    for (let x = 0; x < nu; x++) {
      const i = nu - 1 - x;                         // the clay is a mirror image of the roller
      const h = relief[j * nu + i];
      const gx = (relief[j * nu + (i + nu - 1) % nu] - relief[j * nu + (i + 1) % nu]) * p.depth / (2 * hu);
      const gy = (relief[u * nu + i] - relief[d * nu + i]) * p.depth / (2 * hv);
      // surface height is -h, light from the upper left
      const n = 1 / Math.sqrt(1 + gx * gx + gy * gy), l = clamp((0.72 + (gy - gx) * 0.5) * n, 0.3, 1.1) / 0.72;
      const s = l * (1 - 0.2 * h), o = (y * nu + x) * 4;
      out[o] = 201 * s; out[o + 1] = 112 * s; out[o + 2] = 78 * s; out[o + 3] = 255;
    }
  }
  return out;
}

// Print settings saved with each part. They override the slicer's profile for that part only, so the
// printer, filament, speeds and temperatures stay as the person has them.
// 0.08 mm is the finest layer a 0.4 mm nozzle is normally run at. Enough walls make the clips solid, which is what lets them flex without splitting.
const PRINT = {
  roller: { layer: 0.08, walls: 3, infill: 15, brim: 0 },
  handle: { layer: 0.2, walls: 5, infill: 25, brim: 0 },
  axle: { layer: 0.2, walls: 5, infill: 25, brim: 4 },            // long and narrow on the bed
};
/** The same settings under each slicer family's own names. */
const slicerKeys = {
  orca: s => ({ layer_height: s.layer, wall_loops: s.walls, sparse_infill_density: s.infill + '%', sparse_infill_pattern: 'gyroid', enable_support: 0, ...(s.brim ? { brim_type: 'outer_only', brim_width: s.brim } : {}) }),
  prusa: s => ({ layer_height: s.layer, perimeters: s.walls, fill_density: s.infill + '%', fill_pattern: 'gyroid', support_material: 0, ...(s.brim ? { brim_type: 'outer_only', brim_width: s.brim } : {}) }),
};
/** Bambu Studio and OrcaSlicer read the first of these files, PrusaSlicer the second. Others ignore both. */
function settingsFiles(parts) {
  const meta = (o, type = '') => Object.entries(o).map(([k, v]) => `<metadata ${type}key="${k}" value="${v}"/>`).join('');
  const file = one => '<?xml version="1.0" encoding="UTF-8"?>\n<config>' + parts.map(one).join('') + '</config>';
  return {
    'Metadata/model_settings.config': file(({ name }, n) => `<object id="${n + 1}">${meta({ name, ...slicerKeys.orca(PRINT[name]) })}<part id="${n + 1}" subtype="normal_part">${meta({ name })}</part></object>`),
    'Metadata/Slic3r_PE_model.config': file(({ name, idx }, n) => `<object id="${n + 1}" instances_count="1">${meta({ name, ...slicerKeys.prusa(PRINT[name]) }, 'type="object" ')}<volume firstid="0" lastid="${idx.length / 3 - 1}">${meta({ name, volume_type: 'ModelPart' }, 'type="volume" ')}</volume></object>`),
  };
}

/** 3MF is a zip of XML parts. `fflate` is passed in. Streams the big part to keep memory down. */
function to3MF(parts, fflate) {
  const enc = new TextEncoder(), chunks = [];
  const zip = new fflate.Zip((e, d) => { if (e) throw e; chunks.push(d); });
  const add = (name, parts) => {
    const file = new fflate.ZipDeflate(name, { level: 6 }); zip.add(file);
    for (const s of parts) file.push(enc.encode(s), false);
    file.push(new Uint8Array(0), true);
  };
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  add('[Content_Types].xml', [xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="application/xml"/></Types>']);
  add('_rels/.rels', [xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>']);
  function* model() {
    yield xml + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>';
    const N = v => String(Math.round(v * 1e5) / 1e5);
    for (const [n, { pos: P, idx: I, name }] of parts.entries()) {
    let s = `<object id="${n + 1}" type="model" name="${name}"><mesh><vertices>`;
    for (let k = 0; k < P.length; k += 3) { s += `<vertex x="${N(P[k])}" y="${N(P[k + 1])}" z="${N(P[k + 2])}"/>`; if (s.length > 5e5) { yield s; s = ''; } }
    s += '</vertices><triangles>';
    for (let k = 0; k < I.length; k += 3) { s += `<triangle v1="${I[k]}" v2="${I[k + 1]}" v3="${I[k + 2]}"/>`; if (s.length > 5e5) { yield s; s = ''; } }
    yield s + '</triangles></mesh></object>';
    }
    yield '</resources><build>' + parts.map(({ at }, n) => `<item objectid="${n + 1}" transform="1 0 0 0 1 0 0 0 1 ${at.map(N).join(' ')}"/>`).join('') + '</build></model>';
  }
  add('3D/3dmodel.model', model());
  for (const [name, text] of Object.entries(settingsFiles(parts))) add(name, [text]);
  zip.end();
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
