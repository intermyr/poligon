/** Blends the captured walks and runs by speed and direction. Pure functions of what it is told: the server's hitboxes use the same code. */
import { CLIPS } from './gait-data.js';
import { clamp, lerp, smooth, invLerp } from '../core/math.js';
const K = [CLIPS.walk, CLIPS.jog, CLIPS.run, CLIPS.back, CLIPS.side], POW = [0.5, 0.35, 0.5, 0.5, 0.42], MIRROR = [-1, 1, 1, -1, 1, -1, -1, 1, -1];
const cyc = (a, p) => { const q = (p - Math.floor(p)) * 32, i = q | 0; return lerp(a[i & 31], a[(i + 1) & 31], q - i) / 1000; };
const seg = (a, o, u) => { const q = clamp(u) * 16, i = Math.min(15, q | 0); return lerp(a[o + i], a[o + i + 1], q - i) / 1000; };

export function createGait() {
  const w = [1, 0, 0, 0, 0]; let left = false, high = 1;
  const g = {
    freq: 1, duty: 0.6, ahead: 0.4, body: new Float32Array(9),
    /** fwd, right: speed along and across the hips, m/s; crouch 0..1 */
    set(fwd, right, crouch) {
      const v = Math.hypot(fwd, right), n = v || 1, c = fwd / n, s = Math.abs(right / n), side = smooth(invLerp(0.55, 0.95, s)), back = c < 0 ? 1 - side : 0, f = 1 - side - back, run = smooth(invLerp(1.9, 2.9, v)) * (1 - crouch), fast = smooth(invLerp(3.4, 5.5, v));
      w[0] = f * (1 - run); w[1] = f * run * (1 - fast); w[2] = f * run * fast; w[3] = back; w[4] = side; left = right < 0; high = 1 + clamp(v - 0.7, 0, 1.6);
      g.freq = g.duty = g.ahead = 0; for (let i = 0; i < 5; i++) if (w[i]) { const k = K[i]; g.freq += w[i] * k.freq * clamp(v / k.speed, 0.35, 4) ** POW[i]; g.duty += w[i] * (k.duty - (i > 2 ? 0.055 : i ? 0.05 : 0.03) * clamp(v / k.speed - 1, 0, i > 2 ? 3.5 : 2)); g.ahead += w[i] * k.ahead; }
      g.freq *= 1.05 + 0.3 * crouch; // a loaded man takes shorter steps
    },
    /** hips and chest at phase p of the right foot */
    sample(p) { for (let j = 0; j < 9; j++) { let r = 0; for (let i = 0; i < 5; i++) if (w[i]) r += w[i] * (i === 4 && left ? MIRROR[j] * cyc(K[i].body[j], p + 0.5) : cyc(K[i].body[j], p)); g.body[j] = r; } return g.body; },
    stance(q) { let r = 0; for (let i = 0; i < 5; i++) if (w[i]) r += w[i] * (q < 15 / 16 ? seg(K[i].pitch, 0, q) : lerp(K[i].pitch[15], K[i].pitch[16], clamp(q * 16 - 15)) / 1000); return r; },
    swing(u) { return mix('pitch', 16, u); }, reach(u) { return mix('reach', 0, u); }, lift(u) { let r = 0; for (let i = 0; i < 5; i++) if (w[i]) r += w[i] * seg(K[i].lift, 0, u) * (i > 2 ? high : 1); return r; },
  };
  function mix(key, o, u) { let r = 0; for (let i = 0; i < 5; i++) if (w[i]) r += w[i] * seg(K[i][key], o, u); return r; }
  return g;
}
