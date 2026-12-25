// Only the lobby loads in single player. Joining opens one connection to the game server.
import { MAP_ID, MAPS, mapOfCode, travel, takeErrand } from '../maps/maps.js';
import { CODE } from '../maps/room.js';
import { teamOf } from './team.js';
const COLORS = [0xd9603b, 0x6fa3b8, 0xc9a94a, 0x86a35a, 0xb07fa8, 0x5fa58f, 0xc98a73, 0x9aa0c0];
let ui = null;
for (const type of ['keydown', 'keyup']) addEventListener(type, e => ui?.key(e), true);
const fail = code => Object.assign(new Error(code), { code });

export function createNet(ctx) {
  const { bus } = ctx, peers = new Map(), offs = [];
  const me = { id: 0, nick: '', color: COLORS[0], hp: 100, kills: 0, deaths: 0, alive: true, safe: true };
  let seat = 0, P, makeAvatar, makeRemote, link, combat, commands, warm, serverOffset = 0;
  const net = {
    ctx, active: false, code: '', status: '', peers, me, join, leave, update, create, home,
    get serverTime() { return (performance.now() + serverOffset) / 1000; },
    drill(run) { net.move(drillPad(run)); },
    move(pad) { if (net.active) link.send({ type: 'move', pad }); },
  };
  function state(status) {
    net.status = status;
    bus.emit('net:state', { active: net.active, code: net.code, status });
  }
  const settle = () => state(peers.size ? 'online' : 'waiting');

  function home() {
    if (net.active) {
      if (!ctx.map.pvp) net.move('home');
      return true; // the arena spawn is already in the welcome message
    }
    const spots = ctx.map.spawns;
    if (!spots.length) return false;
    const p = spots[Math.floor(Math.random() * spots.length)];
    ctx.player.teleport(p.x, p.z, p.yaw);
    return true;
  }
  async function create(map = MAP_ID) {
    if (map === MAP_ID) return join();
    if (!Object.hasOwn(MAPS, map)) throw fail('badcode');
    leave();
    travel(map, { go: { create: true } });
    throw fail('left');
  }
  async function join(value = '') {
    const code = String(value).trim().toUpperCase();
    if (code && !CODE.test(code)) throw fail('badcode');
    if (net.active && net.code === code) return code;
    leave();
    if (code && mapOfCode(code) !== MAP_ID) {
      state('connecting');
      travel(mapOfCode(code), { code, go: { join: code } });
      throw fail('left');
    }
    const my = ++seat;
    net.code = code;
    state('connecting');
    try {
      const [transport, protocol, remote, avatar, effects, inputs] = await Promise.all([
        import('./link.js'), import('./proto.js'), import('./remote.js'),
        import('./avatar.js'), import('./combat.js'), import('./commands.js'),
      ]);
      P = protocol;
      makeAvatar = avatar.createAvatar;
      makeRemote = remote.createRemote;
      await (warm ??= avatar.warmAvatars(ctx).catch(e => console.warn('[net] warm', e)));
      if (my !== seat) throw fail('left');
      link = transport.createLink({ code, map: MAP_ID, nick: P.cleanNick(me.nick) || 'Стрелок',
        onMessage: m => { if (my === seat) receive(m); },
        onDisconnect: reason => { if (my === seat) leave(reason); },
      });
      const welcome = await link.ready;
      if (my !== seat) throw fail('left');
      serverOffset = welcome.now - performance.now();
      Object.assign(me, welcome.me, { color: COLORS[welcome.me.id - 1], rtt: 0 });
      net.active = true;
      net.code = welcome.code;
      ctx.player.teleport(welcome.x, welcome.z, welcome.yaw);
      ctx.player.setStance('stand', true);
      if (ctx.timeScale !== 1) { ctx.timeScale = 1; bus.emit('slowmo', { on: false }); }
      commands = inputs.createCommands(ctx, me, link.send);
      combat = effects.createCombat(ctx, net);
      const bye = () => leave(), vis = () => commands?.post(0);
      addEventListener('pagehide', bye);
      document.addEventListener('visibilitychange', vis);
      offs.push(() => removeEventListener('pagehide', bye), () => document.removeEventListener('visibilitychange', vis),
        bus.on('weapon:fire', commands.fire), bus.on('weapon:equip', commands.equip));
      ctx.killhouse?.door.set(welcome.door, 0, true);
      offs.push(bus.on('door:request', ({ open }) => link.send({ type: 'door', open })),
        bus.on('drill:end', () => link.send({ type: 'endDrill' })));
      commands.equip();
      for (const peer of welcome.peers) admit(peer);
      if (ctx.drills?.run) net.drill(ctx.drills.run);
      settle();
      return net.code;
    } catch (e) {
      if (my === seat) leave(typeof e.code === 'string' ? e.code : 'failed');
      throw e;
    }
  }

  function leave(status = '') {
    seat++;
    for (const off of offs.splice(0)) off();
    link?.close();
    link = commands = null;
    for (const id of [...peers.keys()]) drop(id);
    combat?.dispose();
    combat = null;
    const was = net.active || net.status;
    net.active = false;
    net.code = '';
    if (was || status) state(status);
  }

  function admit(info) {
    const color = COLORS[info.id - 1];
    const avatar = makeAvatar(ctx, { color, team: teamOf(info.id) });
    avatar.root.visible = false;
    avatar.setName(info.nick);
    avatar.setWeapon(info.weapon);
    peers.set(info.id, { ...info, color, avatar, remote: makeRemote(), pose: null, buf: {}, rtt: 0 });
    bus.emit('net:join', { id: info.id, nick: info.nick });
  }
  function drop(id) {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    bus.emit('net:leave', { id, nick: p.nick });
    p.avatar.dispose();
  }
  const byId = id => id === me.id ? me : peers.get(id);
  function row(id, ack, life, rtt, view) {
    const q = byId(id);
    if (!q || q.life !== life) return;
    q.rtt = rtt;
    const now = performance.now();
    if (q === me) {
      commands.reconcile(ack, life, view);
      serverOffset += P.tickDiff(view.getUint32(3, true), P.ticks(now + serverOffset - rtt / 2)) * 0.1;
    } else q.remote.push(view, now);
  }
  function receive(m) {
    if (m instanceof DataView) {
      if (m.getUint8(0) === P.SNAPSHOT) return P.readSnapshot(m, row);
      const shot = P.readShotEvent(m);
      if (!shot || !peers.has(shot.id)) return;
      const age = Math.max(0, P.tickDiff(P.ticks(net.serverTime * 1000), shot.tick));
      if (age < 600) bus.emit('net:shot', { ...shot, age });
    } else if (m.type === 'joined') { admit(m.player); settle(); }
    else if (m.type === 'left') { drop(m.id); settle(); }
    else if (m.type === 'door') ctx.killhouse?.door.set(m.dir, 0, true);
    else if (m.type === 'hit') {
      const from = byId(m.from), to = byId(m.to);
      if (!from || !to) return;
      to.hp = m.hp;
      if (from === me || to === me) bus.emit('net:hit', m);
      if (to === me) bus.emit('net:hurt', m);
      else to.avatar.hit(m.zone);
      if (!m.kill) return;
      to.alive = false;
      to.deaths = m.deaths;
      from.kills = m.kills;
      bus.emit('net:kill', { ...m, killer: from.id, victim: to.id });
      if (to === me) bus.emit('net:death', { by: from.id });
      else to.avatar.die(m.dir);
    } else if (m.type === 'spawn' || m.type === 'move') {
      const q = byId(m.id);
      if (!q) return;
      q.life = m.life;
      q.safe = m.safe;
      if (m.type === 'spawn') { q.alive = true; q.hp = 100; }
      if (q === me) {
        commands.reset();
        ctx.player.teleport(m.x, m.z, m.yaw, m.pitch, m.y);
        if (m.type === 'spawn') {
          ctx.player.setStance('stand', true);
          ctx.handling.resupply();
          bus.emit('net:respawn', { id: me.id });
        }
      } else {
        q.remote = makeRemote();
        q.avatar.revive();
        if (m.type === 'spawn') bus.emit('net:spawn', m);
      }
    }
  }

  function update(dt) {
    ui?.update(dt);
    if (!net.active) return;
    const now = performance.now();
    for (const q of peers.values()) {
      q.jitter = q.remote.jitter;
      if (!q.remote.sample(now, q.buf)) continue;
      const o = q.pose = q.buf;
      q.avatar.root.visible = true;
      q.away = o.away;
      q.safe = o.safe;
      o.alive = q.alive;
      o.hp = q.hp;
      q.weapon = o.weapon;
      q.avatar.setPose(o, dt);
    }
    combat.update(dt);
    commands.post(dt);
  }
  setTimeout(async () => {
    try { ui = (await import('./ui.js')).createNetUi(ctx, net); }
    catch (e) { console.error('[net] ui', e); }
    const go = takeErrand();
    if (go) ui?.errand(go);
  }, 0);
  return net;
}

function drillPad(run) {
  return run.id === 'group' && run.stats.weapon.sidearm ? 'group-pistol' : run.id;
}
