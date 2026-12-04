// Ghost enemies: Wisp (sheet ghost), Phantom (Phasma), and the Weeping Bride boss (Ghost Daughter).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const rnd = (a, b) => a + Math.random() * (b - a);

const SPEC_VERT = `
uniform mat3 uUvT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = (uUvT * vec3(uv, 1.0)).xy;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const SPEC_FRAG = `
uniform sampler2D uMap; uniform sampler2D uNoise; uniform vec3 uTint; uniform vec3 uRim;
uniform float uOpacity; uniform float uHit; uniform float uDissolve; uniform float uTime; uniform float uCharge;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float fr = pow(f, 2.2);
  vec3 tex = texture2D(uMap, vUv).rgb;
  float n = texture2D(uNoise, vUv * 1.3 + vec2(0.0, uTime*0.05)).r;
  if (n < uDissolve) discard;
  float shimmer = 0.85 + 0.15*sin(uTime*4.0 + vUv.y*30.0);
  vec3 col = tex * uTint * shimmer + uRim * fr * (1.6 + uCharge*3.0) + vec3(1.0)*uHit*1.5;
  col += uRim * 5.0 * step(n, uDissolve + 0.07) * step(0.001, uDissolve);
  gl_FragColor = vec4(col, clamp(uOpacity + fr*0.6 + uHit, 0.0, 1.0));
}`;

function spectral(map, noise, tint, rim, opacity, side) {
  if (map) map.updateMatrix();
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map }, uNoise: { value: noise }, uTint: { value: new THREE.Color(tint) }, uRim: { value: new THREE.Color(rim) },
      uOpacity: { value: opacity }, uHit: { value: 0 }, uDissolve: { value: 0 }, uTime: { value: 0 }, uCharge: { value: 0 },
      uUvT: { value: map ? map.matrix.clone() : new THREE.Matrix3() },
    },
    vertexShader: SPEC_VERT, fragmentShader: SPEC_FRAG, transparent: true, depthWrite: true, side: side ?? THREE.FrontSide, fog: false,
  });
}

export const GHOST_TYPES = {
  wisp: { name: 'Wisp', hp: 30, speed: 6.5, radius: 1.25, height: 2.6, hover: 3.4, keep: [11, 19], fireCd: [2.4, 3.8], bolt: 'ghost', dmg: 10, score: 100 },
  phantom: { name: 'Phantom', hp: 55, speed: 10, radius: 1.0, height: 2.1, hover: 2.4, keep: [7, 12], fireCd: [1.7, 2.7], bolt: 'ghost', dmg: 8, burst: 2, blink: true, score: 250 },
  bride: { name: 'The Weeping Bride', hp: 480, speed: 4.2, radius: 2.0, height: 4.6, hover: 2.6, keep: [12, 20], fireCd: [2.4, 3.2], bolt: 'boss', dmg: 13, volley: 5, summon: true, boss: true, score: 2500 },
};

export class GhostManager {
  constructor(game, assets) {
    this.game = game; this.list = [];
    const noise = assets.tex.smoke; noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
    this.noise = noise;
    // --- wisp template
    const st = assets.tex.sheet; st.flipY = false; st.colorSpace = THREE.SRGBColorSpace;
    this.tpl = {};
    this.tpl.wisp = this.normalize(assets.gltf.sheet.scene, GHOST_TYPES.wisp.height, o => {
      o.material = spectral(st, noise, 0xd9e6ff, 0x7dffb0, 0.62, THREE.DoubleSide);
    });
    this.tpl.phantom = this.normalize(assets.gltf.phasma.scene, GHOST_TYPES.phantom.height, o => {
      const map = o.material.map; if (map) map.colorSpace = THREE.SRGBColorSpace;
      o.material = spectral(map, noise, 0x9fd8ff, 0xb57bff, 0.42, THREE.DoubleSide);
    });
    // --- bride (skinned, animated)
    const bride = assets.gltf.bride;
    bride.scene.traverse(o => {
      if (o.isMesh) {
        o.frustumCulled = false;
        if (/Icosphere/i.test(o.name)) o.visible = false;
        const m = o.material; m.transparent = true; m.depthWrite = true; m.alphaTest = 0.25;
        m.emissive = new THREE.Color(0xff7aa8); m.emissiveIntensity = 1.3; m.fog = false;
        if (m.map) m.emissiveMap = m.map;
      }
    });
    this.brideTpl = this.normalize(bride.scene, GHOST_TYPES.bride.height, null, true);
    this.brideClip = bride.animations[0];
  }
  normalize(scene, height, fixMesh, skinned) {
    scene.updateMatrixWorld(true);
    if (fixMesh) scene.traverse(o => { if (o.isMesh) fixMesh(o); });
    const box = new THREE.Box3(), core = new THREE.Box3();
    scene.traverse(o => {
      if (!o.isMesh || !o.visible || /Icosphere/i.test(o.name)) return;
      let b;
      if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); b = o.boundingBox.clone().applyMatrix4(o.matrixWorld); }
      else { o.geometry.computeBoundingBox(); b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); }
      box.union(b);
      const sz = b.getSize(new THREE.Vector3());
      if (!skinned || sz.x < sz.y * 0.5) core.union(b); // ignore stray long strands when centring
    });
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    if (!core.isEmpty()) { const cc = core.getCenter(new THREE.Vector3()); c.x = cc.x; c.z = cc.z; }
    const s = height / size.y;
    const inner = new THREE.Group(); inner.add(scene);
    scene.position.sub(c);
    inner.scale.setScalar(s);
    const outer = new THREE.Group(); outer.add(inner);
    outer.userData.skinned = !!skinned;
    return outer;
  }
  spawn(type, pos) {
    const cfg = GHOST_TYPES[type];
    let obj, mixer = null, mats = [];
    if (type === 'bride') {
      obj = SkeletonUtils.clone(this.brideTpl);
      mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(this.brideClip).play();
      obj.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); mats.push(o.material); } });
      const aura = new THREE.PointLight(0xff4f8a, 60, 14, 1.6); aura.position.set(0, 0.5, 1.2); obj.add(aura);
    } else {
      obj = this.tpl[type].clone(true);
      obj.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.uniforms.uUvT.value = o.material.uniforms.uUvT.value.clone(); mats.push(o.material); } });
    }
    obj.position.copy(pos);
    // health bar
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x1a0f24, depthTest: false, transparent: true, opacity: 0.8 }));
    const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: cfg.boss ? 0xff2b6a : 0x9dff6a, depthTest: false }));
    const bw = cfg.boss ? 3.2 : 1.4;
    bg.scale.set(bw + 0.08, 0.16, 1); fill.scale.set(bw, 0.1, 1); fill.center.set(0, 0.5);
    bg.position.y = fill.position.y = cfg.height * 0.62; fill.position.x = -bw / 2;
    bg.renderOrder = fill.renderOrder = 20; bg.visible = fill.visible = false;
    obj.add(bg, fill);
    this.game.scene.add(obj);
    const g = {
      type, cfg, obj, mixer, mats, bar: { bg, fill, w: bw },
      hp: cfg.hp * (1 + this.game.wave * 0.06), maxHp: 0, pos: obj.position, vel: new THREE.Vector3(),
      state: 'emerge', t: 0, fireT: rnd(...cfg.fireCd) + 1.2, blinkT: rnd(4, 7), summonT: 10, phase: Math.random() * 6.28,
      orbitDir: Math.random() < 0.5 ? 1 : -1, orbitT: rnd(3, 6), hit: 0, charge: 0, alt: cfg.hover + rnd(-0.6, 1.2), burstLeft: 0,
    };
    g.maxHp = g.hp;
    this.list.push(g);
    this.game.fx.burst(pos, type === 'bride' ? 'bossSpawn' : 'spawn');
    return g;
  }
  center(g, out = new THREE.Vector3()) { return out.copy(g.pos); }
  alive() { return this.list.filter(g => g.state !== 'dying'); }

  damage(g, amount, from) {
    if (g.state === 'dying') return;
    g.hp -= amount; g.hit = 1;
    if (from) { const k = new THREE.Vector3().subVectors(g.pos, from).setY(0).normalize().multiplyScalar(g.cfg.boss ? 1.5 : 6); g.vel.add(k); }
    this.game.audio.ghostHit(g.pos);
    if (g.hp <= 0) {
      g.state = 'dying'; g.t = 0;
      this.game.onGhostKilled(g);
      this.game.audio.ghostDie(g.pos, g.cfg.boss);
    }
  }

  update(dt, time) {
    const game = this.game, P = game.player.pos;
    const tmp = new THREE.Vector3(), to = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i], cfg = g.cfg;
      g.t += dt; g.hit = Math.max(0, g.hit - dt * 5);
      if (g.mixer) g.mixer.update(dt);
      for (const m of g.mats) {
        if (m.uniforms) { m.uniforms.uTime.value = time; m.uniforms.uHit.value = g.hit; m.uniforms.uCharge.value = g.charge; }
        else { m.emissiveIntensity = 1.3 + g.hit * 5 + g.charge * 2.5 + Math.sin(time * 3) * 0.15; }
      }
      const showBar = g.hp < g.maxHp && g.state !== 'dying';
      g.bar.bg.visible = g.bar.fill.visible = showBar;
      g.bar.fill.scale.x = Math.max(0.001, g.hp / g.maxHp) * g.bar.w;

      if (g.state === 'dying') {
        const k = g.t / 1.1;
        for (const m of g.mats) { if (m.uniforms) m.uniforms.uDissolve.value = k; else m.opacity = 1 - k; }
        g.pos.y += dt * 1.5; g.obj.rotation.y += dt * 4;
        if (g.t > 0.15 && !g.burst) { g.burst = true; game.fx.burst(g.pos, g.cfg.boss ? 'bossDie' : 'ghostDie'); }
        if (k >= 1) { game.scene.remove(g.obj); this.list.splice(i, 1); }
        continue;
      }
      to.subVectors(P, g.pos); to.y = 0; const dist = to.length(); to.normalize();
      // ---- steering
      const desired = new THREE.Vector3();
      if (g.state === 'emerge') {
        if (g.t > 1.2) g.state = 'hunt';
        desired.y = 2;
      } else {
        const [near, far] = cfg.keep;
        if (dist > far) desired.addScaledVector(to, cfg.speed);
        else if (dist < near) desired.addScaledVector(to, -cfg.speed * 0.8);
        g.orbitT -= dt; if (g.orbitT < 0) { g.orbitDir *= -1; g.orbitT = rnd(2.5, 6); }
        desired.add(tmp.set(-to.z, 0, to.x).multiplyScalar(g.orbitDir * cfg.speed * 0.55));
        // separation
        for (const o of this.list) {
          if (o === g) continue;
          tmp.subVectors(g.pos, o.pos); const d = tmp.length();
          if (d < 4 && d > 0.01) desired.addScaledVector(tmp.normalize(), (4 - d) * 2.5);
        }
        const groundRef = Math.max(game.world.groundAt(g.pos.x, g.pos.z), 0);
        const alt = groundRef + g.alt + Math.sin(time * 1.6 + g.phase) * 0.45;
        desired.y = (alt - g.pos.y) * 2.2;
      }
      g.vel.lerp(desired, 1 - Math.exp(-dt * 2.2));
      g.pos.addScaledVector(g.vel, dt);
      if (g.pos.length() > 175) g.pos.multiplyScalar(175 / g.pos.length());
      // face the player
      const yaw = Math.atan2(P.x - g.pos.x, P.z - g.pos.z);
      g.obj.rotation.y = THREE.MathUtils.lerp(g.obj.rotation.y, yaw, 1 - Math.exp(-dt * 5));
      g.obj.rotation.z = Math.sin(time * 1.9 + g.phase) * 0.08;
      if (g.state !== 'hunt') continue;

      // ---- abilities
      if (cfg.blink) {
        g.blinkT -= dt;
        if (g.blinkT < 0 && dist < 40) {
          g.blinkT = rnd(4.5, 8);
          game.fx.burst(g.pos, 'blink');
          const a = Math.random() * Math.PI * 2, r = rnd(8, 12);
          g.pos.set(P.x + Math.cos(a) * r, g.pos.y, P.z + Math.sin(a) * r);
          game.fx.burst(g.pos, 'blink'); game.audio.blink(g.pos);
        }
      }
      if (cfg.summon) {
        g.summonT -= dt;
        if (g.summonT < 0) {
          g.summonT = rnd(13, 17);
          for (let k = 0; k < 2; k++) this.spawn('wisp', g.pos.clone().add(new THREE.Vector3(rnd(-4, 4), 1, rnd(-4, 4))));
          game.audio.wail(g.pos, true); game.ui.toast('The Bride summons her servants');
        }
        if (dist < 7 && !g.screamT) {
          g.screamT = 4; game.fx.burst(g.pos, 'scream'); game.audio.wail(g.pos, true);
          game.hurtPlayer(18, g.pos, 'scream');
        }
        if (g.screamT) g.screamT = Math.max(0, g.screamT - dt);
      }
      g.fireT -= dt;
      if (g.fireT < 0.6 && dist < 55) g.charge = Math.min(1, g.charge + dt * 2);
      if (g.fireT < 0 && dist < 55) {
        g.charge = 0;
        if (cfg.burst && !g.burstLeft) g.burstLeft = cfg.burst;
        const shots = cfg.volley || 1;
        const from = g.pos.clone().add(new THREE.Vector3(0, cfg.height * 0.15, 0)).addScaledVector(to, cfg.radius);
        const aim = game.player.pos.clone().add(new THREE.Vector3(0, game.player.eye - 0.3, 0));
        aim.addScaledVector(game.player.vel, Math.min(1.2, from.distanceTo(aim) / 18) * 0.6);
        const base = aim.sub(from).normalize();
        for (let s = 0; s < shots; s++) {
          const spread = shots > 1 ? (s - (shots - 1) / 2) * 0.13 : rnd(-0.04, 0.04);
          const d = base.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
          d.y += rnd(-0.02, 0.03);
          game.fireBolt(cfg.bolt, from, d.normalize(), cfg.boss ? 17 : 19, cfg.dmg, 'ghost');
        }
        game.audio.ghostCast(g.pos);
        if (g.burstLeft > 1) { g.burstLeft--; g.fireT = 0.28; }
        else { g.burstLeft = 0; g.fireT = rnd(...cfg.fireCd) * Math.max(0.6, 1 - game.wave * 0.04); }
      }
    }
  }
  clear() { for (const g of this.list) this.game.scene.remove(g.obj); this.list.length = 0; }
}
