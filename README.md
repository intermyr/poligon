# Полигон

A first-person firing range in the browser, shot like body-camera footage. Built with three.js.

**[Browser demo](https://poligon-ten.vercel.app)** (desktop, mouse and keyboard, a decent GPU). The demo may run an older build. The interface is in Russian.

![Firing line](docs/range.jpg)

## What is in it

- **Ten guns:** M4A1, AK-74M, SCAR-H, MP5A3, Glock 17, M1911A1, Python .357, Remington 870, AWM and M249, modelled in code at real-world scale, with reload, inspect and field-strip views.
- **Gunsmith:** optics, muzzle devices, barrels, stocks, grips, lights and lasers, magazines, ammunition, finishes and wear. Parts change how the gun handles.
- **Ballistics:** flight time, drop, drag, wind, penetration and ricochets. Magnified optics render a real second view.
- **Range:** paper, steel, pop-ups, breakables, gongs out to 800 m, a kill house, a battlefield, eight timed drills.
- **Bazaar:** a second map made for player against player, a desert town with three lanes and two sites. Pick it in the menu.
- **Multiplayer:** free-for-all for up to 8 players per room, joined by link or code. A Node.js game server simulates movement and combat over WebSocket.
- **Look and sound:** body camera, clean camera and night vision, four times of day. Models, textures and sounds are generated in code.

![Battlefield](docs/battlefield.jpg)
![Gunsmith](docs/gunsmith.jpg)
![Bazaar](docs/bazaar.jpg)

## Controls

| Key | Action |
|---|---|
| WASD, Shift, Alt, Space | move, sprint, slow walk, jump or vault |
| C / Z, Q / E | crouch / prone, lean |
| LMB / RMB, wheel | fire / toggle aim, zoom |
| R, T, X, F | reload, check magazine, fire mode, inspect |
| B, M | gunsmith, drills |
| 1–9, 0 | choose a gun |
| L, P | weapon light, laser |
| K, N, J, H | clean camera, night vision, slow motion, HUD |

## Run locally

Use Node.js 22.13+ and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:5180. Vite runs the client and game server together. The browser opens a socket only when you create or join a room.

`viewer.html?weapon=m4a1` shows a single gun. `soldiers.html?pose=aim|run|crouch|prone|dead` shows both player models on the dev server. The scripts in `tools/` drive an installed Chrome for screenshots and checks, for example `node tools/smoke.mjs` while the dev server is running.

`npm run build && npm run bot` starts a local server with one bot in a room and prints the link. The bot walks a circuit and shows every movement.

## Run the production server

```bash
npm run build
npm start
```

Open http://127.0.0.1:8080. The same process serves `dist/`, WebSocket at `/ws` and a health check at `/healthz`. Set `HOST=0.0.0.0` to accept connections from other computers. For an invite link, open the game on an address the other players can reach.

Rooms live in memory. Anyone with the six-character code can join while the room has space. The creator can leave without ending the match. The last player leaving closes the room. A static host alone supports solo play. Point the build at a running game server to enable multiplayer on a separate domain.

See [multiplayer setup and tests](docs/MULTIPLAYER.md) for Docker, HTTPS, separate hosting, rules and limits. See [architecture](docs/ARCHITECTURE.md) and [maps](docs/MAPS.md) for the rest of the game.
