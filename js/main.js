import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadAssets, World } from './world.js';
import { Particles, BoltFactory, ExplosionSystem, glowTexture } from './fx.js';
import { GhostManager } from './ghosts.js';
import { Input, GestureTracker } from './input.js';
import { Audio } from './audio.js';

const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;
const params = new URLSearchParams(location.search);
const store = { get(k, d) { try { const v = localStorage.getItem('hh_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('hh_' + k, JSON.stringify(v)); } catch {} } };

// ---------------- UI ----------------
class UI {
  constructor() { this.toastT = 0; this.bannerT = 0; this.radar = $('radar').getContext('2d'); }
  toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('on'), 2600); }
  banner(title, sub) { $('bannerTitle').textContent = title; $('bannerSub').textContent = sub || ''; const b = $('banner'); b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }
  bars(hp, mp, shield) {
    $('hpFill').style.width = `${clamp(hp, 0, 100)}%`; $('mpFill').style.width = `${clamp(mp, 0, 100)}%`;
    $('hpVal').textContent = Math.ceil(Math.max(0, hp)); $('mpVal').textContent = Math.floor(mp);
    $('mpBar').classList.toggle('shielding', shield);
  }
  stats(wave, score, left) { $('waveVal').textContent = wave || '–'; $('scoreVal').textContent = score.toLocaleString(); $('leftVal').textContent = left; }
  reticle(x, y, charged) { const r = $('reticle'); r.style.transform = `translate(${x * innerWidth}px, ${y * innerHeight}px)`; r.classList.toggle('hot', charged); }
  drawRadar(player, ghosts, portal) {
    const g = this.radar, W = 150, R = 70; g.clearRect(0, 0, W, W);
    g.save(); g.translate(W / 2, W / 2);
    g.strokeStyle = 'rgba(126,249,255,0.25)'; g.lineWidth = 1;
    for (const r of [R, R * 0.5]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
    const s = R / 60, cy = Math.cos(player.yaw), sy = Math.sin(player.yaw);
    const plot = (x, z) => { const dx = x - player.pos.x, dz = z - player.pos.z; const rx = dx * cy - dz * sy, rz = dx * sy + dz * cy; return [rx * s, rz * s]; };
    // portal
    let [px, pz] = plot(portal.x, portal.z); const pd = Math.hypot(px, pz); if (pd > R) { px *= R / pd; pz *= R / pd; }
    g.fillStyle = '#b06bff'; g.beginPath(); g.arc(px, pz, 4, 0, 7); g.fill();
    for (const gh of ghosts) {
      let [x, z] = plot(gh.pos.x, gh.pos.z); const d = Math.hypot(x, z); if (d > R) { x *= R / d; z *= R / d; }
      g.fillStyle = gh.cfg.boss ? '#ff2b6a' : gh.type === 'phantom' ? '#c49bff' : '#9dff6a';
      g.beginPath(); g.arc(x, z, gh.cfg.boss ? 5 : 3, 0, 7); g.fill();
    }
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
    g.restore();
  }
  gestureStatus(st) { if (!st) return; $('gHead').textContent = st.head; $('gMove').textContent = st.move; $('gHands').textContent = st.hands; }
  show(id, on) { $(id).classList.toggle('hidden', !on); }
}

// ---------------- Effects hub ----------------
class FX {
  constructor(game, assets) {
    this.game = game;
    const smoke = assets.tex.smoke; smoke.colorSpace = THREE.NoColorSpace;
    this.glow = glowTexture(128);
    this.smokeA = new Particles(2500, smoke, false);
    this.smokeAdd = new Particles(3500, smoke, true);
    this.glowAdd = new Particles(2500, this.glow, true);
    for (const p of [this.smokeA, this.smokeAdd, this.glowAdd]) game.scene.add(p.points);
    this.bolts = new BoltFactory(assets.gltf.smoke, smoke, this.glow);
    this.explosions = new ExplosionSystem(game.scene, assets.explosion);
    this.lights = [];
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff8a3a, 0, 40, 1.5); l.userData.t = 9; game.scene.add(l); this.lights.push(l); }
    this.emitters = []; this.shocks = [];
    this.shockGeo = new THREE.SphereGeometry(1, 32, 16);
  }
  setScale(h, fov) { const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)); for (const p of [this.smokeA, this.smokeAdd, this.glowAdd]) p.mat.uniforms.uScale.value = s; }
  flash(pos, color, peak, dur = 0.7) {
    const l = this.lights.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
    l.position.copy(pos); l.color.set(color); l.userData = { t: 0, peak, dur }; l.intensity = peak;
  }
  shock(pos, color, size, dur = 0.45) {
    if (this.game.camera.position.distanceTo(pos) < size * 1.1) return;
    const m = new THREE.Mesh(this.shockGeo, new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp; }`,
      fragmentShader: `uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0-abs(dot(normalize(vN),normalize(vV))); gl_FragColor = vec4(uC*pow(f,3.0)*uA*2.0, 1.0); }`,
    }));
    m.position.copy(pos); m.scale.setScalar(0.1); this.game.scene.add(m);
    this.shocks.push({ m, t: 0, dur, size });
  }
  groundRing(pos, color, size, dur = 0.6) {
    const m = new THREE.Mesh(this.ringGeo || (this.ringGeo = new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.copy(pos); m.position.y = Math.max(0.15, pos.y - 1); this.game.scene.add(m);
    this.shocks.push({ m, t: 0, dur, size, ring: true });
  }
  trail(bolt, dt) {
    bolt.trailT -= dt;
    const pal = bolt.obj.userData.pal;
    while (bolt.trailT < 0) {
      bolt.trailT += 0.014;
      const p = bolt.pos, c = pal[1];
      this.smokeAdd.spawn(p, { vel: { x: rnd(-0.6, 0.6), y: rnd(-0.2, 0.8), z: rnd(-0.6, 0.6) }, life: rnd(0.5, 0.9), size: 0.7, size1: 2.2, color: [c.r * 0.7, c.g * 0.7, c.b * 0.7, 0.45], color1: [c.r * 0.15, c.g * 0.15, c.b * 0.25, 0], drag: 2 });
      if (Math.random() < 0.35) this.smokeA.spawn(p, { vel: { x: rnd(-0.4, 0.4), y: rnd(0.2, 1), z: rnd(-0.4, 0.4) }, life: rnd(0.8, 1.4), size: 0.6, size1: 2.4, color: [0.12, 0.1, 0.16, 0.35], color1: [0.08, 0.08, 0.1, 0], drag: 1.5 });
    }
  }
  burst(pos, kind) {
    const S = this.smokeAdd, A = this.smokeA, G = this.glowAdd;
    const ring = (n, sp, f) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, e = rnd(-0.6, 0.9), v = rnd(sp * 0.4, sp); f({ x: Math.cos(a) * Math.cos(e) * v, y: Math.sin(e) * v, z: Math.sin(a) * Math.cos(e) * v }); } };
    switch (kind) {
      case 'spawn': case 'blink':
        ring(kind === 'spawn' ? 30 : 18, 5, v => S.spawn(pos, { vel: v, life: rnd(0.6, 1.2), size: 1, size1: 3.5, color: [0.4, 1, 0.6, 0.8], color1: [0.3, 0.1, 0.6, 0], drag: 2.5 }));
        ring(12, 3, v => A.spawn(pos, { vel: v, life: rnd(1, 1.6), size: 1.2, size1: 4, color: [0.1, 0.08, 0.14, 0.5], color1: [0.05, 0.05, 0.08, 0], drag: 2 }));
        break;
      case 'bossSpawn':
        ring(50, 10, v => S.spawn(pos, { vel: v, life: rnd(1, 1.8), size: 1.6, size1: 5, color: [0.9, 0.15, 0.4, 0.55], color1: [0.3, 0, 0.3, 0], drag: 1.8 }));
        this.shock(pos, 0xff2b6a, 14, 0.8); this.flash(pos, 0xff2b6a, 600, 1.2);
        break;
      case 'ghostDie': case 'bossDie': {
        const big = kind === 'bossDie';
        ring(big ? 120 : 45, big ? 14 : 8, v => S.spawn(pos, { vel: v, life: rnd(0.8, 1.6), size: big ? 2 : 1.1, size1: big ? 7 : 3.5, color: [0.6, 1, 0.9, 0.9], color1: [0.2, 0.1, 0.5, 0], drag: 2 }));
        ring(big ? 80 : 30, big ? 18 : 10, v => G.spawn(pos, { vel: v, life: rnd(0.4, 0.9), size: 0.3, size1: 0.05, color: [0.8, 1, 1, 1], color1: [0.2, 0.6, 1, 0], drag: 1, grav: 4 }));
        this.shock(pos, 0x7ef9ff, big ? 16 : 6); this.flash(pos, 0x7ef9ff, big ? 900 : 260, 0.8);
        break;
      }
      case 'hitGhost':
        ring(16, 6, v => S.spawn(pos, { vel: v, life: rnd(0.3, 0.6), size: 0.7, size1: 2, color: [0.8, 1, 1, 0.9], color1: [0.2, 0.4, 1, 0], drag: 3 }));
        ring(12, 9, v => G.spawn(pos, { vel: v, life: rnd(0.2, 0.5), size: 0.2, size1: 0.02, color: [1, 1, 1, 1], color1: [0.3, 0.8, 1, 0], drag: 1, grav: 6 }));
        this.flash(pos, 0x7ef9ff, 120, 0.3);
        break;
      case 'block':
        ring(20, 7, v => G.spawn(pos, { vel: v, life: rnd(0.2, 0.5), size: 0.2, size1: 0.02, color: [0.7, 1, 1, 1], color1: [0.2, 0.6, 1, 0], drag: 1.5 }));
        ring(10, 3, v => S.spawn(pos, { vel: v, life: 0.5, size: 0.6, size1: 1.8, color: [0.5, 0.9, 1, 0.8], color1: [0.1, 0.2, 0.6, 0], drag: 3 }));
        break;
      case 'puff':
        ring(14, 3, v => A.spawn(pos, { vel: v, life: rnd(0.8, 1.5), size: 0.8, size1: 3, color: [0.15, 0.13, 0.17, 0.6], color1: [0.08, 0.08, 0.1, 0], drag: 2 }));
        ring(16, 7, v => G.spawn(pos, { vel: v, life: rnd(0.3, 0.7), size: 0.18, size1: 0.02, color: [1, 0.7, 0.3, 1], color1: [1, 0.2, 0, 0], drag: 1, grav: 9 }));
        this.flash(pos, 0xff9a40, 80, 0.3);
        break;
      case 'scream':
        this.shock(pos, 0xff2b6a, 9, 0.6); this.groundRing(pos, 0xff2b6a, 10, 0.7);
        ring(40, 10, v => S.spawn(pos, { vel: v, life: 0.8, size: 1.5, size1: 5, color: [1, 0.3, 0.5, 0.7], color1: [0.3, 0, 0.2, 0], drag: 2 }));
        break;
    }
  }
  // The big one: sphere explosion when a spell strikes a building
  explode(pos, size, tint, owner) {
    const g = this.game;
    this.explosions.spawn(pos, size, tint);
    this.flash(pos, 0xff8a3a, 240 * size / 2.4, 0.7);
    this.shock(pos, 0xffa040, size * 1.5, 0.35);
    const S = this.smokeAdd, A = this.smokeA, G = this.glowAdd;
    for (let i = 0; i < 34; i++) { const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(2, 9) * size / 2.4); S.spawn(pos, { vel: d, life: rnd(0.5, 1.1), size: size * 0.6, size1: size * 2.1, color: [1, 0.5, 0.12, 0.6], color1: [0.5, 0.05, 0, 0], drag: 2.2 }); }
    for (let i = 0; i < 26; i++) { const d = new THREE.Vector3(rnd(-1, 1), rnd(0, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(1, 4)); A.spawn(pos, { vel: d, life: rnd(1.8, 3.2), size: size * 0.8, size1: size * 3.8, color: [0.12, 0.1, 0.11, 0.65], color1: [0.06, 0.06, 0.07, 0], drag: 1.2, grav: -0.6 }); }
    for (let i = 0; i < 50; i++) { const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1.4), rnd(-1, 1)).normalize().multiplyScalar(rnd(6, 20)); G.spawn(pos, { vel: d, life: rnd(0.6, 1.4), size: 0.22, size1: 0.04, color: [1, 0.85, 0.4, 1], color1: [1, 0.25, 0, 0], drag: 0.8, grav: 12 }); }
    this.emitters.push({ pos: pos.clone(), t: 0, dur: 6, acc: 0 });
    const d = g.camera.position.distanceTo(pos);
    g.shake = Math.min(1.2, g.shake + Math.max(0, 1 - d / 45) * 0.9);
    g.audio.explosion(pos, size > 2.5);
    // splash damage
    if (owner === 'player') for (const gh of g.ghosts.alive()) { const dd = gh.pos.distanceTo(pos); if (dd < size * 2) g.ghosts.damage(gh, 18 * (1 - dd / (size * 2)), pos); }
    else { const pp = g.player.pos.clone(); pp.y = g.player.eye * 0.6; const dd = pp.distanceTo(pos); if (dd < 3.5) g.hurtPlayer(6, pos, 'splash'); }
  }
  update(dt) {
    this.bolts.time.value += dt;
    this.explosions.update(dt);
    for (const l of this.lights) { const u = l.userData; if (u.t === undefined) continue; u.t += dt; l.intensity = u.t < u.dur ? u.peak * Math.pow(1 - u.t / u.dur, 2) : 0; }
    for (let i = this.shocks.length - 1; i >= 0; i--) { const s = this.shocks[i]; s.t += dt; const k = s.t / s.dur; s.m.scale.setScalar(0.2 + s.size * (1 - Math.pow(1 - k, 3))); if (s.ring) s.m.material.opacity = 1 - k; else s.m.material.uniforms.uA.value = 1 - k; if (k >= 1) { this.game.scene.remove(s.m); s.m.material.dispose(); this.shocks.splice(i, 1); } }
    // lingering fires on struck buildings
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i]; e.t += dt; e.acc += dt; const k = 1 - e.t / e.dur;
      while (e.acc > 0.05) {
        e.acc -= 0.05;
        const p = e.pos.clone().add(new THREE.Vector3(rnd(-0.8, 0.8), rnd(-0.3, 0.3), rnd(-0.8, 0.8)));
        this.smokeA.spawn(p, { vel: { x: rnd(-0.3, 0.3), y: rnd(1.5, 3), z: rnd(-0.3, 0.3) }, life: rnd(2, 3.5), size: 1.2, size1: 5, color: [0.1, 0.09, 0.1, 0.5 * k], color1: [0.07, 0.07, 0.08, 0], drag: 0.4 });
        if (Math.random() < 0.7) this.smokeAdd.spawn(p, { vel: { x: rnd(-0.2, 0.2), y: rnd(1, 2.2), z: rnd(-0.2, 0.2) }, life: rnd(0.4, 0.8), size: 0.8, size1: 0.3, color: [1, 0.45, 0.1, 0.8 * k], color1: [0.6, 0.05, 0, 0], drag: 1 });
        if (Math.random() < 0.3) this.glowAdd.spawn(p, { vel: { x: rnd(-1, 1), y: rnd(2, 4), z: rnd(-1, 1) }, life: rnd(1, 2), size: 0.12, size1: 0.02, color: [1, 0.7, 0.3, 1], color1: [1, 0.2, 0, 0], drag: 0.5 });
      }
      if (e.t > e.dur) this.emitters.splice(i, 1);
    }
    this.smokeA.update(dt); this.smokeAdd.update(dt); this.glowAdd.update(dt);
  }
}

// ---------------- Game ----------------
class Game {
  constructor() {
    this.quality = store.get('quality', 'high');
    const canvas = $('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality === 'high' ? 1.5 : 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.88;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.08, 1800);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.65, 0.5, 0.9);
    this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.ui = new UI(); this.audio = new Audio(); this.input = new Input(canvas);
    this.state = 'loading'; this.time = 0; this.shake = 0;
    this.bolts = []; this.pickups = [];
    this.player = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, eye: 1.7, hp: 100, mp: 100, cd: 0, novaCd: 0, lastHurt: -99, lastCast: -99, bob: 0, shield: false };
    this.wave = 0; this.score = 0; this.best = store.get('best', 0);
    addEventListener('resize', () => this.resize());
    this.raycaster = new THREE.Raycaster();
  }
  async load() {
    const bar = $('loadFill');
    const assets = await loadAssets(p => { bar.style.width = `${Math.round(p * 100)}%`; $('loadPct').textContent = `${Math.round(p * 100)}%`; });
    this.world = new World(this.scene, assets, this.quality);
    this.fx = new FX(this, assets);
    this.ghosts = new GhostManager(this, assets);
    this.buildHands(); this.buildShield();
    this.wallCells = [];
    const hm = this.world.hm;
    for (let k = 0; k < hm.W * hm.H; k += 3) if (hm.hgt[k] > 4) this.wallCells.push(k);
    this.findSpawn();
    this.resize();
    this.state = 'title';
    $('loading').classList.add('done');
    for (const b of document.querySelectorAll('[data-needs-load]')) b.disabled = false;
    this.demoT = 1.5;
    if (params.has('auto')) this.start('keyboard');
  }
  findSpawn() {
    for (let r = 0; r < 40; r += 0.7) for (let a = 0; a < 6.28; a += 0.4) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.world.isBlocked(x, z) && this.world.heightAt(x, z) < 0.6) {
        let open = true; for (let k = 0; k < 8; k++) if (this.world.isBlocked(x + Math.cos(k) * 2.5, z + Math.sin(k) * 2.5)) open = false;
        if (open) { this.spawnPoint = new THREE.Vector3(x, 0, z); return; }
      }
    }
    this.spawnPoint = new THREE.Vector3(0, 0, 0);
  }
  wallPoint() {
    const hm = this.world.hm, k = this.wallCells[Math.floor(Math.random() * this.wallCells.length)];
    const i = k % hm.W, j = Math.floor(k / hm.W), m = hm.meta;
    const mx = m.x0 + (i + 0.5) * m.cell, mz = m.z0 + (j + 0.5) * m.cell;
    return new THREE.Vector3((mx - this.world.cx) * 3.5, hm.hgt[k] * rnd(0.35, 0.8), (mz - this.world.cz) * 3.5);
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.fx?.setScale(h * this.renderer.getPixelRatio(), this.camera.fov);
  }

  // ---- first-person magic hands
  buildHands() {
    const glow = this.fx.glow;
    this.orbs = [0, 1].map(i => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x6fe6ff, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }));
      s.renderOrder = 30; s.scale.setScalar(0.08); this.camera.add(s); return s;
    });
    const bones = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
    this.boneIdx = bones;
    this.handLines = [0, 1].map(() => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bones.length * 6), 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7ef9ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthTest: false }));
      l.renderOrder = 31; l.frustumCulled = false; l.visible = false; this.camera.add(l);
      const tips = [4, 8, 12, 16, 20].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x7ef9ff, blending: THREE.AdditiveBlending, depthTest: false, transparent: true })); s.scale.setScalar(0.035); s.renderOrder = 32; l.add(s); return s; });
      const palm = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x7ef9ff, blending: THREE.AdditiveBlending, depthTest: false, transparent: true })); palm.scale.setScalar(0.12); palm.renderOrder = 32; l.add(palm);
      return { l, tips, palm };
    });
  }
  handOrigin(side) {
    // world position of a hand for spell origin
    const h = this.lastHands?.find(x => x.side === side);
    const v = new THREE.Vector3();
    if (h) { const p = this.lmToCam(h.lm[9]); v.copy(p); }
    else v.set(side === 'left' ? -0.3 : 0.3, -0.26, -0.6);
    return v.applyMatrix4(this.camera.matrixWorld);
  }
  lmToCam(lm, out = new THREE.Vector3()) {
    const D = 0.55, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const nx = (1 - lm.x) * 2 - 1, ny = -(lm.y * 2 - 1);
    return out.set(nx * D * t * this.camera.aspect, ny * D * t, -D + lm.z * 0.6);
  }
  updateHands(c, dt) {
    const gesture = this.input.mode === 'gesture' && c.hands && c.hands.length;
    this.lastHands = c.hands;
    const fireGlow = Math.max(0, 1 - (this.time - this.player.lastCast) * 4);
    this.orbs.forEach((o, i) => {
      o.visible = !gesture;
      const side = i ? 1 : -1;
      o.position.set(side * 0.3 + Math.sin(this.time * 2 + i) * 0.01, -0.26 + Math.sin(this.time * 3 + i * 2) * 0.012 + this.player.bob * 0.01, -0.6);
      const s = 0.065 + ((i === 1) === (this.lastSide !== 'left') ? fireGlow * 0.12 : 0) + (this.player.shield ? 0.08 : 0);
      o.scale.setScalar(s); o.material.color.set(this.player.shield ? 0x9ffbff : 0x6fe6ff);
    });
    const tmp = new THREE.Vector3();
    this.handLines.forEach((H, i) => {
      const h = gesture ? c.hands[i] : null;
      H.l.visible = !!h; if (!h) return;
      const pos = H.l.geometry.attributes.position;
      this.boneIdx.forEach(([a, b], k) => {
        this.lmToCam(h.lm[a], tmp); pos.setXYZ(k * 2, tmp.x, tmp.y, tmp.z);
        this.lmToCam(h.lm[b], tmp); pos.setXYZ(k * 2 + 1, tmp.x, tmp.y, tmp.z);
      });
      pos.needsUpdate = true;
      const hot = h.gesture === 'fist' || h.gesture === 'pinch';
      const col = hot ? 0xffa040 : h.gesture === 'open' ? 0x7ef9ff : 0xc9b8ff;
      H.l.material.color.set(col);
      [4, 8, 12, 16, 20].forEach((li, k) => { this.lmToCam(h.lm[li], H.tips[k].position); H.tips[k].material.color.set(col); });
      this.lmToCam(h.lm[9], H.palm.position); H.palm.material.color.set(col);
      H.palm.scale.setScalar(hot ? 0.16 + Math.sin(this.time * 20) * 0.02 : 0.09);
    });
  }
  buildShield() {
    const g = new THREE.SphereGeometry(1.1, 48, 24, 0, Math.PI * 2, 0, 1.05); g.rotateX(-Math.PI / 2);
    this.shieldMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uA: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform float uT; uniform float uA; varying vec3 vP; varying vec3 vN;
        void main(){ vec2 p = vP.xy*15.0; vec2 h = vec2(p.x + p.y*0.577, p.y*1.155); vec2 f = fract(h)-0.5;
          float hex = smoothstep(0.42, 0.5, max(abs(f.x), abs(f.y)));
          float edge = smoothstep(0.55, 1.0, length(vP.xy)/1.1);
          float wave = 0.5+0.5*sin(length(vP.xy)*12.0 - uT*6.0);
          float a = (hex*0.07*wave + edge*0.22 + 0.01) * uA;
          gl_FragColor = vec4(vec3(0.45,0.95,1.0)*a, 1.0); }`,
    }));
    this.shieldMesh.position.set(0, 0, -0.15); this.shieldMesh.renderOrder = 29; this.camera.add(this.shieldMesh);
  }

  // ---- flow
  async start(mode) {
    this.audio.init();
    if (mode === 'gesture') {
      this.ui.show('start', false); this.ui.show('camSetup', true);
      $('camMsg').textContent = 'Starting camera…';
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no getUserMedia');
        this.tracker = new GestureTracker($('video'), $('gcam'));
        await this.tracker.start(s => ($('camMsg').textContent = s));
        this.input.gesture = this.tracker; this.input.mode = 'gesture';
        $('camMsg').textContent = 'Sit comfortably, face the screen and hold still…';
        await new Promise(res => this.tracker.beginCalibration(res));
        this.ui.show('camSetup', false); this.ui.show('gpanel', true);
      } catch (e) {
        console.warn('camera failed', e);
        this.ui.show('camSetup', false); this.ui.show('camError', true);
        return;
      }
    } else {
      this.input.mode = 'keyboard'; this.ui.show('gpanel', false);
    }
    this.ui.show('start', false); this.ui.show('camError', false); this.ui.show('hud', true);
    this.input.enabled = true;
    this.newGame();
  }
  newGame() {
    const p = this.player;
    p.pos.copy(this.spawnPoint); p.vel.set(0, 0, 0); p.hp = 100; p.mp = 100; p.yaw = Math.PI; p.pitch = 0.05; p.cd = 0; p.novaCd = 0;
    this.ghosts.clear(); for (const b of this.bolts) this.scene.remove(b.obj); this.bolts = [];
    for (const k of this.pickups) this.scene.remove(k.s); this.pickups = [];
    this.wave = 0; this.score = 0; this.spawnQueue = []; this.waveDelay = 2.5;
    this.state = 'play';
    this.ui.show('gameover', false); this.ui.show('pause', false);
    this.ui.banner('Hollow Havana', 'The manor has risen. Hold the streets until dawn.');
  }
  startWave() {
    this.wave++;
    const n = this.wave;
    const q = [];
    for (let i = 0; i < Math.min(3 + n * 2, 14); i++) q.push('wisp');
    for (let i = 0; i < Math.min(Math.max(0, n - 1), 7); i++) q.splice(Math.floor(Math.random() * q.length), 0, 'phantom');
    if (n % 3 === 0) q.splice(2, 0, 'bride');
    this.spawnQueue = q; this.spawnT = 1;
    this.ui.banner(`Wave ${n}`, n % 3 === 0 ? 'The Weeping Bride awakens' : n === 1 ? 'Ghosts are pouring from the portal' : `${q.length} spirits approach`);
    this.audio.wave();
  }
  spawnNext() {
    const type = this.spawnQueue.shift();
    let pos;
    if (type === 'bride' || Math.random() < 0.5) pos = this.world.portal.clone().add(new THREE.Vector3(rnd(-5, 5), 2, rnd(-5, 5)));
    else { const a = Math.random() * 6.28, r = rnd(45, 70); pos = new THREE.Vector3(this.player.pos.x + Math.cos(a) * r, 4, this.player.pos.z + Math.sin(a) * r); }
    this.ghosts.spawn(type, pos);
    if (type === 'bride') { this.audio.wail(pos, true); this.ui.toast('The Weeping Bride has entered the city'); }
  }
  onGhostKilled(g) {
    this.score += g.cfg.score;
    const n = g.cfg.boss ? 8 : 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) this.dropPickup(g.pos.clone().add(new THREE.Vector3(rnd(-1, 1), 0, rnd(-1, 1))));
    if (g.cfg.boss) this.ui.banner('The Bride is banished', '+2500');
  }
  dropPickup(pos) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fx.glow, color: 0x9dff6a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.scale.setScalar(0.9); s.position.copy(pos); this.scene.add(s);
    this.pickups.push({ s, t: 0, vy: rnd(2, 4) });
  }
  hurtPlayer(dmg, from, kind) {
    if (this.state !== 'play') return;
    const p = this.player;
    if (p.shield && kind !== 'scream') {
      const dir = new THREE.Vector3().subVectors(from, this.camera.position).normalize();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      if (dir.dot(fwd) > 0.3) { this.audio.block(); return 'blocked'; }
    }
    p.hp -= dmg; p.lastHurt = this.time;
    this.shake = Math.min(1.2, this.shake + 0.35);
    this.audio.hurt();
    const v = $('vignette'); v.classList.remove('hit'); void v.offsetWidth; v.classList.add('hit');
    if (p.hp <= 0) this.gameOver();
  }
  gameOver() {
    this.state = 'over'; this.input.releaseLock();
    if (this.score > this.best) { this.best = this.score; store.set('best', this.best); }
    $('goScore').textContent = this.score.toLocaleString(); $('goWave').textContent = this.wave; $('goBest').textContent = this.best.toLocaleString();
    this.ui.show('gameover', true);
  }
  pause(on) {
    if (this.state !== 'play' && this.state !== 'paused') return;
    this.state = on ? 'paused' : 'play';
    this.ui.show('pause', on);
    if (on) this.input.releaseLock();
  }

  fireBolt(kind, from, dir, speed, dmg, owner) {
    const obj = this.fx.bolts.make(kind, kind === 'boss' ? 1.25 : 1);
    obj.position.copy(from);
    obj.lookAt(from.clone().add(dir));
    this.scene.add(obj);
    this.bolts.push({ obj, pos: obj.position, vel: dir.clone().multiplyScalar(speed), dmg, owner, kind, life: 0, trailT: 0 });
  }
  aimTarget(aim) {
    this.raycaster.setFromCamera(new THREE.Vector2(aim.x * 2 - 1, -(aim.y * 2 - 1)), this.camera);
    const ray = this.raycaster.ray;
    let best = 140, pt = null;
    for (const g of this.ghosts.alive()) {
      const oc = new THREE.Vector3().subVectors(g.pos, ray.origin); const t = oc.dot(ray.direction);
      if (t < 0 || t > best) continue;
      const d2 = oc.lengthSq() - t * t; const r = g.cfg.radius * 1.35;
      if (d2 < r * r) { best = t; pt = ray.at(t, new THREE.Vector3()); }
    }
    const p = new THREE.Vector3();
    for (let t = 1; t < best; t += 0.35) {
      ray.at(t, p);
      if (this.world.hitsBuilding(p.x, p.y, p.z) || p.y < 0) { best = t; pt = p.clone(); break; }
    }
    return pt || ray.at(140, new THREE.Vector3());
  }
  castBolt(c) {
    const p = this.player;
    if (p.cd > 0) return;
    if (p.mp < 7) { if (!this._noMana || this.time - this._noMana > 1) { this.ui.toast('Out of mana — let it recharge'); this._noMana = this.time; } return; }
    p.mp -= 7; p.cd = 0.24; p.lastCast = this.time;
    this._alt = !this._alt;
    const side = c.aimHand || (this._alt ? 'right' : 'left');
    this.lastSide = side;
    const from = this.handOrigin(side);
    const target = this.aimTarget(c.aim || { x: 0.5, y: 0.5 });
    const dir = target.sub(from).normalize();
    this.fireBolt('player', from.addScaledVector(dir, 0.3), dir, 46, 15, 'player');
    this.audio.cast();
  }
  nova() {
    const p = this.player;
    if (p.novaCd > 0) return;
    if (p.mp < 55) { this.ui.toast('Smoke Nova needs 55 mana'); return; }
    p.mp -= 55; p.novaCd = 2.5;
    const c = p.pos.clone(); c.y = 1.2;
    this.fx.groundRing(c, 0x7ef9ff, 18, 0.6); this.fx.flash(c, 0x7ef9ff, 220, 0.7);
    for (let i = 0; i < 160; i++) { const a = i / 160 * 6.28; const v = { x: Math.cos(a) * rnd(10, 16), y: rnd(0, 1.5), z: Math.sin(a) * rnd(10, 16) }; this.fx.smokeAdd.spawn(c, { vel: v, life: rnd(0.7, 1.1), size: 1.2, size1: 3.5, color: [0.5, 1, 1, 0.8], color1: [0.1, 0.2, 0.7, 0], drag: 2.2 }); }
    for (const g of this.ghosts.alive()) { const d = g.pos.distanceTo(c); if (d < 18) this.ghosts.damage(g, 85 * (1 - d / 26), c); }
    for (const b of this.bolts) if (b.owner === 'ghost' && b.pos.distanceTo(c) < 16) b.dead = true;
    this.audio.nova(); this.shake += 0.4;
  }

  updatePlayer(c, dt) {
    const p = this.player, W = this.world;
    p.yaw += c.turn * 1.9 * dt - c.lookDX;
    if (c.pitchAbs !== null && c.pitchAbs !== undefined) p.pitch += (c.pitchAbs - p.pitch) * (1 - Math.exp(-dt * 6));
    else p.pitch -= c.lookDY;
    p.pitch = clamp(p.pitch, -1.25, 1.25);
    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)), right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const want = new THREE.Vector3().addScaledVector(fwd, c.forward).addScaledVector(right, c.strafe);
    if (want.lengthSq() > 1) want.normalize();
    p.shield = c.shield && p.mp > 1;
    const speed = (p.shield ? 3.2 : 6.2);
    p.vel.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * 9));
    const step = p.vel.clone().multiplyScalar(dt), n = Math.ceil(step.length() / 0.12) || 1; step.divideScalar(n);
    for (let i = 0; i < n; i++) {
      const nx = p.pos.x + step.x, nz = p.pos.z + step.z;
      if (!W.isBlocked(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
      else if (!W.isBlocked(nx, p.pos.z)) p.pos.x = nx;
      else if (!W.isBlocked(p.pos.x, nz)) p.pos.z = nz;
    }
    const gy = W.groundAt(p.pos.x, p.pos.z);
    p.pos.y += (gy - p.pos.y) * (1 - Math.exp(-dt * 10));
    const moving = p.vel.length();
    p.bob += dt * moving * 1.6;
    // mana / shield / regen
    if (p.shield) p.mp = Math.max(0, p.mp - 20 * dt);
    else if (this.time - p.lastCast > 0.4) p.mp = Math.min(100, p.mp + 14 * dt);
    if (this.time - p.lastHurt > 6) p.hp = Math.min(100, p.hp + 2 * dt);
    p.cd -= dt; p.novaCd -= dt;
    this.audio.shield(p.shield);
    if (c.fire) this.castBolt(c);
    if (c.nova) this.nova();
  }
  updateCamera(dt) {
    const p = this.player, cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const sh = this.shake * this.shake * 0.35;
    cam.position.set(p.pos.x, p.pos.y + p.eye + Math.sin(p.bob * 2) * 0.05, p.pos.z);
    cam.position.x += Math.cos(p.bob) * 0.03 + rnd(-sh, sh); cam.position.y += rnd(-sh, sh);
    cam.rotation.set(p.pitch + rnd(-sh, sh) * 0.1, p.yaw, rnd(-sh, sh) * 0.1);
  }
  updateBolts(dt) {
    const W = this.world, p = this.player;
    const playerC = new THREE.Vector3(p.pos.x, p.pos.y + p.eye - 0.45, p.pos.z);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life += dt;
      let hit = b.dead ? 'fizzle' : null;
      const steps = Math.ceil(b.vel.length() * dt / 0.2);
      const st = b.vel.clone().multiplyScalar(dt / steps);
      for (let s = 0; s < steps && !hit; s++) {
        b.pos.add(st);
        if (b.owner === 'player') {
          for (const g of this.ghosts.alive()) if (g.pos.distanceTo(b.pos) < g.cfg.radius) { this.ghosts.damage(g, b.dmg, b.pos); this.fx.burst(b.pos, 'hitGhost'); hit = 'ghost'; break; }
        } else if (this.state === 'play') {
          if (p.shield) {
            const sc = this.camera.position.clone().addScaledVector(fwd, 0.9);
            if (b.pos.distanceTo(sc) < 1.3 && new THREE.Vector3().subVectors(b.pos, this.camera.position).dot(fwd) > 0) { this.fx.burst(b.pos, 'block'); this.audio.block(); p.mp = Math.min(100, p.mp + 4); hit = 'block'; break; }
          }
          if (b.pos.distanceTo(playerC) < 0.8) { this.hurtPlayer(b.dmg, b.pos.clone().sub(st.clone().multiplyScalar(5)), 'bolt'); this.fx.burst(b.pos, 'hitGhost'); hit = 'player'; break; }
        }
        if (W.hitsBuilding(b.pos.x, b.pos.y, b.pos.z)) {
          const at = b.pos.clone().addScaledVector(b.vel.clone().normalize(), -0.9);
          this.fx.explode(at, b.owner === 'player' ? 2.1 : 1.9, b.owner === 'player' ? 0x66ccff : b.kind === 'boss' ? 0xff2b6a : 0x9a4dff, b.owner);
          hit = 'building'; break;
        }
        if (b.pos.y < W.groundAt(b.pos.x, b.pos.z) + 0.05) { this.fx.burst(b.pos, 'puff'); this.audio.explosion(b.pos, false); hit = 'ground'; break; }
        const tr = W.treeAt(b.pos.x, b.pos.z, 0.2);
        if (tr && b.pos.y < tr.h) { this.fx.burst(b.pos, 'puff'); hit = 'tree'; break; }
      }
      if (!hit && b.life > 3.2) hit = 'fizzle';
      if (hit) { if (hit === 'fizzle') this.fx.burst(b.pos, 'puff'); this.scene.remove(b.obj); this.bolts.splice(i, 1); continue; }
      this.fx.trail(b, dt);
      b.obj.children[2].scale.setScalar(2.2 + Math.sin(this.time * 40 + i) * 0.3);
    }
  }
  updatePickups(dt) {
    const p = this.player, pc = new THREE.Vector3(p.pos.x, p.pos.y + 1.2, p.pos.z);
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i]; k.t += dt;
      const gy = this.world.groundAt(k.s.position.x, k.s.position.z) + 1.0;
      const d = k.s.position.distanceTo(pc);
      if (d < 9 && k.t > 0.6) k.s.position.lerp(pc, 1 - Math.exp(-dt * (4 + 10 / Math.max(d, 1))));
      else { k.vy -= 9 * dt; k.s.position.y = Math.max(gy + Math.sin(this.time * 3 + i) * 0.2, k.s.position.y + k.vy * dt); }
      k.s.material.opacity = 0.7 + Math.sin(this.time * 8 + i) * 0.3;
      if (d < 1.3) { p.hp = Math.min(100, p.hp + 6); p.mp = Math.min(100, p.mp + 18); this.score += 10; this.audio.pickup(); this.scene.remove(k.s); this.pickups.splice(i, 1); }
      else if (k.t > 25) { this.scene.remove(k.s); this.pickups.splice(i, 1); }
    }
  }
  updateWaves(dt) {
    if (this.spawnQueue.length) { this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnNext(); this.spawnT = rnd(0.8, 1.7); } return; }
    if (this.ghosts.list.length === 0) {
      if (this.waveDelay === null) { this.waveDelay = 4; if (this.wave > 0) { this.score += 500 * this.wave; this.ui.banner(`Wave ${this.wave} cleared`, `+${500 * this.wave}`); } }
      this.waveDelay -= dt;
      if (this.waveDelay <= 0) { this.waveDelay = null; this.startWave(); }
    }
  }
  titleUpdate(dt) {
    const t = this.time * 0.07;
    this.camera.position.set(Math.sin(t) * 48, 20 + Math.sin(t * 1.7) * 3, 62 + Math.cos(t * 0.8) * 8);
    this.camera.lookAt(Math.sin(t) * 10, 20, -60);
    this.demoT -= dt;
    if (this.demoT < 0) {
      this.demoT = rnd(1.8, 3.2);
      const target = this.wallPoint();
      const from = target.clone().add(new THREE.Vector3(rnd(-30, 30), rnd(8, 20), rnd(-30, 30)));
      this.fireBolt(Math.random() < 0.5 ? 'player' : 'ghost', from, target.clone().sub(from).normalize(), 30, 0, Math.random() < 0.5 ? 'player' : 'ghost');
    }
  }
  loop(now) {
    requestAnimationFrame(t => this.loop(t));
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
    if (this.state === 'loading') return;
    this.time += dt;
    this.tracker?.update(now);
    const p = this.player;
    if (this.state === 'play') {
      const c = this.input.sample(dt);
      if (this.input.keys.has('Escape') || this.input.keys.has('KeyP')) { this.input.keys.delete('Escape'); this.input.keys.delete('KeyP'); this.pause(true); }
      if (this.input.keys.has('KeyC') && this.tracker) { this.input.keys.delete('KeyC'); this.recalibrate(); }
      this.updatePlayer(c, dt);
      this.updateCamera(dt);
      this.updateHands(c, dt);
      this.ui.reticle(c.aim ? c.aim.x : 0.5, c.aim ? c.aim.y : 0.5, c.fire);
      this.ui.gestureStatus(this.tracker?.stateText);
      this.updateWaves(dt);
      this.ghosts.update(dt, this.time);
      this.updatePickups(dt);
      this.ui.bars(p.hp, p.mp, p.shield);
      this.ui.stats(this.wave, this.score, this.ghosts.alive().length + this.spawnQueue.length);
      if ((this._radarT = (this._radarT || 0) - dt) < 0) { this._radarT = 0.05; this.ui.drawRadar(p, this.ghosts.alive(), this.world.portal); }
      $('vignette').classList.toggle('low', p.hp < 30);
      if (p.hp < 30 && (this._hb = (this._hb || 0) - dt) < 0) { this._hb = 1.1; this.audio.heartbeat(); }
    } else if (this.state === 'title') {
      this.titleUpdate(dt);
      if (this.ghosts) this.ghosts.update(dt, this.time);
    } else if (this.state === 'over') {
      this.ghosts.update(dt, this.time);
      this.camera.rotation.z += dt * 0.05;
    } else if (this.state === 'paused') {
      if (this.input.keys.has('Escape') || this.input.keys.has('KeyP')) { this.input.keys.delete('Escape'); this.input.keys.delete('KeyP'); this.pause(false); }
    }
    if (this.state !== 'paused') { this.updateBolts(dt); this.fx.update(dt); }
    this.shieldMesh.material.uniforms.uT.value = this.time;
    const sa = this.shieldMesh.material.uniforms.uA; sa.value += ((p.shield && this.state === 'play' ? 1 : 0) - sa.value) * Math.min(1, dt * 10);
    this.shieldMesh.visible = sa.value > 0.01;
    this.world.update(dt, this.time, this.state === 'play' || this.state === 'paused' ? p.pos : this.camera.position.clone().setY(0));
    this.audio.listener = { x: this.camera.position.x, z: this.camera.position.z, yaw: this.state === 'play' ? p.yaw : 0 };
    if (this.quality === 'high') this.composer.render(dt); else this.renderer.render(this.scene, this.camera);
  }
  recalibrate() {
    if (!this.tracker) return;
    this.ui.toast('Recalibrating — face the screen and hold still');
    this.tracker.beginCalibration(() => this.ui.toast('Calibrated'));
  }
  setQuality(q) {
    this.quality = q; store.set('quality', q);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 1.5 : 1));
    this.world.moon.castShadow = q === 'high';
    this.resize();
  }
}

// ---------------- boot ----------------
const game = new Game();
window.__game = game; window.__GT = GestureTracker;
requestAnimationFrame(t => game.loop(t));
game.load().catch(e => { console.error(e); $('loadPct').textContent = 'Could not load: ' + e.message; });

$('btnGesture').onclick = () => game.start('gesture');
$('btnKeys').onclick = () => game.start('keyboard');
$('btnFallback').onclick = () => { game.ui.show('camError', false); game.start('keyboard'); };
$('btnBackStart').onclick = () => { game.ui.show('camError', false); game.ui.show('start', true); };
$('btnResume').onclick = () => game.pause(false);
$('btnRestart').onclick = () => game.newGame();
$('btnAgain').onclick = () => game.newGame();
$('btnRecal').onclick = () => { game.pause(false); game.recalibrate(); };
$('btnQuit').onclick = () => { game.pause(false); game.state = 'title'; game.ghosts.clear(); game.ui.show('hud', false); game.ui.show('gameover', false); game.ui.show('start', true); game.input.releaseLock(); game.tracker?.stop(); game.tracker = null; game.input.gesture = null; };
$('btnGoMenu').onclick = () => $('btnQuit').onclick();
const sens = (id, key) => { const el = $(id); el.value = game.input.settings[key]; el.oninput = () => (game.input.settings[key] = parseFloat(el.value)); };
sens('sTurn', 'turnSens'); sens('sLean', 'leanSens'); sens('sMouse', 'mouseSens');
$('sInvert').onchange = e => (game.input.settings.invertTurn = e.target.checked);
$('sQuality').value = game.quality; $('sQuality').onchange = e => game.setQuality(e.target.value);
$('sMute').onchange = e => game.audio.setMuted(e.target.checked);
$('btnPause').onclick = () => game.pause(true);
game.input.onUnlock = () => { if (game.state === 'play' && game.input.mode === 'keyboard') game.pause(true); };
