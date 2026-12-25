/**
 * Glove, sleeve and watch surfaces. The glove artwork is drawn in millimetres on two height fields (back and palm of the flat hand):
 * colour + roughness (alpha) in one atlas, normal + micro-surface kind in another, and the same relief displaces the mesh.
 */
import * as THREE from 'three';
import { FINGERS, THUMB, FORE } from './hands-rig.js';
import { rng } from '../core/math.js';
const X0 = -70, X1 = 200, Y0 = -72, Y1 = 116, PX = 5.6, W = Math.round((X1 - X0) * PX), H = Math.round((Y1 - Y0) * PX), { min, max, abs, hypot, floor, exp } = Math, cl = (x, a = 0, b = 1) => min(b, max(a, x)), sm = (x) => { x = cl(x); return x * x * (3 - 2 * x); };
const canvas = (w, h, fill) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); if (fill) { x.fillStyle = fill; x.fillRect(0, 0, w, h); } x.lineCap = x.lineJoin = 'round'; return x; };
function blur(a, w, h, r, passes = 2) { if (r < 1) return a; const o = new Float32Array(a.length), k = 1 / (2 * r + 1); for (let n = 0; n < passes; n++) { for (let y = 0; y < h; y++) { let s = 0; const b = y * w; for (let i = -r; i <= r; i++) s += a[b + min(max(i, 0), w - 1)]; for (let x = 0; x < w; x++) { o[b + x] = s * k; s += a[b + min(x + r + 1, w - 1)] - a[b + max(x - r, 0)]; } } for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += o[min(max(i, 0), h - 1) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s * k; s += o[min(y + r + 1, h - 1) * w + x] - o[max(y - r, 0) * w + x]; } } } return a; }
/* tiling value noise tables for the final pass */
const NZ = 256, noiseTab = (seed, freqs) => { const r = rng(seed), a = new Float32Array(NZ * NZ); for (const [f, amp] of freqs) { const L = Array.from({ length: f * f }, r); for (let y = 0; y < NZ; y++) for (let x = 0; x < NZ; x++) { const u = x / NZ * f, v = y / NZ * f, i = floor(u), j = floor(v), a0 = sm(u - i), b0 = sm(v - j), q = (m, n) => L[(n % f) * f + (m % f)]; a[y * NZ + x] += amp * ((q(i, j) * (1 - a0) + q(i + 1, j) * a0) * (1 - b0) + (q(i, j + 1) * (1 - a0) + q(i + 1, j + 1) * a0) * b0 - 0.5); } } return a; };

/* ---------- artwork ---------- */
// one dark tone all over: back and palm differ in material, not in colour
const OLIVE = '#565a4c', BLACK = '#343531', TPR = '#2a2b29', TAN = '#504d44', SUEDE = '#3d3a33', THREAD = '#6e6e60', TANTHREAD = '#6f6a5d';
const MM = (p) => [p[0] * 1000, p[1] * 1000];
/** outline of a strip along a finger from u0 to u1 (mm), half width k * radius, rounded ends */
function strip(c, f, u0, u1, k0, k1 = k0, round = 0.5) {
  const L = [], R = [], n = 14; for (let i = 0; i <= n; i++) { const t = i / n, u = u0 + (u1 - u0) * t, e = min(t, 1 - t) * (u1 - u0), w = f.rad(u / 1000) * 1000 * (k0 + (k1 - k0) * t), rr = w * round * 2, q = e < rr && round ? w * (1 - round) + w * round * Math.sqrt(max(0, 1 - (1 - e / rr) ** 2)) : w; L.push(MM(f.at(u / 1000, q / 1000))); R.push(MM(f.at(u / 1000, -q / 1000))); }
  c.beginPath(); [...L, ...R.reverse()].forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.closePath();
}
const line = (c, pts, close) => { c.beginPath(); c.moveTo(...pts[0]); for (let i = 1; i < pts.length - 1; i++) { const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]; c.quadraticCurveTo(...pts[i], ...m); } c.lineTo(...pts.at(-1)); if (close) c.closePath(); };
/** closed smooth blob through points */
const blob = (c, pts) => { const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; c.beginPath(); c.moveTo(...mid(pts[n - 1], pts[0])); for (let i = 0; i < n; i++) c.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n])); c.closePath(); };
const guard = () => { const off = (f, u, v) => MM(f.at(u / 1000, v / 1000)), [a, b, c, d] = FINGERS; return [off(a, -15, 9), off(a, -2, 11.5), off(a, 9, 9), off(a, 12, 0), off(a, 9, -9), off(b, 12, 6), off(b, 13, -4), off(c, 11, 7), off(c, 12, -4), off(d, 10, 6), off(d, 10, -4), off(d, 1, -9.5), off(d, -11, -8), off(c, -17, 0), off(b, -20, 0)]; };
/** 1 at the outline of the hand, 0 a few millimetres inside: the leather that is turned over the edge */
function hemMask(mesh) {
  const s = 2, w = Math.round((X1 - X0) * s), h = Math.round((Y1 - Y0) * s), c = canvas(w, h, '#000'); c.setTransform(s, 0, 0, -s, -X0 * s, Y1 * s); c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = 0.3; const { pos: p, index: q } = mesh; c.beginPath(); for (let i = 0; i < q.length; i += 3) { if (mesh.nor[q[i] * 3 + 2] < 0) continue; for (let k = 0; k < 3; k++) c[k ? 'lineTo' : 'moveTo'](p[q[i + k] * 3] * 1000, p[q[i + k] * 3 + 1] * 1000); c.closePath(); } c.fill('nonzero'); c.stroke();
  const d = c.getImageData(0, 0, w, h), a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = d.data[i * 4] / 255; blur(a, w, h, 5, 2); for (let i = 0; i < a.length; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = 255; d.data[i * 4 + 3] = 255 * sm((0.80 - a[i]) / 0.05 + 0.5); } c.setTransform(1, 0, 0, 1, 0, 0); c.putImageData(d, 0, 0); return c.canvas;
}
function paint(side, hem) {
  const back = side === 0, col = canvas(W, H, back ? OLIVE : TAN), rgh = canvas(W, H, back ? '#f0f0f0' : '#c4c4c4'), kind = canvas(W, H, back ? '#ff0000' : '#00ff00'); // kind: R woven, G leather, neither = moulded
  const R = new Float32Array(W * H), q = 2, qw = Math.ceil(W / q), qh = Math.ceil(H / q), soft = new Float32Array(qw * qh), all = [col, rgh, kind], unit = (c, s = PX) => c.setTransform(s, 0, 0, -s, -X0 * s, Y1 * s); all.forEach((c) => unit(c));
  const fill = (path, color, rough, k = 'r') => { for (const [c, f] of [[col, color], [rgh, rough == null ? null : `rgb(${rough * 255},${rough * 255},${rough * 255})`], [kind, k === 'r' ? '#f00' : k === 'g' ? '#0f0' : k ? '#000' : null]]) if (f) { path(c); c.fillStyle = f; c.fill(); } };
  const stroke = (path, color, w, dash, a = 1) => { path(col); col.strokeStyle = color; col.lineWidth = w; col.setLineDash(dash ?? []); col.globalAlpha = a; col.stroke(); col.globalAlpha = 1; col.setLineDash([]); };
  /** relief layer: draw() paints white on black; amp in mm, r = blur in mm */
  const relief = (amp, r, draw, coarse = r > 0.7) => { const s = coarse ? q : 1, w = coarse ? qw : W, h = coarse ? qh : H, c = canvas(w, h, '#000'); unit(c, PX / s); c.fillStyle = c.strokeStyle = '#fff'; draw(c); const d = c.getImageData(0, 0, w, h).data, a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = d[i * 4] / 255 * amp; blur(a, w, h, Math.round(r * PX / s)); const t = coarse ? soft : R; for (let i = 0; i < a.length; i++) t[i] += a[i]; };
  const dyed = (color) => { const c = canvas(hem.width, hem.height); c.drawImage(hem, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, hem.width, hem.height); return c.canvas; }, spread = (c, color) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingQuality = 'high'; c.drawImage(dyed(color), 0, 0, c.canvas.width, c.canvas.height); c.restore(); };
  if (back) { spread(col, TAN); spread(rgh, '#c4c4c4'); spread(kind, '#0f0'); } relief(0.45, 0.4, (c) => spread(c, '#fff'), false);
  const F = [...FINGERS, THUMB], seams = [], holes = (path, w = 0.45, dash = [2.1, 1.0]) => seams.push([path, w, dash]);
  // finger side walls: black stretch fabric, identical on both halves so the atlas seam never shows
  for (const f of F) { const th = f === THUMB, s = th ? 34 : f.u[1] * 1000 * 0.40; fill((c) => { const e = f.u[3] * 1000 + 12, at = (u, k) => MM(f.at(u / 1000, k * f.rad(u / 1000))), h = [[s + 15, 0.3], [s + 9, 0.7], [s, 1.0], [s - 6, 1.7], [e, 1.9]]; c.beginPath(); [...h, ...h.map(([u, k]) => [u, -k]).reverse()].forEach(([u, k], i) => (i ? c.lineTo(...at(u, k)) : c.moveTo(...at(u, k)))); c.closePath(); }, th ? OLIVE : BLACK, 0.95, 'r'); }
  const tipU = (f) => (f.u[3] + f.r[3]) * 1000;
  if (back) {
    for (const f of F) {
      const th = f === THUMB, e = tipU(f), u1 = f.u[1] * 1000, u2 = f.u[2] * 1000; const top = (c) => strip(c, f, th ? 6 : -4, e - 5, 0.70, 0.74, 0.25); fill(top, OLIVE, 0.94); holes((c) => strip(c, f, th ? 14 : 14, e - 4.4, 0.72, 0.76, 0.3));
      const cap = (c) => { c.beginPath(); const o = MM(f.at((e - 12.5) / 1000)); c.save(); c.translate(...o); c.rotate(Math.atan2(f.a[1], f.a[0])); c.moveTo(0, -14); c.quadraticCurveTo(5, 0, 0, 14); c.lineTo(20, 14); c.lineTo(20, -14); c.closePath(); c.restore(); }; fill(cap, f === THUMB || f === FINGERS[0] ? SUEDE : TAN, 0.72, 'g'); // the palm leather wraps the tip
      const capLine = (c) => { c.save(); const o = MM(f.at((e - 12.5) / 1000)); c.beginPath(); c.translate(...o); c.rotate(Math.atan2(f.a[1], f.a[0])); c.moveTo(1.6, -7.5); c.quadraticCurveTo(5.4, 0, 1.6, 7.5); c.restore(); }; holes(capLine); relief(0.55, 0.25, (c) => { cap(c); c.fill(); });
      // accordion over the middle joint
      const j = th ? u2 : u1, rib = [-8, -5.2, -2.6, 0, 2.6, 5.2, 8]; fill((c) => strip(c, f, j - 9.5, j + 9.5, 0.70, 0.70, 0.2), BLACK, 0.9); relief(0.75, 0.55, (c) => { c.lineWidth = 1.35; for (const k of rib) { line(c, [MM(f.at((j + k) / 1000, -f.rad(j / 1000) * 0.62)), MM(f.at((j + k + 0.5) / 1000, 0)), MM(f.at((j + k) / 1000, f.rad(j / 1000) * 0.62))]); c.stroke(); } }, false);
      // moulded guards on the phalanges
      const pads = th ? [[u1 - 6, u1 + 15]] : [[17, u1 - 11.5], [u1 + 11.5, u2 - 1.5]]; for (const [a, b] of pads) { if (b - a < 5) continue; const P = (c) => strip(c, f, a, b, 0.60, 0.56, 0.45); fill(P, TPR, 0.52, 'm'); relief(1.25, 0.3, (c) => { P(c); c.fill(); }); relief(0.55, 0.9, (c) => { strip(c, f, a + 1.6, b - 1.6, 0.36, 0.34, 0.4); c.fill(); }); relief(-0.55, 0.12, (c) => { c.lineWidth = 0.55; for (let k = a + 4; k < b - 2; k += 4.2) { const w = f.rad(k / 1000) * 0.40; line(c, [MM(f.at((k - 1.6) / 1000, -w)), MM(f.at((k + 0.6) / 1000, 0)), MM(f.at((k - 1.6) / 1000, w))]); c.stroke(); } }); }
    }
    // knuckle guard: one moulded shell, a dome over every joint, cooling slots between
    const G = (c) => blob(c, guard()); fill((c) => { G(c); c.lineWidth = 5; c.strokeStyle = c === col ? BLACK : c === rgh ? '#e6e6e6' : '#f00'; c.stroke(); }, TPR, 0.60, 'm'); fill(G, TPR, 0.60, 'm');
    relief(1.6, 0.85, (c) => { G(c); c.fill(); }, false); relief(0.45, 0.4, (c) => { G(c); c.fill(); c.lineWidth = 5; c.stroke(); }); relief(1.9, 1.5, (c) => { for (const f of FINGERS) { strip(c, f, -9, 7.5, 0.60, 0.56, 0.45); c.fill(); } }); relief(-0.8, 0.18, (c) => { c.lineWidth = 0.8; for (const f of FINGERS) for (const k of [-5.6, -1.6, 2.4]) { const w = 0.0040; line(c, [MM(f.at((k - 1.2) / 1000, -w)), MM(f.at((k + 0.8) / 1000, 0)), MM(f.at((k - 1.2) / 1000, w))]); c.stroke(); } });
    stroke((c) => { blob(c, guard().map(([x, y]) => [x, y])); }, '#33342f', 0.5, null, 0.7);
    // back panel: shoulder seams, a pull tab and a woven tag
    const s1 = (c) => line(c, [[-3, 16], [14, 17], [38, 21], [58, 29], [72, 36]]), s2 = (c) => line(c, [[-3, -14], [18, -15], [44, -19], [66, -27]]); holes(s1); holes(s2); relief(-0.5, 0.35, (c) => { c.lineWidth = 0.9; s1(c); c.stroke(); s2(c); c.stroke(); });
    relief(0.55, 1.1, (c) => { c.lineWidth = 2.2; for (const [a, b, d] of [[[4, 10], [16, 11], [27, 9]], [[8, -7], [20, -6], [33, -9]], [[22, 3], [36, 2], [50, 5]], [[33, 27], [44, 32], [54, 38]], [[6, 22], [16, 26], [26, 30]]]) { line(c, [a, b, d]); c.stroke(); } }); // slack cloth
    const tag = (c) => { c.beginPath(); c.roundRect(17, -8, 22, 12, 1); }; fill(tag, '#2c2d28', 0.85); relief(0.5, 0.2, (c) => { tag(c); c.fill(); }); holes((c) => { c.beginPath(); c.roundRect(18, -7, 20, 10, 0.6); }, 0.35, [1.3, 0.7]); col.strokeStyle = '#8a8871'; col.lineWidth = 0.9; col.globalAlpha = 0.75; col.beginPath(); for (const k of [0, 1, 2]) { col.moveTo(23 + k * 3.4, -5); col.lineTo(26 + k * 3.4, -2); col.lineTo(23 + k * 3.4, 1); } col.stroke(); col.globalAlpha = 1;
  } else {
    for (const f of F) { const th = f === THUMB, e = tipU(f), s = th ? 8 : 6; const P = (c) => strip(c, f, s, e + 3, 0.74, 0.80, 0.0); fill(P, TAN, 0.74, 'g'); holes((c) => { for (const g of [-1, 1]) { c.moveTo(0, 0); } strip(c, f, th ? 22 : f.u[1] * 520, e - 2.2, 0.76, 0.80, 0.35); });
      const tip = (c) => strip(c, f, e - 19, e - 1.6, 0.66, 0.70, 0.5); fill(tip, f === THUMB || f === FINGERS[0] ? SUEDE : '#46433b', 0.78, 'g'); relief(0.5, 0.22, (c) => { tip(c); c.fill(); }); holes((c) => strip(c, f, e - 18, e - 2.6, 0.56, 0.60, 0.5));
      relief(-0.5, 0.45, (c) => { c.lineWidth = 0.9; for (const [u, k] of (th ? [[f.u[1] * 1000, 1], [f.u[2] * 1000, 1]] : [[f.u[1] * 1000 - 1.5, 1], [f.u[1] * 1000 + 1.6, 0.8], [f.u[2] * 1000, 0.9], [f.u[1] * 1000 * 0.5, 0.8]])) { const w = f.rad(u / 1000) * 0.68 * k; line(c, [MM(f.at(u / 1000, -w)), MM(f.at((u + 0.9) / 1000, 0)), MM(f.at(u / 1000, w))]); c.stroke(); } }, false); }
    const patch = (c) => blob(c, [[4, -8], [8, 12], [22, 26], [38, 44], [56, 52], [66, 44], [80, 38], [84, 24], [78, 12], [60, 6], [44, 2], [30, -8], [14, -14]]); fill(patch, SUEDE, 0.86, 'g'); relief(0.65, 0.25, (c) => { patch(c); c.fill(); }); holes(patch);
    const heel = [[[8, -20], [24, -17], [26, -36], [8, -34]], [[29, -17], [45, -15], [48, -37], [30, -37]], [[51, -15], [65, -15], [70, -37], [53, -38]]]; for (const h of heel) { const P = (c) => blob(c, h.flatMap((p, i) => { const n = h[(i + 1) % 4]; return [[p[0] * 0.85 + n[0] * 0.15, p[1] * 0.85 + n[1] * 0.15], [p[0] * 0.15 + n[0] * 0.85, p[1] * 0.15 + n[1] * 0.85]]; })); relief(1.3, 1.1, (c) => { P(c); c.fill(); }); holes(P); }
    relief(-0.8, 0.7, (c) => { c.lineWidth = 1.2; for (const L of [[[68, -34], [72, -14], [74, 8], [70, 24]], [[80, 38], [66, 22], [44, 0], [22, -6]], [[74, 34], [68, 10], [60, -10], [50, -24]]]) { line(c, L); c.stroke(); } });
  }
  // wrist: knitted gauntlet, webbing strap, tab
  fill((c) => { c.beginPath(); c.rect(-75, -60, 70, 120); }, '#31332a', 0.95); relief(0.4, 0.45, (c) => { c.lineWidth = 1.1; for (let y = -34; y < 34; y += 2.6) { c.beginPath(); c.moveTo(-72, y); c.lineTo(-6, y * 1.02); c.stroke(); } }, false); relief(0.8, 0.5, (c) => { c.lineWidth = 2.6; c.beginPath(); c.moveTo(-5.5, -60); c.lineTo(-5.5, 60); c.stroke(); });
  const strap = (c) => { c.beginPath(); c.rect(-31, -60, 21, 120); }; fill(strap, '#23241f', 0.88); relief(1.7, 0.3, (c) => { strap(c); c.fill(); }); for (const y of [-29.2, -11.8]) holes((c) => { c.beginPath(); c.moveTo(y, -60); c.lineTo(y, 60); }, 0.4, [1.7, 0.9]);
  if (back) { const tab = (c) => { c.beginPath(); c.roundRect(-33, -19, 25, 31, 4); }; fill(tab, TPR, 0.56, 'm'); relief(1.5, 0.35, (c) => { tab(c); c.fill(); }); relief(0.7, 0.25, (c) => { for (let i = 0; i < 5; i++) { c.beginPath(); c.roundRect(-29.5, -15 + i * 4.6, 18, 2.4, 1); c.fill(); } }); }
  // seams: a trough, then thread standing in it
  relief(-0.40, 0.5, (c) => { c.lineWidth = 1.3; c.setLineDash([]); for (const [p] of seams) { p(c); c.stroke(); } }, false); relief(0.34, 0, (c) => { for (const [p, w, d] of seams) { c.lineWidth = w + 0.1; c.setLineDash(d); p(c); c.stroke(); } }); for (const [p, w, d] of seams) { stroke(p, '#141511', w + 1.0, null, 0.28); stroke(p, back ? THREAD : TANTHREAD, w, d, 0.85); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = min(x / q, qw - 1.001), v = min(y / q, qh - 1.001), i = floor(u), j = floor(v), a = u - i, b = v - j, o = j * qw + i; R[y * W + x] += (soft[o] * (1 - a) + soft[o + 1] * a) * (1 - b) + (soft[o + qw] * (1 - a) + soft[o + qw + 1] * a) * b; }
  return { R, col: col.getImageData(0, 0, W, H).data, rgh: rgh.getImageData(0, 0, W, H).data, kind: kind.getImageData(0, 0, W, H).data };
}
const tex = (d, w, h, srgb) => { const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
export function gloveAtlas(mesh) {
  const A = new Uint8Array(W * H * 2 * 4), B = new Uint8Array(W * H * 2 * 4), hem = hemMask(mesh), S = [paint(0, hem), paint(1, hem)], big = noiseTab(3, [[5, 1], [11, 0.6], [23, 0.4]]), fine = noiseTab(4, [[41, 0.6], [97, 0.6]]);
  S.forEach(({ R, col, rgh, kind }, s) => {
    const wide = blur(R.slice(), W, H, 9), near = blur(R.slice(), W, H, 2, 1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = ((s ? H - 1 - y : 2 * H - 1 - y) * W + x) * 4, dx = (R[y * W + min(x + 1, W - 1)] - R[y * W + max(x - 1, 0)]) * PX / 2, dy = (R[max(y - 1, 0) * W + x] - R[min(y + 1, H - 1) * W + x]) * PX / 2, l = 1 / hypot(dx, dy, 1);
      const cav = cl(1 + (R[i] - wide[i]) * 0.55, 0.42, 1.08), ridge = cl((R[i] - near[i]) * 7), n = big[((y >> 1) & 255) * NZ + ((x >> 1) & 255)], m = fine[(y & 255) * NZ + (x & 255)], fab = kind[i * 4] / 255, lea = kind[i * 4 + 1] / 255, moul = 1 - max(fab, lea);
      // use: scuffed ridges on rubber, polished and darkened leather, dust in the folds of the cloth
      const wear = ridge * (0.5 + n) * (moul * 1.0 + lea * 0.55 + fab * 0.25), dirt = cl((wide[i] - R[i]) * 0.9 + n * 0.5 - 0.08, 0, 0.6), k = cav * (1 + n * (0.30 * lea + 0.20 * fab + 0.12 * moul) + m * 0.14);
      for (let c = 0; c < 3; c++) { let v = col[i * 4 + c] * k; v += (([122, 116, 100][c]) - v) * cl(wear * 0.55 + (moul * 0.05)); v += (([84, 74, 58][c]) - v) * dirt * 0.35; A[o + c] = cl(v, 0, 255); }
      A[o + 3] = cl(rgh[i * 4] / 255 + n * 0.10 + (moul ? wear * 0.25 + dirt * 0.3 : 0) - lea * cl(-n) * 0.25, 0.2, 1) * 255; B[o] = (0.5 - dx * l * 0.5) * 255; B[o + 1] = (0.5 - dy * l * 0.5) * 255; B[o + 2] = fab * 255; B[o + 3] = lea * 255;
    }
  });
  const relief = (x, y, s) => { const u = cl((x * 1000 - X0) * PX, 0, W - 2), v = cl((Y1 - y * 1000) * PX, 0, H - 2); return S[s].R[floor(v) * W + floor(u)] / 1000; };
  return { map: tex(A, W, 2 * H, true), normal: tex(B, W, 2 * H), relief, uv: (x, y, s) => [(x * 1000 - X0) / (X1 - X0), ((y * 1000 - Y0) / (Y1 - Y0)) * 0.5 + (s ? 0 : 0.5)] };
}
/* ---------- micro surface: R knit, G leather grain, B ripstop ---------- */
function micro() {
  const N = 256, d = new Uint8Array(N * N * 4), r = rng(9), pts = Array.from({ length: 150 }, () => [r() * N, r() * N]), h = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)], f = noiseTab(12, [[64, 1], [128, 0.8]]);
  const cell = 16, grid = Array.from({ length: cell * cell }, () => []); pts.forEach((p, i) => grid[floor(p[1] / N * cell) * cell + floor(p[0] / N * cell)].push(i));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = y * N + x, u = x / 16, v = y / 12, row = floor(v), a = (u + (row & 1) * 0.5) % 1 - 0.5, b = v - row - 0.5, st = abs(a) * 1.5 - b * 0.5; h[0][o] = cl(1 - (a * a * 6 + b * b * 2.6)) * 0.9 + f[o] * 0.25 - (st > 0.55 ? 0.2 : 0);
    let d1 = 1e9, d2 = 1e9; const gx = floor(x / N * cell), gy = floor(y / N * cell); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) for (const k of grid[((gy + j + cell) % cell) * cell + (gx + i + cell) % cell]) { let ex = abs(pts[k][0] - x), ey = abs(pts[k][1] - y); ex = min(ex, N - ex); ey = min(ey, N - ey); const e = hypot(ex, ey); if (e < d1) { d2 = d1; d1 = e; } else if (e < d2) d2 = e; } h[1][o] = sm((d2 - d1) / 7) * 0.8 + f[o] * 0.35;
    const tx = floor(x / 8), ty = floor(y / 8), p = (x / 8 - tx - 0.5) * 2, q = (y / 8 - ty - 0.5) * 2, up = (tx + ty) & 1, rip = (tx % 8 === 0 || ty % 8 === 0) ? 0.45 : 0; h[2][o] = (up ? 1 - p * p : 1 - q * q) * 0.6 + rip + f[o] * 0.2;
  }
  for (let i = 0; i < N * N; i++) { for (let c = 0; c < 3; c++) d[i * 4 + c] = cl(h[c][i] * 0.8 + 0.05) * 255; d[i * 4 + 3] = 255; } return tex(d, N, N);
}
const BUMP = /* glsl */`
vec3 microBump(vec3 vp, vec3 N, float h, vec2 dh, float fd){ vec3 sx = dFdx(vp), sy = dFdy(vp), r1 = cross(sy, N), r2 = cross(N, sx); float det = dot(sx, r1) * fd; vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * N - g); }`;
/** back and palm artwork meet at the edge of the hand: blended per pixel, or the triangles would show as teeth */
const HALVES = /* glsl */`vec4 halves(sampler2D t, vec2 uv){ vec2 p = vec2(uv.x, mod(uv.y, 0.5)); return mix(texture2D(t, p), texture2D(t, p + vec2(0.0, 0.5)), smoothstep(-0.10, 0.10, vBindN.z)); }
#define ATLAS(t, uv) halves(t, uv)`;
/** glove and sleeve share one shader; uTri 1 = micro surface from bind space (no UV stretch), 0 = from UV */
function cloth({ map, normal, tri, kinds, scale, depth, fuzz }) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, roughness: 1, metalness: 0, vertexColors: true, envMapIntensity: 0.9 }), u = { uMicro: { value: MICRO ??= micro() }, uScale: { value: scale }, uDepth: { value: depth }, uFuzz: { value: fuzz } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vBind, vBindN;`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvBind = position; vBindN = normal;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBind, vBindN; uniform sampler2D uMicro; uniform vec2 uScale; uniform vec3 uDepth, uFuzz;\n${BUMP}\n${tri ? HALVES : '#define ATLAS(t, uv) texture2D(t, uv)'}`)
      .replace('#include <map_fragment>', 'vec4 mT = ATLAS(map, vMapUv); diffuseColor.rgb *= mT.rgb;')
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * mT.a;`)
      .replace('#include <normal_fragment_maps>', `
        vec4 nT = ATLAS(normalMap, vNormalMapUv); vec2 nx = nT.xy * 2.0 - 1.0; normal = normalize(tbn * vec3(nx * normalScale, sqrt(max(0.05, 1.0 - dot(nx, nx)))));
        ${tri ? 'vec3 bn = abs(normalize(vBindN)); vec2 mu = bn.z > max(bn.x, bn.y) ? vBind.xy : bn.y > bn.x ? vBind.xz : vBind.zy;' : 'vec2 mu = vNormalMapUv * vec2(0.90, 1.0);'}
        vec2 muA = mu * uScale.x, muB = mu * uScale.y, ax = dFdx(vBind.xy) * 0.0; vec3 kd = ${kinds}; vec2 dA = vec2(0.0), gx = dFdx(muA), gy = dFdy(muA), hx = dFdx(muB), hy = dFdy(muB);
        ${tri ? 'gx = clamp(gx, -0.25, 0.25); gy = clamp(gy, -0.25, 0.25); hx = clamp(hx, -0.25, 0.25); hy = clamp(hy, -0.25, 0.25);' : ''}
        vec3 h0 = vec3(textureGrad(uMicro, muA, gx, gy).r, textureGrad(uMicro, muB, hx, hy).g, textureGrad(uMicro, muA, gx, gy).b);
        vec3 h1 = vec3(textureGrad(uMicro, muA + gx, gx, gy).r, textureGrad(uMicro, muB + hx, hx, hy).g, textureGrad(uMicro, muA + gx, gx, gy).b), h2 = vec3(textureGrad(uMicro, muA + gy, gx, gy).r, textureGrad(uMicro, muB + hy, hx, hy).g, textureGrad(uMicro, muA + gy, gx, gy).b);
        vec3 kw = kd * uDepth; normal = microBump(-vViewPosition, normal, 0.0, vec2(dot(h1 - h0, kw), dot(h2 - h0, kw)), faceDirection); diffuseColor.rgb *= 1.0 + dot(h0 - 0.5, kd * uFuzz);`)
      .replace('#include <opaque_fragment>', `float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0); outgoingLight += diffuseColor.rgb * rimF * reflectedLight.indirectDiffuse * 0.0 + rimF * 0.22 * (nT.b) * (reflectedLight.indirectDiffuse + reflectedLight.directDiffuse);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `hands-${tri}`; return m;
}
let MICRO = null;
export const gloveMaterial = (a) => cloth({ map: a.map, normal: a.normal, tri: 1, kinds: 'vec3(nT.b, nT.a, 0.0)', scale: new THREE.Vector2(1 / 0.0145, 1 / 0.021), depth: new THREE.Vector3(0.00030, 0.00026, 0), fuzz: new THREE.Vector3(0.45, 0.30, 0) });
export const sleeveMaterial = (a) => cloth({ map: a.map, normal: a.normal, tri: 0, kinds: 'vec3(0.0, 0.0, 1.0)', scale: new THREE.Vector2(16, 16), depth: new THREE.Vector3(0, 0, 0.00020), fuzz: new THREE.Vector3(0, 0, 0.30) });
