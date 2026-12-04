# 🎃 Hollow Havana

**Fight ghosts with your bare hands.** A Halloween game you play with your head and hands, through a webcam. No controller, no keyboard needed.

A haunted manor has risen over the jungle and its ghosts are flooding the old streets of Havana. Walk the city, throw smoke magic with a clenched fist, raise a shield with your palms, and watch the walls burst apart when a spell goes wide.

> Kiroween 2026 · Category: **Costume Contest**
> 🎥 Demo video: `<YouTube link>` · 🕹️ Play: `<live URL>`

![Hollow Havana](thumbnail.jpg)

---

## Features

- **Full-body gesture controls** (MediaPipe face and hand tracking, running in the browser)
  - Turn your head → turn · Look up/down → aim the view
  - Lean toward the screen → walk · Lean back → reverse · Tilt your head → sidestep
  - Make a fist (or pinch) → cast smoke bolts, with your hand steering the crosshair
  - Two open palms → magic shield · Two fists → Smoke Nova (area blast)
- **Destructible-feeling city.** Any spell that hits a building bursts into a 1,941-piece sphere explosion, animated entirely on the GPU, with fire, smoke, embers and splash damage.
- **Three ghost types.** Wisps keep their distance and lob spells, Phantoms teleport and fire in bursts, and every third wave brings **the Weeping Bride**, a boss who fires volleys, summons servants and screams up close.
- **A haunted world.** A Havana city block at midnight, a jungle of 950 procedurally placed trees, a floating haunted manor with a portal beam, jack-o'-lanterns, fog, bats and fireflies.
- **Polished spooky UI.** A title screen over the live 3D world, a gesture guide, a live webcam panel showing what's tracked, radar, wave banners and damage effects.
- **Procedural sound.** Wind, drones, spell whooshes, explosions and ghost wails, all generated with Web Audio, with no audio files.
- **Keyboard and mouse fallback**: WASD, mouse aim, click to cast, Space for shield, F for Nova.

## Tech stack

| Layer | Tech |
|---|---|
| Rendering | three.js 0.170 (WebGL2), bloom post-processing, custom GLSL shaders |
| Tracking | MediaPipe Tasks Vision: FaceLandmarker and HandLandmarker |
| Explosions | Explosion animation baked into a texture, played back in a vertex shader (1 draw call) |
| Collision | Heightmap baked from the city mesh (walls, curbs, lamp posts) |
| Audio | Web Audio API, fully procedural |
| Build | None. Static files, ES modules from a CDN |

## Run it locally

Browsers only allow webcam access on `localhost` or HTTPS.

```bash
git clone <repo-url> && cd hollow-havana
python -m http.server 8642        # or: npx http-server -p 8642
# open http://localhost:8642 in Chrome or Edge
```

Or double-click **`Play on Windows.bat`** / **`Play on Mac or Linux.command`**.
Gesture mode needs internet on first run (MediaPipe models load from Google's CDN). Sit about an arm's length from the screen; the game calibrates your neutral head pose at the start (press **C** to recalibrate).

## Project structure

```
.kiro/                 Kiro steering, specs and hooks (see below)
index.html             page, start screen, HUD, menus
js/main.js             game loop, player, combat, waves, HUD
js/world.js            city, jungle, manor, sky, props, collision
js/ghosts.js           Wisp / Phantom / Weeping Bride AI and shaders
js/input.js            keyboard + MediaPipe head & hand gesture tracker
js/fx.js               particles, smoke bolts, GPU sphere explosion
js/audio.js            procedural sound
assets/                optimised .glb models, explosion data, heightmap
tex/                   textures
```

## 🛠️ How Kiro was used

The `.kiro/` folder at the repo root contains everything below. ✏️ Edit this section to match exactly what you did.

```
.kiro/
├── steering/
│   ├── product.md       what the game is, controls, ghost roster, art direction
│   ├── tech.md          three.js + MediaPipe, no build step, performance budget
│   └── structure.md     what each file owns and how they connect
├── specs/               ✏️ copy in from your Kiro project (requirements.md, design.md, tasks.md)
├── hooks/               ✏️ copy in your hook files from Kiro
└── settings/
    └── mcp.json         ✏️ copy in if you used MCP servers
```

| Kiro feature | How it was used |
|---|---|
| **Steering** | Three docs gave Kiro the game concept, the tech constraints and the file map, so every answer stayed consistent with the project. |
| **Spec-driven development** | A one-paragraph description became requirements, a design and a task list; Kiro then built the game task by task while I reviewed each change. |
| **Kiro CLI** | Asset pipeline in the terminal: unpacking 7 asset packs and converting FBX / .blend / .3ds models to web-ready GLB, shrinking ~270 MB to ~16 MB. ✏️ |
| **MCP: Blender** | Baked the 1,941-piece sphere explosion into data the GPU can play back. ✏️ |
| **MCP: browser** | Kiro launched the game, took screenshots, read console errors and fixed its own bugs. ✏️ |
| **Agent hooks** | On every JS save, Kiro checks the file for errors automatically. ✏️ |

The full write-up is in [WRITEUP.md](WRITEUP.md).

## Credits

The 3D models are by third-party artists and keep their original licenses. Full authors, links and licenses are in **[CREDITS.md](CREDITS.md)**. three.js (MIT), MediaPipe (Apache 2.0), fonts (SIL OFL); all sound is generated in code.

## License

MIT. See [LICENSE](LICENSE). Third-party 3D assets keep their original licenses.
