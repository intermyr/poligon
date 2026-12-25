/** A falling body: joints as points, bones as sticks (position based dynamics). Points are relative to where the man stood. Decoration only: the server drops a dead man's hitboxes. */
import * as THREE from 'three';
const V = () => new THREE.Vector3(), a = V(), b = V(), c = V(), fwd = V();
// 0 1 hips R L, 2 waist, 3 4 shoulders R L, 5 ribs, 6 neck, 7 crown, 8 9 elbows, 10 11 wrists, 12 13 knees, 14 15 ankles, 16 17 toes
export const N = 18, R = [0.12, 0.12, 0.13, 0.10, 0.10, 0.17, 0.09, 0.12, 0.05, 0.05, 0.045, 0.045, 0.065, 0.065, 0.07, 0.07, 0.035, 0.035], INV = [0.6, 0.6, 0.5, 0.7, 0.7, 0.5, 0.8, 1, 1.6, 1.6, 2, 2, 1, 1, 1.5, 1.5, 2, 2];
const STIFF = [[0, 1], [0, 2], [1, 2], [3, 4], [3, 5], [4, 5], [3, 6], [4, 6], [5, 6], [2, 5], [6, 7], [3, 8], [4, 9], [8, 10], [9, 11], [0, 12], [1, 13], [12, 14], [13, 15], [14, 16], [15, 17]];
const LIMIT = [[0, 3, 0.80, 1.06], [1, 4, 0.80, 1.06], [0, 4, 0.84, 1.07], [1, 3, 0.84, 1.07], [7, 5, 0.86, 1.02], [7, 3, 0.8, 1.25], [7, 4, 0.8, 1.25], [12, 16, 0.80, 1.14], [13, 17, 0.80, 1.14]]; // of the length at the start
const SPAN = [[0, 14, 0.36, 0.80], [1, 15, 0.36, 0.80], [3, 10, 0.20, 0.54], [4, 11, 0.20, 0.54], [12, 13, 0.16, 0.95], [14, 15, 0.13, 1.3], [12, 5, 0.36, 9], [13, 5, 0.36, 9], [8, 2, 0.22, 9], [9, 2, 0.22, 9], [10, 5, 0.19, 9], [11, 5, 0.19, 9]], H = 1 / 120;

export function createRagdoll() {
  const p = Array.from({ length: N }, V), q = Array.from({ length: N }, V), rest = new Float32Array(STIFF.length), lim = new Float32Array(LIMIT.length), tone = [0, 0, 0, 0]; let grip = 0.75, t = 0, left = 0;
  const pull = (i, j, len, k) => { a.subVectors(p[j], p[i]); const l = a.length() || 1e-4, s = k * (l - len) / (l * (INV[i] + INV[j])); p[i].addScaledVector(a, s * INV[i]); p[j].addScaledVector(a, -s * INV[j]); };
  /** knees bend forward, elbows back: the joint may not cross the line between its neighbours */
  const hinge = (i, j, k, f, sign) => { a.subVectors(p[k], p[i]); const u = b.subVectors(p[j], p[i]).dot(a) / (a.lengthSq() || 1); b.addScaledVector(a, -u); const d = b.dot(f) * sign; if (d < 0.01) { const m = (0.01 - d) * 0.5 * sign; p[j].addScaledVector(f, m); p[i].addScaledVector(f, -m * 0.4); p[k].addScaledVector(f, -m * 0.4); } };
  return {
    p, get time() { return t; },
    /** the points are filled in by the caller; v: how he was moving, hit: the push of the bullet, high: how far up it came in, 0 feet .. 1 head; hold: seconds until the muscles have let go */
    start(v, hit, high, hold) {
      t = left = 0; grip = hold; const Y = p[6].y || 1; for (let i = 0; i < N; i++) { const h = Math.max(0, p[i].y) / Y, near = Math.exp(-(((h - high * 1.1) / 0.45) ** 2)); a.copy(v).multiplyScalar(i > 13 ? 0.6 : 0.9).addScaledVector(hit, near * (i > 7 && i < 12 ? 0.5 : 1)); q[i].copy(p[i]).addScaledVector(a, -H); }
      STIFF.forEach(([i, j], k) => rest[k] = p[i].distanceTo(p[j])); LIMIT.forEach(([i, j], k) => lim[k] = p[i].distanceTo(p[j])); for (let k = 0; k < 4; k++) tone[k] = p[SPAN[k][0]].distanceTo(p[SPAN[k][1]]);
    },
    /** floor(x, z): ground height; wall: {n, d} the plane n.p = d he may not cross, or null */
    step(dt, floor, wall) {
      for (left = Math.min(left + dt, 0.1); left >= H; left -= H) {
        t += H; if (t > 4) continue; const calm = t > 2.4 ? 0.5 : t > 1.6 ? 0.92 : 0.995, brace = 0.2 * Math.max(0, 1 - t / grip); // muscles let go in under a second, he does not turn to rope at once
        for (let i = 0; i < N; i++) { a.subVectors(p[i], q[i]).multiplyScalar(calm); q[i].copy(p[i]); p[i].add(a); p[i].y -= 9.81 * (i < 8 ? 1 - 0.6 * Math.max(0, 1 - t / 0.45) : 1) * H * H; } // the legs still carry some of the trunk as they fold
        for (let n = 0; n < 8; n++) {
          for (let k = 0; k < STIFF.length; k++) pull(STIFF[k][0], STIFF[k][1], rest[k], 1);
          for (let k = 0; k < LIMIT.length; k++) { const L = LIMIT[k], d = p[L[0]].distanceTo(p[L[1]]) / lim[k]; if (d < L[2]) pull(L[0], L[1], L[2] * lim[k], 0.6); else if (d > L[3]) pull(L[0], L[1], L[3] * lim[k], 0.6); }
          for (let k = 0; k < SPAN.length; k++) { const L = SPAN[k], d = p[L[0]].distanceTo(p[L[1]]); if (d < L[2]) pull(L[0], L[1], L[2], 0.7); else if (d > L[3]) pull(L[0], L[1], L[3], 1); if (k < 4 && brace) pull(L[0], L[1], tone[k], brace); }
          a.subVectors(p[0], p[1]); b.subVectors(p[2], p[1]); c.crossVectors(b, a).normalize(); fwd.copy(c); for (let s = 0; s < 2; s++) hinge(s, 12 + s, 14 + s, fwd, 1);
          a.subVectors(p[3], p[4]); b.subVectors(p[6], p[5]); c.crossVectors(b, a).normalize(); fwd.copy(c); for (let s = 0; s < 2; s++) hinge(3 + s, 8 + s, 10 + s, fwd, -1);
          for (let i = 0; i < N; i++) { if (wall) { const d = wall.d - R[i] - p[i].x * wall.n.x - p[i].z * wall.n.z; if (d < 0) p[i].addScaledVector(wall.n, d); } const y = floor(p[i].x, p[i].z) + R[i]; if (p[i].y < y) { p[i].y = y; const g = t > 2.4 ? 1 : t > 1.2 ? 0.5 : 0.16; p[i].x += (q[i].x - p[i].x) * g; p[i].z += (q[i].z - p[i].z) * g; } }
        }
      }
    },
  };
}
