/**
 * Remote player: one skinned mesh (one draw call) + one gun mesh, posed analytically every frame. All maths runs in "root space":
 * world axes, origin at the player's feet. Bones are plain matrices written straight into the skeleton, no scene graph walk, no allocations.
 */
import * as THREE from 'three';
import { clamp, lerp, damp, smooth, invLerp } from '../core/math.js';
import { materials } from './avatar-kit.js';
import { bodyGeometry, HIT, JOINT, LEN, PALM, BONES, PELVIS, SPINE, CHEST, HEAD, UPPER, FORE, HAND, THIGH, SHIN, FOOT } from './avatar-body.js';
import { gunGeometry, GUNS } from './avatar-guns.js';
import { loadSoldiers, soldier, soldierMaterial } from './soldier.js';
import { TEAMS } from './team.js';
import { createGait } from './gait.js';
import { createRagdoll } from './ragdoll.js';

const PI = Math.PI, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), RX = V(1, 0, 0), RY = V(0, 1, 0), RZ = V(0, 0, 1), ONE = V(1, 1, 1);
const wrap = (a) => a - 2 * PI * Math.round(a / (2 * PI)), frac = (x) => x - Math.floor(x), FAR = 26, LEG = LEN.thigh + LEN.shin, ARM = LEN.upper + LEN.fore, HIT_LAYER = 31;
// scratch, shared by all avatars: setPose is synchronous
const qAim = Q(), qYaw = Q(), qHip = Q(), qSpine = Q(), qChest = Q(), qHead = Q(), qGun = Q(), qa = Q(), qb = Q(), qc = Q(), H = V(), pS = V(), pC = V(), pN = V(), eye = V(), pGun = V(), pole = V(), a = V(), b = V(), c = V(), d = V(), X = V(), Y = V(), Z = V(), end = V(), mid = V(), m4 = new THREE.Matrix4();
const sh = [V(), V()], wrist = [V(), V()], ankle = [V(), V()], qHand = [Q(), Q()], qFoot = [Q(), Q()], home = V(), land = V();
/** hand frame for a grip: w points from the palm to the wrist, thumb along the bar; bind pose has them at +Y and -Z */
const grip = (w, thumb) => { const y = V(...w).normalize(), z = V(...thumb).negate(); z.addScaledVector(y, -z.dot(y)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(y, z), y, z)); };
const GRIP_R = grip([0.30, -0.30, 0.90], [0.05, 0.93, -0.36]), GRIP_L = grip([-0.42, -0.62, 0.66], [0.10, 0.12, -1]), GRIP_L2 = grip([-0.62, -0.36, 0.70], [0.1, 0.80, -0.6]), GRIP_MAG = grip([-0.45, -0.75, 0.5], [0, 0.35, -0.9]);
const PALMS = [V(...PALM(1)), V(...PALM(-1))];
let glare = null;
const glares = () => { if (glare) return glare; const S = 64, px = new Uint8Array(S * S * 4); for (let i = 0; i < S * S; i++) { const r = Math.hypot((i % S) - 31.5, (i / S | 0) - 31.5) / 31.5, v = 255 * Math.max(0, 1 - r) ** 5; px.set([v, v, v, 255], i * 4); } const map = new THREE.DataTexture(px, S, S); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const mk = (r, g, b) => { const m = new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); m.color.setRGB(r, g, b); return m; }; return glare = { light: mk(10, 9.4, 8.2), laser: mk(9, 0.25, 0.15) }; };

/** Build and compile everything once, off screen; await it when joining so that the first player in sight costs nothing. */
export async function warmAvatars(ctx) {
  await loadSoldiers().catch((e) => console.warn('[net] soldier models', e)); // without them everybody is the plain figure
  for (const team of TEAMS) { const s = soldier(team); if (s) for (const k of ['color', 'orm', 'normal']) ctx.renderer.initTexture(s[k]); }
  const all = TEAMS.map((team) => createAvatar(ctx, { team })); for (const t of all.slice(1)) { t.root.visible = false; }
  const t = all[0], r = ctx.renderer, rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), keep = r.getRenderTarget(); for (const id in GUNS) gunGeometry(id);
  try { const cp = ctx.camera.position; t.setPose({ x: cp.x, y: cp.y - 60, z: cp.z, yaw: 0, pitch: 0, light: true, alive: true, grounded: true, weapon: 'm4a1' }, 0.016); t.body.frustumCulled = t.gun.frustumCulled = false; t.root.visible = false;
    r.setRenderTarget(rt); t.root.visible = true; const job = r.compileAsync(t.root, ctx.camera, ctx.scene); r.setRenderTarget(keep); t.root.visible = false; await Promise.race([job, new Promise((f) => setTimeout(f, 4000))]);
    t.root.visible = true; await new Promise((f) => setTimeout(f, 120)); // drawn for a few frames under the ground: uploads buffers and builds the shadow variants
  } finally { r.setRenderTarget(keep); rt.dispose(); for (const a of all) a.dispose(); }
}

let born = 0;
export function createAvatar(ctx, { color = '#b5651d', team = 'a', hitboxesOnly = false } = {}) {
  const ground = ctx.world.groundHeight, root = new THREE.Group(); root.name = 'avatar';
  // The server uses the identical pose solver, without skins, textures or gun geometry.
  const M = hitboxesOnly ? null : materials(ctx.map?.cover), man = hitboxesOnly ? null : soldier(team), src = hitboxesOnly || man ? null : bodyGeometry(), skin = man ? soldierMaterial(man, ctx.map?.cover) : M?.body;
  let geo, body, spark, gun = new THREE.Object3D(), skel = { boneMatrices: new Float32Array(BONES * 16) };
  if (!hitboxesOnly) {
    if (man) geo = man.near; else { geo = new THREE.BufferGeometry(); for (const k in src.geometry.attributes) geo.setAttribute(k, k === 'color' ? src.geometry.attributes[k].clone() : src.geometry.attributes[k]); geo.setIndex(src.geometry.index); geo.boundingSphere = src.geometry.boundingSphere; }
    body = new THREE.SkinnedMesh(geo, skin); skel = new THREE.Skeleton(Array.from({ length: BONES }, () => new THREE.Bone())); skel.computeBoneTexture(); skel.update = () => {}; // matrices are written by setPose
    body.bindMode = THREE.DetachedBindMode; body.bind(skel, new THREE.Matrix4()); body.boundingSphere = geo.boundingSphere; body.castShadow = body.receiveShadow = true;
    gun = new THREE.Mesh(gunGeometry('m4a1'), M.gun); gun.castShadow = gun.receiveShadow = true; spark = new THREE.Sprite(glares().light); spark.visible = false; root.add(body, gun, spark); ctx.scene.add(root);
  }
  const hitMat = M?.body ?? new THREE.MeshBasicMaterial(), hitboxes = HIT.map((h) => { const m = new THREE.Mesh(h.geometry, hitMat); m.userData.zone = h.zone; m.userData.part = h.part; m.userData.bone = h.bone; m.layers.set(HIT_LAYER); m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.name = 'hitbox'; root.add(m); return m; }); // on a layer no camera draws; rays test all layers

  let id = 'm4a1', gd = GUNS.m4a1, first = true, bodyYaw = 0, crouch = 0, prone = 0, air = 0, vault = 0, sprint = 0, ads = 0, reload = 0, reloadT = 0, away = 0, move = 0, phase = 0, speed = 0, vx = 0, vz = 0, time = (born++ % 16) * 7.3, recoil = 0, pump = 1, flP = 0, flR = 0, turn = 0, lx = 0, lz = 0, base = 0, baseX = 0, baseY = 0, baseZ = 0, tail = 0, tailX = 1e9, tailZ = 0, bed = 0;
  let dead = false, sawDead = false, grace = 0, doll = null, hitAt = 0.7, py0 = 0, vy = 0, ax = 0, az = 0, sink = 0, sinkV = 0, gunYaw = 0, gunYawV = 0, gunPitch = 0, gunPitchV = 0, lastYaw = 0, lastPitch = 0, drop0 = 0, dropV = 0, aloft = false, brake = 0, hot = 0, walking = false;
  const push = V(), dp = V(), dv = V(), dav = V(), wall = { n: V(), d: 0 }, gait = createGait(), NONE = new Float32Array(9);
  const feet = [0, 1].map(() => ({ x: 0, y: 0, z: 0, yaw: 0, u: -1, u0: 0, sx: 0, sy: 0, sz: 0, syaw: 0, ty: 0, lift: 0, pitch: 0 }));
  const pos = root.position; let onTerrain = true;
  const rel = (x, z) => (onTerrain ? clamp(ground(x, z) - pos.y, -0.6, 0.6) : 0);

  /** A standing foot over the edge of a stair rests on the step the body is on; on a slope the middle is half way down. */
  const stairs = !!ctx.map?.plan, rest = (x, z) => { const r = rel(x, z); if (!stairs || r > -0.1) return r; return Math.abs(rel((x + pos.x) / 2, (z + pos.z) / 2) - r / 2) > -0.25 * r ? -0.05 : r; };
  /** how far a lying body must rise for nothing of it to sink into steps */
  function bedding(sy, cy) { let m = 0; for (let i = 0; i < 6; i++) { const s = i * 0.26; for (let k = -1; k < 2; k += 2) m = Math.max(m, rel(pos.x + sy * s + cy * 0.2 * k, pos.z + cy * s - sy * 0.2 * k) - tail * s / 1.3); } return Math.min(m, 0.32); }

  // ---------------------------------------------------------------- bones
  function put(i, x, y, z, p) { // basis columns + joint position
    const e = skel.boneMatrices, o = i * 16, j = JOINT[i]; e[o] = x.x; e[o + 1] = x.y; e[o + 2] = x.z; e[o + 3] = 0; e[o + 4] = y.x; e[o + 5] = y.y; e[o + 6] = y.z; e[o + 7] = 0; e[o + 8] = z.x; e[o + 9] = z.y; e[o + 10] = z.z; e[o + 11] = 0;
    e[o + 12] = p.x - x.x * j[0] - y.x * j[1] - z.x * j[2]; e[o + 13] = p.y - x.y * j[0] - y.y * j[1] - z.y * j[2]; e[o + 14] = p.z - x.z * j[0] - y.z * j[1] - z.z * j[2]; e[o + 15] = 1;
  }
  const putQ = (i, q, p) => put(i, X.set(1, 0, 0).applyQuaternion(q), Y.set(0, 1, 0).applyQuaternion(q), Z.set(0, 0, 1).applyQuaternion(q), p);
  /** two bones from `s` toward `t`; the joint bends toward `pole`. sign +1: the bend faces the bind pose's front (knee), -1: its back (elbow). Leaves the reached point in `end`. */
  function limb(i, j, s, t, l1, l2, sign, floor) {
    a.subVectors(t, s); let l = a.length(); if (l < 1e-4) { a.set(0, -1, 0); l = 1; } a.multiplyScalar(1 / l); { const m = l1 + l2, k = m * 0.03; l = Math.max(l, Math.abs(l1 - l2) + 0.03); if (l > m - k) l = m - k * Math.exp((m - k - l) / k); /* never quite straight: a joint near its limit would snap */ } end.copy(s).addScaledVector(a, l);
    b.copy(pole).addScaledVector(a, -pole.dot(a)); if (b.lengthSq() < 1e-6) b.set(0, 0, 1).addScaledVector(a, -a.z); b.normalize(); const k = (l * l + l1 * l1 - l2 * l2) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)); mid.copy(s).addScaledVector(a, k).addScaledVector(b, h);
    if (mid.y < floor && h > 1e-3) { b.y += (floor - mid.y) / h; b.addScaledVector(a, -b.dot(a)).normalize(); mid.copy(s).addScaledVector(a, k).addScaledVector(b, h); }
    c.crossVectors(a, b).multiplyScalar(sign); d.subVectors(s, mid).normalize(); put(i, c, d, Z.crossVectors(c, d), s); d.subVectors(mid, end).normalize(); put(j, c, d, Z.crossVectors(c, d), mid);
  }

  // ---------------------------------------------------------------- feet: planted in the world, they never slide; swing goes to where the body will be
  function stepFeet(dt, moving, freq, duty) {
    const cy = Math.cos(bodyYaw), sy = Math.sin(bodyYaw), k = clamp(speed / 1.5), run = clamp((speed - 2.2) / 2.5);
    for (let i = 0; i < 2; i++) {
      const f = feet[i], s = i ? -1 : 1, still = 1 - move, x = s * lerp(0.16, 0.105 - 0.05 * run, move), z = still * (s > 0 ? lerp(0.20, 0.33, crouch) : lerp(-0.20, -0.22, crouch)), yaw = bodyYaw - s * lerp(0.16, 0.05, move) - (s > 0 ? 0.42 * still : 0); home.set(pos.x + x * cy + z * sy, 0, pos.z - x * sy + z * cy);
      const start = (u) => { f.sx = f.x; f.sy = f.y; f.sz = f.z; f.syaw = f.yaw; f.u = f.u0 = u; f.ty = 1e9; }; let e = 0;
      if (moving) {
        const p = frac(phase + i * 0.5);
        if (p < duty && !(f.u >= 0 && walking && p > duty * 0.6)) { if (f.u >= 0) { f.u = -1; f.y = rel(f.x, f.z); } f.lift = damp(f.lift, 0, 30, dt); f.pitch = damp(f.pitch, gait.stance(p / duty) * k, 45, dt); continue; }
        const u = Math.max(walking ? f.u : 0, (p - duty) / (1 - duty), 0); if (f.u < 0 || walking !== moving) start(u); f.u = u; const T = (1 - u) * (1 - duty) / freq + gait.ahead * duty / freq; land.set(home.x + vx * T, 0, home.z + vz * T); const r0 = gait.reach(f.u0); e = clamp((gait.reach(u) - r0) / (1 - r0 || 1));
        f.lift = damp(f.lift, gait.lift(u) * (0.35 + 0.65 * k) + 0.03 * crouch * Math.sin(PI * u), 45, dt); f.pitch = damp(f.pitch, gait.swing(u) * k * (1 - 0.35 * crouch), 45, dt);
      } else {
        if (f.u < 0) { if (stairs) f.y = rest(f.x, f.z); const e = Math.hypot(home.x - f.x, home.z - f.z), g = Math.abs(wrap(yaw - f.yaw)); f.lift = damp(f.lift, 0, 20, dt); f.pitch = damp(f.pitch, s > 0 ? 0.95 * smooth((crouch - 0.6) / 0.4) : 0, 12, dt); if ((e > 0.12 || g > 0.45) && feet[1 - i].u < 0 && prone < 0.5) start(0); else continue; } else if (walking !== moving) start(0);
        f.u += dt / lerp(0.36, 0.23, clamp(Math.max(Math.hypot(home.x - f.sx, home.z - f.sz), Math.hypot(pos.x - feet[1 - i].x, pos.z - feet[1 - i].z) - 0.1) * 3 - 0.5)); f.lift = damp(f.lift, 0.055 * Math.sin(PI * clamp(f.u)), 30, dt); f.pitch = damp(f.pitch, 0.1, 10, dt); land.copy(home); e = smooth(f.u); if (f.u >= 1) { f.u = -1; f.x = land.x; f.z = land.z; f.yaw = yaw; f.y = rest(f.x, f.z); f.lift = 0; continue; }
      }
      if (f.ty > 1e8) f.ty = rel(land.x, land.z); f.x = lerp(f.sx, land.x, e); f.z = lerp(f.sz, land.z, e); f.y = lerp(f.sy, f.ty, e); f.yaw = f.syaw + wrap(yaw - f.syaw) * e;
    }
    walking = moving;
  }
  /** where the ankle of a foot is, seen from the root: rolls over the ball when the heel is up, over the heel when the toes are */
  function ankleOf(f, t) { const up = Math.max(0, f.pitch), dn = Math.max(0, -f.pitch), c = 0.13 * (1 - Math.cos(up)) - 0.06 * (1 - Math.cos(dn)) + 0.09 * Math.sin(f.pitch); return t.set(f.x - pos.x - Math.sin(f.yaw) * c, f.y + 0.09 * Math.cos(f.pitch) + 0.13 * Math.sin(up) + 0.06 * Math.sin(dn) + f.lift, f.z - pos.z - Math.cos(f.yaw) * c); }
  /** in the air the feet travel with the body and gather under it; on landing they stand where they are */
  function carry(dx, dz, dt, down) { walking = false; for (let i = 0; i < 2; i++) { const f = feet[i], s = i ? -0.12 : 0.12, c = Math.cos(bodyYaw), n = Math.sin(bodyYaw); f.x = damp(f.x + dx, pos.x + s * c + s * n, 8, dt); f.z = damp(f.z + dz, pos.z - s * n + s * c, 8, dt); f.u = -1; f.lift = damp(f.lift, 0, 12, dt); f.pitch = damp(f.pitch, 0, 12, dt); f.y = down ? rest(f.x, f.z) : damp(f.y, 0, 12, dt); } }
  const plant = () => { for (let i = 0; i < 2; i++) { const f = feet[i], s = i ? -1 : 1, x = s * 0.12, z = s * 0.12; f.x = pos.x + x * Math.cos(bodyYaw) + z * Math.sin(bodyYaw); f.z = pos.z - x * Math.sin(bodyYaw) + z * Math.cos(bodyYaw); f.y = rest(f.x, f.z); f.yaw = bodyYaw; f.u = -1; f.lift = f.pitch = 0; } };

  function setPose(p, dt) {
    dt = clamp(dt || 0, 0, 0.1); time += dt; const inv = dt > 1e-4 ? 1 / dt : 0, dx = p.x - lx, dz = p.z - lz, jump = first || dx * dx + dz * dz > 6; lx = p.x; lz = p.z; pos.set(p.x, p.y, p.z);
    if (p.weapon && p.weapon !== id) self.setWeapon(p.weapon);
    grace -= dt; if (p.alive === false) { if (dead) sawDead = true; else if (grace <= 0) { self.die(null); sawDead = true; } } else if (dead && sawDead) self.revive();
    const tx = jump ? 0 : dx * inv, tz = jump ? 0 : dz * inv; if (inv) { vx = damp(vx, tx, 16, dt); vz = damp(vz, tz, 16, dt); } speed = Math.hypot(vx, vz);
    if (jump || Math.abs(p.x - baseX) + Math.abs(p.z - baseZ) > 0.15 || Math.abs(p.y - baseY) > 0.1) { baseX = p.x; baseY = p.y; baseZ = p.z; base = ground(p.x, p.z); } // the height function is not free
    const grounded = p.grounded !== false || p.vaulting, st = p.stance | 0, dF = jump ? 1e3 : dt; onTerrain = Math.abs(p.y - base) < 0.25 || (!grounded && onTerrain);
    crouch = damp(crouch, st === 1 ? 1 : 0, 9, dF); prone = damp(prone, st === 2 ? 1 : 0, 5.5, dF); air = damp(air, grounded ? 0 : 1, grounded ? 22 : 12, dF); vault = damp(vault, p.vaulting ? 1 : 0, 14, dF); sprint = damp(sprint, p.sprint && speed > 2 ? 1 : 0, 9, dF); ads = damp(ads, p.ads || 0, 25, dF); away = damp(away, p.away ? 1 : 0, 5, dF);
    reload = damp(reload, p.reloading ? 1 : 0, 10, dF); reloadT = p.reloading ? reloadT + dt : reload < 0.02 ? 0 : reloadT; recoil *= Math.exp(-dt * 17); pump = Math.min(1, pump + dt / 0.55); flP *= Math.exp(-dt * 9); flR *= Math.exp(-dt * 9);
    brake = jump ? 0 : damp(brake, speed > 0.2 ? clamp(-((tx - vx) * vx + (tz - vz) * vz) / speed / 0.45) : 0, 9, dt); // 0..1: stopping, he takes quick short steps
    const moving = speed > 0.3 + 0.7 * brake && grounded && !p.vaulting && st !== 2 && !dead; move = damp(move, moving ? 1 : 0, 9, dF);
    // hips follow the direction of travel, or stay put until the look has turned too far
    const yaw = p.yaw, blade = gd.butt ? -0.30 : -0.12; if (jump) bodyYaw = yaw;
    if (moving || st === 2) { let g = 0; if (moving) { g = wrap(Math.atan2(-vx, -vz) - yaw); if (Math.abs(g) > 1.75) g = wrap(g + PI); g *= 0.55; } bodyYaw += wrap(yaw + g - bodyYaw) * (1 - Math.exp(-dt * 9)); turn = 0; } else { const e = wrap(yaw - bodyYaw); if (Math.abs(e) > 0.75) turn = 1; if (turn) { bodyYaw += e * (1 - Math.exp(-dt * 8)); if (Math.abs(e) < 0.06) turn = 0; } else if (Math.abs(e) > 1.1) bodyYaw = yaw - Math.sign(e) * 1.1; }
    { const c = Math.cos(bodyYaw), s = Math.sin(bodyYaw); gait.set(-vx * s - vz * c, vx * c - vz * s, crouch); } const freq = gait.freq * (1 + 0.9 * brake), duty = gait.duty;
    if (moving && !walking) phase = (feet[0].x - feet[1].x) * vx + (feet[0].z - feet[1].z) * vz < 0 ? duty : duty + 0.5; // the foot behind leaves the ground first
    if (doll) { fallen(dt); return; }
    if (jump) plant(); if (moving) phase = frac(phase + freq * dt); else if (st === 2) phase = frac(phase + speed * 1.1 * dt); if (!grounded || aloft) carry(jump ? 0 : dx, jump ? 0 : dz, dt, grounded); if (grounded) stepFeet(dt, moving, freq, duty); aloft = !grounded;

    const run = clamp((speed - 2) / 3) * move, w2 = 2 * PI * phase, bob = move * lerp(0.016, -0.038, run) * Math.cos(2 * w2 - 2 * PI * duty), sway = Math.cos(w2 - PI * duty), G = move > 0.001 ? gait.sample(phase) : NONE, soft = 1 - 0.35 * ads - 0.25 * crouch, idle = (1 - move) * (1 - prone), lean = clamp(p.lean || 0, -1, 1) * (1 - prone * 0.8), breath = Math.sin(time * 1.7) + 0.25 * Math.sin(time * 0.61), shift = idle * (0.6 * Math.sin(time * 0.43) + 0.4 * Math.sin(time * 0.27 + 1.3)), pitch = clamp(p.pitch || 0, -1.5, 1.5) * (1 - away) - 0.45 * away;
    qYaw.setFromAxisAngle(RY, bodyYaw); qAim.setFromAxisAngle(RY, yaw).multiply(qa.setFromAxisAngle(RX, pitch)); const cy = Math.cos(yaw), sy = Math.sin(yaw);
    if (inv && Math.hypot(p.x - tailX, p.z - tailZ) > 0.12 && prone > 0.01) { tailX = p.x; tailZ = p.z; tail = rel(p.x + sy * 1.3, p.z + cy * 1.3); bed = stairs ? bedding(sy, cy) : 0; }

    // ---- weight: he leans into a start and against a stop, his knees take a landing, the gun arrives a little after the eyes
    if (inv) {
      if (jump) { ax = az = vy = sink = sinkV = gunYaw = gunYawV = gunPitch = gunPitchV = 0; } else {
        ax = damp(ax, clamp((tx - vx) * 16, -9, 9), 7, dt); az = damp(az, clamp((tz - vz) * 16, -9, 9), 7, dt);
        const v = (p.y - py0) * inv; if (grounded && vy < -1.8) sinkV += Math.min(1.7, -vy * 0.38); vy = grounded ? 0 : damp(vy, v, 30, dt); for (let n = 0; n < 2; n++) { sinkV += (-150 * sink - 17 * sinkV) * dt / 2; sink = clamp(sink + sinkV * dt / 2, -0.03, 0.26); }
        const yr = clamp(wrap(yaw - lastYaw) * inv, -9, 9), pr = clamp((pitch - lastPitch) * inv, -6, 6); for (let n = 0; n < 2; n++) { gunYawV += (-420 * (gunYaw + 0.016 * yr) - 27 * gunYawV) * dt / 2; gunYaw += gunYawV * dt / 2; gunPitchV += (-420 * (gunPitch + 0.014 * pr) - 27 * gunPitchV) * dt / 2; gunPitch += gunPitchV * dt / 2; }
      }
      py0 = p.y; lastYaw = yaw; lastPitch = pitch; hot = Math.max(0, hot - dt);
    }
    const tiltK = (1 - prone) * (1 - air) * 0.022, tx_ = clamp(az * tiltK, -0.17, 0.17), tz_ = clamp(-ax * tiltK, -0.17, 0.17);

    // ---- torso chain. fight: 1 in the fighting stance (low, weight forward, shoulders round the gun), less at a run, 0 sprinting or away
    const fight = (1 - crouch) * (1 - prone) * (1 - 0.75 * away) * (1 - sprint) * lerp(1, 0.55, run) * (1 - vault),
      tread = Math.cos(2 * w2 - 2 * PI * duty - 0.9) * move * lerp(0.4, 1, run) * (1 - 0.7 * ads), glance = idle * (1 - ads) * 0.13 * smooth(Math.sin(time * 0.37) * 3 - 1.6) * Math.sin(time * 0.9);
    const hipY = lerp(0.948 - 0.018 * move - 0.012 * run - fight * (0.045 + 0.015 * move) /* no lower: his eyes are at 1.68 m, and what he shoots over must show his head */, 0.50 + 0.16 * move, crouch) + move * soft * G[1] - sink * (1 - 0.6 * crouch) - 0.004 * Math.abs(shift) - 0.05 * Math.abs(lean) + 0.02 * air; H.set(lean * 0.10 + 0.045 * shift, 0, lerp(0.03, 0.10, crouch) + 0.05 * run + 0.055 * fight + 0.012 * shift); H.set(H.x * cy + H.z * sy, hipY, -H.x * sy + H.z * cy);
    { const c = Math.cos(bodyYaw), s = Math.sin(bodyYaw), gx = G[0] * move * soft, gz = G[2] * move; H.x += gx * c + gz * s - tz_ * 0.45; H.z += -gx * s + gz * c + tx_ * 0.45; }
    let need = 0; if (grounded && prone < 0.5) for (let i = 0; i < 2; i++) if (feet[i].u < 0) { ankleOf(feet[i], a); const s = i ? -0.095 : 0.095, ex = a.x - H.x - s * Math.cos(bodyYaw), ez = a.z - H.z + s * Math.sin(bodyYaw), r2 = LEG * LEG * 0.975 - ex * ex - ez * ez; const n = H.y - a.y - 0.045 - Math.sqrt(Math.max(0.12, r2)); need = Math.max(need, Math.min(n, 0.13)); if (n > 0.06 && speed < 2.5 && (brake > 0.3 || !moving)) feet[i].pitch = damp(feet[i].pitch, ex * Math.sin(bodyYaw) + ez * Math.cos(bodyYaw) > 0 ? 1 : -0.4, 14, dt); /* stretched, it comes up on its toes */ } // a planted foot stays down, the hips give way
    if (jump) { drop0 = need; dropV = 0; } else { const x = drop0 - need, w = 26, q = (dropV + w * x) * dt, e = Math.exp(-w * dt); dropV = (dropV - w * q) * e; drop0 = need + (x + q) * e; } H.y -= drop0;
    const proneH = 0.62, chestPitch = -0.08 - 0.20 * fight - 0.035 * tread - 0.06 * ads - 0.24 * run - 0.27 * sprint - 0.33 * crouch - 0.25 * vault + 0.42 * clamp(pitch, -0.9, 0.8) + 0.010 * breath + G[7] * move * 0.6 - 0.5 * sink + flP + 0.10 * recoil * gd.kick, still = 1 - 0.30 * (1 - sprint) - 0.45 * ads, roll = -0.27 * lean + flR + G[8] * move * still - 0.055 * shift;
    qHip.copy(qYaw).multiply(qa.setFromAxisAngle(RY, move * G[3])).multiply(qa.setFromAxisAngle(RX, -0.05 - 0.10 * fight - 0.13 * run - 0.07 * sprint - 0.22 * crouch - 0.3 * vault + move * G[4] - 0.3 * sink)).multiply(qa.setFromAxisAngle(RZ, -0.10 * lean + move * G[5] + 0.075 * shift));
    qChest.setFromAxisAngle(RY, yaw + blade * (1 - 0.5 * sprint) + G[6] * move * still * (1 + 0.5 * sprint)).multiply(qa.setFromAxisAngle(RZ, roll)).multiply(qa.setFromAxisAngle(RX, chestPitch));
    qa.setFromAxisAngle(RX, tx_).multiply(qb.setFromAxisAngle(RZ, tz_)); qHip.premultiply(qb.identity().slerp(qa, 0.5)); qChest.premultiply(qa);
    if (prone > 0.001) { const tilt = Math.atan2(-tail, 1.3); H.lerp(a.set(sy * proneH, 0.135 + tail * 0.45 + bed, cy * proneH), smooth(prone)); const cr = 0.10 * Math.sin(w2) * clamp(speed * 2) * prone; qa.setFromAxisAngle(RY, yaw + cr).multiply(qb.setFromAxisAngle(RX, -PI / 2 + tilt + 0.03)); qHip.slerp(qa, smooth(prone)); qa.setFromAxisAngle(RY, yaw - cr * 0.6 + blade * 0.3).multiply(qb.setFromAxisAngle(RX, -PI / 2 + tilt * 0.5 + 0.20 + 0.3 * clamp(pitch, -0.2, 0.6))); qChest.slerp(qa, smooth(prone)); }
    qHead.copy(qAim).multiply(qa.setFromAxisAngle(RZ, -0.17 * lean - (gd.butt ? 0.17 : 0.03) * Math.max(ads, 0.45 * fight) * (1 - sprint) + 0.35 * G[8] * move * still)).multiply(qb.setFromAxisAngle(RY, glance)).multiply(qc.setFromAxisAngle(RX, prone * 0.12 - 0.05 * fight + 0.03 * tread));

    qSpine.copy(qHip).slerp(qChest, 0.5 - 0.12 * fight); pS.set(0, 0.13, 0).applyQuaternion(qHip).add(H); pC.set(0, 0.20, 0).applyQuaternion(qSpine).add(pS); pN.set(0, 0.198 - 0.004 * Math.max(fight, sprint), 0.005 - 0.032 * Math.max(fight, sprint)).applyQuaternion(qChest).add(pC);
    putQ(PELVIS, qHip, H); putQ(SPINE, qSpine, pS); putQ(CHEST, qChest, pC); putQ(HEAD, qHead, pN); eye.set(0, 0.178, -0.10).applyQuaternion(qHead).add(pN);

    // ---- gun: from the eye when aiming, from the chest otherwise
    const long = gd.butt > 0, A = ads * (1 - sprint) * (1 - reload * 0.8) * (1 - vault), stock = long ? gd.butt - 0.075 : 0.47; a.set(long ? 0.070 : 0.02, long ? -0.19 : -0.135, long ? -(gd.butt - 0.165) : -0.385); b.set(long ? 0.012 : 0, -gd.sight, -stock); a.lerp(b, smooth(A)); a.z += 0.030 * recoil * gd.kick; a.y += 0.006 * breath * (1 - A) * 0.6 + move * (1 - A * 0.8) * lerp(0.008, 0.024, run) * Math.cos(2 * w2 - 2 * PI * duty - 1.5); a.x += (0.010 + 0.014 * run) * sway * move * (1 - 0.7 * A); const ready = run * (1 - ads) * (1 - sprint) * (1 - smooth(hot * 2)); // jogging, the muzzle hangs a little until it is needed
    qGun.copy(qAim).multiply(qa.setFromAxisAngle(RZ, -0.20 * lean + 0.30 * reload + 0.6 * G[8] * move * run * (1 - ads))).multiply(qa.setFromAxisAngle(RY, gunYaw * (1 - 0.6 * ads) + (0.35 + 0.35 * run) * G[6] * move * (1 - ads))).multiply(qa.setFromAxisAngle(RX, gunPitch * (1 - 0.6 * ads) - 0.26 * ready - 0.035 * tread * (1 - A) + 0.012 * breath * idle * (1 - ads) + 0.055 * recoil * gd.kick + (long ? 0.16 : 0.35) * reload));
    pGun.copy(a).add(b.set(0.02, -0.03, 0.05).multiplyScalar(reload)).applyQuaternion(qAim).add(eye);
    const low = Math.max(sprint, vault * 0.8, away); if (low > 0.001) { b.set(0.10, long ? -0.41 : -0.34, long ? -0.19 : -0.27); b.y += 0.036 * Math.cos(2 * w2 - 2.4) * sprint; b.x += 0.045 * sway * sprint; b.applyQuaternion(qa.setFromAxisAngle(RY, yaw + 0.9 * G[6] * move * sprint)).add(eye); pGun.lerp(b, low); qa.multiply(qb.setFromAxisAngle(RY, long ? 0.85 + 0.5 * G[6] * sprint : 0.35)).multiply(qb.setFromAxisAngle(RX, long ? -0.62 : -0.75)); qGun.slerp(qa, low); }

    // ---- hands on the gun; the gun comes closer if an arm would be too short
    for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; sh[i].set(s * (0.196 - 0.012 * fight), 0.150 + 0.022 * fight + 0.006 * breath * (1 - prone) - 0.014 * tread, 0.01 - 0.035 * fight + s * 0.035 * sway * move * (0.3 + 0.7 * sprint) * (1 - ads)).applyQuaternion(qChest).add(pC); }
    const L = gd.L, MG = gd.mag; let lx_ = L[0], ly = L[1], lz_ = L[2], toMag = 0, toPouch = 0; if (reload > 0.01) { const t = (reloadT % 1.9) / 1.9; toMag = reload * (smooth((t - 0.02) / 0.14) - smooth((t - 0.82) / 0.14)); toPouch = reload * (smooth((t - 0.26) / 0.16) - smooth((t - 0.50) / 0.18)); lx_ = lerp(lx_, MG[0], toMag); ly = lerp(ly, MG[1], toMag); lz_ = lerp(lz_, MG[2], toMag); } if (id === 'r870' && pump < 1) lz_ += 0.085 * Math.sin(PI * smooth(pump * 1.05));
    qHand[0].copy(qGun).multiply(GRIP_R); qHand[1].copy(qGun).multiply(qa.copy(long ? GRIP_L : GRIP_L2).slerp(GRIP_MAG, toMag));
    for (let n = 0; n < 2; n++) {
      wrist[0].fromArray(gd.R).applyQuaternion(qGun).add(pGun).sub(a.copy(PALMS[0]).applyQuaternion(qHand[0])); wrist[1].set(lx_, ly, lz_).applyQuaternion(qGun).add(pGun).sub(a.copy(PALMS[1]).applyQuaternion(qHand[1]));
      if (!n) for (let i = 0; i < 2; i++) { a.subVectors(wrist[i], sh[i]); const l = a.length(), over = l - ARM + 0.012; if (over > 0) { a.multiplyScalar(1 / l); const own = Math.min(over, 0.045); sh[i].addScaledVector(a, own); pGun.addScaledVector(a, own - over); } }
    }
    if (toPouch > 0.001) { a.set(-0.02, -0.11, -0.25).applyQuaternion(qChest).add(pC); wrist[1].lerp(a, toPouch); }
    if (vault > 0.01) { a.set(-0.24, 0, -0.34).applyQuaternion(qYaw); a.y = Math.max(0.12, H.y - 0.35); wrist[1].lerp(a, vault); qHand[1].slerp(qa.setFromAxisAngle(RY, bodyYaw), vault); }
    for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; pole.set(s * (0.45 + 0.75 * prone + (long ? 0 : 0.2)), -1 + 0.4 * prone, 0.30); pole.applyQuaternion(qa.setFromAxisAngle(RY, yaw)); limb(UPPER + i, FORE + i, sh[i], wrist[i], LEN.upper, LEN.fore, -1, prone > 0.5 ? 0.05 : -9); elb[i].copy(mid); if (dead) fore[i].setFromRotationMatrix(m4.makeBasis(c, d, Z)).invert().multiply(qHand[i]);
      putQ(HAND + i, qHand[i], end); wrist[i].copy(end); }

    // ---- legs
    for (let i = 0; i < 2; i++) {
      const f = feet[i], s = i ? -1 : 1, t = ankle[i]; ankleOf(f, t); qFoot[i].setFromAxisAngle(RY, f.yaw).multiply(qa.setFromAxisAngle(RX, -f.pitch));
      if (air > 0.01 || vault > 0.01) { const k = Math.max(air, vault); a.set(s * 0.12, lerp(vy < 0 ? lerp(-0.70, -0.80, clamp(-vy / 3)) : -0.70, -0.42, vault), s * 0.14 - 0.24 * vault).applyQuaternion(qYaw).add(H); t.lerp(a, k); qFoot[i].slerp(qb.copy(qYaw).multiply(qa.setFromAxisAngle(RX, -0.35)), k); }
      pole.set(s * (0.10 + 0.30 * fight * (1 - move)) + (s > 0 ? 0.10 : -0.12) * crouch * (1 - move), 0.05, -1).applyQuaternion(qYaw);
      if (prone > 0.001) { const k = smooth(prone), cr = clamp(speed * 2), up = Math.max(0, s * Math.sin(w2)) * cr; a.set(s * (0.20 + 0.14 * up), 0.075 + tail * 1.1 + bed, proneH + 0.79 - 0.30 * up); a.set(a.x * cy + a.z * sy, a.y, -a.x * sy + a.z * cy); t.lerp(a, k); qFoot[i].slerp(qa.setFromAxisAngle(RY, yaw - s * 0.75).multiply(qb.setFromAxisAngle(RX, -PI / 2 + 0.2)), k); pole.lerp(a.set(s * 1.2, -0.25, 0).applyAxisAngle(RY, yaw), k); }
      a.set(s * 0.095, -0.05, 0).applyQuaternion(qHip).add(H); hipJ.copy(a); limb(THIGH + i, SHIN + i, hipJ, t, LEN.thigh, LEN.shin, 1, prone > 0.5 ? 0.07 : 0.075 + f.y); hip[i].copy(hipJ); knee[i].copy(mid); ankle[i].copy(end); putQ(FOOT + i, qFoot[i], end);
    }

    if (dead) { drop(); fallen(0); return; }
    finish(p, long);
  }

  /** bones are written: hang the gun, the hitboxes and the light on them */
  function finish(p, long) {
    gun.position.copy(pGun); gun.quaternion.copy(qGun);
    if (!hitboxesOnly) skel.boneTexture.needsUpdate = true; const e = skel.boneMatrices;
    for (let i = 0; i < hitboxes.length; i++) { const h = hitboxes[i], o = h.userData.bone * 16, w = h.matrixWorld.elements; for (let k = 0; k < 16; k++) w[k] = e[o + k]; w[12] += pos.x; w[13] += pos.y; w[14] += pos.z; }
    if (hitboxesOnly) { first = false; return; }
    if (man) { const l = pos.distanceTo(ctx.camera.position); if (body.geometry === man.near ? l > FAR + 2 : l < FAR) body.geometry = body.geometry === man.near ? man.far : man.near; }
    // ---- a weapon light or laser seen from its front
    spark.visible = false; if ((p.light || p.laser) && !dead) { spark.position.set(long ? 0.03 : 0, long ? 0.03 : -0.03, gd.tip * (long ? 0.72 : 0.9)).applyQuaternion(qGun).add(pGun); a.copy(ctx.camera.position).sub(pos).sub(spark.position); const l = a.length(), f = b.set(0, 0, -1).applyQuaternion(qGun).dot(a) / (l || 1), k = p.light ? smooth(invLerp(0.80, 1, f)) : f > 0.9995 ? 1 : 0.25 * smooth(invLerp(0.9, 1, f)); if (k > 0.01) { spark.visible = true; spark.material = p.light ? glare.light : glare.laser; spark.scale.setScalar(k * (p.light ? 0.22 + 0.026 * l : 0.07 + 0.007 * l)); } }
    first = false;
  }

  // ---------------------------------------------------------------- death
  /** hand the posed joints over to the ragdoll */
  function drop() {
    doll = createRagdoll(); const P = doll.p; for (let i = 0; i < 2; i++) { P[i].copy(hip[i]); P[3 + i].copy(sh[i]); P[8 + i].copy(elb[i]); P[10 + i].copy(wrist[i]); P[12 + i].copy(knee[i]); P[14 + i].copy(ankle[i]); P[16 + i].set(0, -0.055, -0.15).applyQuaternion(qFoot[i]).add(ankle[i]); }
    P[2].copy(pS); P[5].copy(pC); P[6].copy(pN); P[7].set(0, 0.20, 0).applyQuaternion(qHead).add(pN);
    // each bone keeps its turn about the stick it follows
    frame(0, P[0], P[1], P[2]); mats[0].invert().multiply(m4.makeRotationFromQuaternion(qHip)); frame(1, P[3], P[4], P[6], P[5]); mats[1].invert().multiply(m4.makeRotationFromQuaternion(qChest)); frame(2, P[3], P[4], P[7], P[6]); mats[2].invert().multiply(m4.makeRotationFromQuaternion(qHead));
    a.set(vx, 0, vz); if (a.length() > 5) a.setLength(5); doll.start(a, push, hitAt, hitAt === 1 ? 0.3 : 0.75 + 0.35 * clamp(speed / 3)); dp.copy(pGun); dv.copy(a).multiplyScalar(0.7).addScaledVector(push, 0.3); dv.x -= Math.sin(lastYaw) * 0.7; dv.z -= Math.cos(lastYaw) * 0.7; dv.y = -0.3; dav.set(-1.6, 0.8, -2.2).applyAxisAngle(RY, lastYaw); gq.copy(qGun); for (let i = 0; first && i < 240; i++) doll.step(1 / 120, rel0, null); // seen for the first time: he has been lying there
  }
  const rel0 = (x, z) => rel(pos.x + x, pos.z + z), hip = [V(), V()], knee = [V(), V()], elb = [V(), V()], fore = [Q(), Q()], gq = Q(), mats = [0, 1, 2].map(() => new THREE.Matrix4()), fm = new THREE.Matrix4();
  /** axes from a right-left pair and a point above its middle (or above `from`) */
  function frame(k, r_, l_, top, from) { X.subVectors(r_, l_).normalize(); Y.copy(top); if (from) Y.sub(from); else Y.sub(a.addVectors(r_, l_).multiplyScalar(0.5)); Y.addScaledVector(X, -X.dot(Y)).normalize(); Z.crossVectors(X, Y); return (k < 0 ? fm : mats[k]).makeBasis(X, Y, Z); }
  function fallen(dt) {
    const P = doll.p, live = doll.time < 4; if (live) doll.step(dt, rel0, wall.d ? wall : null); const long = gd.butt > 0;
    qHip.setFromRotationMatrix(frame(-1, P[0], P[1], P[2]).multiply(mats[0])); qChest.setFromRotationMatrix(frame(-1, P[3], P[4], P[6], P[5]).multiply(mats[1])); qHead.setFromRotationMatrix(frame(-1, P[3], P[4], P[7], P[6]).multiply(mats[2])); qSpine.copy(qHip).slerp(qChest, 0.5);
    a.addVectors(P[0], P[1]).multiplyScalar(0.5); H.set(0, 0.05, 0).applyQuaternion(qHip).add(a); putQ(PELVIS, qHip, H); putQ(SPINE, qSpine, P[2]); putQ(CHEST, qChest, P[5]); putQ(HEAD, qHead, P[6]);
    for (let i = 0; i < 2; i++) {
      pole.set(0, 0, 1).applyQuaternion(qChest); pole.addScaledVector(b.subVectors(P[8 + i], a.addVectors(P[3 + i], P[10 + i]).multiplyScalar(0.5)), 12); limb(UPPER + i, FORE + i, P[3 + i], P[10 + i], LEN.upper, LEN.fore, -1, -9); fore[i].slerp(qb.identity(), 1 - Math.exp(-dt * 7)); qa.setFromRotationMatrix(m4.makeBasis(c, d, Z)).multiply(fore[i]); /* the wrist goes limp */ putQ(HAND + i, qa, end);
      pole.set(0, 0, -1).applyQuaternion(qHip); pole.addScaledVector(b.subVectors(P[12 + i], a.addVectors(P[i], P[14 + i]).multiplyScalar(0.5)), 12); limb(THIGH + i, SHIN + i, P[i], P[14 + i], LEN.thigh, LEN.shin, 1, -9);
      Z.subVectors(P[14 + i], P[16 + i]).normalize(); Y.subVectors(mid, end); X.crossVectors(Y, Z); if (X.lengthSq() < 1e-6) X.set(1, 0, 0).applyQuaternion(qHip); X.normalize(); Y.crossVectors(Z, X); qa.setFromRotationMatrix(m4.makeBasis(X, Y, Z)).multiply(qb.setFromAxisAngle(RX, 0.35)); putQ(FOOT + i, qa, end);
    }
    // the gun drops by itself and comes to rest on its side
    const low = rel0(dp.x, dp.z) + 0.03; if (live) { dv.y -= 9.81 * dt; dp.addScaledVector(dv, dt); const l = dav.length(); if (l > 1e-3) gq.premultiply(qa.setFromAxisAngle(a.copy(dav).multiplyScalar(1 / l), l * dt)); if (dp.y < low) { dp.y = low; dv.set(dv.x * 0.5, dv.y < -1 ? -dv.y * 0.22 : 0, dv.z * 0.5); dav.multiplyScalar(0.3); }
      if (dp.y < low + 0.12) { a.set(0, 0, -1).applyQuaternion(gq); const s = b.set(1, 0, 0).applyQuaternion(gq).y < 0 ? -1 : 1; qb.setFromAxisAngle(RY, Math.atan2(-a.x, -a.z)).multiply(qa.setFromAxisAngle(RZ, s * PI / 2)); gq.slerp(qb, 1 - Math.exp(-dt * 11)); } }
    pGun.copy(dp); qGun.copy(gq); finish({}, long);
  }

  const self = {
    root, body, gun, hitboxes, color: null, get weapon() { return id; }, setPose,
    setWeapon(w) { if (!GUNS[w] || w === id) return; id = w; gd = GUNS[w]; if (!hitboxesOnly) gun.geometry = gunGeometry(w); pump = 1; },
    fire() { recoil = 1; pump = 0; hot = 1.5; },
    hit(zone) { hitAt = zone === 'head' ? 1 : zone === 'torso' ? 0.75 : 0.35; const s = Math.random() < 0.5 ? -1 : 1; flP += zone === 'head' ? 0.30 : zone === 'torso' ? -0.20 : 0.07; flR += s * (zone === 'torso' ? 0.08 : 0.16); },
    /** dir: world direction the bullet was flying; the body goes the same way */
    die(dir) {
      if (dead) return; dead = true; sawDead = false; push.set(0, 0, 0); if (dir && dir.x * dir.x + dir.z * dir.z > 1e-4) push.set(dir.x, 0, dir.z).setLength(hitAt === 1 ? 1.5 : 1.9); else push.set(Math.sin(bodyYaw), 0, Math.cos(bodyYaw)).multiplyScalar(0.6);
      // the nearest wall in the way of the fall
      wall.d = 0; const w = ctx.world, go = wall.n.set(push.x + vx, 0, push.z + vz); if (go.lengthSq() < 1e-4) go.set(0, 0, 1); go.normalize(); const h = w.raycast?.(a.set(pos.x, pos.y + 0.55, pos.z), go, 1.9, (m) => m.userData.zone === undefined); if (h) wall.d = Math.max(0.3, h.distance);
    },
    revive() { dead = sawDead = false; doll = null; hitAt = 0.7; grace = 0.6; /* late snapshots may still say dead */ first = true; flP = flR = recoil = 0; },
    /** world position of the muzzle as last posed */
    muzzle(out) { return out.set(0, 0, gd.tip).applyQuaternion(gun.quaternion).add(gun.position).add(pos); },
    setName(s) { root.name = 'avatar:' + String(s).slice(0, 14); }, // the tag on screen belongs to ui.js
    setColor(v) { const k = new THREE.Color(v), hsl = k.getHSL({}); k.setHSL(hsl.h, Math.min(hsl.s, 0.48), clamp(hsl.l, 0.18, 0.26)); self.color = k; if (man) return skin.userData.band.copy(k); const at = geo.attributes.color; for (let i = src.armFrom; i < src.armTo; i++) at.setXYZ(i, k.r * 0.6, k.g * 0.6, k.b * 0.6); at.needsUpdate = true; },
    dispose() { for (const h of hitboxes) ctx.world.removeShootable?.(h); root.removeFromParent(); if (hitboxesOnly) return hitMat.dispose(); skel.dispose(); if (man) return skin.dispose(); /* the meshes are shared */ for (const k of Object.keys(geo.attributes)) if (k !== 'color') geo.deleteAttribute(k); geo.setIndex(null); geo.dispose(); },
  };
  if (!hitboxesOnly) self.setColor(color); return self;
}
const qGun0 = Q(), hipJ = V();
