---
inclusion: always
---
# Tech constraints

- **No build step.** Plain ES modules served as static files; three.js 0.170 and MediaPipe Tasks Vision 0.10.21 load from cdn.jsdelivr.net via an import map. Do not add bundlers, frameworks or npm runtime dependencies.
- **Must run on localhost or HTTPS** (webcam access). Never assume file:// works.
- **Performance budget:** 60 fps on a mid-range laptop GPU. Prefer InstancedMesh for repeated props, one draw call per explosion, pooled particles. Bloom and shadows must be switchable off (Graphics: Low).
- **Assets:** GLB only, quantized (KHR_mesh_quantization), no Draco or Meshopt (no WASM decoders). Textures 1–2K, WebP or JPEG.
- **Explosion:** the 1,941-fragment sphere explosion is baked to `assets/explosion.bin` (positions + quaternions per frame as half floats) and played back in a vertex shader. Keep it GPU-side.
- **Collision:** use the baked heightmap (`assets/havana_hm.png` + `.json`), not physics engines. Sub-step projectiles so they can't tunnel through thin walls.
- **Audio:** procedural Web Audio only; no audio files and no copyrighted music.
- **Gesture tracking:** run face and hand landmarkers on alternate frames; always calibrate to the player's neutral pose; smooth and debounce gestures.
