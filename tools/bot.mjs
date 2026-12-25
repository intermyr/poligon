// npm run bot : local server with one bot to look at. Open the printed link; the bot is already in the room.
// It is an ordinary client: it sends key presses, the server moves it. It walks a circuit in front of the firing line and shows
// every movement in turn, with another gun each round. It fires down range only. Shoot it: it falls, then comes back.
import WebSocket from 'ws';
import { createGameServer } from '../server/http.js';
import { statsFor } from '../server/rules.js';
import { VERSION, KEYS, encodeInput, readSnapshot, decodePose } from '../src/net/proto.js';
const app = createGameServer(), port = Number(process.env.PORT || 8190);
await new Promise((ok, no) => app.server.once('error', no).listen(port, '127.0.0.1', ok));
const host = `127.0.0.1:${port}`, ws = new WebSocket(`ws://${host}/ws`), send = (m) => ws.readyState === 1 && ws.send(m instanceof ArrayBuffer ? m : JSON.stringify(m));
const GUNS = ['ak74m', 'm4a1', 'g17', 'scarh', 'mp5', 'r870', 'awm', 'm249', 'python', 'm1911'], bit = (...k) => k.reduce((a, n) => a | (1 << KEYS.indexOf(n)), 0);
const self = {}, other = {}, near = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
let me, seq = 0, yaw = 0, last = performance.now(), step = 0, t = 0, gun = -1, seen = 0, stuck = 0, nextShot = 0, home = false;
/** [seconds at most, what to do, where to go: metres from the middle of the circuit] */
const ROUND = [
  [9, 'walk', [-4, 1]], [9, 'run', [5, -5]], [9, 'run', [-5, -5]], [9, 'walk', [0, 0]], [4, 'face'], [3, 'strafeL'], [3, 'strafeR'], [3, 'back'], [3, 'walkFace'],
  [2.5, 'aim'], [3, 'fire'], [2.6, 'reload'], [3, 'crouch'], [4, 'crouchWalk'], [3.5, 'prone'], [1.5, 'face'], [1.2, 'jump'], [1.2, 'jump'], [2, 'leanL'], [2, 'leanR'], [3, 'face'],
];
const arm = () => { gun = (gun + 1) % GUNS.length; send({ type: 'equip', weapon: GUNS[gun], parts: {} }); };
ws.on('open', () => send({ type: 'join', code: '', map: 'range', nick: 'Бот', version: VERSION }));
ws.on('close', (code, why) => { console.log('bot disconnected', code, String(why)); process.exit(1); });
ws.on('message', (data, binary) => {
  if (binary) return void readSnapshot(new DataView(data.buffer, data.byteOffset, data.byteLength), (id, ack, life, rtt, view) => { if (!me) return; if (id === me.id) decodePose(view, self); else { decodePose(view, other); seen = performance.now(); } });
  const m = JSON.parse(data);
  if (m.type === 'welcome') { me = { ...m.me, x0: m.x, z0: m.z }; arm(); console.log(`\n  http://${host}/#room=${m.code}\n\n  Ctrl+C stops the server and the bot.`); setInterval(tick, 1000 / 60); }
  if ((m.type === 'spawn' || m.type === 'move') && m.id === me.id) { me.life = m.life; seq = 0; step = t = 0; if (m.type === 'spawn') home = true; }
});
function tick() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; if (self.x === undefined) return;
  if (home && self.alive) { home = false; send({ type: 'move', pad: 'home' }); return; } // killed: back to the firing line, not across the range
  let [dur, act, at] = ROUND[step], keys = 0, stance = 0, ads = 0, jump = false, reloading = false, shot = null, look = 0; t += dt;
  const cx = me.x0, cz = -9, toOther = now - seen < 1000 ? Math.atan2(self.x - other.x, self.z - other.z) : Math.PI;
  if (at) {
    const dx = cx + at[0] - self.x, dz = cz + at[1] - self.z; look = Math.atan2(-dx, -dz); if (Math.hypot(dx, dz) < 0.6) t = dur;
    if (Math.abs(near(look, yaw)) < 0.9) keys |= bit('forward') | (act === 'run' ? bit('sprint') : 0);
    stuck = t > 0.8 && Math.hypot(self.vx, self.vz) < 0.4 ? stuck + dt : 0; if (stuck > 0.25) { keys |= bit(Math.floor(t / 1.4) % 2 ? 'left' : 'right'); jump = stuck > 0.5; if (jump) stuck = 0.26; } // round a table
  } else {
    look = toOther;
    if (act === 'strafeL') keys = bit('left'); if (act === 'strafeR') keys = bit('right'); if (act === 'back') keys = bit('back', 'walk'); if (act === 'walkFace') keys = bit('forward', 'walk');
    if (act === 'leanL') keys = bit('leanL'); if (act === 'leanR') keys = bit('leanR'); if (act === 'jump') jump = t < 0.05;
    if (act === 'crouch' || act === 'crouchWalk') stance = 1; if (act === 'crouchWalk') keys = bit('left'); if (act === 'prone') stance = 2; reloading = act === 'reload';
    if (act === 'aim' || act === 'fire') { look = 0; ads = Math.min(1, t * 4 + (act === 'fire' ? 1 : 0)); keys = bit('ads'); }
    if (act === 'fire' && now > nextShot && Math.abs(near(0, yaw)) < 0.05) { const s = statsFor(GUNS[gun], {}); nextShot = now + Math.max(170, 60000 / s.rpm); keys |= bit('fire'); shot = { weapon: GUNS[gun], suppressed: false, origin: { x: 0, y: 1.65, z: -0.7 }, dir: { x: 0, y: 0, z: -1 } }; }
  }
  yaw += Math.sign(near(look, yaw)) * Math.min(Math.abs(near(look, yaw)), 5 * dt);
  send(encodeInput({ seq: seq = (seq + 1) & 65535, life: me.life, dt, keys, jump, stance, yaw, pitch: 0, ads, aiming: ads > 0, away: false, light: false, laser: false, reloading }, shot));
  if (process.env.BOT_LOG && Math.floor(t * 2) !== Math.floor((t - dt) * 2)) console.log(act, GUNS[gun], self.x.toFixed(1), self.z.toFixed(1), 'stance', self.stance, 'v', Math.hypot(self.vx, self.vz).toFixed(1), 'hp', self.hp);
  if (t >= dur) { t = 0; stuck = 0; if (++step === ROUND.length) { step = 0; arm(); } }
}
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => process.exit(0));
