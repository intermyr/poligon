/**
 * First-person hands: gloves, sleeves, watch. createHands(ctx) -> {group, update(dt, L, R)}; L/R come from viewmodel.updateHands.
 * hands-rig.js   skeleton, glove mesh, weights     hands-skin.js  glove artwork, cloth shader
 * hands-grasp.js solves a grip against the gun     hands-arm.js   sleeve, watch
 * Bones are not in the scene graph: their matrixWorld holds the final skin matrix relative to the camera, which keeps float precision far from the origin.
 */
import * as THREE from 'three';
import { BONE, FORE, UPPER, POSE_N, meshHand, weigh, packWeights, pose } from './hands-rig.js';
import { gloveAtlas, gloveMaterial, sleeveMaterial } from './hands-skin.js';
import { sleeveAtlas, sleeveGeometry, armWeights, watch } from './hands-arm.js';
import { Field, Contact, POSES, solveGrip, capsulesOf } from './hands-grasp.js';
import { clamp, lerp } from '../core/math.js';
const { PI, sin, cos, exp, min, max, abs, acos, atan2, sqrt } = Math, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const MX = new THREE.Matrix4().makeScale(-1, 1, 1), MY = new THREE.Matrix4().makeScale(1, -1, 1);
let SHARED = null;
/** geometry and textures are made once per page */
function shared() {
  if (SHARED) return SHARED; const m = meshHand(), atlas = gloveAtlas(m), N = m.pos.length / 3, T = m.index.length / 3, P = [], Nn = [], U = [], C = [], W = [], w0 = [], idx = [], copy = [new Int32Array(N).fill(-1), new Int32Array(N).fill(-1)];
  for (let i = 0; i < N; i++) w0.push(weigh(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2], m.thumb[i]));
  // every triangle belongs to the back or to the palm half of the atlas; vertices on the border are doubled
  for (let t = 0; t < T; t++) { const a = [m.index[t * 3], m.index[t * 3 + 1], m.index[t * 3 + 2]], s = m.nor[a[0] * 3 + 2] + m.nor[a[1] * 3 + 2] + m.nor[a[2] * 3 + 2] > 0 ? 0 : 1; for (const i of a) { if (copy[s][i] < 0) { copy[s][i] = P.length / 3; const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2], n = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]], h = atlas.relief(x, y, s) * sm((abs(n[2]) - 0.12) / 0.4) + (x < -0.0085 && x > -0.0325 ? 0.0017 * (1 - sm((abs(n[2]) - 0.12) / 0.4)) : 0); P.push(x + n[0] * h, y + n[1] * h, z + n[2] * h); Nn.push(...n); U.push(...atlas.uv(x, y, s)); C.push(m.ao[i], m.ao[i], m.ao[i]); W.push(w0[i]); } idx.push(copy[s][i]); } }
  const geo = (pos, nor, uv, col, ws, index, flip) => { const g = new THREE.BufferGeometry(), n = pos.length / 3, p = Float32Array.from(pos), q = Float32Array.from(nor), ix = Uint32Array.from(index); if (flip) { for (let i = 1; i < p.length; i += 3) { p[i] *= -1; q[i] *= -1; } for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } const { I, V: w } = packWeights(ws, n); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return g; };
  const sl = [true, false].map((f) => { const s = sleeveGeometry(f); return geo(s.pos, s.nor, s.uv, s.col, s.ws, s.idx, false); }), w = watch();
  return (SHARED = { glove: [geo(P, Nn, U, C, W, idx, true), geo(P, Nn, U, C, W, idx, false)], sleeve: sl, gloveMat: gloveMaterial(atlas), sleeveMat: sleeveMaterial(sleeveAtlas()), watch: w });
}

/* ---------- a gun as something to hold ---------- */
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), m3 = new THREE.Matrix4();
function restToRoot(o, model, out) { out.identity(); const rest = new Map(Object.entries(model.parts).map(([k, g]) => [g, model.rest[k]])); for (let n = o; n && n !== model.root; n = n.parent) { const r = rest.get(n); if (r) m1.compose(r.p, r.q, n.scale); else m1.compose(n.position, n.quaternion, n.scale); out.premultiply(m1); } return out; }
const partOf = (o, model) => { const g = new Map(Object.entries(model.parts).map(([k, v]) => [v, k])); for (let n = o; n && n !== model.root; n = n.parent) if (g.has(n)) return g.get(n); return null; };
const SOLVED = new Map(); // by gun and shape-relevant loadout: swapping guns back and forth or repainting one costs nothing
class Grips { // solved grips of the current gun
  constructor(model) { this.model = model; const { finish, wear, ammo, optic, muzzle, ...L } = model.stats?.loadout ?? {}, key = `${model.id}|${JSON.stringify(L)}`; this.map = SOLVED.get(key) ?? new Map(); SOLVED.delete(key); SOLVED.set(key, this.map); if (SOLVED.size > 40) SOLVED.delete(SOLVED.keys().next().value); this.meshes = []; model.root.updateMatrixWorld(true); model.root.traverse((o) => { if (o.isMesh && o.geometry?.attributes.position && !o.userData.decal && !o.isInstancedMesh) this.meshes.push([o, restToRoot(o, model, new THREE.Matrix4()), partOf(o, model)]); }); }
  field(A, left, only, skip, half = 0.088) { const e = A.elements, f = new Field([e[12], e[13], e[14]], [half, half, half], 0.0034), t = new THREE.Matrix4(); for (const [o, m, part] of this.meshes) { if (only ? part !== only : skip?.has(part)) continue; let vis = true; for (let n = o; n && n !== this.model.root; n = n.parent) if (n.userData.hidden) vis = false; if (vis) f.add(o.geometry, left ? t.multiplyMatrices(MX, m) : m); } return f.finish(); }
  trigger() { if (this.tr !== undefined) return this.tr; const b = new THREE.Box3(), t = new THREE.Box3(), M = this.model; for (const [o, m, part] of this.meshes) if (part === 'trigger') { o.geometry.computeBoundingBox(); t.copy(o.geometry.boundingBox).applyMatrix4(m); b.union(t); } let side = 0.012; const y = b.isEmpty() ? -0.028 : lerp(b.min.y, b.max.y, 0.0) + 0.0095, mo = M.motion?.trigger?.r?.[0] ?? 12; const p = V(0, y, 0); if (!b.isEmpty()) p.z = clamp(b.min.z + 0.004, -0.006, 0.008); return (this.tr = { p, side, pull: clamp(abs(mo) * PI / 180 * 0.022, 0.002, 0.008) }); }
  /** a spot just outside the selector lever on the thumb's side of the gun, or null */
  selector() { const b = new THREE.Box3(), t = new THREE.Box3(); for (const [o, m, part] of this.meshes) if (part === 'selector') { o.geometry.computeBoundingBox(); b.union(t.copy(o.geometry.boundingBox).applyMatrix4(m)); } return b.isEmpty() || b.min.x > -0.006 ? null : V(b.min.x - 0.008, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2); }
  get(name, side, anchor, posed) {
    const M = this.model, ud = anchor.userData, ps = posed ?? ud.pose ?? 'handguard', key = `${side}:${name}:${ps}`; let s = this.map.get(key); if (s) return s; const left = side === 'L', A = restToRoot(anchor, M, new THREE.Matrix4()); if (left) A.premultiply(MX).multiply(MX);
    const own = partOf(anchor, M), loose = own && !['body', 'handguard', 'barrel', 'upper', 'lower', 'stock', 'grip', 'frame'].includes(own) && ['mag', 'charge', 'bolt', 'pinch'].includes(ps); let caps = null;
    if (ps === 'support') { const r = this.get('gripR', 'R', M.anchors.gripR), X = restToRoot(M.anchors.gripR, M, new THREE.Matrix4()).multiply(r.hand).premultiply(MX); caps = capsulesOf(r.v, X); }
    const C = new Contact(this.field(A, left, loose ? own : null, loose ? null : new Set(['trigger', 'shell', 'round', 'mag2'])), caps); s = solveGrip(A, { pose: ps, radius: ud.radius, C, trigger: side === 'R' ? this.trigger() : null, selector: side === 'R' ? this.selector() : null, sidearm: M.spec.sidearm }); this.map.set(key, s); return s;
  }
}
/* ---------- runtime ---------- */
const SHOULDER = V(0.19, -0.255, 0.10);
export function createHands(ctx) {
  const S = shared(), group = new THREE.Group(); group.name = 'hands'; let grips = null, last = null;
  const mk = (i) => {
    const bones = Array.from({ length: BONE.count }, () => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; }), sk = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), id = new THREE.Matrix4(), meshes = [[S.glove[i], S.gloveMat], [S.sleeve[i], S.sleeveMat]]; if (!i) meshes.push([S.watch.geo, S.watch.mat]);
    for (const [g, m] of meshes) { const o = new THREE.SkinnedMesh(g, m); o.bindMode = THREE.DetachedBindMode; o.bind(sk, id); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.layers.set(1); group.add(o); }
    return { left: !i, side: i ? 'R' : 'L', bones, K: bones.map(() => new THREE.Matrix4()), v: new Float32Array(POSE_N), goal: new Float32Array(POSE_N), fresh: true, on: 0, H: new THREE.Matrix4(), off: 0, offP: V(), offQ: new THREE.Quaternion(), rawP: V(), endP: V(), endQ: new THREE.Quaternion() };
  }, arms = [mk(0), mk(1)];
  /** solve every grip the clips will ask for while the gun is still being loaded, so nothing hitches in play */
  const setModel = (m) => { grips = m ? prepare(m) : null; last = m; };
  function prepare(m) {
    const grips = new Grips(m), want = new Map([['R:gripR', ['R', 'gripR']]]);
    for (const c of Object.values(m.clips ?? {})) for (const [k, sd] of [['handL', 'L'], ['handR', 'R']]) for (const [, n] of c[k]?.at ?? []) if (n !== 'gripL' && m.anchors[n]) want.set(`${sd}:${n}`, [sd, n]);
    if (m.gripL) try { grips.get('gripL', 'L', m.gripL); } catch (e) { console.warn('[hands] gripL', e); } for (const [sd, n] of want.values()) try { grips.get(n, sd, m.anchors[n]); } catch (e) { console.warn('[hands]', n, e); }
    return grips;
  }
  ctx.bus?.on?.('weapon:model', ({ model }) => setModel(model));
  // free hands: rotation of the hand in camera space, right-handed (fingers, thumb side, back)
  const FREEQ = new THREE.Quaternion(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qd = new THREE.Quaternion(), qr = new THREE.Quaternion(), pa = V(), pb = V(), p0 = V(), pd = V(), s1 = V(), F = V(), T = V(), Dz = V(), E = V(), W = V(), Sh = V(), d = V(), fore = V(), up = V(), cam = V(), camQ = new THREE.Quaternion(), aP = V(), aQ = new THREE.Quaternion(), bP = V(), bQ = new THREE.Quaternion(), t1 = V(), t2 = V(), t3 = V(), B = new THREE.Matrix4();
  { const f = V(-0.25, 0.10, -0.96).normalize(), t = V(-0.62, 0.72, 0.24); t.addScaledVector(f, -t.dot(f)).normalize(); FREEQ.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, t, V().crossVectors(f, t))); }
  const EU = new THREE.Euler(), REST = solveGrip(new THREE.Matrix4(), { pose: 'open', C: new Contact(null) }).v, REACH = REST.slice(); for (let i = 0; i < 4; i++) { REACH[2 + i * 4] = 6 + i * 3; REACH[3 + i * 4] = 16 + i * 3; REACH[4 + i * 4] = 10; }
  const vm = () => ctx.viewmodel, CUT = 0.17; // s to carry a hand over a jump between two clips
  // Life in the hands. LAG: how late each finger (index..pinky, thumb) follows in a reach; of(i): finger that pose entry i belongs to
  const LAG = [0, 0.05, 0.10, 0.15, 0.03], RATE = [27, 25, 23, 21, 24], of = (i) => (i ? min((i - 1) >> 2, 4) : 1), ramp = (x, a, b) => sm((x - a) / (b - a)); let shot = 0, time = 0;
  ctx.bus?.on?.('weapon:fire', () => { shot = 1; });
  /** hand frame (world, bind axes of this side) and pose for one end of the blend. a* = plain anchor pose in the world */
  const end = (A, name, u, posed, outP, outQ, aPos, aQuat) => {
    const M = vm().model, free = vm().FREE?.[name]; if (free) {
      m2.compose(aPos.set(free.p[0], free.p[1], free.p[2]), aQuat.setFromEuler(EU.set(free.r[0] * PI / 180, free.r[1] * PI / 180, free.r[2] * PI / 180)), s1.set(1, 1, 1)).premultiply(ctx.camera.matrixWorld).decompose(aPos, aQuat, s1); outP.set(free.p[0], free.p[1], free.p[2]).add(t1.set(A.left ? -0.02 : 0.02, -0.03, 0.05)).applyMatrix4(ctx.camera.matrixWorld);
      m2.makeRotationFromQuaternion(FREEQ); if (A.left) m2.premultiply(MX).multiply(MY); outQ.setFromRotationMatrix(m2).premultiply(camQ); return REST; }
    const an = (name === 'gripL' ? M.gripL : M.anchors[name]) ?? M.anchors[A.left ? 'gripL' : 'gripR'], s = grips.get(name, A.side, an, posed); m2.copy(s.hand); if (A.left) m2.premultiply(MX).multiply(MY); m3.multiplyMatrices(an.matrixWorld, m2).decompose(outP, outQ, s1); an.matrixWorld.decompose(aPos, aQuat, s1); return s;
  };
  /** bone i: X axis, Y hint, and the bind-space x that lands on O */
  const put = (b, i, X, Y, O, at) => { t2.copy(Y).addScaledVector(X, -Y.dot(X)).normalize(); t3.crossVectors(X, t2); B.makeBasis(X, t2, t3); t1.set(at, 0, 0).applyMatrix4(B); B.setPosition(O.x - cam.x - t1.x, O.y - cam.y - t1.y, O.z - cam.z - t1.z); b[i].matrixWorld.copy(B); }, twist = (tw) => s1.copy(Dz).applyAxisAngle(fore, tw);
  /** a hand at rest on the gun: shots squeeze it, the thumb works the selector, fingers ease and take hold again now and then */
  function alive(A, h, s, fix, dt) {
    const p = vm().player, held = s.v && !vm().FREE?.[h.to]; if (!held) return;
    for (let i = 0; i < 4; i++) { const o = 2 + i * 4; if (!A.left && !i) continue; const ease = 0.7 + 0.7 * sin(time * (0.9 + i * 0.17) + i * 1.9 + (A.left ? 2 : 0)), e = shot * (A.left ? 1.6 : 2.2); fix[o] += e * 0.4 - ease * 0.5; fix[o + 1] += e - ease; fix[o + 2] += e * 0.6 - ease * 0.6; }
    fix[21] += shot * 4; fix[18] += sin(time * 0.8 + (A.left ? 1 : 0)) * 0.8;
    // regrip: only a quiet hand does it
    A.next ??= 4 + Math.random() * 5; if (p?.clip || shot > 0.05 || h.onTrigger || (ctx.handling?.ads ?? 0) > 0.2) { A.next = max(A.next, 2.5); A.re = 0; } else if ((A.next -= dt) < 0) { A.re = 1e-4; A.next = 6 + Math.random() * 8; }
    if (A.re) { A.re += dt / 0.75; if (A.re > 1.5) A.re = 0; else for (let i = A.left ? 0 : 2; i < 4; i++) { const w = sin(PI * clamp(A.re * 1.1 - i * 0.13)), o = 2 + i * 4; fix[o] -= 5 * w; fix[o + 1] -= 9 * w; fix[o + 2] -= 4 * w; } }
    if (!A.left && p?.name === 'fireMode' && p.clip) { const u = clamp(p.t / p.clip.duration), w = ramp(u, 0, 0.24) * (1 - ramp(u, 0.55, 1)); if (s.vSel) for (let i = 17; i < 22; i++) fix[i] = lerp(fix[i], s.vSel[i], w); else { fix[2] -= 10 * w; fix[1] += 5 * w; } }
  }
  function arm(A, h, dt) {
    const snap = ctx.viewer || A.fresh || dt > 0.2, k = h.from === h.to ? 1 : clamp(h.blend), natural = h.data?.pose ?? 'handguard', posed = h.pose !== natural ? h.pose : undefined;
    const sa = end(A, h.from, h, posed, pa, qa, aP, aQ), sb = h.from === h.to ? sa : end(A, h.to, h, posed, pb, qb, bP, bQ); if (sb === sa && h.from === h.to) { pb.copy(pa); qb.copy(qa); bP.copy(aP); bQ.copy(aQ); }
    const va = sa.v ?? sa, vb = sb.v ?? sb, moving = h.from !== h.to, mid = moving ? sin(PI * k) : 0, fix = A.fixed ??= new Float32Array(POSE_N);
    // a reach: let go finger by finger, travel in the shape of the next grip but opened, close from the index down
    for (let i = 0; i < POSE_N; i++) { if (!moving) { fix[i] = va[i]; continue; } const g = LAG[of(i)], pre = lerp(vb[i], REACH[i], 0.62); fix[i] = lerp(lerp(va[i], pre, ramp(k, g, g + 0.36)), vb[i], ramp(k, 0.50 + g, 0.84 + g)); }
    // trigger finger
    if (sb.vOn) { const on = h.onTrigger ? 1 : 0; A.on = snap ? on : A.on + (on - A.on) * (1 - exp(-20 * dt)); for (let i = 1; i < 5; i++) fix[i] = lerp(fix[i], lerp(sb.vOn[i], sb.vPull[i], clamp(h.trigger)), A.on * (h.from === h.to ? 1 : k)); }
    if (!moving && !snap) alive(A, h, sb, fix, dt);
    for (let i = 0; i < POSE_N; i++) A.v[i] += (fix[i] - A.v[i]) * (snap ? 1 : 1 - exp(-RATE[of(i)] * dt));
    // hand frame between the two ends, bowed outwards, plus whatever the clip added on top of the plain anchor blend
    pa.lerp(pb, k); qa.slerp(qb, k); if (mid) pa.addScaledVector(t1.set(0, 0, 1).applyQuaternion(qa), 0.025 * mid); aP.lerp(bP, k); aQ.slerp(bQ, k); h.matrix.decompose(pd, qd, s1); qr.copy(qd).multiply(aQ.invert()); pa.sub(aP).applyQuaternion(qr).add(pd); qa.premultiply(qr);
    // Clips do not always start where the last one left the hand. Where it was, seen from the camera, fades into where it should be.
    q.copy(camQ).invert(); t1.copy(pa).sub(cam).applyQuaternion(q); qb.copy(q).multiply(qa);
    if (snap) A.off = 0; else if (h.cut || t1.distanceTo(A.rawP) > 0.05 + 4.5 * dt) { A.offP.subVectors(A.endP, t1); A.offQ.copy(A.endQ).multiply(qd.copy(qb).invert()); A.off = 1; }
    A.rawP.copy(t1); if (A.off > 0) { A.off = max(0, A.off - dt / CUT); const w = sm(A.off); t1.addScaledVector(A.offP, w); qb.premultiply(qd.identity().slerp(A.offQ, w)); pa.copy(t1).applyQuaternion(camQ).add(cam); qa.copy(camQ).multiply(qb); } A.endP.copy(t1); A.endQ.copy(qb);
    // a hand in flight trails its wrist: the fingers hang back against the way it goes
    A.vel ??= V(); A.was ??= V(); if (snap) A.vel.set(0, 0, 0); else A.vel.lerp(t2.subVectors(t1, A.was).divideScalar(max(dt, 1e-3)), 1 - exp(-16 * dt)); A.was.copy(t1);
    if (mid && !snap) { F.set(1, 0, 0).applyQuaternion(qb); d.crossVectors(A.vel, F); const w = d.length(); if (w > 1e-3) qa.premultiply(q.setFromAxisAngle(d.divideScalar(w).applyQuaternion(camQ), min(w * 0.22, 0.38) * mid)); }
    A.H.compose(pa, qa, s1.set(1, 1, 1)); W.copy(pa);
    // --- arm. The elbow hangs off a resting spot beside the ribs and gives way to spare the wrist; the upper arm just joins it to the shoulder, out of sight
    F.set(1, 0, 0).applyQuaternion(qa); T.set(0, A.left ? -1 : 1, 0).applyQuaternion(qa); const sg = A.left ? -1 : 1; t1.copy(W).sub(cam).applyQuaternion(q.copy(camQ).invert());
    const reach = clamp((-t1.z - 0.15) / 0.45); E.set(sg * lerp(0.215, 0.235, reach), lerp(-0.47, -0.40, reach), lerp(0.13, -0.14, reach)); fore.subVectors(t1, E).normalize(); t2.copy(F).applyQuaternion(q); const bend = acos(clamp(fore.dot(t2), -1, 1));
    if (bend > 0.05) { d.crossVectors(fore, t2).normalize(); fore.applyAxisAngle(d, min(bend * 0.52, 0.75)); } fore.y = max(fore.y, 0.20); fore.z = min(fore.z, -0.12); fore.normalize();
    // the forearm has weight: it swings after the wrist (recoil, turns, reaches) and settles
    A.fore ??= V().copy(fore); A.fv ??= V(); if (snap) { A.fore.copy(fore); A.fv.set(0, 0, 0); } else for (let n = Math.ceil(dt / 0.006), s = dt / n; n > 0; n--) { A.fv.addScaledVector(d.subVectors(fore, A.fore), 420 * s).multiplyScalar(exp(-27 * s)); A.fore.addScaledVector(A.fv, s); } fore.copy(A.fore).normalize();
    E.copy(t1).addScaledVector(fore, -FORE); Sh.copy(SHOULDER); Sh.x *= sg; Sh.z = max(Sh.z, E.z + 0.12); Sh.y = min(Sh.y, E.y + 0.10); E.applyQuaternion(camQ).add(cam); Sh.applyQuaternion(camQ).add(cam); fore.applyQuaternion(camQ);
    // --- bones, relative to the camera
    const b = A.bones;
    up.subVectors(E, Sh); const stretch = max(1, up.length() / UPPER); up.normalize(); const flex = Dz.set(0, 1, 0.2).applyQuaternion(camQ); flex.addScaledVector(fore, -flex.dot(fore)).normalize().multiplyScalar(sg); // thumb up = neutral forearm
    // roll of the wrist over the forearm. It means nothing while the hand is bent square to the arm, so it holds its last value there
    const Ty = t1.set(0, 1, 0).applyQuaternion(qa); Ty.addScaledVector(fore, -Ty.dot(fore)); const sure = snap ? 1 : sm((Ty.length() - 0.2) / 0.35); if (Ty.lengthSq() < 1e-4) Ty.copy(flex); Ty.normalize(); let tw = atan2(s1.crossVectors(flex, Ty).dot(fore), flex.dot(Ty));
    if (snap || A.tw === undefined) A.tw = tw; else { while (tw - A.tw > PI) tw -= 2 * PI; while (tw - A.tw < -PI) tw += 2 * PI; if (abs(tw) > PI + 0.6) tw -= Math.sign(tw) * 2 * PI; const m = 14 * dt; A.tw += clamp((tw - A.tw) * sure, -m, m); }
    put(b, BONE.fore2, fore, twist(A.tw * 0.97), W, 0); put(b, BONE.fore1, fore, twist(A.tw * 0.52), W, 0); put(b, BONE.fore0, fore, twist(A.tw * 0.12), W, 0); put(b, BONE.upper, up, twist(0), E, -FORE); m1.makeScale(stretch, 1, 1).setPosition(-FORE * (1 - stretch), 0, 0); b[BONE.upper].matrixWorld.multiply(m1); pd.copy(up).add(fore).normalize(); put(b, BONE.elbow, pd, twist(0), E, -FORE);
    // wrist helper: halfway between forearm and hand
    qb.setFromRotationMatrix(b[BONE.fore2].matrixWorld).slerp(qa, 0.5); b[BONE.wrist].matrixWorld.compose(t1.subVectors(W, cam), qb, s1.set(1.03, 1.03, 1.03));
    pose(A.v, A.K); B.copy(A.H).setPosition(W.x - cam.x, W.y - cam.y, W.z - cam.z); for (let i = BONE.hand; i < BONE.count; i++) { const m = b[i].matrixWorld; m.copy(A.K[i]); if (A.left) { const e = m.elements; e[1] *= -1; e[4] *= -1; e[6] *= -1; e[9] *= -1; e[13] *= -1; } m.premultiply(B); } A.fresh = false;
  }
  group.traverse((o) => o.layers.set(1));
  return { group, arms, POSES, prepare, get grips() { return grips; }, update(dt, l, r) { const m = vm()?.model; if (!m) return; if (m !== last) setModel(m); ctx.camera.matrixWorld.decompose(cam, camQ, s1); group.position.copy(cam); group.updateMatrixWorld(true); shot *= exp(-13 * dt); time += dt; arm(arms[0], l, dt); arm(arms[1], r, dt); } };
}
