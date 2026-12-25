/**
 * Where a hand sits on a grip and how far every finger closes. A grip is solved once against the real triangles of the gun
 * (unsigned distance grid round the anchor), then replayed as a constant offset from the anchor plus a pose vector.
 * Everything here is in CANONICAL space: right hand; the left hand sees a gun mirrored in X.
 */
import { Matrix4, Vector3, Quaternion, Euler } from 'three';
import { FINGERS, THUMB, BONE, POSE_N, pose } from './hands-rig.js';
const { min, max } = Math, D = Math.PI / 180, cl = (x, a, b) => (x < a ? a : x > b ? b : x), V = () => new Vector3();
/* ---------- distance grid ---------- */
const FAR = 0.03;
export class Field {
  constructor(c, half, res = 0.003) { this.h = res; this.n = half.map((v) => Math.ceil(2 * v / res) + 1); this.lo = c.map((v, i) => v - half[i]); const N = this.n[0] * this.n[1] * this.n[2]; this.p = new Float32Array(N * 3).fill(1e3); this.d = new Float32Array(N).fill(1e6); this.count = 0; }
  put(x, y, z) { const { n, lo, h, d, p } = this, i = Math.round((x - lo[0]) / h), j = Math.round((y - lo[1]) / h), k = Math.round((z - lo[2]) / h); if (i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2]) return; const o = (k * n[1] + j) * n[0] + i, a = x - lo[0] - i * h, b = y - lo[1] - j * h, c = z - lo[2] - k * h, q = a * a + b * b + c * c; if (q < d[o]) { d[o] = q; p[o * 3] = x; p[o * 3 + 1] = y; p[o * 3 + 2] = z; } this.count++; }
  /** triangles of a geometry under matrix m, as points no further apart than the cell */
  add(geo, m) {
    const e = m.elements, A = geo.attributes.position, I = geo.index, n = I ? I.count : A.count, { lo, h } = this, hi = lo.map((v, i) => v + (this.n[i] - 1) * h), v = new Float64Array(9), bb = geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox);
    const c = bb.getCenter(V()).applyMatrix4(m), R = bb.getSize(V()).length() / 2; if (c.x + R < lo[0] || c.y + R < lo[1] || c.z + R < lo[2] || c.x - R > hi[0] || c.y - R > hi[1] || c.z - R > hi[2]) return;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) { const q = I ? I.getX(i + k) : i + k, x = A.getX(q), y = A.getY(q), z = A.getZ(q); v[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; v[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; v[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
      let out = false; for (let a = 0; a < 3; a++) if (Math.max(v[a], v[3 + a], v[6 + a]) < lo[a] || Math.min(v[a], v[3 + a], v[6 + a]) > hi[a]) out = true; if (out) continue;
      const l1 = Math.hypot(v[3] - v[0], v[4] - v[1], v[5] - v[2]), l2 = Math.hypot(v[6] - v[0], v[7] - v[1], v[8] - v[2]), l3 = Math.hypot(v[6] - v[3], v[7] - v[4], v[8] - v[5]), s = Math.min(200, Math.ceil(Math.max(l1, l2, l3) / (h * 0.8)));
      for (let a = 0; a <= s; a++) for (let b = 0; b <= s - a; b++) { const p = a / s, q = b / s, r = 1 - p - q; this.put(v[0] * r + v[3] * p + v[6] * q, v[1] * r + v[4] * p + v[7] * q, v[2] * r + v[5] * p + v[8] * q); }
    }
  }
  /** nearest-point propagation, two raster sweeps */
  finish() {
    const { n: [nx, ny, nz], lo, h, p, d } = this, N = []; for (let k = -1; k <= 0; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (k < 0 || j < 0 || (j === 0 && i < 0)) N.push([i, j, k]);
    for (const s of [1, -1]) for (let c = 0; c < nz; c++) for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
      const i = s > 0 ? a : nx - 1 - a, j = s > 0 ? b : ny - 1 - b, k = s > 0 ? c : nz - 1 - c, o = (k * ny + j) * nx + i, x = lo[0] + i * h, y = lo[1] + j * h, z = lo[2] + k * h; let best = d[o], from = -1;
      for (const t of N) { const i2 = i + t[0] * s, j2 = j + t[1] * s, k2 = k + t[2] * s; if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= nx || j2 >= ny || k2 >= nz) continue; const q = ((k2 * ny + j2) * nx + i2) * 3; if (p[q] > 999) continue; const g = (p[q] - x) ** 2 + (p[q + 1] - y) ** 2 + (p[q + 2] - z) ** 2; if (g < best) { best = g; from = q; } }
      if (from >= 0) { d[o] = best; p[o * 3] = p[from]; p[o * 3 + 1] = p[from + 1]; p[o * 3 + 2] = p[from + 2]; }
    }
    for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]); this.p = null;
    // sign: whatever the outside air cannot reach is solid
    const out = new Uint8Array(d.length), st = [], wall = h * 0.87, go = (o) => { if (!out[o] && d[o] > wall) { out[o] = 1; st.push(o); } }; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!i || !j || !k || i === nx - 1 || j === ny - 1 || k === nz - 1) go((k * ny + j) * nx + i);
    while (st.length) { const o = st.pop(), i = o % nx, j = ((o - i) / nx) % ny, k = Math.floor(o / (nx * ny)); if (i) go(o - 1); if (i < nx - 1) go(o + 1); if (j) go(o - nx); if (j < ny - 1) go(o + nx); if (k) go(o - nx * ny); if (k < nz - 1) go(o + nx * ny); }
    for (let i = 0; i < d.length; i++) if (!out[i] && d[i] > wall) d[i] = -d[i]; return this;
  }
  at(x, y, z) {
    const { n: [nx, ny, nz], lo, h, d } = this, u = (x - lo[0]) / h, v = (y - lo[1]) / h, w = (z - lo[2]) / h, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w); if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return FAR;
    const a = u - i, b = v - j, c = w - k, o = (k * ny + j) * nx + i, L = (q) => d[q] * (1 - a) + d[q + 1] * a; return (L(o) * (1 - b) + L(o + nx) * b) * (1 - c) + (L(o + nx * ny) * (1 - b) + L(o + nx * ny + nx) * b) * c;
  }
}
/* ---------- poses ---------- */
/**
 * phi: where the palm lies round the grip axis (0 = +Z, 90 = +X). psi: turn in the palm plane, + lifts the fingertips to the thumb side.
 * y: slide along the axis. at: [x along the fingers, y] of the point of the palm that meets the grip. open: start angles. max: flexion limits. thumb: start vector + target.
 */
const REST = [8, 8, 14, 20, 12, 1, 18, 26, 14, -4, 24, 30, 16, -8, 30, 32, 18, 14, 10, 0, 12, 14];
const wrap = { cup: 8, splay: [-5, 0, 5, 10], max: [84, 104, 62] };
export const POSES = {
  pistolGrip: { ...wrap, phi: 84, psi: 14, at: [0.063, -0.0060], thumb: [30, -14, 26, 24, 14], tip: [-0.9, 0.034, -2.4], y: 0, bend: [46, 40], press: 2.5 },
  verticalGrip: { ...wrap, phi: 66, psi: 12, at: [0.063, -0.0030], thumb: [40, 26, 20, 24, 30], tip: [-1, 0.012, -0.3], y: 0 },
  handguard: { cup: 6, splay: [-4, 0, 4, 9], max: [76, 84, 50], phi: 160, psi: 50, at: [0.057, 0.0060], thumb: [34, 4, 14, 8, 8], tip: [1.0, 0.070, 0.15], y: 0, bend: [28, 28], press: 2 },
  pump: { cup: 8, splay: [-4, 0, 4, 9], max: [74, 84, 48], phi: 160, psi: 48, at: [0.058, 0.0040], thumb: [34, 4, 14, 8, 8], tip: [1.0, 0.068, 0.15], y: 0, bend: [28, 28], press: 2 },
  cClamp: { cup: 4, splay: [6, 1, -3, -7], max: [74, 80, 46], phi: 122, psi: 14, at: [0.072, 0.0080], thumb: [30, 2, 16, 8, 14], tip: [0.35, 0.040, 0.95], y: 0 },
  support: { cup: 6, splay: [-5, 0, 5, 10], max: [88, 96, 56], phi: 87, psi: 10, at: [0.058, 0.0040], thumb: [12, 14, 10, 4, 4], tip: [1.0, 0.062, -2.0], y: -0.011, bar: 0.015, stiff: 4, bend: [30, 30], press: 2 },
  bolt: { ...wrap, phi: 40, psi: 8, at: [0.082, 0.0140], thumb: [36, 20, 20, 24, 30], tip: [-0.5, 0.004, 0.8], y: 0 },
  charge: { cup: 4, splay: [2, 0.5, -1, -3], max: [62, 100, 52], phi: 52, psi: 0, at: [0.112, 0.0160], thumb: [30, 30, 20, 24, 30], tip: null, y: 0 },
  pinch: { cup: 4, splay: [3, 0, -2, -5], max: [62, 58, 34], phi: 62, psi: 0, at: [0.112, 0.0200], thumb: [44, 18, 30, 16, 18], tip: [-1, 0, 0], y: 0 },
  mag: { cup: 8, splay: [-3, 0, 3, 8], max: [70, 74, 46], phi: 0, psi: 14, at: [0.068, 0.0020], thumb: [40, 10, 20, 12, 16], tip: [-0.75, 0.018, 0.65], y: 0 },
  flat: { cup: 2, splay: [3, 0.5, -2, -5], max: [16, 14, 10], phi: 0, psi: 0, at: [0.060, 0], thumb: [8, 22, 0, 6, 8], tip: null, y: 0 },
  open: { cup: 8, phi: 0, psi: 0, at: [0.066, 0], thumb: null, free: true },
};
const HALF = 0.0185; // half thickness of the palm under the glove
const PALM = [[0.042, 0.0230, -0.0150, 0.0138, 0.0035], [0.038, -0.0250, -0.0122, 0.0128, 0.0030], [0.066, 0.0000, -0.0080, 0.0125, 0.0010], [0.0906, 0.0249, -0.0115, 0.0122, 0.0010], [0.0934, 0.0000, -0.0112, 0.0122, 0.0010], [0.0882, -0.0187, -0.0110, 0.0118, 0.0010], [0.0793, -0.0364, -0.0125, 0.0104, 0.0010]];
const BM = Array.from({ length: BONE.count }, () => new Matrix4()), p = V(), H = new Matrix4(), q1 = new Quaternion(), q2 = new Quaternion(), Yax = new Vector3(0, 1, 0), Zax = new Vector3(0, 0, 1);
/** contact spheres of finger i (4 = thumb): [bone, bind point, radius] from the knuckle to the tip */
const BALLS = [...FINGERS, THUMB].map((f, i) => { const b = i < 4 ? [BONE.finger + i * 6 + 1, BONE.finger + i * 6 + 3, BONE.finger + i * 6 + 5] : [BONE.thumb, BONE.thumb + 2, BONE.thumb + 4], u = f.u, L = []; const put = (k, s) => L.push([b[k], new Vector3(...f.at(s)), f.rad(s), k]); if (i < 4) put(0, u[1] * 0.35); put(0, u[1] * 0.68); put(0, u[1]); put(1, (u[1] + u[2]) / 2); put(1, u[2]); put(2, (u[2] + u[3]) / 2); put(2, u[3]); return L; });
const TIP = [...FINGERS, THUMB].map((f) => new Vector3(...f.p[3]));

/** sum of the ways a probe can touch: gun + the other hand */
export class Contact {
  constructor(field, capsules) { this.f = field; this.c = capsules; }
  at(v) { let d = this.f ? this.f.at(v.x, v.y, v.z) : FAR; if (this.c) for (const [a, b, r] of this.c) { const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, t = cl(((v.x - a.x) * bx + (v.y - a.y) * by + (v.z - a.z) * bz) / (bx * bx + by * by + bz * bz + 1e-9), 0, 1), e = Math.hypot(v.x - a.x - bx * t, v.y - a.y - by * t, v.z - a.z - bz * t) - r; if (e < d) d = e; } return d; }
}
const SQ = 0.0012; // how far a gloved pad gives
/** deepest contact of finger i from phalanx `from` on, metres (+ = inside) */
function depth(C, i, from = 0) { let m = -1; for (const [b, c, r, k] of BALLS[i]) if (k >= from) { p.copy(c).applyMatrix4(BM[b]).applyMatrix4(H); const e = r - SQ - C.at(p); if (e > m) m = e; } return m; }
function closeFinger(C, v, i, lim, from = 0, start = [-6, 2, 3]) {
  const o = 1 + i * 4, touch = (k) => { pose(v, BM); return depth(C, i, k) > 0; }; if (from === 0) { v[o + 1] = start[0]; v[o + 2] = start[1]; v[o + 3] = start[2]; }
  const run = (k, end, step, extra) => { while (v[o + 1 + k] < end) { v[o + 1 + k] += step; extra?.(); if (touch(k === 0 ? 0 : k)) { v[o + 1 + k] -= step; extra?.(); return true; } } return false; };
  if (from === 0) { let hit = false; while (v[o + 1] < lim[0]) { v[o + 1] += 3; const c = cl((v[o + 1] - 20) * 0.35, 2, 30); v[o + 2] = c; if (touch(0)) { v[o + 1] -= 3; hit = true; break; } } if (!hit) v[o + 1] = lim[0]; }
  run(1, lim[1], 3, () => { v[o + 3] = Math.max(3, Math.min(lim[2], v[o + 2] * 0.42)); }); run(2, lim[2], 4);
}
function minimise(v, idx, lo, hi, step, cost, it = 26) { let best = cost(), s = [...step]; for (let n = 0; n < it; n++) { let moved = false; for (let a = 0; a < idx.length; a++) for (const sg of [1, -1]) { const o = v[idx[a]], t = cl(o + sg * s[a], lo[a], hi[a]); if (t === o) continue; v[idx[a]] = t; const c = cost(); if (c < best - 1e-9) { best = c; moved = true; break; } v[idx[a]] = o; } if (!moved) { s = s.map((x) => x * 0.5); if (s[0] < 0.4) break; } } return best; }
/** closes the gaps of finger i without cutting into anything */
function settle(C, v, i, lim, g = [v[2 + i * 4], v[3 + i * 4], v[4 + i * 4]], tie = 1.5e-8) { const o = 1 + i * 4; minimise(v, [o + 1, o + 2, o + 3], [-8, 0, 0], lim, [12, 12, 10], () => { pose(v, BM); let c = 0; for (const [b, q, r, k] of BALLS[i]) { p.copy(q).applyMatrix4(BM[b]).applyMatrix4(H); const e = r - SQ - C.at(p); c += e > 0 ? 50 * e * e : k ? min(e * e, 1.4e-4) : 0; } for (let k = 0; k < 3; k++) c += tie * (v[o + 1 + k] - g[k]) ** 2; return c + 1e-8 * max(0, v[o + 3] - v[o + 2] * 0.8 - 6) ** 2; }, 30); }
const tipOf = (i, out) => out.copy(TIP[i]).applyMatrix4(BM[i < 4 ? BONE.finger + i * 6 + 5 : BONE.thumb + 4]).applyMatrix4(H);
const pen = (C, i, tol = 0) => { let s = 0; for (const [b, c, r] of BALLS[i]) { p.copy(c).applyMatrix4(BM[b]).applyMatrix4(H); const e = r - SQ - tol - C.at(p); if (e > 0) s += e * e; } return s; };

/**
 * A: canonical gun-space matrix of the anchor. Returns {hand: hand frame relative to the anchor, v, vOn, vPull}
 * info: {pose, radius, down (gun -Y in anchor space), C: Contact, trigger: {p, pull} in canonical gun space, sidearm}
 */
export function solveGrip(A, info) {
  const S = POSES[info.pose] ?? POSES.handguard, r = info.radius ?? 0.02, C = info.C, v = new Float32Array(POSE_N), A0 = A, phi = S.phi, aq = new Quaternion().setFromRotationMatrix(A); let vOn = null, vPull = null, vSel = null;
  A = A.clone(); const ax = V(), ay = V(), az = V(), org = V(); A.extractBasis(ax, ay, az); org.setFromMatrixPosition(A);
  if (['handguard', 'pump', 'cClamp'].includes(info.pose)) { // a tube held from below: turn the frame so that -Z is really down
    ax.set(0, 1, 0).addScaledVector(ay, -ay.y); if (ax.length() > 0.3) { az.copy(ax).normalize(); ax.crossVectors(ay, az); A.makeBasis(ax, ay, az).setPosition(org); } }
  else if ((info.pose === 'pistolGrip' || info.pose === 'support') && ay.z > 0) { ay.z *= -1; az.set(0, -ay.z, ay.y).normalize(); ay.set(0, az.z, -az.y); ax.set(1, 0, 0); A.makeBasis(ax, ay, az).setPosition(org); } // every pistol grip leans its top forward
  if (info.pose === 'pinch') { // thumb against index and middle: shape the hand first, then bring the gap between the pads to the anchor, wrist on the +Z side
    v.set([4, 1, 52, 40, 20, 0, 56, 40, 20, -2, 62, 46, 24, -4, 68, 50, 26, 42, 14, 26, 14, 16]); H.identity(); pose(v, BM); const i0 = tipOf(0, V()), i1 = tipOf(1, V()), pad = i0.clone().add(i1).multiplyScalar(0.5), gap = 2 * r + FINGERS[0].r[3] + THUMB.r[3] - 2 * SQ, w = V(), dir = V();
    minimise(v, [17, 18, 19, 20, 21], [-5, -18, 0, 0, 0], [68, 46, 45, 46, 60], [10, 10, 10, 10, 10], () => { pose(v, BM); tipOf(4, w); dir.subVectors(w, pad); const e = dir.length() - gap, side = dir.y; return e * e + side * side * 0.6 + max(0, dir.z + gap * 0.5) ** 2 + 6e-10 * ((v[20] - 14) ** 2 + (v[21] - 16) ** 2); }, 44);
    pose(v, BM); tipOf(4, w); const mid = w.clone().add(pad).multiplyScalar(0.5), across = pad.clone().sub(w).normalize(), F = V().copy(mid); F.addScaledVector(across, -F.dot(across)).normalize(); const T = V().crossVectors(across, F); // bind frame: across = towards the back of the hand, F = wrist to pads, T = thumb side
    const B = new Matrix4().makeBasis(F, T, V().crossVectors(F, T)), G = new Matrix4().makeBasis(V().set(0, 0, -1), V().set(0, 1, 0), V().set(1, 0, 0)), h = G.multiply(B.transpose()); 
    if (r <= 0.0125) { // something small may turn in the fingertips: use that to bring the hand in line with an arm that comes from below, outside and behind
      const N = V().set(-0.42, 0.52, -0.74).normalize().applyQuaternion(aq.clone().invert()), f = V().set(0, 0, -1), roll = cl(Math.atan2(-N.x, -N.z), -1.3, 1.3); h.premultiply(new Matrix4().makeRotationY(roll)); f.applyAxisAngle(Yax, roll); const pin = V().copy(across).transformDirection(h), c = V().crossVectors(f, N); h.premultiply(new Matrix4().makeRotationAxis(pin, cl(Math.atan2(c.dot(pin), f.dot(N)), -0.65, 0.65))); }
    mid.applyMatrix4(h); h.setPosition(-mid.x, -mid.y, -mid.z - (r > 0.0125 ? 0.013 : 0)); return { hand: h, v, vOn, vPull }; }
  const back = (h) => h.premultiply(A).premultiply(A0.clone().invert());
  if (S.free) { v.set(REST); return { hand: new Matrix4(), v, vOn, vPull }; }
  const place = (off) => { q1.setFromAxisAngle(Yax, phi * D).multiply(q2.setFromAxisAngle(Zax, S.psi * D)); const m = new Matrix4().makeRotationFromQuaternion(q1), c = V().set(S.at[0], S.at[1], -HALF).applyMatrix4(m), n = V().set(Math.sin(phi * D), 0, Math.cos(phi * D)).multiplyScalar(r + off); m.setPosition(n.x - c.x, n.y - c.y + S.y, n.z - c.z); return m; };
  // palm: come in from outside until it touches
  v[0] = S.cup; S.splay.forEach((s, i) => { v[1 + i * 4] = s; }); let hand = place(0);
  const palmIn = info.pose === 'charge' || info.pose === 'pinch' ? null : (off) => { H.multiplyMatrices(A, (hand = place(off))); let m = -1; for (const [x, y, z, rr, soft] of PALM) { p.set(x, y, z).applyMatrix4(H); const e = rr - soft - C.at(p); if (e > m) m = e; } return m; };
  if (palmIn && C.f) { let off = 0.014; while (off > -0.010 && palmIn(off) < 0) off -= 0.001; off = Math.min(off + 0.0006, 0.013); hand = place(off); } H.multiplyMatrices(A, hand);
  // fingers: wrap an ideal bar first, then settle on what is really there. The core of the bar stays solid: the grid has no inside
  const bar = (k) => [V().set(0, -0.09, 0).applyMatrix4(A), V().set(0, 0.09, 0).applyMatrix4(A), k], ideal = new Contact(null, [bar(r + 0.001 + (S.bar ?? 0))]), lim = S.max; C.c = [...(C.c ?? []), bar(r * 0.72)];
  for (let i = 0; i < 4; i++) { closeFinger(ideal, v, i, lim); settle(C, v, i, lim); if (info.pose === 'charge' && i > 1) { v[2 + i * 4] = 58; v[3 + i * 4] = 88; v[4 + i * 4] = 46; } if (info.pose === 'pinch' && i > 0) { v[2 + i * 4] = v[2] + 5 * i; v[3 + i * 4] = v[3] + 8 * i; v[4 + i * 4] = 24; } }
  // neighbours pull each other along: no finger strays from the row
  if (info.pose !== 'charge' && info.pose !== 'pinch' && info.pose !== 'flat') { const u = v.slice(), at = (i, k) => u[2 + cl(i, info.pose === 'pistolGrip' ? 1 : 0, 3) * 4 + k]; for (let i = 0; i < 4; i++) { const g = [0, 1, 2].map((k) => (at(i - 1, k) + at(i, k) + at(i + 1, k)) / 3); v.set(g, 2 + i * 4); settle(C, v, i, lim, g, 1.4e-7); } }
  // thumb: a target on the surface of the grip, contact, comfort
  const t0 = S.thumb, T = 17; v.set(t0, T); pose(v, BM);
  if (S.tip || info.pose === 'charge') {
    const goal = S.tip && V().set(S.tip[0] * (r + 0.0095), S.tip[1], S.tip[2] * (r + 0.0095)).applyMatrix4(A), w = V(); if (info.thumbGoal) goal?.copy(info.thumbGoal);
    minimise(v, [T, T + 1, T + 2, T + 3, T + 4], [-5, -18, 0, 0, 0], [62, 46, 45, ...(S.bend ?? [46, 50])], [10, 10, 10, 10, 10], () => { pose(v, BM); tipOf(4, w); const gap = C.at(w) - THUMB.r[3] + SQ; let c = 40 * pen(C, 4) + (S.press ?? 0.6) * Math.max(gap, 0) ** 2; if (goal) c += 0.35 * w.distanceToSquared(goal); for (let k = 0; k < 5; k++) c += 1.1e-9 * (S.stiff ?? 1) * (v[T + k] - t0[k]) ** 2; return c; }, 34);
  }
  if (info.pose === 'pistolGrip' && info.trigger) {
    const lay = v.slice(), w = V(), w2 = V(), idx = [1, 2, 3, 4], tr = info.trigger, base = v.slice();
    // straight along the frame, above the trigger, pressed lightly to the side
    const g = V().set(tr.side + 0.009, tr.p.y + 0.016, tr.p.z - 0.040); lay.set([4, 26, 14, 6], 1); v.set(lay); minimise(v, idx, [-14, 2, 0, 0], [9, 80, 60, 35], [6, 8, 8, 6], () => { pose(v, BM); tipOf(0, w); const gap = Math.max(C.at(w) - FINGERS[0].r[3], 0); return w.distanceToSquared(g) * 0.5 + 3 * max(0, g.x - 0.004 - w.x) ** 2 + 60 * pen(C, 0) + 1.5 * gap * gap + 2e-9 * (v[4] - v[3] * 0.4) ** 2 + 2.5e-9 * v[3] ** 2; }, 40); lay.set(v);
    const on = (z) => { v.set(base); v.set([2, 40, 46, 22], 1); const t = V().set(tr.p.x + 0.001, tr.p.y, z - FINGERS[0].r[3] + SQ); minimise(v, idx, [-14, -10, 5, 0], [16, 80, 95, 50], [6, 8, 8, 6], () => { pose(v, BM); tipOf(0, w); return w.distanceToSquared(t) + 4 * pen(C, 0, 0.001) + 2e-9 * (v[4] - v[3] * 0.4) ** 2; }, 44); return v.slice(); };
    vOn = on(tr.p.z); vPull = on(tr.p.z + tr.pull); v.set(lay);
    // the thumb on the fire selector, where the gun has one within reach
    if (info.selector) { const s = info.selector, u = v.slice(); let far = 1; minimise(v, [T, T + 1, T + 2, T + 3, T + 4], [-5, -25, 0, 0, 0], [62, 46, 45, 50, 50], [10, 10, 10, 10, 10], () => { pose(v, BM); tipOf(4, w); far = w.distanceTo(s); let c = far * far + 30 * pen(C, 4, 0.001); for (let k = 0; k < 5; k++) c += 1.5e-9 * (v[T + k] - u[T + k]) ** 2; return c; }, 40); pose(v, BM); if (tipOf(4, w).distanceTo(s) < 0.016) vSel = v.slice(); v.set(u); }
  }
  pose(v, BM); return { hand: back(hand), v: v.slice(), vOn, vPull, vSel };
}
/** finger capsules of a solved hand, for the other hand to wrap round. X: gun-space (canonical of the asker) matrix of the hand */
export function capsulesOf(v, X) { pose(v, BM); const out = [], P = (c, b) => V().copy(c).applyMatrix4(BM[b]).applyMatrix4(X); for (let i = 0; i < 5; i++) { const B = BALLS[i]; for (let k = 0; k + 1 < B.length; k++) out.push([P(B[k][1], B[k][0]), P(B[k + 1][1], B[k + 1][0]), (B[k][2] + B[k + 1][2]) / 2 - 0.001]); } for (const [a, b] of [[0, 2], [1, 2], [2, 4], [2, 5]]) out.push([V().set(...PALM[a].slice(0, 3)).applyMatrix4(X), V().set(...PALM[b].slice(0, 3)).applyMatrix4(X), 0.012]); return out; }
