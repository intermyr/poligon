/**
 * The soldier model: two teams, one mesh and three textures each, in the bind pose of avatar-body.js. Loaded once, when the player joins a room.
 * Made in Blender from CC0 parts (britdawgmasterfunk's Military Character Kit, MakeHuman body). File: "SL1", counts, box; then u16x4 position, i8x4 normal, u16x2 uv, u8x4 bones, u8x4 weights, u32 index.
 */
import * as THREE from 'three';
import { TEAMS } from './team.js';
const FILES = {
  a: { near: new URL('./soldier/a.bin', import.meta.url), far: new URL('./soldier/a_far.bin', import.meta.url), color: new URL('./soldier/a_color.webp', import.meta.url), orm: new URL('./soldier/a_orm.webp', import.meta.url), normal: new URL('./soldier/a_normal.webp', import.meta.url) },
  b: { near: new URL('./soldier/b.bin', import.meta.url), far: new URL('./soldier/b_far.bin', import.meta.url), color: new URL('./soldier/b_color.webp', import.meta.url), orm: new URL('./soldier/b_orm.webp', import.meta.url), normal: new URL('./soldier/b_normal.webp', import.meta.url) },
};
let job = null, ready = null;

export function parseSoldier(buf) {
  const h = new DataView(buf); if (h.getUint32(0, true) !== 0x31444c53) throw new Error('not a soldier file');
  const n = h.getUint32(4, true), k = h.getUint32(8, true), f = (i) => h.getFloat32(16 + i * 4, true), q = new Uint16Array(buf, 40, n * 4), pos = new Float32Array(n * 3); let o = 40 + n * 8;
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) pos[i * 3 + j] = f(j) + q[i * 4 + j] / 65535 * f(3 + j);
  const g = new THREE.BufferGeometry(), add = (name, T, size, norm) => { g.setAttribute(name, new THREE.BufferAttribute(new T(buf, o, n * size), size, norm)); o += n * size * T.BYTES_PER_ELEMENT; };
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); add('normal', Int8Array, 4, true); add('uv', Uint16Array, 2, true); add('skinIndex', Uint8Array, 4, false); add('skinWeight', Uint8Array, 4, true);
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, o, k), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 1.9); return g;
}

export function loadSoldiers() {
  const mesh = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('soldier ' + r.status); return parseSoldier(await r.arrayBuffer()); }, loader = new THREE.TextureLoader();
  const tex = async (u, srgb) => { const t = await loader.loadAsync(u.href); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; };
  return job ??= Promise.all(TEAMS.map(async (id) => { const F = FILES[id], [near, far, color, orm, normal] = await Promise.all([mesh(F.near), mesh(F.far), tex(F.color, true), tex(F.orm), tex(F.normal)]); return [id, { near, far, color, orm, normal }]; }))
    .then((all) => ready = Object.fromEntries(all), (e) => { job = null; throw e; }); // a failed download may be tried again on the next join
}
/** null until loaded: the caller falls back to the plain figure */
export const soldier = (team) => ready?.[team] ?? null;

/** one material per player: the arm band has his colour. All of them share one program. */
export function soldierMaterial(s, cover) {
  const band = { value: new THREE.Color() }, m = new THREE.MeshStandardMaterial({ name: 'avatar.soldier', map: s.color, normalMap: s.normal, roughnessMap: s.orm, aoMap: s.orm, roughness: 1, metalness: 0 });
  m.customProgramCacheKey = () => 'avatar.soldier'; m.userData.band = band.value;
  m.onBeforeCompile = (p) => {
    p.uniforms.uBand = band;
    p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBand;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vBand = vec2( position.y, dot( skinWeight, step( vec4( 3.5 ), skinIndex ) * step( skinIndex, vec4( 5.5 ) ) ) );'); // upper arms are bones 4 and 5
    p.fragmentShader = p.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBand; varying vec2 vBand;').replace('#include <map_fragment>', '#include <map_fragment>\n { float k = step( 0.85, vBand.y ) * smoothstep( 1.268, 1.271, vBand.x ) * ( 1.0 - smoothstep( 1.319, 1.322, vBand.x ) ); diffuseColor.rgb = mix( diffuseColor.rgb, uBand * ( 0.75 + 1.6 * dot( diffuseColor.rgb, vec3( 0.33 ) ) ), k ); }');
    cover?.patch(p);
  };
  return m;
}
