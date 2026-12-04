// World: Havana street block (scaled up), jungle ring, floating haunted manor, sky, Halloween props.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CITY_SCALE = 3.5;
const rnd = (a, b) => a + Math.random() * (b - a);

// Binary assets: raw file when available (downloaded version), else a base64 text copy (hosted version).
async function fetchBin(path) {
  try { const r = await fetch(path); if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) return await r.arrayBuffer(); } catch {}
  const r = await fetch(path + '.b64.txt');
  if (!r.ok) throw new Error(`${path} (${r.status})`);
  const bin = atob((await r.text()).trim());
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export async function loadAssets(onProgress) {
  const files = {
    havana: 'assets/havana.glb', house: 'assets/house.glb', sheet: 'assets/sheetghost.glb',
    phasma: 'assets/phasma.glb', bride: 'assets/ghostdaughter.glb', smoke: 'assets/smoke.glb',
  };
  const texFiles = { house: 'tex/house.jpg', rocks: 'tex/rocks.jpg', lights: 'tex/lights.png', sheet: 'tex/sheetghost.jpg', smoke: 'tex/smoke.png' };
  const total = Object.keys(files).length + Object.keys(texFiles).length + 3;
  let done = 0; const tick = () => onProgress(++done / total);
  const loader = new GLTFLoader(); const tl = new THREE.TextureLoader();
  // decode embedded glTF images through <img> + blob: URLs (works under strict page policies)
  loader.register(parser => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'img_textures' }; });
  const out = { gltf: {}, tex: {} };
  const jobs = [];
  for (const [k, f] of Object.entries(files)) jobs.push(fetchBin(f).then(b => loader.parseAsync(b, '')).then(g => { out.gltf[k] = g; tick(); }));
  for (const [k, f] of Object.entries(texFiles)) jobs.push(tl.loadAsync(f).then(t => { out.tex[k] = t; tick(); }));
  jobs.push(fetchBin('assets/explosion.bin').then(b => { out.explosion = b; tick(); }));
  jobs.push(fetch('assets/havana_hm.json').then(r => r.json()).then(j => { out.hmMeta = j; tick(); }));
  jobs.push(new Promise((res, rej) => { const im = new Image(); im.onload = () => { out.hmImg = im; tick(); res(); }; im.onerror = rej; im.src = 'assets/havana_hm.png'; }));
  await Promise.all(jobs);
  return out;
}

export class World {
  constructor(scene, assets, quality) {
    this.scene = scene; this.a = assets; this.quality = quality;
    this.uTime = { value: 0 };
    this.trees = new Map(); // spatial hash of trunks
    this.lamps = [];
    this.buildSky(); this.buildGround(); this.buildCity(); this.buildHeightmap();
    this.buildJungle(); this.buildManor(); this.buildProps(); this.buildLights();
  }

  // ---------- sky ----------
  buildSky() {
    const s = this.scene;
    s.background = new THREE.Color(0x07050f);
    s.fog = new THREE.FogExp2(0x140e26, 0.0115);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: this.uTime },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; uniform float uTime;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          vec3 d = normalize(vP); float y = d.y;
          vec3 c = mix(vec3(0.16,0.07,0.2), vec3(0.03,0.02,0.07), smoothstep(-0.05, 0.5, y));
          c = mix(c, vec3(0.32,0.12,0.18), smoothstep(0.25, -0.05, y)*0.6);
          vec3 g = floor(d*420.0); float st = h(g);
          float tw = 0.6 + 0.4*sin(uTime*2.0 + st*40.0);
          c += vec3(0.9,0.9,1.0) * step(0.9975, st) * smoothstep(0.0, 0.25, y) * tw;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    sky.renderOrder = -10; s.add(sky); this.sky = sky;
    // moon
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 30, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,240,215,1)'); gr.addColorStop(0.42, 'rgba(255,236,205,1)'); gr.addColorStop(0.46, 'rgba(255,200,170,0.35)'); gr.addColorStop(1, 'rgba(120,60,90,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(200,180,170,${rnd(0.2, 0.5)})`; g.beginPath(); g.arc(128 + rnd(-38, 38), 128 + rnd(-38, 38), rnd(4, 14), 0, 7); g.fill(); }
    const mt = new THREE.CanvasTexture(c); mt.colorSpace = THREE.SRGBColorSpace;
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, fog: false, depthWrite: false, color: 0xffffff }));
    this.moonDir = new THREE.Vector3(-0.35, 0.42, -1).normalize();
    moon.position.copy(this.moonDir).multiplyScalar(800); moon.scale.setScalar(150); moon.renderOrder = -9;
    s.add(moon);
  }

  // ---------- ground ----------
  buildGround() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#1d2216'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? `rgba(40,52,30,${rnd(0.2, 0.6)})` : v < 0.8 ? `rgba(22,26,18,${rnd(0.3, 0.7)})` : `rgba(70,58,40,${rnd(0.15, 0.4)})`;
      g.fillRect(Math.random() * 512, Math.random() * 512, rnd(1, 6), rnd(1, 6));
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(90, 90); t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.CircleGeometry(700, 64), new THREE.MeshStandardMaterial({ map: t, roughness: 1, color: 0x8a8a9a }));
    m.rotation.x = -Math.PI / 2; m.position.y = -0.04; m.receiveShadow = true;
    this.scene.add(m);
  }

  // ---------- city ----------
  buildCity() {
    const meta = this.a.hmMeta;
    this.cx = meta.x0 + meta.w * meta.cell / 2; this.cz = meta.z0 + meta.h * meta.cell / 2;
    const city = this.a.gltf.havana.scene;
    city.scale.setScalar(CITY_SCALE);
    city.position.set(-this.cx * CITY_SCALE, 0, -this.cz * CITY_SCALE);
    this.lampPos = [];
    city.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { m.color.multiplyScalar(0.72); m.roughness = 0.95; m.metalness = 0; if (m.map) m.map.anisotropy = 4; m.side = THREE.DoubleSide; if (m.transparent) { m.alphaTest = 0.4; m.transparent = false; } }
      if (o.name.startsWith('Cylinder')) this.lampMeshes = (this.lampMeshes || []).concat(o);
    });
    this.scene.add(city);
    city.updateMatrixWorld(true);
    for (const o of this.lampMeshes || []) {
      const b = new THREE.Box3().setFromObject(o);
      const top = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
      // lamp head sits slightly off the pole along its long horizontal axis
      const sz = b.getSize(new THREE.Vector3());
      if (sz.x > sz.z) top.x = b.max.x - sz.x * 0.15; else top.z = b.max.z - sz.z * 0.15;
      this.lampPos.push(top.add(new THREE.Vector3(0, -0.25, 0)));
    }
    this.city = city;
    this.cityHalf = { x: meta.w * meta.cell * CITY_SCALE / 2, z: meta.h * meta.cell * CITY_SCALE / 2 };
  }

  buildHeightmap() {
    const meta = this.a.hmMeta, im = this.a.hmImg;
    const c = document.createElement('canvas'); c.width = meta.w; c.height = meta.h;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, meta.w, meta.h).data;
    const W = meta.w, H = meta.h;
    const hgt = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const v = d[i * 4] / 255 * meta.hspan + meta.hmin;
      hgt[i] = v < -0.4 ? 0 : Math.max(0, v * CITY_SCALE);
    }
    // blocked = wall taller than 0.9 m, dilated ~0.5 m for the player's body
    const wall = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) wall[i] = hgt[i] > 0.9 ? 1 : 0;
    const R = 2, blocked = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!wall[j * W + i]) continue;
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < W && y < H && di * di + dj * dj <= R * R + 1) blocked[y * W + x] = 1;
      }
    }
    this.hm = { meta, W, H, hgt, blocked };
  }
  cell(wx, wz) {
    const m = this.hm.meta;
    const mx = wx / CITY_SCALE + this.cx, mz = wz / CITY_SCALE + this.cz;
    const i = Math.floor((mx - m.x0) / m.cell), j = Math.floor((mz - m.z0) / m.cell);
    if (i < 0 || j < 0 || i >= this.hm.W || j >= this.hm.H) return -1;
    return j * this.hm.W + i;
  }
  heightAt(wx, wz) { const k = this.cell(wx, wz); return k < 0 ? 0 : this.hm.hgt[k]; }
  groundAt(wx, wz) { const h = this.heightAt(wx, wz); return h > 0.9 ? 0 : h; }
  isBlocked(wx, wz) {
    const k = this.cell(wx, wz);
    if (k >= 0 && this.hm.blocked[k]) return true;
    if (wx * wx + wz * wz > 165 * 165) return true;
    return this.treeAt(wx, wz, 0.45) !== null;
  }
  // building surface hit for projectiles (walls are thin; caller sub-steps)
  hitsBuilding(x, y, z) { const h = this.heightAt(x, z); return h > 0.9 && y < h + 0.1; }

  // ---------- jungle ----------
  addTree(x, z, r, h) {
    const k = `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
    if (!this.trees.has(k)) this.trees.set(k, []);
    this.trees.get(k).push({ x, z, r, h });
  }
  treeAt(x, z, rad) {
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const L = this.trees.get(`${cx + i},${cz + j}`); if (!L) continue;
      for (const t of L) { const dx = x - t.x, dz = z - t.z; if (dx * dx + dz * dz < (t.r + rad) ** 2) return t; }
    }
    return null;
  }
  inCity(x, z, margin = 0) { return Math.abs(x) < this.cityHalf.x + margin && Math.abs(z) < this.cityHalf.z + margin; }

  windify(mat, strength) {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 ip = vec3(0.0);
        #endif
        float sway = sin(uTime*1.3 + ip.x*0.21 + ip.z*0.17) + 0.4*sin(uTime*2.7 + ip.z*0.4);
        transformed.x += sway * ${strength.toFixed(3)} * max(position.y, 0.0);
        transformed.z += cos(uTime*1.1 + ip.x*0.3) * ${(strength * 0.6).toFixed(3)} * max(position.y, 0.0);`);
    };
    return mat;
  }

  buildJungle() {
    const S = this.scene, shadows = this.quality === 'high';
    const spots = [];
    const portal = new THREE.Vector2(0, -112); this.portal = new THREE.Vector3(0, 0, -112);
    const ok = (x, z, min) => {
      if (this.inCity(x, z, 5)) return false;
      if (x * x + z * z > 190 * 190) return false;
      if (Math.hypot(x - portal.x, z - portal.y) < 24) return false;
      if (Math.abs(x) < 5 && z < -40 && z > -95) return false; // trail to the manor
      for (const s of spots) if ((s.x - x) ** 2 + (s.z - z) ** 2 < min * min) return false;
      return true;
    };
    for (let tries = 0; tries < 14000 && spots.length < 950; tries++) {
      const a = Math.random() * Math.PI * 2, r = rnd(40, 185);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (ok(x, z, 3.2)) spots.push({ x, z });
    }
    const n = spots.length;
    const kinds = spots.map(s => { const r = Math.random(); return r < 0.42 ? 'broad' : r < 0.82 ? 'palm' : r < 0.93 ? 'dead' : 'bush'; });
    const count = k => kinds.filter(x => x === k).length;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(), C = new THREE.Color();

    // broadleaf
    const trunkG = new THREE.CylinderGeometry(0.22, 0.42, 1, 7, 3); trunkG.translate(0, 0.5, 0);
    const blobG = new THREE.IcosahedronGeometry(1, 1);
    { const p = blobG.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.8 + Math.random() * 0.4; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.62, p.getZ(i) * f); } blobG.computeVertexNormals(); }
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 1 });
    const leafM = this.windify(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), 0.04);
    const nb = count('broad');
    const trunks = new THREE.InstancedMesh(trunkG, trunkM, nb + count('dead'));
    const blobs = new THREE.InstancedMesh(blobG, leafM, nb * 3);
    // palms
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 3, 0), new THREE.Vector3(1.1, 6, 0), new THREE.Vector3(2.2, 8.6, 0)]);
    const palmTrunkG = new THREE.TubeGeometry(curve, 10, 0.22, 6, false);
    const crownTop = curve.getPoint(1);
    const frond = (() => {
      const segs = 9, pos = [], idx = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, L = t * 4.2, w = Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.55 + 0.05;
        const y = Math.sin(t * 1.6) * 1.2 - t * t * 2.4;
        pos.push(L, y, -w, L, y + 0.12, 0, L, y, w);
        if (i < segs) { const b = i * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return g;
    })();
    const fronds = [];
    for (let i = 0; i < 9; i++) { const f = frond.clone(); f.rotateZ(rnd(-0.35, 0.15)); f.rotateY(i / 9 * Math.PI * 2 + rnd(-0.2, 0.2)); fronds.push(f); }
    const crownG = mergeGeometries(fronds); crownG.translate(crownTop.x, crownTop.y, crownTop.z);
    const np = count('palm');
    const palmTrunks = new THREE.InstancedMesh(palmTrunkG, new THREE.MeshStandardMaterial({ color: 0x3b3024, roughness: 1 }), np);
    const crowns = new THREE.InstancedMesh(crownG, this.windify(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), 0.035), np);
    // dead trees: recursive branches
    const deadG = (() => {
      const parts = [];
      const branch = (start, dir, len, rad, depth) => {
        const g = new THREE.CylinderGeometry(rad * 0.6, rad, len, 5); g.translate(0, len / 2, 0);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        g.applyQuaternion(q); g.translate(start.x, start.y, start.z); parts.push(g);
        if (depth === 0) return;
        const end = start.clone().addScaledVector(dir, len);
        const k = depth > 2 ? 2 : 3;
        for (let i = 0; i < k; i++) {
          const nd = dir.clone().add(new THREE.Vector3(rnd(-0.9, 0.9), rnd(0.1, 0.6), rnd(-0.9, 0.9))).normalize();
          branch(end, nd, len * rnd(0.55, 0.75), rad * 0.6, depth - 1);
        }
      };
      branch(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 4, 0.35, 4);
      return mergeGeometries(parts);
    })();
    const nd = count('dead');
    const deads = new THREE.InstancedMesh(deadG, new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 1 }), nd);
    const bushG = new THREE.IcosahedronGeometry(1, 0);
    const bushes = new THREE.InstancedMesh(bushG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), count('bush') * 2 + 600);

    let it = 0, ib = 0, ip = 0, idd = 0, ibu = 0;
    spots.forEach((s, i) => {
      const k = kinds[i], rotY = Math.random() * Math.PI * 2;
      Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
      if (k === 'broad') {
        const h = rnd(7, 13), w = rnd(0.9, 1.4);
        M.compose(P.set(s.x, 0, s.z), Q, SC.set(w, h, w)); trunks.setMatrixAt(it++, M);
        for (let b = 0; b < 3; b++) {
          const r = rnd(2.4, 3.8);
          M.compose(P.set(s.x + rnd(-1.6, 1.6), h * rnd(0.82, 1.02), s.z + rnd(-1.6, 1.6)), Q, SC.set(r, r, r));
          blobs.setMatrixAt(ib, M); blobs.setColorAt(ib++, C.setHSL(rnd(0.24, 0.36), rnd(0.35, 0.55), rnd(0.12, 0.2)));
        }
        this.addTree(s.x, s.z, 0.45 * w, h);
      } else if (k === 'palm') {
        const sc = rnd(0.85, 1.35);
        M.compose(P.set(s.x, 0, s.z), Q, SC.set(sc, sc, sc)); palmTrunks.setMatrixAt(ip, M); crowns.setMatrixAt(ip, M);
        crowns.setColorAt(ip++, C.setHSL(rnd(0.22, 0.32), rnd(0.4, 0.6), rnd(0.14, 0.22)));
        this.addTree(s.x, s.z, 0.3 * sc, 8 * sc);
      } else if (k === 'dead') {
        const sc = rnd(0.9, 1.6);
        M.compose(P.set(s.x, 0, s.z), Q, SC.set(sc, sc, sc)); deads.setMatrixAt(idd++, M);
        this.addTree(s.x, s.z, 0.35 * sc, 6 * sc);
      } else {
        for (let b = 0; b < 2; b++) {
          const r = rnd(0.8, 1.8);
          M.compose(P.set(s.x + rnd(-1, 1), r * 0.3, s.z + rnd(-1, 1)), Q, SC.set(r, r * 0.7, r));
          bushes.setMatrixAt(ibu, M); bushes.setColorAt(ibu++, C.setHSL(rnd(0.22, 0.34), 0.45, rnd(0.08, 0.15)));
        }
      }
    });
    // understory bushes
    for (let tries = 0; tries < 4000 && ibu < bushes.count; tries++) {
      const a = Math.random() * Math.PI * 2, r = rnd(38, 180), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.inCity(x, z, 3) || Math.hypot(x - portal.x, z - portal.y) < 20) continue;
      const s = rnd(0.5, 1.4);
      M.compose(P.set(x, s * 0.25, z), Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), SC.set(s, s * 0.6, s));
      bushes.setMatrixAt(ibu, M); bushes.setColorAt(ibu++, C.setHSL(rnd(0.2, 0.36), 0.5, rnd(0.07, 0.14)));
    }
    trunks.count = it; blobs.count = ib; palmTrunks.count = ip; crowns.count = ip; deads.count = idd; bushes.count = ibu;
    // put dead trees' trunks: reuse
    for (const m of [trunks, blobs, palmTrunks, crowns, deads, bushes]) {
      m.castShadow = shadows; m.receiveShadow = true; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere(); S.add(m);
    }
    this.treeCount = n;
  }

  // ---------- floating haunted manor ----------
  buildManor() {
    const g = this.a.gltf.house.scene, t = this.a.tex;
    for (const k of ['house', 'rocks', 'lights']) { t[k].flipY = false; t[k].colorSpace = THREE.SRGBColorSpace; t[k].anisotropy = 4; }
    g.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (n === 'house') o.material = new THREE.MeshStandardMaterial({ map: t.house, roughness: 0.9, fog: false, emissive: 0x3a1f5a, emissiveIntensity: 0.55, emissiveMap: t.house });
      else if (n.startsWith('rock')) o.material = new THREE.MeshStandardMaterial({ map: t.rocks, roughness: 1, fog: false, color: 0x9a90b0 });
      else o.material = new THREE.MeshStandardMaterial({ map: t.lights, emissiveMap: t.lights, emissive: 0xffb15a, emissiveIntensity: 2.2, transparent: true, alphaTest: 0.08, fog: false, side: THREE.DoubleSide });
    });
    const pivot = new THREE.Group();
    const box = new THREE.Box3().setFromObject(g); const c = box.getCenter(new THREE.Vector3());
    g.position.sub(c); pivot.add(g);
    pivot.scale.setScalar(2.1);
    pivot.position.set(0, 78, -150);
    this.scene.add(pivot); this.manor = pivot;
    const ml = new THREE.PointLight(0xb05cff, 1800, 160, 1.6); ml.position.set(0, 20, -130); this.scene.add(ml);
    const hl = new THREE.HemisphereLight(0x9080ff, 0x200818, 0); // placeholder
    // portal beam from manor down to the clearing
    const beamG = new THREE.CylinderGeometry(3, 9, 70, 32, 1, true); beamG.translate(0, 35, 0);
    const beam = new THREE.Mesh(beamG, new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp; }`,
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float f = abs(dot(normalize(vN),normalize(vV)));
          float bands = 0.6 + 0.4*sin(vUv.y*40.0 - uTime*6.0 + sin(vUv.x*25.0)*2.0);
          float a = pow(f, 1.5) * bands * smoothstep(1.0, 0.6, vUv.y) * smoothstep(0.0, 0.08, vUv.y) * 0.5;
          gl_FragColor = vec4(vec3(0.55,0.3,1.0)*a, 1.0); }`,
    }));
    beam.position.copy(this.portal); this.scene.add(beam); this.beam = beam;
    const ring = new THREE.Mesh(new THREE.RingGeometry(6, 9.5, 48), new THREE.MeshBasicMaterial({ color: 0xb06bff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(this.portal).y = 0.06; this.scene.add(ring); this.portalRing = ring;
    const pl = new THREE.PointLight(0xa05cff, 300, 45, 1.5); pl.position.copy(this.portal).y = 3; this.scene.add(pl); this.portalLight = pl;
  }

  // ---------- props: pumpkins, tombstones, lamp glows ----------
  buildProps() {
    const S = this.scene;
    // jack-o-lantern
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#ffcf5a';
    const face = (cx) => {
      g.beginPath(); g.moveTo(cx - 40, 92); g.lineTo(cx - 18, 70); g.lineTo(cx - 8, 98); g.fill();
      g.beginPath(); g.moveTo(cx + 40, 92); g.lineTo(cx + 18, 70); g.lineTo(cx + 8, 98); g.fill();
      g.beginPath(); g.moveTo(cx - 52, 128); g.quadraticCurveTo(cx, 178, cx + 52, 128); g.lineTo(cx + 34, 140); g.lineTo(cx + 22, 128); g.lineTo(cx + 10, 144);
      g.lineTo(cx - 4, 130); g.lineTo(cx - 18, 146); g.lineTo(cx - 30, 132); g.closePath(); g.fill();
    };
    face(128);
    const em = new THREE.CanvasTexture(c); em.colorSpace = THREE.SRGBColorSpace;
    const pg = new THREE.SphereGeometry(0.5, 24, 14);
    { const p = pg.attributes.position; const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = Math.atan2(v.z, v.x); const k = 1 + 0.07 * Math.cos(a * 10); p.setXYZ(i, v.x * k, v.y * 0.78, v.z * k); }
      pg.computeVertexNormals(); }
    const stem = new THREE.CylinderGeometry(0.05, 0.08, 0.22, 6); stem.translate(0, 0.45, 0);
    const pm = new THREE.MeshStandardMaterial({ color: 0xe8661a, roughness: 0.7, emissiveMap: em, emissive: 0xffaa33, emissiveIntensity: 3.2 });
    const pumpkins = new THREE.InstancedMesh(pg, pm, 70);
    const stems = new THREE.InstancedMesh(stem, new THREE.MeshStandardMaterial({ color: 0x3a4a1a }), 70);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3();
    let n = 0; this.pumpkinPos = [];
    for (let tries = 0; tries < 6000 && n < 70; tries++) {
      let x, z;
      if (n < 46) { x = rnd(-this.cityHalf.x, this.cityHalf.x); z = rnd(-this.cityHalf.z, this.cityHalf.z); }
      else { const a = Math.random() * 6.28; const r = rnd(4, 20); x = this.portal.x + Math.cos(a) * r; z = this.portal.z + Math.sin(a) * r; }
      if (n < 46) {
        // near a wall but on walkable ground
        const k = this.cell(x, z); if (k < 0 || this.hm.blocked[k]) continue;
        let near = false; for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) if (this.heightAt(x + dx, z + dz) > 0.9) near = true;
        if (!near) continue;
      }
      const s = rnd(0.7, 1.4), gy = this.groundAt(x, z);
      Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
      M.compose(P.set(x, gy + 0.37 * s, z), Q, SC.set(s, s, s)); pumpkins.setMatrixAt(n, M); stems.setMatrixAt(n, M);
      this.pumpkinPos.push(P.clone()); n++;
    }
    pumpkins.count = stems.count = n; S.add(pumpkins, stems);
    // tombstones around the portal clearing
    const tg = new THREE.BoxGeometry(0.9, 1.3, 0.22); tg.translate(0, 0.55, 0);
    const tm = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ color: 0x5b5866, roughness: 1 }), 36);
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2 + rnd(-0.05, 0.05), r = rnd(12, 21);
      Q.setFromEuler(new THREE.Euler(rnd(-0.18, 0.18), -a + Math.PI / 2, rnd(-0.15, 0.15)));
      const s = rnd(0.8, 1.3);
      M.compose(P.set(this.portal.x + Math.cos(a) * r, 0, this.portal.z + Math.sin(a) * r), Q, SC.set(s, s, s)); tm.setMatrixAt(i, M);
    }
    tm.castShadow = true; S.add(tm);
    // street lamp glows
    this.lampGlow = [];
    for (const p of this.lampPos) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), color: 0xffb35c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35 }));
      sp.position.copy(p); sp.scale.setScalar(1.3); S.add(sp); this.lampGlow.push(sp);
    }
    // fireflies / wisps
    const N = 500, fp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const a = Math.random() * 6.28, r = rnd(42, 160); fp.set([Math.cos(a) * r, rnd(0.5, 6), Math.sin(a) * r], i * 3); }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fireflies = new THREE.Points(fg, new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uTex: { value: this.glowTex() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uTime; varying float vA; void main(){ vec3 p = position; float ph = position.x*0.37 + position.z*0.11;
        p += vec3(sin(uTime*0.6+ph)*1.5, sin(uTime*0.9+ph*2.0)*0.6, cos(uTime*0.5+ph)*1.5);
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = 260.0 / -mv.z; vA = 0.5+0.5*sin(uTime*3.0+ph*5.0); }`,
      fragmentShader: `uniform sampler2D uTex; varying float vA; void main(){ float a = texture2D(uTex, gl_PointCoord).r * vA; gl_FragColor = vec4(vec3(0.6,1.0,0.45)*a*1.6, 1.0); }`,
    }));
    this.fireflies.frustumCulled = false; S.add(this.fireflies);
    // bats circling the manor
    const batG = new THREE.BufferGeometry();
    batG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, -1, 0.2, -0.2, 0, 0, -0.3, 0, 0, 0.3, 1, 0.2, -0.2, 0, 0, -0.3], 3));
    batG.computeVertexNormals();
    this.bats = [];
    const batM = new THREE.MeshBasicMaterial({ color: 0x050307, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < 26; i++) {
      const b = new THREE.Mesh(batG.clone(), batM); b.scale.setScalar(rnd(0.9, 1.6));
      b.userData = { r: rnd(25, 60), h: rnd(55, 110), sp: rnd(0.25, 0.6) * (Math.random() < 0.5 ? -1 : 1), ph: Math.random() * 6.28 };
      S.add(b); this.bats.push(b);
    }
    // low ground fog
    const fc = document.createElement('canvas'); fc.width = fc.height = 256; const fgc = fc.getContext('2d');
    for (let i = 0; i < 60; i++) { const x = rnd(0, 256), y = rnd(0, 256), r = rnd(20, 70); const gr = fgc.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fgc.fillStyle = gr; fgc.fillRect(0, 0, 256, 256); }
    const ft = new THREE.CanvasTexture(fc); ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
    this.fogLayers = [];
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: ft.clone(), color: i ? 0x8f7bd6 : 0x6c7fb0, transparent: true, opacity: 0.26, depthWrite: false, fog: true });
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.repeat.set(14, 14);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), mat); m.rotation.x = -Math.PI / 2; m.position.y = 0.12 + i * 0.32; m.renderOrder = 5;
      S.add(m); this.fogLayers.push(m);
    }
  }
  glowTex() {
    if (this._glow) return this._glow;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return (this._glow = new THREE.CanvasTexture(c));
  }

  // ---------- lights ----------
  buildLights() {
    const S = this.scene;
    this.hemi = new THREE.HemisphereLight(0x6f6ab8, 0x1a1210, 0.5); S.add(this.hemi);
    const moon = new THREE.DirectionalLight(0xb8c4ff, 1.0);
    moon.position.copy(this.moonDir).multiplyScalar(80);
    if (this.quality === 'high') {
      moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
      const sc = moon.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 220;
      moon.shadow.bias = -0.0008; moon.shadow.normalBias = 0.04;
    }
    S.add(moon); S.add(moon.target); this.moon = moon;
    // pool of warm lights that follow the nearest street lamps
    this.lampLights = [];
    for (let i = 0; i < 5; i++) { const l = new THREE.PointLight(0xffa24a, 26, 24, 1.4); S.add(l); this.lampLights.push(l); }
  }

  update(dt, t, playerPos) {
    this.uTime.value = t;
    this.manor.position.y = 78 + Math.sin(t * 0.25) * 2.5;
    this.manor.rotation.y = Math.sin(t * 0.05) * 0.25;
    this.portalRing.rotation.z = t * 0.4;
    this.portalLight.intensity = 260 + Math.sin(t * 3.1) * 60 + Math.sin(t * 7.3) * 30;
    this.moon.position.copy(playerPos).addScaledVector(this.moonDir, 90);
    this.moon.target.position.copy(playerPos);
    for (const f of this.fogLayers) { f.material.map.offset.x = t * 0.004 * (f.position.y > 1 ? -1 : 1); f.material.map.offset.y = t * 0.003; f.position.x = playerPos.x; f.position.z = playerPos.z; f.material.map.offset.x += playerPos.x / 420 * 14; f.material.map.offset.y -= playerPos.z / 420 * 14; }
    for (const b of this.bats) {
      const u = b.userData, a = t * u.sp + u.ph;
      b.position.set(Math.cos(a) * u.r, u.h + Math.sin(t * 1.3 + u.ph) * 4, -150 + Math.sin(a) * u.r);
      b.rotation.y = -a + (u.sp > 0 ? 0 : Math.PI);
      const flap = Math.sin(t * 18 + u.ph) * 0.9; const p = b.geometry.attributes.position;
      p.setY(1, 0.2 + flap); p.setY(4, 0.2 + flap); p.needsUpdate = true;
    }
    // assign lamp lights to nearest lamps
    const sorted = this.lampPos.map((p, i) => [p.distanceToSquared(playerPos), i]).sort((a, b) => a[0] - b[0]);
    this.lampLights.forEach((l, k) => {
      const e = sorted[k]; if (!e) { l.visible = false; return; }
      const p = this.lampPos[e[1]]; l.position.copy(p); l.position.y -= 1.1;
      const flick = e[1] % 4 === 0 ? (Math.sin(t * 23 + e[1]) > 0.85 ? 0.2 : 1) : 1;
      l.intensity = 26 * flick; this.lampGlow[e[1]].material.opacity = 0.35 * flick;
    });
  }
}
