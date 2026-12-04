// Visual effects: particle pools, smoke-bolt projectiles (from the "smoke effect" model),
// and the GPU-animated sphere explosion (baked from the "sphere explosion" FBX).
import * as THREE from 'three';

export function glowTexture(size = 128, hard = 0.0) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.15 + hard, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Quantized glTF attributes (int16/int8 normalized) -> plain float32 so geometry can be transformed.
export function toFloatGeometry(src) {
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(src.attributes)) {
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
    g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}

const PVERT = `
attribute float aSize; attribute vec4 aColor; attribute float aRot;
varying vec4 vColor; varying float vRot;
uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.05), 0.0, 600.0);
  vColor = aColor; vColor.a *= smoothstep(0.4, 2.2, -mv.z); vRot = aRot;
}`;
const PFRAG = `
uniform sampler2D uTex; uniform float uAdd;
varying vec4 vColor; varying float vRot;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vRot), co = cos(vRot);
  vec2 uv = mat2(co,-s,s,co) * c + 0.5;
  float a = texture2D(uTex, uv).r * smoothstep(0.5, 0.3, length(c));
  a *= vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = uAdd > 0.5 ? vec4(vColor.rgb * a, 1.0) : vec4(vColor.rgb, a);
}`;

export class Particles {
  constructor(max, tex, additive) {
    this.max = max; this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4); this.rot = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uScale: { value: 500 }, uAdd: { value: additive ? 1 : 0 } },
      vertexShader: PVERT, fragmentShader: PFRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 11;
    // simulation state
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.spin = new Float32Array(max);
  }
  spawn(p, o) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([p.x, p.y, p.z], i * 3);
    const v = o.vel || { x: 0, y: 0, z: 0 };
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.life[i] = 0; this.maxLife[i] = o.life || 1;
    this.s0[i] = o.size ?? 1; this.s1[i] = o.size1 ?? this.s0[i];
    const a = o.color || [1, 1, 1, 1], b = o.color1 || [a[0], a[1], a[2], 0];
    this.c0.set(a, i * 4); this.c1.set(b, i * 4);
    this.drag[i] = o.drag ?? 1.5; this.grav[i] = o.grav ?? 0; this.spin[i] = o.spin ?? (Math.random() - 0.5) * 2;
    this.rot[i] = Math.random() * 6.28;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) { this.kill(i); continue; }
      const t = this.life[i] / this.maxLife[i];
      const d = Math.exp(-this.drag[i] * dt);
      const k = i * 3;
      this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt; this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.rot[i] += this.spin[i] * dt;
      const fade = t < 0.12 ? t / 0.12 : 1;
      for (let c = 0; c < 4; c++) {
        let v = this.c0[i * 4 + c] + (this.c1[i * 4 + c] - this.c0[i * 4 + c]) * t;
        if (c === 3) v *= fade;
        this.col[i * 4 + c] = v;
      }
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of ['position', 'aSize', 'aColor', 'aRot']) this.geo.attributes[a].needsUpdate = true;
  }
  kill(i) {
    const j = --this.n;
    if (i === j) return;
    const cp = (arr, w) => { for (let c = 0; c < w; c++) arr[i * w + c] = arr[j * w + c]; };
    cp(this.pos, 3); cp(this.vel, 3); cp(this.col, 4); cp(this.c0, 4); cp(this.c1, 4);
    for (const a of [this.size, this.rot, this.life, this.maxLife, this.s0, this.s1, this.drag, this.grav, this.spin]) a[i] = a[j];
  }
}

// ---------- Smoke bolt (magic projectile) ----------
const TAIL_VERT = `
attribute float aT; varying float vT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
uniform float uTime;
void main(){
  vT = aT; vUv = uv;
  vec3 p = position;
  p.x += sin(aT*9.0 + uTime*18.0) * 0.12 * aT;
  p.y += cos(aT*7.0 + uTime*15.0) * 0.12 * aT;
  vec4 wp = modelMatrix * vec4(p,1.0);
  vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const TAIL_FRAG = `
uniform sampler2D uTex; uniform vec3 uA; uniform vec3 uB; uniform float uTime; uniform float uAlpha;
varying float vT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float n = texture2D(uTex, vec2(vUv.x*1.3 + uTime*0.35, vUv.y*1.7 - uTime*1.6)).r;
  float n2 = texture2D(uTex, vec2(vUv.y*0.9 - uTime*0.8, vUv.x*1.1 + uTime*0.2)).r;
  float edge = abs(dot(normalize(vN), normalize(vV)));
  float a = (n*0.7 + n2*0.6) * pow(1.0 - vT, 1.6) * (0.35 + 0.65*edge) * uAlpha;
  vec3 c = mix(uA, uB, smoothstep(0.0, 0.6, vT));
  gl_FragColor = vec4(c * a * 1.5, 1.0);
}`;
const ORB_FRAG = `
uniform vec3 uA; uniform vec3 uB; varying vec3 vN; varying vec3 vV;
void main(){
  float f = abs(dot(normalize(vN), normalize(vV)));
  vec3 c = mix(uB*1.6, uA*2.2, pow(f, 2.5));
  gl_FragColor = vec4(c, 1.0);
}`;
const ORB_VERT = `varying vec3 vN; varying vec3 vV;
void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`;

export class BoltFactory {
  // smokeGltf: the converted "fire test.3ds" (swirling smoke tail + orb)
  constructor(smokeGltf, smokeTex, glowTex) {
    let tail = null, orb = null;
    smokeGltf.scene.updateMatrixWorld(true);
    smokeGltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const g = toFloatGeometry(o.geometry); g.applyMatrix4(o.matrixWorld);
      if (g.attributes.position.count > 5000) tail = g; else orb = g;
    });
    orb.computeBoundingSphere(); tail.computeBoundingBox();
    const oc = orb.boundingSphere.center.clone(), orR = orb.boundingSphere.radius;
    const topY = tail.boundingBox.max.y;
    // normalise: orb centre at origin, orb radius 0.32 m, tail pointing -Z (behind direction of travel)
    const s = 0.32 / orR;
    for (const g of [tail, orb]) {
      g.translate(-oc.x, -oc.y, -oc.z); g.scale(s, s, s); g.rotateX(-Math.PI / 2);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    const len = (topY - oc.y) * s;
    const p = tail.attributes.position; const aT = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) aT[i] = THREE.MathUtils.clamp(-p.getZ(i) / len, 0, 1);
    tail.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    this.tailGeo = tail; this.orbGeo = orb; this.tailLen = len;
    this.smokeTex = smokeTex; this.glowTex = glowTex;
    this.time = { value: 0 };
    this.mats = {};
  }
  materials(kind) {
    if (this.mats[kind]) return this.mats[kind];
    const pal = {
      player: [new THREE.Color(0xd8ffff), new THREE.Color(0x2f7bff)],
      ghost: [new THREE.Color(0xe6ff9a), new THREE.Color(0x7a2cff)],
      boss: [new THREE.Color(0xffd0f0), new THREE.Color(0xff1f5a)],
    }[kind];
    const common = { uA: { value: pal[0] }, uB: { value: pal[1] } };
    const tail = new THREE.ShaderMaterial({
      uniforms: { ...common, uTex: { value: this.smokeTex }, uTime: this.time, uAlpha: { value: 1 } },
      vertexShader: TAIL_VERT, fragmentShader: TAIL_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const orb = new THREE.ShaderMaterial({ uniforms: common, vertexShader: ORB_VERT, fragmentShader: ORB_FRAG });
    const glow = new THREE.SpriteMaterial({ map: this.glowTex, color: pal[1].clone().lerp(pal[0], 0.3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    return (this.mats[kind] = { tail, orb, glow, pal });
  }
  make(kind, scale = 1) {
    const m = this.materials(kind);
    const g = new THREE.Group();
    const tail = new THREE.Mesh(this.tailGeo, m.tail); tail.renderOrder = 10; tail.frustumCulled = false;
    const orb = new THREE.Mesh(this.orbGeo, m.orb);
    const glow = new THREE.Sprite(m.glow); glow.scale.setScalar(2.4); glow.renderOrder = 13;
    g.add(tail, orb, glow); g.scale.setScalar(scale);
    g.userData.pal = m.pal;
    return g;
  }
}

// ---------- GPU sphere explosion ----------
const EX_VERT = `
precision highp float;
uniform sampler2D uAnim; uniform float uFrame; uniform float uFrames; uniform float uExt;
uniform float uSize; uniform vec3 uCenter; uniform float uFloor;
attribute vec4 aNormal; attribute float aFrag;
varying vec3 vN; varying float vHeat; varying float vFade; varying float vH;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
float hash(float n){ return fract(sin(n*12.9898)*43758.5453); }
void main(){
  int fr = int(aFrag + 0.5);
  float f = clamp(uFrame, 0.0, uFrames - 1.001);
  int f0 = int(floor(f)); float fa = fract(f);
  vec4 p0 = texelFetch(uAnim, ivec2(fr, f0*2), 0);
  vec4 q0 = texelFetch(uAnim, ivec2(fr, f0*2+1), 0);
  vec4 p1 = texelFetch(uAnim, ivec2(fr, f0*2+2), 0);
  vec4 q1 = texelFetch(uAnim, ivec2(fr, f0*2+3), 0);
  vec3 P = mix(p0.xyz, p1.xyz, fa);
  vec4 Q = normalize(mix(q0, dot(q0,q1) < 0.0 ? -q1 : q1, fa));
  float h = hash(aFrag); vH = h;
  float life = uFrame / uFrames;
  float shrink = 1.0 - smoothstep(0.3, 0.95, life + h*0.25);
  vec3 local = position * uExt * max(shrink, 0.0);
  vec3 wp = qrot(Q, local) + P;
  float d = length(P);
  if (d > 4.0) wp *= 4.0 / d;
  wp.y -= 1.6 * life * life * (0.5 + h);
  vec3 world = uCenter + wp * uSize;
  world.y = max(world.y, uFloor);
  vN = qrot(Q, aNormal.xyz);
  vHeat = clamp((1.0 - life*1.5) * (0.7 + 0.5*h), 0.0, 1.0);
  vFade = shrink;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;
const EX_FRAG = `
precision highp float;
uniform vec3 uLight; uniform vec3 uTint;
varying vec3 vN; varying float vHeat; varying float vFade; varying float vH;
void main(){
  if (vFade < 0.03) discard;
  vec3 n = normalize(vN);
  float diff = max(dot(n, uLight), 0.0) * 0.7 + 0.3;
  vec3 base = vec3(0.035, 0.028, 0.03) * diff;
  vec3 fire = mix(vec3(0.3, 0.012, 0.0), vec3(0.95, 0.17, 0.005), smoothstep(0.2, 0.6, vHeat));
  fire = mix(fire, vec3(1.0, 0.55, 0.12), smoothstep(0.8, 0.98, vHeat));
  fire = mix(fire, uTint, 0.1);
  float rim = pow(1.0 - abs(n.y), 2.0);
  vec3 c = base + fire * smoothstep(0.06, 0.6, vHeat) * (0.6 + 0.4*vH + rim*0.25);
  gl_FragColor = vec4(c, 1.0);
}`;

export class ExplosionSystem {
  constructor(scene, buffer) {
    const dv = new DataView(buffer);
    const hl = dv.getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, hl)));
    let o = 4 + hl; const V = hdr.verts;
    const pos = new Int16Array(buffer.slice(o, o + V * 6)); o += V * 6; o += (4 - (V * 6) % 4) % 4;
    const nor = new Int8Array(buffer.slice(o, o + V * 4)); o += V * 4;
    const fid = new Uint16Array(buffer.slice(o, o + V * 2)); o += V * 2; o += (4 - (V * 2) % 4) % 4;
    const anim = new Uint16Array(buffer.slice(o));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
    g.setAttribute('aNormal', new THREE.BufferAttribute(nor, 4, true));
    const ff = new Float32Array(V); for (let i = 0; i < V; i++) ff[i] = fid[i];
    g.setAttribute('aFrag', new THREE.BufferAttribute(ff, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const tex = new THREE.DataTexture(anim, hdr.frags, hdr.frames * 2, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    this.hdr = hdr; this.geo = g; this.tex = tex; this.scene = scene;
    this.pool = []; this.active = [];
    for (let i = 0; i < 4; i++) this.pool.push(this.makeMesh());
  }
  makeMesh() {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uAnim: { value: this.tex }, uFrame: { value: 0 }, uFrames: { value: this.hdr.frames },
        uExt: { value: this.hdr.ext }, uSize: { value: 2 }, uCenter: { value: new THREE.Vector3() },
        uFloor: { value: 0.05 }, uLight: { value: new THREE.Vector3(-0.3, 0.8, -0.5).normalize() },
        uTint: { value: new THREE.Color(1, 0.5, 0.1) },
      },
      vertexShader: EX_VERT, fragmentShader: EX_FRAG,
    });
    const mesh = new THREE.Mesh(this.geo, m); mesh.frustumCulled = false; mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }
  spawn(pos, size, tint) {
    const mesh = this.pool.pop() || this.active.shift()?.mesh || this.makeMesh();
    const u = mesh.material.uniforms;
    u.uCenter.value.copy(pos); u.uSize.value = size; u.uFrame.value = 0;
    if (tint) u.uTint.value.set(tint); else u.uTint.value.setRGB(1, 0.5, 0.1);
    mesh.visible = true;
    this.active.push({ mesh, t: 0 });
  }
  update(dt) {
    const fps = this.hdr.fps * 1.7;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i]; e.t += dt;
      const f = e.t * fps;
      e.mesh.material.uniforms.uFrame.value = f;
      if (f >= this.hdr.frames - 1) { e.mesh.visible = false; this.pool.push(e.mesh); this.active.splice(i, 1); }
    }
  }
}
