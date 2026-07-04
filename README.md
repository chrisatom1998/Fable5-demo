# Turbo Circuit 🏁

A Mario Kart-style 3D racing game that runs entirely in the browser — no build step, no dependencies to install (Three.js is vendored in `vendor/`).

![Genre](https://img.shields.io/badge/genre-kart%20racer-orange) ![Tech](https://img.shields.io/badge/tech-Three.js%20%2B%20vanilla%20JS-blue)

## Play it

Serve the folder with any static file server and open it in a browser:

```bash
cd Fable5-demo
python3 -m http.server 8080
# open http://localhost:8080
```

(A server is required because the game uses ES modules — opening `index.html` directly via `file://` won't work in most browsers.)

## How to play

1. **Pick your racer** — choose one of 7 characters, each with different speed, acceleration, handling, and weight. The other 6 are driven by AI.
2. **Race 3 laps** against the field. Drive into the floating **? boxes** to grab a power-up, then fire it with **Space**.

### Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / reverse |
| `A` `D` / `←` `→` | Steer |
| **Mouse drag** | Steer (hold the button and drag left/right; keyboard still handles the gas) |
| `Shift` | Hold while steering to drift — charge blue then orange sparks, release for a mini-turbo |
| `Space` / `Enter` | Use held item |
| `M` | Mute / unmute |

### Power-ups

| Item | Effect |
| --- | --- |
| 🍄 Mushroom | Short speed boost |
| 🍄³ Triple Mushroom | Three boosts, fired one at a time |
| 🐢 Green Shell | Straight-line projectile, bounces off walls |
| 🎯 Homing Shell | Chases the racer directly ahead of you |
| 🍌 Banana | Dropped behind you; spins out whoever hits it |
| ⭐ Star | Temporary invincibility + speed; ram rivals to spin them |
| ⚡ Lightning | Shrinks and slows every other racer |

Like the classics, item odds depend on your position — leaders pull bananas and shells, back-markers pull stars and lightning.

## The game

- **7 racers** on track: you plus 6 AI drivers with individual skill levels, racing lines, hazard dodging, and rubber-banding to keep the pack close.
- **Arcade physics** — off-road grass slows you down, invisible barriers keep you in the corridor, heavier karts shove lighter ones in contact.
- **Drifting** — hold Shift in a corner to slide; sparks charge blue then orange, and releasing grants a mini-turbo boost. Skid marks stay on the asphalt.
- **Full race flow** — 3-2-1-GO countdown, live standings, lap counter, race timer, minimap, wrong-way warning, and a results podium.
- **Crisp 3D rendering** — bloom post-processing, real-time shadows, ACES tone mapping, environment-mapped clearcoat car paint, iridescent shader-driven item boxes with sparkle bursts, 3D shell and banana models, procedural asphalt/grass/curb textures, sky dome, clouds, trees, and distant mountains, all generated in code.
- **Synthesized audio** — engine hum, countdown, pickups, boosts, and impacts via WebAudio (no sound files).

## Code layout

```
index.html         screens + HUD markup
css/style.css      UI styling
js/main.js         game loop, states, camera, collisions
js/track.js        spline track, road mesh, scenery, textures
js/kart.js         kart 3D model + arcade physics
js/ai.js           AI drivers
js/items.js        item boxes, power-ups, shells, bananas
js/fx.js           item-box shader, particle bursts, item meshes
js/characters.js   the 7-character roster
js/input.js        keyboard + mouse-drag controls
js/hud.js          HUD + minimap
js/audio.js        WebAudio sound effects
vendor/three.module.js  Three.js r164
```
