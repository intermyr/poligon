# Architecture

**Product.** A first-person simulator of a big military proving ground. The player tests realistic guns: customise every slot, inspect, field-strip (exploded view), shoot paper, steel, pop-ups, breakables, a kill house, long-range gongs. The look is **raw body-camera footage** (think Unrecord / Bodycam): overcast muted light, real-scale guns, handheld weight, optical lens artefacts, believable dirt. Not arcade, not neon, not low-poly. UI text is **Russian** (model names stay Latin). Solo play has only practice targets. In multiplayer, up to eight players share the range or Bazaar with server-controlled movement and combat. See [Multiplayer](MULTIPLAYER.md).

**Everything is procedural**: no downloaded models, textures, or sounds.

## Conventions
Metres, seconds, kilograms; degrees in authored data, radians in runtime state. World: +Y up, downrange is **-Z**, map in `src/world/layout.js`, ground is `groundHeight(x,z)`.
**Gun space**: -Z muzzle, +Y up, +X the shooter's right; **y=0 bore axis, z=0 trigger face, x=0 centre plane**. True dimensions.
**Layers**: world = 0; gun, hands, casings-in-hand, flash = 1. Lights must `layers.enable(1)`. The pipeline renders layer 0, clears depth, renders layer 1 with the same camera.
**ctx** (`window.G`): `renderer scene camera bus input settings world env player viewmodel handling ballistics targets muzzleFx impactFx audio gunshots foley pipeline scope drills hud menu gunsmith net state timeScale time dt realDt`. See `src/main.js` for order and test hooks.
Test hooks: `index.html?auto&weapon=ID&pos=x,z,yawDeg,pitchDeg&time=overcast|golden|dusk|night&cam=clean|bodycam|nvg`; in `--eval`: `G.manual=true; G.step(n, dt)`; `G.input.sim.down('fire')/up/tap/look(x,y)`; `G.player.teleport(x,z,yaw,pitch)`; `G.settings.setLoadout(id, patch)` then `await G.handling.refresh()`.
NB: with `G.manual=true` the loop is frozen, step it yourself; end with a step so the last frame is drawn (the drawing buffer is preserved in auto mode).

## Weapon model: `src/weapons/models/<id>.js`
`export default function build({ M, kit, opts, spec, stats }) -> { root, parts, anchors, motion, explode, clips, setAmmo?, update?, onOptic?, lockOpen?, openBolt? }`
- `M` materials (names in `materials.js`): receiver (finish-coloured metal), furniture (finish-coloured polymer/wood), polymer, polymerFine, steel, blued, stainless, bolt, chrome, alu, rubber, wood, woodDark, ivory, bakelite, fabric, brass, copper, steelCase, lead, hull, paintWhite, paintRed, tritium, fiber, bore, glass. Never create your own body materials: finish, wear and camo come from M.
- `kit` = `src/weapons/kit.js`: read it fully. `side()` (side profile [z,y], with fillets and holes) is the workhorse; `front() top() lathe() cyl() tube() loft() rail() csg() pipe() spring() pin() screw() marking() cartridge()`; `Part` for movable groups with a pivot; `anchor()`.
- `opts` is the full loadout: build the chosen variant of every slot in `spec.parts` (barrel, stock, handguard, grip, slide, magazine).
- `parts`: `{name: THREE.Group}`, rest pose = bolt closed. Use these names where they exist: `body` (static), `barrel`, `bolt`, `slide`, `chargingHandle`, `trigger`, `hammer`, `selector`, `magazine`, `magRelease`, `dustCover`, `forend`, `boltHandle`, `cylinder`, `crane`, `feedCover`, `belt`, `slideStop`, `stock`, `ejectorRod`, plus your own (`shell`, `round`, `mag2` ...). Hidden helper parts are fine (visibility via clip `v` tracks; a part whose default is hidden: set `group.children` visibility yourself in `update`).
- `motion`: how the part moves over the fire cycle, `{ bolt:{p:[0,0,travel]}, slide:{p}, barrel:{p,r,from,to}, trigger:{r:[deg,0,0]}, hammer:{r:[deg,0,0]} /* rest = fallen, motion = cocked */, selector:{axis:[1,0,0], modes:{safe:0,semi:90,auto:180}}, forend:{manual:true}, ... }`. `from/to` 0..1 delays a part within the stroke (barrel tilt starts after unlocking). `manual:true` = only clips move it.
- `explode`: `{part:[x,y,z]}` metres each part flies out in the field-strip view. Make internals worth seeing: bolt group, recoil spring + guide rod, hammer, barrel. Split the body into upper/lower (`upper`, `lower`) if it is real.
- `anchors` (via `kit.anchor`): `muzzle` (barrel thread shoulder, userData {boreR, threadR}; muzzle devices grow to -Z from here), `optic` (centre of the rail top where an optic sits, +Y up), `sight` (the EYE position for iron sights: on the sight line, 0.05-0.12 m behind the rear sight for long guns, ~0.45-0.5 m for pistols; its -Z must pass exactly through rear notch/aperture and front post top), `underbarrel`, `tactical` (rail mounts: local **+Y = outward normal of the rail**, -Z forward; so underbarrel is rotated [0,0,180]), `ejection` (at the port; +X = throw direction, may be yawed), `gripR`, `gripL`, `gripMag` (inside `magazine`), and any hand spots your clips need (`gripCharge`, `gripBolt`, `gripPump`, `gripSlide` ... parented to the moving part with the `part` argument).
- **Grip frame** (hand target): the hand holds a cylinder of `userData.radius` along local **Y**, origin on its axis; **+Y points to the thumb/index side, the palm is on the +Z side, fingers wrap round the -Z side**. Pistol grip right hand: +Y up along the grip, +Z rear: `r:[~-18,0,0]`. Left hand under a handguard: +Y forward along the barrel, palm below it: `r:[-90,180,0]` (the older `[-90,0,0]` is corrected by hands.js). `userData.pose`: pistolGrip | handguard | cClamp | verticalGrip | support (left hand wrapped over the right on a pistol) | pump | bolt | charge | pinch | mag | flat | open.
- `setAmmo(roundsInMag, max, chambered)`: show/hide top rounds, shorten the belt, spin/empty cylinder chambers.
- `clips`: author `draw, reload, reloadEmpty, inspect, magCheck, fireMode, holster` (plus `cycle` for pump/bolt; `shellStart, shellInsert, shellEnd` for the shotgun; `chamberCheck` if you like). Format in `src/weapons/clip.js`; look at `DEFAULT_CLIPS` in viewmodel.js. They must look like a trained shooter handling this exact gun: anticipation, weight, contact, follow-through, the gun rolls into the workspace, the muzzle dips when the mag seats, nothing linear. The hand must visibly hold what moves: magazine track and `handL.at: gripMag` together. Realistic times (tactical reload ~2.0-2.6 s, inspect 4-6 s showing both sides, the chamber and one characteristic action).
  Events: `magOut magIn ammo` (the moment the counter refills; required in reload clips) `boltBack boltForward boltLock` (boltForward releases a locked bolt by itself: do not also key the bolt then) `boltUp boltDown pumpBack pumpForward eject shellIn cylinderOpen cylinderClose casesOut coverOpen coverClose beltIn magDrop selector cloth tap`.
- In the viewer: `viewer.html?weapon=ID&sheet=left,right,top,q`, `&set=barrel:cqb,optic:iron`, `&view=ads`, `&strip=reload&n=12&view=fp`, `&open=1`, `&explode=1`, `&zoom=3&at=0,0,-0.05`.

## Attachments
`optics.js buildOptic(id,{M,spec,stats}) -> {root, kind:'dot'|'holo'|'scope', aim (eye position behind the ocular at real eye relief, -Z = optical axis), zoom:[min,max]|null, lens..., update(dt, vm)}`; root sits on the rail top (y=0), +Y up. `muzzles.js buildMuzzle(id,{M,spec,stats,boreR,threadR}) -> {root, tip, length}`. `rails.js buildUnderbarrel / buildTactical -> {root, grip?, light?, laser?, update?}`, growing +Y from the rail.

## Events on `ctx.bus`
`weapon:fire {stats, origin, dir, quat, model, mag}` · `weapon:dryfire {stats}` · `weapon:mech {type, clip, weapon, model}` (all clip events) · `weapon:equip {id, stats}` · `weapon:model {model}` · `weapon:mode {mode}` · `weapon:eject {spent:true, caliber, pos, quat, vel}` · `bullet:impact {point, normal, dir, surface, object, instanceId, thickness, target, velocity, energy, stats, travel, time, penetrated, ricochet}` · `bullet:flyby {pos}` · `target:hit {target, hit, zone, points, kill, distance}` · `targets:reset` · `breakable:break {kind, pos}` · `player:step {surface, sprint, pos}` · `player:land {speed}` · `player:stance {stance}` · `settings:change {key, value}` · `loadout:change {weapon, patch}` · `state {state, prev}` · `slowmo {on}` · `drill:start|update|end {...}` · `toast {text, kind}` · `light:toggle {on}` · `laser:toggle {on}` · `resize {w,h}`.

## Handling state other systems read
`ctx.handling`: `id stats mag ammo{id:{mag,chamber}} mode ads(0..1) zoom busy state heat(0..1) zero(m) lightOn laserOn equip(id) refresh()`. `ctx.player`: `position(feet) velocity yaw pitch roll lean(-1..1) stance('stand'|'crouch'|'prone') eyeHeight sprinting moving(0..1) grounded breath(0..1) holdingBreath kick{pitch,yaw,roll} teleport()`. `ctx.env`: `sun sunDir preset exposure isNight setTime(name) windAt(pos,t) fogColor lightning`. `ctx.pipeline`: `render setSize override({scene,camera}) exposure flash(0..1)`.

## Visual direction
World: a worn Eastern-European proving ground in late autumn. Wet clay, gravel, dead grass, birches and pines, cracked concrete, faded olive paint, rust, sandbags; muted, low saturation, soft overcast light with real contrast in contact shadows. UI tokens in `src/ui/tokens.css`: matte olive-black ink, bone text, ONE accent (range-flag orange `--flag`), condensed Sofia Sans for labels, Martian Mono for numbers. Military data-plate / stencil / field-manual character. No glassmorphism, no glow, no gradient text, no rounded cards, no emoji.

## Player models

- `src/net/avatar.js` poses 16 bones for every remote player. `src/net/soldier.js` supplies the mesh and textures for team A or B, which are loaded when a room is joined. If they fail to load, the procedural figure from `avatar-body.js` is used.
- `src/net/team.js` picks the look from the slot: odd slots are team A, even slots are team B. This is appearance only. There are no team rules, scores or friendly fire settings. The arm band keeps the player's own colour.
- Hitboxes come from `avatar-body.js` on the client and the server. They do not depend on the model.

## Player movement

- `src/net/gait.js` blends captured walks and runs by speed and direction. `gait-data.js` holds the averaged cycles. There is no real sprint, crouched or fast sideways capture in it: those are extrapolated from the nearest cycle.
- `stepFeet` in `avatar.js` keeps a standing foot fixed in the world, and the hips and knees follow by inverse kinematics. Leaning into starts and stops, bending on landing and the gun lagging behind a turn are added on top.
- The server poses its hitboxes with the same code, so a change here moves the hitboxes too.
- `fight` in `avatar.js` is the fighting stance: bent knees, rounded back, head forward. Keep the top of the standing head above 1.70 m. The player's own eyes are at 1.68 m, and he must not shoot over cover that hides his head.
- `soldiers.html?film=8&view=side&go=4.2,0` (dev server) shows one movement as a row of moments. The other parameters are listed in `src/dev/soldiers.js`.
- `src/net/ragdoll.js` drives a dead player's fall on the client only. The body lies differently on every screen. It meets the ground and the first wall in the way, nothing else.
- `node tools/test-motion.mjs` measures foot sliding, jumps between frames and falls. It is part of `npm test`.

## First-person hands
- `src/weapons/hands-mesh.js` holds an anatomical hand cage (MakeHuman, CC0). `hands-rig.js` smooths it once on load and owns the joint table `FINGERS`/`THUMB`; the glove artwork, weights and grip solver all read that table, so change the mesh and the table together.
- Grips are solved against the real triangles of the gun (`hands-grasp.js`). To change how something is held, edit its entry in `POSES`, or move the grip anchor of that one gun; then look at it with `hands-dev.js` `sheet()`.
- Motion lives in `hands.js`. A reach lets go finger by finger, travels in the shape of the next grip and closes from the index down. The wrist and forearm trail behind. `alive()` adds the squeeze on a shot, the thumb on the selector (only where a left-side selector is within reach) and the regrip of a quiet hand. All of it is switched off in the viewer, which shows settled poses; check motion in the game.
