---
inclusion: always
---
# Project structure

| File | Owns |
|---|---|
| `index.html` | Page shell, CSS, start screen, gesture guide, HUD, pause and game-over menus, import map |
| `js/main.js` | Game loop, player movement and stats, casting, Nova, shield, waves, pickups, HUD updates, FX hub (`FX` class), boot and UI wiring |
| `js/world.js` | Asset loading, sky, moon, ground, Havana city, heightmap collision, jungle (instanced trees), floating manor and portal, props (pumpkins, tombstones, bats, fog), lights |
| `js/ghosts.js` | Ghost types (`GHOST_TYPES`), spectral shader, spawn, AI steering, abilities (blink, summon, scream), damage and death |
| `js/input.js` | Keyboard and mouse input, `GestureTracker` (MediaPipe face + hands, calibration, gesture classification, mapping to controls) |
| `js/fx.js` | Particle pools, smoke-bolt projectile factory, GPU sphere explosion system |
| `js/audio.js` | Procedural sound effects and ambience |
| `assets/` | Optimised GLB models, explosion data, collision heightmap |
| `tex/` | Textures applied at runtime |

## Conventions
- New gameplay systems go in `main.js` unless they are world content (`world.js`), enemy logic (`ghosts.js`) or visual effects (`fx.js`).
- Every new control must work in both gesture mode and keyboard mode.
- Tuning numbers (speeds, damage, cooldowns) live in one place per system (e.g. `GHOST_TYPES`).
