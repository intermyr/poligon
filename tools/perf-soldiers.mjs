// node tools/perf-soldiers.mjs [OUT.png] : frame cost of seven players in sight, the soldier models against the plain figures. Dev server on :5180.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] }), kill = setTimeout(() => process.exit(1), 60000);
try { const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('pageerror', (e) => console.log('pageerror', e.message)); await p.goto('http://localhost:5180/index.html?auto&weapon=m4a1'); await p.waitForFunction(() => window.__ready);
  const run = (models) => p.evaluate(async (models) => { G.manual = true; const A = await import('/src/net/avatar.js'); if (models) await A.warmAvatars(G); const gl = G.renderer.getContext(), px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    G.player.teleport(0, -8, 0, 0); G.step(20); const c = G.camera.position.clone(), men = Array.from({ length: 7 }, (_, i) => A.createAvatar(G, { team: i & 1 ? 'b' : 'a', color: 0xd9603b })), t = [];
    const pose = () => men.forEach((m, i) => m.setPose({ x: c.x + (i - 3) * 0.95, y: G.world.groundHeight(c.x + (i - 3) * 0.95, c.z - 5 - (i % 3)), z: c.z - 5 - (i % 3), yaw: Math.PI + (i - 3) * 0.12, pitch: 0, alive: true, grounded: true, stance: i === 2 ? 1 : 0, ads: i & 1, weapon: i & 1 ? 'ak74m' : 'm4a1' }, 1 / 60));
    for (let i = 0; i < 60; i++) { pose(); const a = performance.now(); G.step(1); sync(); if (i > 19) t.push(performance.now() - a); } if (!models) for (const m of men) m.dispose(); return +t.sort((x, y) => x - y)[t.length >> 1].toFixed(1); }, models);
  console.log(JSON.stringify({ plainMs: await run(false), soldiersMs: await run(true) })); if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
} finally { clearTimeout(kill); await b.close(); }
