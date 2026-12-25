/**
 * Hand skeleton, forward kinematics and the glove surface.
 * BIND SPACE (right hand, metres, wrist joint = origin): +X along the fingers, +Y to the thumb, +Z out of the back of the hand. Flat, slightly spread,
 * so that the back and the palm are height fields over XY: that is what the glove artwork in hands-skin.js is drawn on.
 * The left hand is the same data mirrored in Y; every pose is solved for a right hand.
 */
import { Matrix4, Vector3 } from 'three';
import { cage } from './hands-mesh.js';
const D = Math.PI / 180, { sqrt, min, max, abs, hypot } = Math, cl = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), sm = (x) => { x = cl(x); return x * x * (3 - 2 * x); };
/** index, middle, ring, little: joint, splay, phalanx lengths (the last one to the centre of the tip), gloved radii */
export const FINGERS = [
  { j: [0.0906, 0.0249, -0.0046], splay: 7, len: [0.0435, 0.0241, 0.0190], r: [0.0122, 0.0118, 0.0098, 0.0080] },
  { j: [0.0934, 0.0000, -0.0010], splay: 0, len: [0.0480, 0.0284, 0.0178], r: [0.0122, 0.0120, 0.0097, 0.0080] },
  { j: [0.0882, -0.0187, -0.0005], splay: -7, len: [0.0430, 0.0257, 0.0198], r: [0.0118, 0.0114, 0.0094, 0.0078] },
  { j: [0.0793, -0.0364, -0.0046], splay: -15, len: [0.0335, 0.0161, 0.0130], r: [0.0102, 0.0092, 0.0083, 0.0068] },
];
/** thumb: roll = how far its pad is turned towards the fingers */
export const THUMB = { j: [0.0308, 0.0175, -0.0039], splay: 44, len: [0.0430, 0.0378, 0.0205], r: [0.0170, 0.0122, 0.0108, 0.0084], roll: 54 };
for (const f of [...FINGERS, THUMB]) {
  f.a = [Math.cos(f.splay * D), Math.sin(f.splay * D), 0]; f.b = [-f.a[1], f.a[0], 0]; f.u = [0, f.len[0], f.len[0] + f.len[1], f.len[0] + f.len[1] + f.len[2]];
  f.at = (u, v = 0, z = 0) => [f.j[0] + f.a[0] * u + f.b[0] * v, f.j[1] + f.a[1] * u + f.b[1] * v, f.j[2] + z]; f.p = f.u.map((u) => f.at(u));
  f.rad = (u) => { for (let i = 0; i < 3; i++) if (u <= f.u[i + 1]) return f.r[i] + (f.r[i + 1] - f.r[i]) * max(0, (u - f.u[i]) / f.len[i]); return f.r[3]; };
}
export const FORE = 0.262, UPPER = 0.30; // wrist to elbow, elbow to shoulder
export const BONE = { upper: 0, elbow: 1, fore0: 2, fore1: 3, fore2: 4, wrist: 5, hand: 6, cup: 7, finger: 8, thumb: 32, count: 37 };

/* ---------- skin weights ---------- */
const seg = (x, y, z, a, b) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], t = cl(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz)); return hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t); };
const JW = [0.0130, 0.0106, 0.0090], TIP = [0.110, 0.03, 0];
/** splits w between the bone before a joint, its half-angle helper and the bone after it */
function joint(out, s, w, a, h, b) { if (s <= 0) return out(a, w); if (s >= 1) return out(b, w); if (s < 0.5) { out(a, w * (1 - 2 * s)); out(h, w * 2 * s); } else { out(h, w * (2 - 2 * s)); out(b, w * (2 * s - 1)); } }
function chain(out, f, u, z, w, root, first, widths) { // first: index of helper0
  const pal = cl(-z / f.r[0], -1, 1) * 0.0045, s = [0, 1, 2].map((i) => sm((u - f.u[i] - pal * (i ? 0.25 : 1)) / (2 * widths[i]) + 0.5)); let i = s[2] > 0 ? 2 : s[1] > 0 ? 1 : 0; if (i === 2 && s[1] < 1) i = 1;
  joint(out, s[i], w, i ? first + 2 * i - 1 : root, first + 2 * i, first + 2 * i + 1);
}
/** thumb: share of the thumb at this spot, from the anatomical model */
export function weigh(x, y, z, thumb) {
  const W = new Map(), out = (b, w) => { if (w > 1e-4) W.set(b, (W.get(b) ?? 0) + w); }, B = BONE;
  if (x < 0.018) { const s = sm((x + 0.020) / 0.038); if (x > 0.004) { /* thenar root also follows the thumb a little */ } joint(out, s, 1, B.fore2, B.wrist, B.hand); return W; }
  const T = THUMB, ut = (x - T.j[0]) * T.a[0] + (y - T.j[1]) * T.a[1], wt = thumb * sm((x - 0.012) / 0.02), rest = 1 - wt;
  if (wt > 0) { const s1 = sm((ut - T.u[1]) / 0.022 + 0.5), s2 = sm((ut - T.u[2]) / 0.018 + 0.5); if (s2 > 0) joint(out, s2, wt, B.thumb + 2, B.thumb + 3, B.thumb + 4); else joint(out, s1, wt, B.thumb, B.thumb + 1, B.thumb + 2); }
  if (rest > 1e-4) {
    const cup = sm((-y + 0.006) / 0.030) * sm((x - 0.02) / 0.04), d = FINGERS.map((f) => min(seg(x, y, z, f.p[0], f.p[1]), seg(x, y, z, f.p[1], f.p[3])) - 0.006), m = min(...d); let g = d.map((v) => Math.exp(-(v - m) / 0.0016)); const sum = g.reduce((a, b) => a + b);
    g = g.map((v) => v / sum); FINGERS.forEach((f, i) => { if (g[i] < 0.01) return; const u = (x - f.j[0]) * f.a[0] + (y - f.j[1]) * f.a[1], w = rest * g[i], tmp = []; chain((b, k) => tmp.push([b, k]), f, u, z - f.j[2], w, -1, B.finger + i * 6, JW); for (const [b, k] of tmp) if (b === -1) { out(B.hand, k * (1 - cup)); out(B.cup, k * cup); } else out(b, k); });
  }
  return W;
}
export function packWeights(list, n) { // [Map] -> skinIndex / skinWeight arrays
  const I = new Uint8Array(n * 4), V = new Float32Array(n * 4); list.forEach((W, i) => { const t = [...W].sort((a, b) => b[1] - a[1]).slice(0, 4); let s = 0; for (const e of t) s += e[1]; t.forEach((e, k) => { I[i * 4 + k] = e[0]; V[i * 4 + k] = e[1] / s; }); }); return { I, V };
}
/* ---------- the glove surface ---------- */
/** one Catmull-Clark step; extra: per-vertex numbers carried along */
function refine(pos, quads, extra) {
  const N = pos.length / 3, F = quads.length / 4, E = new Map(), key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a), all = [[pos, 3], ...extra.map((e) => [e, 1])];
  for (let f = 0; f < F; f++) for (let k = 0; k < 4; k++) { const a = quads[f * 4 + k], b = quads[f * 4 + (k + 1) % 4], q = E.get(key(a, b)); if (q) q.f.push(f); else E.set(key(a, b), { a, b, f: [f], i: N + F + E.size }); }
  const val = new Uint8Array(N), rim = new Uint8Array(N); for (const e of E.values()) { val[e.a]++; val[e.b]++; if (e.f.length < 2) rim[e.a] = rim[e.b] = 1; }
  const out = all.map(([A, d]) => {
    const o = new Float32Array((N + F + E.size) * d); for (let c = 0; c < d; c++) {
      const sumF = new Float32Array(N), sumE = new Float32Array(N), sumR = new Float32Array(N); for (let f = 0; f < F; f++) { let s = 0; for (let k = 0; k < 4; k++) s += A[quads[f * 4 + k] * d + c]; s /= 4; o[(N + f) * d + c] = s; for (let k = 0; k < 4; k++) sumF[quads[f * 4 + k]] += s; }
      for (const e of E.values()) { const a = A[e.a * d + c], b = A[e.b * d + c], m = (a + b) / 2; o[e.i * d + c] = e.f.length < 2 ? m : (a + b + o[(N + e.f[0]) * d + c] + o[(N + e.f[1]) * d + c]) / 4; sumE[e.a] += m; sumE[e.b] += m; if (e.f.length < 2) { sumR[e.a] += m; sumR[e.b] += m; } }
      for (let i = 0; i < N; i++) { const n = val[i], P = A[i * d + c]; o[i * d + c] = rim[i] ? (sumR[i] / 2 + P) / 2 : (sumF[i] / n + 2 * sumE[i] / n + (n - 3) * P) / n; }
    } return o; });
  const q = []; for (let f = 0; f < F; f++) for (let k = 0; k < 4; k++) { const v = quads[f * 4 + k]; q.push(v, E.get(key(v, quads[f * 4 + (k + 1) % 4])).i, N + f, E.get(key(quads[f * 4 + (k + 3) % 4], v)).i); }
  return [out[0], q, ...out.slice(1)];
}
function normalsOf(pos, quads) { const n = new Float32Array(pos.length); for (let f = 0; f < quads.length; f += 4) { const [a, b, c, d] = [0, 1, 2, 3].map((k) => quads[f + k] * 3), ux = pos[c] - pos[a], uy = pos[c + 1] - pos[a + 1], uz = pos[c + 2] - pos[a + 2], vx = pos[d] - pos[b], vy = pos[d + 1] - pos[b + 1], vz = pos[d + 2] - pos[b + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const o of [a, b, c, d]) { n[o] += x; n[o + 1] += y; n[o + 2] += z; } } for (let i = 0; i < n.length; i += 3) { const l = hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return n; }
/** a real hand (hands-mesh.js) under leather: a little thicker towards the fingertips, the wrist drawn in to fit the sleeve */
export function meshHand() {
  const C = cage(), n0 = C.pos.length / 3, raw = Float32Array.from(C.pos, (v) => v / 1e5), nr = normalsOf(raw, C.quads); let zs = 0, zn = 0; for (let i = 0; i < n0; i++) if (raw[i * 3] < -0.045) { zs += raw[i * 3 + 2]; zn++; }
  for (let i = 0; i < n0; i++) { const o = i * 3, x = raw[o], far = sm((x - 0.10) / 0.05) * 0.0007 + 0.0003; for (let k = 0; k < 3; k++) raw[o + k] += nr[o + k] * far; const w = sm((-0.004 - x) / 0.034); raw[o + 1] *= 1 - 0.07 * w; raw[o + 2] = (raw[o + 2] - zs / zn * w) * (1 - 0.14 * w); }
  const [pos, quads, ao, thumb] = refine(raw, C.quads, [Float32Array.from(C.ao, (v) => v / 255), Float32Array.from(C.thumb, (v) => v / 255)]), index = []; for (let f = 0; f < quads.length; f += 4) { const [a, b, c, d] = quads.slice(f, f + 4); index.push(a, b, c, a, c, d); }
  return { pos, nor: normalsOf(pos, quads), ao: ao.map((v) => cl(0.25 + 0.85 * v, 0.25, 1)), thumb, index };
}
/* ---------- kinematics ---------- */
/** pose vector: [cup, 4 x (splay, mcp, pip, dip), thumb (palmar, adduct, roll, mcp, ip)] in degrees. splay is relative to parallel fingers. */
export const POSE_N = 22;
const m = new Matrix4(), t1 = new Matrix4(), t2 = new Matrix4(), hb = new Matrix4(), ax = new Vector3();
/** out *= rotation by the angle about axis k through p, optionally swollen (helper bones keep the volume of a bent joint) */
function rot(out, p, kx, ky, kz, ang, s = 1) { m.makeRotationAxis(ax.set(kx, ky, kz), ang * D); if (s !== 1) m.scale(ax.set(s, s, s)); const e = m.elements; e[12] = p[0] - (e[0] * p[0] + e[4] * p[1] + e[8] * p[2]); e[13] = p[1] - (e[1] * p[0] + e[5] * p[1] + e[9] * p[2]); e[14] = p[2] - (e[2] * p[0] + e[6] * p[1] + e[10] * p[2]); return out.multiply(m); }
const TK = (() => { const c = Math.cos(THUMB.roll * D), s = Math.sin(THUMB.roll * D); return [THUMB.b[0] * c, THUMB.b[1] * c, -s]; })();
/** M: Matrix4[BONE.count], fills hand, cup, fingers, thumb (skin matrices relative to the hand) */
export function pose(v, M) {
  const B = BONE; M[B.hand].identity(); rot(M[B.cup].identity(), [0.02, 0.004, 0], 1, 0, 0, v[0]);
  FINGERS.forEach((f, i) => {
    const o = 1 + i * 4, b = B.finger + i * 6, k = f.b, par = i > 1 ? M[B.cup] : M[B.hand], z = v[o] - f.splay; let up = par;
    for (let j = 0; j < 3; j++) { const a = v[o + 1 + j], h = M[b + 2 * j].copy(up), n = M[b + 2 * j + 1].copy(up); if (!j) { rot(h, f.p[0], 0, 0, 1, z * 0.5); rot(n, f.p[0], 0, 0, 1, z); } rot(h, f.p[j], k[0], k[1], 0, a * 0.5, 1 + 0.045 * min(1, abs(a) / 90)); rot(n, f.p[j], k[0], k[1], 0, a); up = n; }
  });
  const T = THUMB, b = B.thumb, o = 17, n = M[b].copy(M[B.hand]); rot(n, T.p[0], 0, 0, 1, -v[o + 1]); rot(n, T.p[0], T.b[0], T.b[1], 0, v[o]); rot(n, T.p[0], T.a[0], T.a[1], 0, -v[o + 2]);
  rot(M[b + 1].copy(n), T.p[1], ...TK, v[o + 3] * 0.5, 1.03); rot(M[b + 2].copy(n), T.p[1], ...TK, v[o + 3]); rot(M[b + 3].copy(M[b + 2]), T.p[2], ...TK, v[o + 4] * 0.5, 1.05); rot(M[b + 4].copy(M[b + 2]), T.p[2], ...TK, v[o + 4]);
  return M;
}
