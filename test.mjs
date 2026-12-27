// Checks geometry on a range of settings: watertight, right size, right wall angle, valid files.
import fs from 'node:fs'; import * as fflate from 'fflate'; import Module from 'manifold-3d';
const core = new Function(fs.readFileSync(new URL('src/core.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('src/handle.js', import.meta.url), 'utf8') + ';return {dims,pyramid,build,imprint,to3MF,buildHandle,handleSizes,printParts,fitBore,HANDLE,rollerSize}')();
const base = { diameter: 40, length: 80, border: 4, depth: 1.5, draft: 20, round: 0, smooth: .25, weight: 0, specks: .3, threshold: .5, raise: 'dark', mirror: true, seam: 'none', blend: 15, around: 1, rows: 1, bore: 10, detail: .2, crop: { x: 0, y: 0, w: 1, h: 1 } };
// jagged, off-centre test picture: disc, thin line, triangle, specks, touching the edges
const W = 500, H = 320, d = new Float32Array(W * H).fill(1);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
  if (Math.hypot(x - 130, y - 150) < 80 || Math.abs(x - y - 180) < 4 || (x > 400 && y > 200) || (x % 61 === 0 && y % 53 === 0) || y < 12) d[y * W + x] = 0;
const pyr = core.pyramid({ w: W, h: H, d });
const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm;
fs.mkdirSync('out', { recursive: true }); let bad = 0; const tight = []; const ok = (c, msg) => { if (!c) { bad++; console.log('   FAIL', msg); } };
const cases = { default: {}, rounded: { round: 100 }, straight: { draft: 0 }, steep: { draft: 60, depth: 3 }, noBorder: { border: 0 }, roundedNoBorder: { border: 0, round: 60, seam: 'blend', rows: 2, around: 3 },
  mirror: { seam: 'mirror', rows: 2, around: 2 }, thick: { weight: .5 }, thin: { weight: -.4, round: 50 }, light: { raise: 'light', border: 0 }, noBlur: { smooth: 0, specks: 0 },
  blank: { threshold: 0 }, tiny: { diameter: 12, length: 10, bore: 3, depth: .5, detail: .1 }, fine: { detail: .1 }, huge: { diameter: 120, length: 200, detail: .1 } };
// `node test.mjs 0/4` runs one quarter of the cases; `npm test` runs all four side by side
const [part, parts] = (process.argv[2] || '0/1').split('/').map(Number);
for (const [name, o] of Object.entries(cases).filter((_, k) => k % parts === part)) {
  const p = { ...base, ...o }, t = performance.now(), m = core.build(p, pyr), ms = performance.now() - t, D = core.dims(p);
  console.log(name.padEnd(16), (m.idx.length / 3 | 0) + ' tris', ms.toFixed(0) + ' ms', m.volume.toFixed(1) + ' cm3', m.warnings.join(' '));
  // every directed edge exactly once, with its reverse present
  const nV = m.pos.length / 3, keys = new Float64Array(m.idx.length);
  for (let k = 0; k < m.idx.length; k += 3) for (let e = 0; e < 3; e++) keys[k + e] = m.idx[k + e] * nV + m.idx[k + (e + 1) % 3];
  const rev = keys.map(k => (k % nV) * nV + Math.floor(k / nV)); keys.sort(); rev.sort();
  let dup = 0, open = 0; for (let k = 0; k < keys.length; k++) { if (k && keys[k] === keys[k - 1]) dup++; if (keys[k] !== rev[k]) open++; }
  ok(!dup && !open, `edges: ${dup} duplicated, ${open} open`);
  let rmax = 0, nan = 0; for (let k = 0; k < m.pos.length; k += 3) { const r = Math.hypot(m.pos[k], m.pos[k + 1]); if (!(r >= 0)) nan++; rmax = Math.max(rmax, r); }
  ok(!nan, 'NaN'); if (name !== 'blank') ok(Math.abs(rmax - p.diameter / 2) < 1e-3, 'outer radius ' + rmax);
  ok(m.volume > 0, 'inside out');
  // wall angle from vertical, area-weighted, on sloped faces of the pattern
  let hit = 0, all = 0; const P = m.pos;
  for (let k = 0; k < m.idx.length; k += 3) {
    const v = [0, 1, 2].map(e => { const q = m.idx[k + e] * 3; return [P[q], P[q + 1], P[q + 2]]; }), r = v.map(q => Math.hypot(q[0], q[1]));
    if (Math.min(...r) < D.low - .01 || Math.max(...r) - Math.min(...r) < .3 * p.depth || v.every(q => q[2] === 0) || v.every(q => q[2] === p.length)) continue;
    const u = [0, 1, 2].map(e => v[1][e] - v[0][e]), w = [0, 1, 2].map(e => v[2][e] - v[0][e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], A = Math.hypot(...n);
    const c = [0, 1].map(e => (v[0][e] + v[1][e] + v[2][e]) / 3), rad = (n[0] * c[0] + n[1] * c[1]) / Math.hypot(...c) / A, ang = Math.asin(rad) * 180 / Math.PI;
    all += A; if (Math.abs(ang - p.draft) < 3) hit += A;
  }
  if (!p.round && all && p.draft) { console.log('   walls within 3 deg of requested draft:', (100 * hit / all).toFixed(1) + '%'); ok(hit / all > .85, 'draft angle'); }
  if (m.idx.length < 3e6) {
    const mf = new Manifold(new Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx }));
    ok(mf.status() === 'NoError' && !mf.isEmpty(), 'manifold: ' + mf.status()); ok(Math.abs(mf.volume() / 1000 / m.volume - 1) < 1e-3, 'volume'); mf.delete();
  }
  if (name === 'default') {
    const b = core.to3MF(core.printParts(p, m, 'all'), fflate);
    fs.writeFileSync(`out/${name}.3mf`, b);
    console.log('   3mf', (b.length / 1e6).toFixed(1), 'MB'); ok(Object.keys(fflate.unzipSync(b)).length === 5, '3mf parts');
  }
}
// Handle: parts fit without overlapping, the clip really holds the axle, everything sits flat on the bed.
const frames = { std: {}, thinRoller: { diameter: 27, depth: 1, bore: 12 }, small: { diameter: 25, length: 15, bore: 8 }, wide: { diameter: 60, length: 200, bore: 24 }, tight: { clear: .15 }, loose: { clear: .8 }, shortGrip: { gripLength: 50 } };
for (const [name, o] of Object.entries(frames).filter((_, k) => k % parts === part)) {
  const p = { ...base, bore: 15, gripLength: 100, clear: .4, smooth: .2, ...o }, D = core.dims(p), m = core.build(p, pyr), t = performance.now(), H = m.handle = core.buildHandle(wasm, p, D), s = H.sizes;
  console.log(('handle ' + name).padEnd(16), (performance.now() - t).toFixed(0) + ' ms', 'nose', s.nose.toFixed(1), 'roller radius', D.low);
  const solid = q => new Manifold(new Mesh({ numProp: 3, vertProperties: q.pos, triVerts: q.idx })), F = solid(H.frame), A = solid(H.axle), R = solid(m).translate([0, 0, -p.length / 2]).rotate([0, 90, 0]);
  const hit = (a, b) => a.intersect(b).volume();
  ok(F.genus() === 0 && F.decompose().length === 1 && A.decompose().length === 1, 'one solid piece each');
  ok(hit(F, R) < 1e-6, 'handle hits roller'); ok(hit(A, R) < 1e-6, 'axle hits roller'); ok(hit(F, A) < 1e-6, 'axle hits handle ' + hit(F, A));
  const gap = Math.min(F.minGap(R, 5), 5); ok(gap > .4, 'handle to roller gap ' + gap);
  // lifting the axle must meet the bump, then be free; twisting it must be blocked
  const lift = [...Array(24)].map((_, i) => hit(F, A.translate([0, 0, (i + 1) * .5]))); ok(Math.max(...lift) > .05, 'clip does not hold'); ok(hit(F, A.translate([0, 0, 20])) < 1e-6, 'axle cannot leave');
  ok(hit(F, A.rotate([25, 0, 0])) > .5, 'axle can turn'); ok(hit(F, A.translate([1.5, 0, 0])) > .5, 'axle slides out sideways');
  ok(s.nose < D.low - .5, 'nose reaches clay');
  for (const q of core.printParts(p, m, 'all')) { let z = 1e9, n = 0; for (let k = 2; k < q.pos.length; k += 3) z = Math.min(z, q.pos[k] + q.at[2]); ok(Math.abs(z) < 1e-3, q.name + ' off the bed ' + z); }
  if (name === 'std') for (const w of ['roller', 'handle']) { const z = core.to3MF(core.printParts(p, m, w), fflate), n = (new TextDecoder().decode(fflate.unzipSync(z)['Metadata/model_settings.config']).match(/<object /g) || []).length; ok(n === (w === 'roller' ? 1 : 2), w + ' 3mf objects ' + n); fs.writeFileSync(`out/plate-${w}.3mf`, z); }
}
// The automatic axle hole: 15 mm where there is room, and a handle that clears the clay at every size on offer.
for (let diameter = 25; diameter <= 120; diameter++) for (let depth = 3; depth <= 50; depth++) {
  const p = { ...base, ...core.HANDLE, diameter, depth: depth / 10 }; p.bore = core.fitBore(p); const D = core.dims(p), s = core.handleSizes(p, D);
  if (diameter >= 40) ok(p.bore === 15, `hole ${p.bore} at ${diameter}`);
  if (s.nose > D.low - .5) { tight.push(`${diameter}/${depth / 10}`); }
}
// Height sets the size: the picture is never stretched, and the diameter stays usable.
for (const seam of ['none', 'blend', 'mirror']) for (const rows of [1, 4, 12]) for (const shape of [.05, .7, 3, 30]) for (const height of [15, 90, 250]) for (const border of [0, 4, 20]) {
  const q = { ...base, seam, rows, height, border }, r = core.rollerSize(q, shape), p = { ...q, ...r }, D = core.dims(p), id = JSON.stringify({ seam, rows, shape, height, border, r });
  const m = seam === 'mirror' ? 2 : 1, w = D.turn / p.around / m / (1 - D.blendU), h = D.band / rows / (rows > 1 ? m : 1) / (1 - D.blendV);
  ok(p.diameter >= 25 - 1e-6 && p.diameter <= 120 + 1e-6 && Number.isInteger(p.around) && p.length > 0, 'size ' + id); ok(Math.abs(h / w / shape - 1) < 1e-6, 'stretched ' + id);
  ok(Math.abs(p.length - height) < 1e-6 || p.length < height && p.around === 1, 'height not kept ' + id);
  const one = p.diameter / p.around; ok(p.around === 1 || p.diameter - one < 25 || Math.abs(p.diameter - 40) <= one / 2 + 1e-6, 'not nearest 40 ' + id);
}
if (!part) console.log('sizes where the tips touch (warned in the app):', tight.length, tight[0], tight.at(-1));
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
