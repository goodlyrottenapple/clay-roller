{
const $ = id => document.getElementById(id);
const KEY = 'clay-roller-1';
const defaults = { convert: 'bright', showBW: true, diameter: 40, length: 80, border: 4, depth: 1.5, draft: 20, round: 25, smooth: 0.25, weight: 0, specks: 0.3, threshold: 0.5, raise: 'dark', mirror: true, seam: 'none', blend: 12, around: 3, rows: 2, core: 'bore', bore: 10, handle: 16, handleLength: 35, detail: 0.2, lock: false, gripLength: 100, clear: 0.4, parts: 'all' };

// [key, label, min, max, step, note, show-if]
const groups = [
  ['Black and white', [
    ['convert', 'Convert by', { bright: 'Brightness', back: 'Unlike background', red: 'Red filter', green: 'Green filter', blue: 'Blue filter' }],
    ['threshold', 'Black/white cut-off', 0.02, 0.98, 0.01, 'Set automatically; higher turns more black'],
    ['showBW', 'Show the image in black and white']]],
  ['Edges and walls', [
    ['smooth', 'Edge smoothing (mm)', 0, 3, 0.05, 'Set from the image size when you open one'],
    ['draft', 'Wall slope (°)', 0, 60, 1, '0 is vertical; 15 to 30 releases well'],
    ['round', 'Soften wall edges (%)', 0, 100, 5, ''],
    ['depth', 'Relief depth (mm)', 0.3, 5, 0.1, ''],
    ['weight', 'Thicken or thin lines (mm)', -1, 1, 0.05, ''],
    ['specks', 'Remove specks under (mm²)', 0, 5, 0.1, '']]],
  ['Pattern', [
    ['raise', 'Raised on the roller', { dark: 'Black areas', light: 'White areas' }],
    ['mirror', 'Clay imprint matches the image'],
    ['around', 'Repeats around', 1, 12, 1, ''],
    ['rows', 'Repeats along', 1, 12, 1, ''],
    ['seam', 'Joins', { none: 'As is (tileable image)', blend: 'Blend edges', mirror: 'Mirror repeats' }],
    ['blend', 'Blend width (%)', 2, 40, 1, '', p => p.seam === 'blend']]],
  ['Roller', [
    ['diameter', 'Overall diameter (mm)', 12, 120, 1, 'Measured over the raised pattern'],
    ['length', 'Length (mm)', 10, 250, 1, ''],
    ['border', 'Plain border at each end (mm)', 0, 20, 0.5, ''],
    ['core', 'Core', { bore: 'Hole through', frame: 'Clip-on handle', handles: 'Solid with handles' }],
    ['bore', 'Hole diameter (mm)', 2, 100, 0.5, '', p => p.core !== 'handles'],
    ['gripLength', 'Grip length (mm)', 50, 160, 5, '', p => p.core === 'frame'],
    ['clear', 'Fit clearance (mm per side)', 0.15, 0.8, 0.05, 'Raise if parts are tight on your printer', p => p.core === 'frame'],
    ['parts', 'Download', { all: 'Roller, handle and axle', roller: 'Roller only', handle: 'Handle and axle only' }, , , , p => p.core === 'frame'],
    ['handle', 'Handle diameter (mm)', 6, 60, 1, '', p => p.core === 'handles'],
    ['handleLength', 'Handle length (mm)', 5, 100, 1, '', p => p.core === 'handles'],
    ['detail', 'Mesh detail (mm)', 0.1, 0.4, 0.05, 'Smaller is finer, with bigger files']]],
];
const all = groups.flatMap(g => g[1]), num = all.filter(c => typeof c[2] === 'number'), pick = all.filter(c => c[2] && typeof c[2] === 'object');

let S = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const k in defaults) if (typeof saved[k] === typeof defaults[k]) S[k] = saved[k];
  for (const [k, , lo, hi] of num) S[k] = Math.min(hi, Math.max(lo, S[k]));
  for (const [k, , o] of pick) if (!o[S[k]]) S[k] = defaults[k];
} catch {}

$('controls').innerHTML = groups.map(([title, cs]) => `<h2>${title}</h2>` + cs.map(([k, label, a, b, st, note]) =>
  typeof a === 'number' ? `<label class="r" data-k="${k}"><span>${label}${note ? `<br><small>${note}</small>` : ''}</span><input type="range" id="${k}" min="${a}" max="${b}" step="${st}"><input type="number" id="${k}-n" min="${a}" max="${b}" step="${st}" aria-label="${label}"></label>`
  : a ? `<label class="s" data-k="${k}">${label}<select id="${k}">${Object.entries(a).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`
  : `<label class="c" data-k="${k}"><input type="checkbox" id="${k}">${label}</label>`).join('')).join('');

function show() {
  for (const [k] of num) { $(k).value = S[k]; if (document.activeElement !== $(k + '-n')) $(k + '-n').value = S[k]; }
  for (const [k] of pick) $(k).value = S[k];
  $('mirror').checked = S.mirror; $('showBW').checked = S.showBW; $('lock').checked = S.lock;
  for (const [k, , , , , , when] of all) if (when) document.querySelector(`[data-k=${k}]`).hidden = !when(S);
}
function set(k, v) {
  S[k] = v;
  if (S.border * 2 > S.length - 4) S.border = Math.max(0, (S.length - 4) / 2);
  changed();
}
function changed() {
  if (S.core === 'frame') S.bore = clamp(S.bore, 8, 24);
  fitCrop(); show(); drawCrop(); request();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
}
for (const [k, , lo, hi] of num) {
  $(k).oninput = e => set(k, +e.target.value);
  $(k + '-n').oninput = e => { const v = e.target.valueAsNumber; if (v >= lo && v <= hi) set(k, ['around', 'rows'].includes(k) ? Math.round(v) : v); };
  $(k + '-n').onchange = e => { const v = e.target.valueAsNumber; if (!isNaN(v)) set(k, ['around', 'rows'].includes(k) ? Math.round(Math.min(hi, Math.max(lo, v))) : Math.min(hi, Math.max(lo, v))); e.target.value = S[k]; };
}
for (const [k] of pick) $(k).onchange = e => { S[k] = e.target.value; if (k === 'convert') convert(); if (k === 'core' && S.core === 'frame') { S.bore = clamp(Math.floor(S.diameter - 2 * S.depth - 9), 8, 15); framed = 0; } changed(); };
for (const k of ['mirror', 'lock', 'showBW']) $(k).onchange = e => set(k, e.target.checked);
$('form').onsubmit = e => e.preventDefault();
$('reset').onclick = () => { S = { ...defaults, lock: S.lock }; convert(true); changed(); };

// ---- source image and crop ----
let src = null, crop = { x: 0, y: 0, w: 1, h: 1 }, name = 'roller';
const cc = $('crop'), cx = cc.getContext('2d');
// ---- colour to grey, then an automatic cut-off ----
let thumb = null, thumbGrey = null, bw = null;
const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
/** The most common colour round the edge of the picture. */
function background(px, w, h) {
  const bins = new Map(), add = (x, y) => {
    const i = (y * w + x) * 4, k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4, b = bins.get(k) || [0, 0, 0, 0];
    b[0]++; for (let c = 0; c < 3; c++) b[c + 1] += px[i + c]; bins.set(k, b);
  };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y++) { add(0, y); add(w - 1, y); }
  const b = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; return [b[1] / b[0], b[2] / b[0], b[3] / b[0], b[0] / (2 * (w + h))];   // r, g, b, share of the edge
}
function grey(px, mode, bg, far) {
  const d = new Float32Array(px.length / 4), [r, g, b] = { bright: [.299, .587, .114], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] }[mode] || [];
  for (let i = 0, k = 0; i < d.length; i++, k += 4) d[i] = mode === 'back'
    ? Math.max(0, 1 - Math.sqrt(Math.hypot(px[k] - bg[0], px[k + 1] - bg[1], px[k + 2] - bg[2]) / far))   // square root lifts pale colours
    : (px[k] * r + px[k + 1] * g + px[k + 2] * b) / 255;
  return d;
}
/** Otsu's method: the cut-off that best separates two groups of tones, and how far apart they are. */
function cutoff(d) {
  const n = new Float64Array(256); let sum = 0; for (const v of d) { const b = Math.min(255, Math.round(v * 255)); n[b]++; sum += b; }
  let w = 0, s = 0, best = 0, lo = 127, hi = 127, gap = 0;
  for (let t = 0; t < 255; t++) {
    w += n[t]; s += t * n[t]; const q = d.length - w; if (!w || !q) continue;
    const a = s / w, b = (sum - s) / q, v = w * q * (b - a) ** 2;
    if (v > best * (1 + 1e-9)) { best = v; lo = hi = t; gap = (b - a) / 255; } else if (v >= best * (1 - 1e-9)) hi = t;
  }
  return { at: clamp(Math.round((lo + hi + 1) / 2 / 255 * 100) / 100, 0.02, 0.98), gap };
}
/** Greys the picture with the chosen method. auto: also set the cut-off. guess: also choose the method. */
function convert(auto = true, guess = false) {
  const small = pixels(thumb), bg = background(small, thumb.width, thumb.height);
  let far = 1; for (let k = 0; k < small.length; k += 4) far = Math.max(far, Math.hypot(small[k] - bg[0], small[k + 1] - bg[1], small[k + 2] - bg[2]));
  if (guess) {
    let vivid = 0; for (let k = 0; k < small.length; k += 4) if (Math.max(small[k], small[k + 1], small[k + 2]) - Math.min(small[k], small[k + 1], small[k + 2]) > 40) vivid++;
    const artwork = vivid > small.length / 4 * 0.02 && bg[3] > 0.7;          // colour drawing on a plain background
    const light = bg[0] * .299 + bg[1] * .587 + bg[2] * .114 > 150;
    S.convert = artwork && (light || cutoff(grey(small, 'bright')).gap < 0.3) ? 'back' : 'bright';
  }
  thumbGrey = grey(small, S.convert, bg, far);
  if (auto) S.threshold = cutoff(thumbGrey).at;
  const d = grey(pixels(src), S.convert, bg, far);
  worker.postMessage({ type: 'image', img: { w: src.width, h: src.height, d } }, [d.buffer]);
}
/** What the crop box shows: the original, or the picture after the cut-off. */
function shown() {
  if (!S.showBW) return src;
  if (bw?.of !== thumbGrey || bw.at !== S.threshold) {
    const [c, g] = makeCanvas(thumb.width, thumb.height), im = g.createImageData(c.width, c.height), out = new Uint32Array(im.data.buffer);
    for (let i = 0; i < out.length; i++) out[i] = thumbGrey[i] < S.threshold ? 0xff000000 : 0xffffffff;
    g.putImageData(im, 0, 0); bw = { c, of: thumbGrey, at: S.threshold };
  }
  return bw.c;
}
function setImage(canvas, auto = true, guess = false) {
  src = canvas; crop = { x: 0, y: 0, w: 1, h: 1 };
  const k = Math.min(1, 900 / Math.max(src.width, src.height)), [c, g] = makeCanvas(Math.max(2, Math.round(src.width * k)), Math.max(2, Math.round(src.height * k)));
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); thumb = c;
  convert(auto, guess); changed();
}
const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return [c, g]; };
function openFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file), im = new Image();
  im.onload = () => {
    let w = im.naturalWidth || 1200, h = im.naturalHeight || 1200;
    const vector = /svg/.test(file.type), k = vector ? 2400 / Math.max(w, h) : Math.min(1, 3000 / Math.max(w, h));
    w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
    const [c, g] = makeCanvas(w, h); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h); URL.revokeObjectURL(url);
    name = file.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-') || 'roller';
    S.lock = true; S.around = S.rows = 1; crop = { x: 0, y: 0, w: 1, h: 1 }; src = c; fitCrop();
    // a blur of about one source pixel removes stair-steps without eating detail
    S.smooth = clamp(Math.round(1.05 * dims(S).turn / (crop.w * w) * 20) / 20, 0.15, 3); setImage(c, true, true);
  };
  im.onerror = () => { URL.revokeObjectURL(url); $('warn').textContent = 'That file could not be read as an image. Try PNG, JPEG or SVG.'; };
  im.src = url;
}
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); openFile(e.dataTransfer.files[0]); });
addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) openFile(f); });
$('turn').onclick = () => {
  const [c, g] = makeCanvas(src.height, src.width);
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0); setImage(c, false);
};
// crop width/height ratio, in image fractions, that gives an undistorted pattern
const ratio = () => dims(S).aspect * src.height / src.width;
function fitCrop() {
  if (!src) return;
  if (S.lock) {
    const mx = crop.x + crop.w / 2, my = crop.y + crop.h / 2, r = ratio();
    // keep the scale the person chose, shrinking only if the new shape does not fit
    let w = Math.max(crop.w, crop.h * r); w = Math.min(w, 1, r);
    crop = { w, h: w / r, x: mx - w / 2, y: my - w / r / 2 };
  }
  crop.x = clamp(crop.x, 0, 1 - crop.w); crop.y = clamp(crop.y, 0, 1 - crop.h);
}
function drawCrop() {
  if (!src) return;
  const W = Math.round((cc.clientWidth || 340) * devicePixelRatio), H = Math.round(Math.min(W * src.height / src.width, W * 1.1)), k = Math.min(W / src.width, H / src.height);
  if (cc.width !== W || cc.height !== H) { cc.width = W; cc.height = H; }
  const w = src.width * k, h = src.height * k, ox = (W - w) / 2, oy = (H - h) / 2; view = { w, h, ox, oy };
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); cx.imageSmoothingQuality = 'high'; cx.drawImage(shown(), ox, oy, w, h);
  const x = ox + crop.x * w, y = oy + crop.y * h, a = crop.w * w, b = crop.h * h;
  cx.fillStyle = 'rgba(36,67,166,.62)'; cx.beginPath(); cx.rect(0, 0, W, H); cx.rect(x, y, a, b); cx.fill('evenodd');
  cx.lineWidth = 2 * devicePixelRatio; cx.strokeStyle = '#2443a6'; cx.strokeRect(x, y, a, b);
  const q = 7 * devicePixelRatio; cx.fillStyle = '#ffcf33';
  for (const px of [x, x + a]) for (const py of [y, y + b]) { const X = clamp(px, q, W - q), Y = clamp(py, q, H - q); cx.fillRect(X - q, Y - q, 2 * q, 2 * q); cx.strokeRect(X - q, Y - q, 2 * q, 2 * q); }
}
let view = null, drag = null;
const at = e => { const r = cc.getBoundingClientRect(), s = cc.width / r.width; return [((e.clientX - r.left) * s - view.ox) / view.w, ((e.clientY - r.top) * s - view.oy) / view.h, 24 * s / view.w, 24 * s / view.h]; };
cc.onpointerdown = e => {
  const [x, y, rx, ry] = at(e), L = Math.abs(x - crop.x) < rx, R = Math.abs(x - crop.x - crop.w) < rx, T = Math.abs(y - crop.y) < ry, B = Math.abs(y - crop.y - crop.h) < ry;
  cc.setPointerCapture(e.pointerId);
  drag = (L || R) && (T || B) ? { ax: L ? crop.x + crop.w : crop.x, ay: T ? crop.y + crop.h : crop.y, sx: L ? -1 : 1, sy: T ? -1 : 1 } : { dx: x - crop.x, dy: y - crop.y };
};
cc.onpointermove = e => {
  if (!drag) return;
  const [x, y] = at(e);
  if (drag.sx) {
    const { ax, ay, sx, sy } = drag, mw = sx > 0 ? 1 - ax : ax, mh = sy > 0 ? 1 - ay : ay;
    let w = clamp((x - ax) * sx, 0.03, mw), h = clamp((y - ay) * sy, 0.03, mh);
    if (S.lock) { const r = ratio(); w = Math.min(Math.max(w, h * r), mw, mh * r); h = w / r; }
    crop = { w, h, x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h };
  } else { crop.x = clamp(x - drag.dx, 0, 1 - crop.w); crop.y = clamp(y - drag.dy, 0, 1 - crop.h); }
  drawCrop(); request();
};
cc.onpointerup = cc.onpointercancel = () => { drag = null; };
cc.onkeydown = e => {
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], z = { '+': 1.05, '=': 1.05, '-': 1 / 1.05 }[e.key];
  if (m) { crop.x += m[0] * 0.01; crop.y += m[1] * 0.01; }
  else if (z) { const k = Math.min(z, 1 / crop.w, 1 / crop.h), w = crop.w * k, h = crop.h * k; crop = { w, h, x: crop.x + (crop.w - w) / 2, y: crop.y + (crop.h - h) / 2 }; }
  else return;
  e.preventDefault(); fitCrop(); drawCrop(); request();
};

// ---- worker: builds the mesh off the main thread, always the newest settings ----
const code = $('fflate-src').textContent + '\n' + $('core-src').textContent + '\n' + $('manifold-src').textContent + `
let pyr, last = '', mesh, wasm, solid, handle, handleKey = '';
const make = async p => {
  const k = JSON.stringify(p); if (k === last) return mesh;
  mesh = build(p, pyr); mesh.handle = null;
  if (p.core === 'frame') {
    const D = dims(p), hk = [p.diameter, p.depth, p.length, p.bore, p.gripLength, p.clear].join();
    if (hk !== handleKey) {
      solid ||= await MANIFOLD.default({ wasmBinary: wasm, locateFile: f => f }).then(w => (w.setup(), w));
      handle = buildHandle(solid, p, D); handleKey = hk;
    }
    mesh.handle = handle;
    const s = handle.sizes;
    if (s.nose > D.low - 0.5) mesh.warnings.push('The handle tips would touch the clay. Use a roller of at least ' + Math.ceil(2 * (s.nose + 0.5 + p.depth)) + ' mm, or a smaller hole.');
    if (p.bore / 2 > D.hole + 1e-6) mesh.warnings.push('The hole was reduced to leave a 1.2 mm wall.');
  }
  last = k; return mesh;
};
const handleMessage = async q => {
  try {
    if (q.type === 'wasm') { wasm = q.wasm; return; }
    if (q.type === 'image') { pyr = pyramid(q.img); last = ''; return; }
    const t = performance.now(), m = await make(q.p);
    if (q.type === 'build') {
      const clay = imprint(m, q.p), { pos, idx, nu, nv, warnings, volume, handle } = m;
      postMessage({ type: 'mesh', pos, idx, nu, nv, warnings, volume, handle, clay, ms: performance.now() - t, p: q.p }, [clay.buffer]);
    } else {
      const parts = printParts(q.p, m, q.what); let out, kind = q.kind;
      if (kind === '3mf') out = to3MF(parts, fflate);
      else if (parts.length === 1) out = toSTL(parts[0]);
      else { kind = 'zip'; out = fflate.zipSync(Object.fromEntries(parts.map(x => [x.name + '.stl', toSTL(x)])), { level: 4 }); }   // one STL per part
      postMessage({ type: 'file', kind, out }, [out.buffer]);
    }
  } catch (e) { last = ''; postMessage({ type: 'error', message: String(e && e.message || e) }); }
};
let queue = Promise.resolve(); onmessage = e => { queue = queue.then(() => handleMessage(e.data)); };`;
const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
{ const w = Uint8Array.from(atob($('manifold-wasm').textContent), c => c.charCodeAt(0)); worker.postMessage({ type: 'wasm', wasm: w }, [w.buffer]); }
let busy = false, dirty = false;
const params = () => { const { parts, showBW, convert, lock, ...p } = S; return { ...p, crop: { ...crop } }; };
function request() { if (!src) return; if (busy) { dirty = true; return; } busy = true; dirty = false; worker.postMessage({ type: 'build', p: params() }); }
worker.onmessage = ({ data: m }) => {
  if (m.type === 'mesh') { busy = false; paint(m); if (dirty) request(); }
  else if (m.type === 'file') save(m);
  else { busy = false; exporting(false); $('warn').textContent = 'Could not build this roller: ' + m.message; if (dirty) request(); }
};
worker.onerror = e => { busy = false; $('warn').textContent = 'Could not start the mesh builder: ' + e.message; };

// ---- downloads ----
let hosted = null; const inClaude = !!window.claude?.use;
if (inClaude) claude.use('downloads').then(d => { hosted = d; if (!d) $('mf').hidden = $('stl').hidden = true; });
const exporting = on => { $('mf').disabled = $('stl').disabled = on; };
for (const [id, kind] of [['mf', '3mf'], ['stl', 'stl']]) $(id).onclick = () => { exporting(true); worker.postMessage({ type: 'export', kind, what: S.parts, p: params() }); };
async function save({ kind, out }) {
  exporting(false);
  const data = new Blob([out], { type: { stl: 'model/stl', '3mf': 'model/3mf', zip: 'application/zip' }[kind] }), filename = `${S.core === 'frame' && S.parts === 'handle' ? 'handle' : name}-${S.diameter}x${S.length}mm.${kind}`;
  if (inClaude) { try { await hosted.save({ filename, data }); } catch (e) { $('warn').textContent = 'The file was not saved' + (e?.message ? ': ' + e.message : '.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}

// ---- 3D view, drawn only when something changes ----
let gl, frame = 0, roller, extras, camera, controls, scene;
try {
  gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }); gl.setPixelRatio(Math.min(devicePixelRatio, 2)); $('view').append(gl.domElement);
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(30, 1, 1, 5000); camera.position.set(-45, 90, 260);
  controls = new THREE.OrbitControls(camera, gl.domElement); controls.addEventListener('change', draw);
  const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(-1.6, 1.5, 0.25); camera.add(key); scene.add(camera, new THREE.HemisphereLight(0xdfe6ff, 0x5a6cb0, 0.75));
  roller = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.7, flatShading: true }));
  const g = new THREE.Group(); g.rotation.y = Math.PI / 2; g.add(roller); scene.add(g);
  extras = ['frame', 'axle'].map((k, i) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: [0xffcf33, 0xe8754f][i], roughness: 0.75, flatShading: true })); m.key = k; scene.add(m); return m; });
} catch (e) { gl = null; }
function draw() { if (gl && !frame) frame = requestAnimationFrame(() => { frame = 0; gl.render(scene, camera); }); }
let framed = 0;
function paint(m) {
  const p = m.p, D = dims(p);
  if (gl) {
    const g = new THREE.BufferGeometry(), H = m.handle, total = H ? 2 * H.sizes.W + 8 : p.length + (p.core !== 'handles' ? 0 : 2 * (p.handleLength + D.low)), tall = H ? H.sizes.end + p.diameter / 2 : p.diameter * 1.25, size = Math.hypot(total, tall) / 2;
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, p.length / 2), size * 1.2);
    for (const e of extras) {
      e.visible = !!H; if (!H) continue;
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(H[e.key].pos, 3)); q.setIndex(new THREE.BufferAttribute(H[e.key].idx, 1)); q.computeBoundingSphere();
      e.geometry.dispose(); e.geometry = q;
    }
    roller.geometry.dispose(); roller.geometry = g; roller.position.z = -p.length / 2;
    // re-frame only when the roller changes size, so pattern edits never move the camera
    if (Math.abs(size - framed) > 0.01) { framed = size; camera.position.sub(controls.target); camera.position.setLength(Math.max(total / camera.aspect, tall) / 2 / Math.tan(Math.PI / 12) * 1.15 + p.diameter / 2); controls.target.set(0, H ? (p.diameter / 2 - H.sizes.end) / 2 : 0, 0); camera.position.add(controls.target); controls.update(); }
    draw();
  }
  const c = $('clay'); c.width = m.nu * 2; c.height = m.nv + 1;
  const im = new ImageData(m.clay, m.nu, m.nv + 1), k = c.getContext('2d'); k.putImageData(im, 0, 0); k.putImageData(im, m.nu, 0);
  const w = [...m.warnings], wall = D.low - p.bore / 2;
  if (p.core === 'bore' && wall < 1.2) w.push('The hole is too big for this diameter, so it was reduced to leave a 1.2 mm wall.');
  if (!gl) w.push('3D view is unavailable in this browser. The imprint and downloads still work.');
  $('warn').textContent = w.join('\n');
  $('info').textContent = `One turn covers ${D.turn.toFixed(1)} mm. ${(m.idx.length / 3000).toFixed(0)}k triangles, ${m.volume.toFixed(0)} cm³ solid${m.handle ? ` plus ${(m.handle.frame.volume + m.handle.axle.volume).toFixed(0)} cm³ handle` : ''}, built in ${m.ms.toFixed(0)} ms.`;
  document.body.dataset.ready = '1';
}
const ro = new ResizeObserver(() => {
  const v = $('view'); if (gl && v.clientHeight) { gl.setSize(v.clientWidth, v.clientHeight); camera.aspect = v.clientWidth / v.clientHeight; camera.updateProjectionMatrix(); gl.render(scene, camera); }
  drawCrop();
}); ro.observe($('view')); ro.observe(cc);

// ---- starter patterns, all drawn to tile ----
const N = 900, wrap = (x, y, f) => { for (const a of [-N, 0, N]) for (const b of [-N, 0, N]) f(x + a, y + b); };
const starters = {
  Leaves: g => {
    const leaf = (x, y, r, s) => wrap(x, y, (X, Y) => {
      g.save(); g.translate(X, Y); g.rotate(r); g.scale(s, s); g.fillStyle = '#000'; g.beginPath(); g.moveTo(0, -150); g.bezierCurveTo(95, -70, 80, 80, 0, 150); g.bezierCurveTo(-80, 80, -95, -70, 0, -150); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 15; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -95); g.lineTo(0, 160);
      for (const t of [-35, 20, 75]) { g.moveTo(-42, t - 38); g.lineTo(0, t); g.lineTo(42, t - 38); } g.stroke(); g.restore();
    });
    [[150, 170, .5, 1], [450, 140, -.7, .9], [740, 190, .3, 1.05], [290, 460, -1.1, 1], [600, 450, .9, .95], [870, 500, -.4, .9], [120, 730, .2, .95], [430, 760, -.5, 1], [720, 770, 1.2, .95]].forEach(a => leaf(...a));
  },
  Waves: g => { const r = N / 6; for (let j = -1; j < 14; j++) for (let i = -1; i < 5; i++) { const x = (2 * i + (j & 1)) * r, y = j * N / 12 + 40; [1, .78, .56, .34, .12].forEach((k, n) => { g.fillStyle = n & 1 ? '#fff' : '#000'; g.beginPath(); g.arc(x, y + r * .5, r * k, 0, 7); g.fill(); }); g.strokeStyle = '#fff'; g.lineWidth = 12; g.beginPath(); g.arc(x, y + r * .5, r, 0, 7); g.stroke(); } },
  Triangles: g => { const s = N / 6; for (let j = 0; j < 6; j++) for (let i = -1; i < 7; i++) { const x = (i + (j & 1) / 2) * s, y = j * s; g.fillStyle = '#000'; g.beginPath(); g.moveTo(x + s / 2, y + 16); g.lineTo(x + s - 18, y + s - 12); g.lineTo(x + 18, y + s - 12); g.fill(); } },
  Pebbles: g => { let q = 7; const R = () => (q = q * 16807 % 2147483647) / 2147483647, done = []; for (let n = 0; n < 4000; n++) { const x = R() * N, y = R() * N, r = 22 + R() * 62, dd = (a, b) => Math.min(Math.abs(a - b), N - Math.abs(a - b)); if (done.some(o => Math.hypot(dd(o[0], x), dd(o[1], y)) < o[2] + r + 10)) continue; done.push([x, y, r]); const t = R() * 3, e = .75 + R() * .25; wrap(x, y, (X, Y) => { g.fillStyle = '#000'; g.beginPath(); g.ellipse(X, Y, r, r * e, t, 0, 7); g.fill(); }); } },
};
const start = k => { const [c, g] = makeCanvas(N, N); starters[k](g); name = k.toLowerCase(); return c; };
for (const k in starters) { const b = document.createElement('button'); b.type = 'button'; b.textContent = k; b.onclick = () => { S.lock = false; S.seam = 'none'; S.convert = 'bright'; if (S.around === 1 && S.rows === 1) { S.around = 3; S.rows = 2; } setImage(start(k)); }; $('starters').append(b); }
S.lock = false; S.convert = 'bright'; S.around = Math.max(S.around, 1); setImage(start('Leaves'));
}
