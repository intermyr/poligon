import * as THREE from 'three';
import { D, gp } from '../parts/m1911-dims.js';
import { markSheet } from '../parts/m1911-marks.js';
import { buildSlide, buildBarrel } from '../parts/m1911-slide.js';
import { buildFrame } from '../parts/m1911-frame.js';
import { buildGrips, buildMagazine } from '../parts/m1911-grips.js';
import { buildClips, FRESH } from '../parts/m1911-clips.js';

export default function build({ M, kit: K, opts: O }) {
  const root = new THREE.Group(), P = {}, order = [], marks = markSheet();
  const part = (name, { parent, ...o } = {}) => { const p = new K.Part(name, o); p.host = parent; P[name] = p; order.push(p); return p; };
  const B = { K, M, O, part, marks };
  buildFrame(B); const { sightY } = buildSlide(B), { shoulder } = buildBarrel(B); buildGrips(B); const mag = buildMagazine(B);
  const rd = K.cartridge('45'), round = part('round', { pivot: [0, 0, D.BREECH] }), seat = { p: [0, 0, D.BREECH + 0.0006] }; round.add([rd.case, rd.primer], M.brass, seat); round.add(rd.bullet, M.copper, seat);
  for (const p of order) { p.build(p.host?.group ?? root); if (p.host) p.group.position.set(...p.pivot.map((v, i) => v - p.host.pivot[i])); }
  marks.build();
  const parts = Object.fromEntries(order.filter((p) => !p.host).map((p) => [p.name, p.group]));

  const a = (n, p, r, u, on) => K.anchor(root, n, p, r, u, on), g = gp(0.0235, 0.0390), deg = Math.PI / 180;
  const anchors = {
    muzzle: a('muzzle', [0, 0, shoulder], [0, 0, 0], { boreR: D.BORE_R, threadR: 0.00735 }, P.barrel),
    optic: a('optic', [0, D.OPTIC_Y, 0.0265], [0, 0, 0], {}, P.slide),
    sight: a('sight', [0, sightY, 0.3730]),
    underbarrel: a('underbarrel', [0, D.RAIL, -0.0700], [0, 0, 180]),
    tactical: a('tactical', [0, D.RAIL, -0.0700], [0, 0, 180]),
    ejection: a('ejection', [0.0110, 0.0060, -0.0240], [0, -12, 25]),
    gripR: a('gripR', [0, g[1] + 0.0085, g[0] - 0.0025], [-D.GRIP_ANGLE, 0, 0], { pose: 'pistolGrip', radius: 0.0195 }),
    gripL: a('gripL', [0, g[1] + 0.0045, g[0] - 0.004], [-D.GRIP_ANGLE, 0, 0], { pose: 'support', radius: 0.0215 }),
    gripMag: a('gripMag', mag.grip, [-D.GRIP_ANGLE, 0, 0], { pose: 'mag', radius: 0.0165 }, P.magazine),
    gripSlide: a('gripSlide', [0, 0.0080, 0.0290], [-90, 0, 180], { pose: 'pinch', radius: 0.0126 }, P.slide),
    gripHammer: a('gripHammer', [0, 0.0078, 0.0625], [-105, 0, 180], { pose: 'pinch', radius: 0.0052 }, P.hammer),
    gripRacked: a('gripRacked', [0, 0.0080, 0.0290 + D.TRAVEL], [-90, 0, 180], { pose: 'pinch', radius: 0.0126 }),
  };

  const show = (p, on) => { for (const c of p.group.children) if (!c.name.startsWith('@')) c.visible = on; }, stopAxis = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion(), slideZ = parts.slide.position.z;
  let ammo = 7, chamber = true, shown = null;
  const load = (n) => { if (shown === n) return; shown = n; show(mag.topR, n > 0); show(mag.stack, n > 1); show(mag.fol, n < 1); }; load(7);
  const over = 15 * deg; // the slide pushes the hammer past full cock
  const springLen = 0.0920;
  return {
    root, parts, anchors, lockOpen: D.LOCK / D.TRAVEL,
    motion: {
      slide: { p: [0, 0, D.TRAVEL] }, bushing: { p: [0, 0, D.TRAVEL] }, firingPin: { p: [0, 0, D.TRAVEL] }, plug: { p: [0, 0, D.TRAVEL] }, barrel: { p: [0, 0, 0.0065], r: [D.TILT, 0, 0], from: 0.02, to: 0.16 },
      trigger: { p: [0, 0, 0.0032] }, hammer: { r: [40, 0, 0] }, selector: { axis: [1, 0, 0], modes: { safe: 13, semi: 0 } }, round: { manual: true }, magazine: { manual: true },
    },
    explode: {
      slide: [0, 0.075, 0], barrel: [0, 0.036, -0.030], bushing: [0, 0.036, -0.075], firingPin: [0, 0.075, 0.072], recoilSpring: [0, 0.004, -0.070], plug: [0, 0.004, -0.105], guideRod: [0, 0.004, 0.010], round: [0, 0.036, 0.040],
      slideStop: [-0.045, 0, 0], selector: [-0.045, 0.004, 0.012], gripPanelL: [-0.040, 0, 0], gripPanelR: [0.040, 0, 0], magRelease: [-0.030, 0, 0], hammer: [0, 0.030, 0.040], gripSafety: [0, 0.004, 0.040], housing: [0, -0.024, 0.030], trigger: [0, -0.030, -0.040], magazine: [0.022, -0.070, 0.0],
    },
    clips: buildClips(O),
    setAmmo(n, max, ch) { ammo = n; chamber = ch == null ? n > 0 : !!ch; load(n); },
    onOptic() { if (O.muzzle !== 'none') return; const d = anchors.muzzle.children[0]; if (!d) return; let tip; d.traverse((c) => { if (c.name === '@tip') tip = c; if (c.isMesh) c.visible = false; }); if (tip) d.position.z -= tip.position.z; }, // GI barrel: no thread, no protector
    update(dt, vm) {
      const back = vm.dist > 0 ? 0 : Math.max(0, parts.slide.position.z - slideZ); parts.recoilSpring.scale.z = 1 - back / springLen; if (back > 0) parts.hammer.quaternion.multiply(q.setFromAxisAngle(stopAxis, over * Math.min(1, back / 0.012)));
      if (vm.lock > 0.5 || vm.lockTarget) parts.slideStop.quaternion.multiply(q.setFromAxisAngle(stopAxis, -5.5 * deg));
      const c = vm.cyc, n = vm.player?.clip ? vm.player.name : ''; const vis = c ? c.t / c.dur < 0.12 : chamber && !vm.lock; for (const m of parts.round.children) m.visible = vis;
      const f = FRESH[n]; load(f == null ? ammo : vm.player.t >= f ? (O.magazine === 'ext' ? 10 : 7) : n === 'reloadEmpty' ? 0 : ammo);
    },
  };
}
