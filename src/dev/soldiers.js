/** Bench for the soldiers: soldiers.html?view=front|side|back|far &pose=aim|run|crouch|prone|dead &weapon=ID. The poses come from the real avatar.js. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createAvatar } from '../net/avatar.js';
import { loadSoldiers } from '../net/soldier.js';
const Q = new URLSearchParams(location.search), W = innerWidth, H = innerHeight, pose = Q.get('pose') || 'aim', view = Q.get('view') || 'front';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(W, H); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.35; renderer.shadowMap.enabled = true; document.body.append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#8b8f8c'); scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.45;
const sun = new THREE.DirectionalLight('#fff0da', 3.4); sun.position.set(-3, 5, -4); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.01; Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#77736a', roughness: 1 })); floor.receiveShadow = true; scene.add(floor);
const camera = new THREE.PerspectiveCamera(view === 'far' ? 6 : 28, W / H, 0.05, 200), ctx = { scene, camera, renderer, map: {}, world: { groundHeight: () => 0 } };
await loadSoldiers();
const men = ['a', 'b'].map((team, i) => { const m = createAvatar(ctx, { team, color: i ? 0x6fa3b8 : 0xd9603b }); m.setWeapon(Q.get('weapon') || (i ? 'ak74m' : 'm4a1')); return m; });
const at = Q.get('at')?.split(',').map(Number), eye = Q.get('eye')?.split(',').map(Number); // &at=x,y,z&eye=x,y,z  any other view
const V = { front: [0.9, 1.35, -5.2], side: [5, 1.4, -1.2], back: [-1.6, 1.5, 5], far: [3, 1.6, -32] }[view]; camera.position.set(...(eye ?? V)); if (at) camera.lookAt(...at); else camera.lookAt(0, pose === 'prone' || pose === 'dead' ? 0.4 : 0.92, 0);
// &film=N&go=forward,right[&sprint][&ads=1][&stance=1][&every=frames][&stop=frames]  one man, N moments of the same movement next to each other
const film = +Q.get('film') || 0;
if (film) {
  for (const m of men) m.root.visible = false; const [f, r] = (Q.get('go') || '0,0').split(',').map(Number), every = +(Q.get('every') || 5), stop = +(Q.get('stop') || 1e9), gap = 1.25, team = Q.get('team') || 'a';
  for (let i = 0; i < film; i++) { const m = createAvatar(ctx, { team, color: 0xd9603b }), n = 150 + i * every; let d = 0, c = 0; const steps = Array.from({ length: n }, (_, k) => k < stop ? 1 / 60 : 0), D = steps.reduce((a, b) => a + b, 0); m.setWeapon(Q.get('weapon') || 'm4a1');
    for (let k = 0; k < n; k++) { d += steps[k]; const e = D - d; m.setPose({ x: -r * e, y: 0, z: f * e, yaw: 0, pitch: 0, alive: true, grounded: true, stance: +(Q.get('stance') || 0), ads: +(Q.get('ads') || 0), sprint: Q.has('sprint'), weapon: m.weapon }, 1 / 60); } if (view === 'side') { m.root.rotation.y = -Math.PI / 2; m.root.updateMatrixWorld(); } m.root.position.set((i - (film - 1) / 2) * gap, 0, 0); }
  camera.fov = 24; camera.updateProjectionMatrix(); camera.position.set(0, 1.1, (view === 'back' ? 1 : -1) * film * gap * 0.5 / Math.tan(12 * Math.PI / 180) / camera.aspect * 1.02); camera.lookAt(0, 0.9, 0);
} else for (let k = 0; k < 90; k++) men.forEach((m, i) => { const run = pose === 'run'; m.setPose({ x: i ? 0.62 : -0.62, y: 0, z: run ? (90 - k) * 0.075 : 0, yaw: 0.12, pitch: 0, alive: true, grounded: true, stance: pose === 'crouch' ? 1 : pose === 'prone' ? 2 : 0, ads: pose === 'aim' ? i : 0, sprint: false, weapon: m.weapon }, 1 / 60); if (pose === 'dead' && k === 20) m.die(new THREE.Vector3(i ? 1 : 0, 0, 1)); });
renderer.render(scene, camera); renderer.render(scene, camera); console.info('[soldiers]', JSON.stringify({ tris: renderer.info.render.triangles, calls: renderer.info.render.calls })); window.__ready = true;
