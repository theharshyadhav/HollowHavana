# Hollow Havana: fight ghosts with your bare hands

**Category:** Costume Contest · **Bonus:** Best Student Project, Best Demo

## Inspiration
Halloween games always put a controller between you and the ghosts. I wanted the opposite: a game where your own body is the controller, where you throw a punch to cast a spell and raise your palms to block one. And I wanted the world to react, so a missed spell doesn't just vanish, it blows a hole in the building behind the ghost.

## What it does
Hollow Havana is a first-person Halloween game that runs in the browser and is controlled entirely through a webcam.

- **Your head is the camera.** Turn it to look around, lean in to walk, lean back to reverse, tilt it to sidestep.
- **Your hands are the magic.** A fist casts smoke bolts (your hand steers the crosshair), two open palms raise a shield, two fists unleash a Smoke Nova.
- **The city fights back.** Any spell that hits a building, yours or a ghost's, detonates in a 1,941-piece burning sphere explosion with splash damage.
- **Ghosts come in waves.** Wisps lob spells from a distance, Phantoms teleport around you, and every third wave the Weeping Bride arrives: a glowing boss who fires volleys, summons servants and screams when you get close.
- **The world** is a Havana city block at midnight, ringed by jungle, under a floating haunted manor whose portal releases the ghosts.

## How I built it with Kiro
✏️ *Edit each part to match exactly what you did. Judges compare this with the `.kiro/` folder.*

### Steering
Before writing code, I gave Kiro three steering docs: **product.md** (the game, controls, ghost roster, art direction), **tech.md** (three.js, MediaPipe, no build step, a 60 fps budget) and **structure.md** (which file owns what). From then on Kiro's answers stayed consistent with the project. It didn't suggest frameworks I'd ruled out, and it put new code in the right file. The biggest difference came from writing the constraints down explicitly (no bundler, everything static) rather than leaving them implied.

### Spec-driven development
I described the game in one paragraph in Spec mode. Kiro turned it into **requirements** (gesture mappings, ghost behaviours, win/lose conditions), a **design** (module layout, the shader approach for explosions, the collision strategy) and a **task list**. It then built the game task by task while I reviewed each change. Compared with vibe coding, the spec gave me a checklist to hold Kiro to, and reviewing small focused tasks was far easier than reviewing one giant diff.

### Kiro CLI
The hardest part was the assets: seven packs of 3D models in formats a browser can't open (FBX, .blend, .3ds, 8K textures). From the terminal, Kiro unpacked them, converted every model to GLB, compressed the textures and shrank about 270 MB down to about 16 MB.

### MCP
- **Blender MCP:** Kiro drove Blender to bake the 1,941-piece sphere explosion into a compact animation texture, played back in a single draw call on the GPU.
- **Browser MCP:** Kiro launched the game in a browser, took screenshots, read the console errors and fixed its own bugs. That closed the loop between writing code and seeing the result.

### Agent hooks
A hook runs every time a JS file is saved: Kiro checks it for errors and summarises the change, which caught broken syntax before I even reloaded the game.

## Technical highlights
- **GPU explosion:** each fragment's position and rotation per frame is stored in a texture; a vertex shader rebuilds the explosion, so several can play at once in one draw call each.
- **Gesture tracking:** head yaw, pitch, roll and lean come from face landmark geometry, calibrated to your neutral pose; hand gestures (fist, pinch, open palm) are classified from finger extension and smoothed to avoid jitter.
- **Collision:** a heightmap baked from the city mesh drives player movement, and projectiles are checked in small steps so they can't skip through thin walls.
- **Procedural audio:** every sound is synthesised with Web Audio, so there are no audio files and no copyrighted music.

## Challenges
- **Mapping body movement to game input** so it feels intentional: dead zones, calibration and gesture smoothing took the most tuning.
- **Making 270 MB of assets load in a browser** without losing the look.
- **Readability at night:** the Bride boss was nearly invisible against the dark streets until she got her own glow and pink light.

## Accomplishments I'm proud of
Playing a whole wave without touching the keyboard, and the first time a missed spell blew the front off a building.

## What I learned
Writing specs and steering first made the AI a far more reliable collaborator than prompting ad hoc, and MCP turned Kiro from a code writer into something that could test its own work.

## What's next
New powers (a Pumpkin Bomb thrown by pointing), co-op through two webcams, and a mobile version using the front camera.

## Built with
Kiro (IDE, CLI, specs, steering, hooks, MCP) · three.js · MediaPipe Tasks Vision · WebGL2 / GLSL · Web Audio API · Blender
