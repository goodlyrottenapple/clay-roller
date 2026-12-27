// Clip-on handle and axle, sized to fit the roller. `M` is the Manifold solid modelling library.
// x runs along the roller, the grip points to -y, z is up when printed. The axle is centred on 0,0,0.
//
// The axle slides into the roller, which spins on it. Each end has a neck that presses down into an
// open slot in the handle. The flat along the axle sits against the straight back of the slot, so the
// axle cannot turn, and a small bump at the slot mouth holds it in. All parts print flat, no supports.

function handleSizes(p, D) {
  const c = p.clear, ra = D.hole - c;                         // axle radius, running fit in the roller
  const rn = ra * 0.8, flat = ra * 0.64;                      // neck radius; axis to flat
  const k = c * 0.375, bump = 2 * k + 0.25;                   // slot play per side; bump leaves 0.25 mm of snap
  const wall = clamp(rn / 2 + 1.2, 2.8, 4), rs = rn + k;
  const plate = 12, floor = -(rs + wall), bumpZ = Math.sqrt(rs * rs - (rs - bump) ** 2);
  const lip = Math.max(bumpZ + bump + 1.2, floor + plate);    // top of the clips
  const arm = 9, inner = p.length / 2 + 0.75, W = inner + arm, reach = p.diameter / 2 + 4, bar = 12;
  const cut = (rs + wall) * 0.45;                             // corner taken off the nose, towards the clay
  const nose = Math.max(Math.hypot(rs + wall, Math.max(lip - 1.5, rs + wall - cut)), Math.hypot(rs + wall - 1.5, lip));
  return { ra, rn, flat, k, bump, bumpZ, wall, rs, plate, floor, lip, arm, inner, W, reach, bar, cut, nose, end: reach + bar + p.gripLength };
}

const HANDLE = { gripLength: 100, clear: 0.4 };                // mm; clearance is per side
/** Largest axle hole, up to 15 mm, that keeps the handle tips off the clay. */
function fitBore(p) {
  for (let bore = 15; bore > 8; bore -= 0.5) {
    const q = { ...p, bore }, D = dims(q);
    if (D.hole === bore / 2 && handleSizes(q, D).nose <= D.low - 0.5) return bore;
  }
  return 8;
}

/** Polygon with rounded corners from [x, y, radius] points, listed counter-clockwise. */
function roundPoly(pts) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, r] = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - x, a[1] - y), lb = Math.hypot(b[0] - x, b[1] - y);
    const ua = [(a[0] - x) / la, (a[1] - y) / la], ub = [(b[0] - x) / lb, (b[1] - y) / lb];
    const half = Math.acos(clamp(ua[0] * ub[0] + ua[1] * ub[1], -1, 1)) / 2, t = r / Math.tan(half);
    const m = [ua[0] + ub[0], ua[1] + ub[1]], ml = Math.hypot(...m), cx = x + m[0] / ml * r / Math.sin(half), cy = y + m[1] / ml * r / Math.sin(half);
    const s = Math.atan2(y + ua[1] * t - cy, x + ua[0] * t - cx); let e = Math.atan2(y + ub[1] * t - cy, x + ub[0] * t - cx) - s;
    while (e > Math.PI) e -= TAU; while (e < -Math.PI) e += TAU;
    const steps = Math.max(2, Math.ceil(Math.abs(e) * Math.sqrt(r) * 2.2));
    for (let q = 0; q <= steps; q++) out.push([cx + r * Math.cos(s + e * q / steps), cy + r * Math.sin(s + e * q / steps)]);
  }
  return out;
}

/** Slab with softened edges: the outline is stacked up with a different inset at each height. */
function slab(M, poly, z0, z1, e) {
  const n = poly.length, prof = [[z0, e], [z0 + e * 0.5, e * 0.42], [z0 + e * 1.2, 0], [z1 - e, 0], [z1 - e * 0.5, e * 0.14], [z1 - e * 0.13, e * 0.5], [z1, e]];
  const P = [], T = [];
  for (const [z, d] of prof) for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], q = poly[i], b = poly[(i + 1) % n];
    const l1 = Math.hypot(q[0] - a[0], q[1] - a[1]), l2 = Math.hypot(b[0] - q[0], b[1] - q[1]);
    const n1 = [-(q[1] - a[1]) / l1, (q[0] - a[0]) / l1], n2 = [-(b[1] - q[1]) / l2, (b[0] - q[0]) / l2], f = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    P.push(q[0] + (n1[0] + n2[0]) * f, q[1] + (n1[1] + n2[1]) * f, z);
  }
  for (let r = 0; r + 1 < prof.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n; T.push(a, b, b + n, a, b + n, a + n);
  }
  const capTris = M.triangulate([poly]), hi = (prof.length - 1) * n;
  for (const [a, b, c] of capTris) T.push(a, c, b, hi + a, hi + b, hi + c);
  return new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(T) }));
}

function buildHandle(M, p, D) {
  const s = handleSizes(p, D), junk = [], own = o => { junk.push(o); return o; };
  const { Manifold, CrossSection } = M;
  // side view (y, z) pushed out along x
  const alongX = (poly, x0, len) => {
    const c = own(new CrossSection([poly])), e = own(c.extrude(len)), r = own(e.rotate([90, 0, 90])); return own(r.translate([x0, 0, 0]));
  };
  const box = (size, at) => own(own(Manifold.cube(size)).translate(at));

  // --- frame: T-shaped plate ---
  const { W, reach, bar, floor, end } = s, top = floor + s.plate, g = Math.min(14, W - 4), back = -reach - bar;
  const corner = Math.min(8, (W - g) / 2), fillet = Math.max(1, Math.min(28, W - g - corner - 0.5));
  const outline = roundPoly([[W, -reach, 2.2], [-W, -reach, 2.2], [-W, back, corner], [-g, back, Math.min(fillet, p.gripLength / 3)], [-g, -end, g * 0.75], [g, -end, g * 0.75], [g, back, Math.min(fillet, p.gripLength / 3)], [W, back, corner]]);
  let frame = own(slab(M, outline, floor, top, 2));
  // shallow grooves for grip
  const grooves = [];
  for (let y = back - fillet - 8; y > -end + g; y -= 5) grooves.push(alongX([[y - 1.2, top + 0.2], [y, top - 1], [y + 1.2, top + 0.2]], -g * 0.65, g * 1.3));
  if (grooves.length) frame = own(frame.subtract(own(Manifold.union(grooves))));

  // --- clips ---
  const { rs, wall, lip, k, bump, bumpZ, cut } = s, front = rs + wall, rear = -(s.flat + k), y0 = -reach - (bar - corner);
  const rise = Math.max(0, lip - top), run = Math.min(reach + rear - 4, Math.max(rise * 1.3, 0.1));
  const side = [[y0, floor], [front - cut, floor], [front, floor + cut], [front, lip - 1.5], [front - 1.5, lip]];
  // slot, from the front lip, past the bump, round the bottom and up the straight back
  side.push([rs + 0.9, lip], [rs - bump, bumpZ + 0.2], [rs - bump, bumpZ]);
  const a0 = Math.atan2(bumpZ, rs - bump), a1 = -Math.PI + Math.acos(Math.min(1, -rear / rs));
  for (let q = 1; q <= 40; q++) { const a = a0 + (a1 - a0) * q / 40; side.push([rs * Math.cos(a), rs * Math.sin(a)]); }
  side.push([rear, lip - 1], [rear - 1, lip], [rear - 4, lip]);
  if (rise > 0.05) side.push([rear - 4 - run, top]);
  side.push([y0, top]);
  const plan = x => own(slab(M, roundPoly([[x + s.arm, front, 1.5], [x, front, 1.5], [x, y0, 1.5], [x + s.arm, y0, 1.5]]), floor, lip, 1));
  for (const x of [s.inner, -s.W]) frame = own(frame.add(own(alongX(side, x, s.arm).intersect(plan(x)))));

  // --- axle: turned shape with one flat side ---
  const { ra, rn, flat, inner } = s, h1 = inner - 0.25, h2 = s.W + 0.3, h3 = h2 + 3, st = ra - rn;
  const right = [[ra, h1 - st], [rn, h1], [rn, h2], [ra - 0.2, h2 + st * 0.6], [ra - 0.2, h3 - 0.8], [ra - 1, h3]];
  const prof = [[0, -h3], ...right.slice().reverse().map(([r, x]) => [r, -x]), ...right, [0, h3]];
  const turned = own(own(own(new CrossSection([prof])).revolve(96)).rotate([90, 0, 90]));
  const axle = own(turned.intersect(box([2 * h3 + 2, 2 * ra + 2, 2 * ra + 2], [-h3 - 1, -flat, -ra - 1])));   // flat faces the grip

  const out = o => { const m = o.getMesh(); if (o.status() !== 'NoError' || o.isEmpty()) throw Error('handle shape failed: ' + o.status()); return { pos: new Float32Array(m.vertProperties), idx: new Uint32Array(m.triVerts), volume: o.volume() / 1000 }; };
  const res = { frame: out(frame), axle: out(axle), sizes: s };
  for (const o of junk) o.delete();
  return res;
}

/** Parts to save, each moved to its printing position: roller upright, handle flat, axle on its flat side. */
function printParts(p, m, what) {
  const H = m.handle, parts = [];
  if (!H || what !== 'handle') parts.push({ name: 'roller', pos: m.pos, idx: m.idx, at: [0, 0, 0] });
  if (H && what !== 'roller') {
    const s = H.sizes, A = new Float32Array(H.axle.pos.length), F = H.frame.pos;
    for (let k = 0; k < A.length; k += 3) { A[k] = H.axle.pos[k]; A[k + 1] = -H.axle.pos[k + 2]; A[k + 2] = H.axle.pos[k + 1] + s.flat; }   // lay it on the flat
    const x = p.diameter / 2 + 8 + s.W;
    parts.push({ name: 'handle', pos: F, idx: H.frame.idx, at: [x, 0, -s.floor] }, { name: 'axle', pos: A, idx: H.axle.idx, at: [x, s.rs + s.wall + s.ra + 6, 0] });
  }
  return parts;
}
