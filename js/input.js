// Input: keyboard + mouse, and webcam head/hand tracking with MediaPipe Tasks Vision.
const MP_VER = '0.10.21';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dz = (v, d) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d));

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0.5, y: 0.5, down: false, right: false, dx: 0, dy: 0 };
    this.locked = false; this.lockFailed = false;
    this.gesture = null; this.mode = 'keyboard';
    this.settings = { turnSens: 1, leanSens: 1, invertTurn: false, mouseSens: 1 };
    this.novaEdge = false;
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyF' || e.code === 'KeyQ') this.novaEdge = true;
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('mousemove', e => {
      this.mouse.x = e.clientX / innerWidth; this.mouse.y = e.clientY / innerHeight;
      if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; }
    });
    canvas.addEventListener('mousedown', e => {
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.right = true;
      if (this.enabled && !this.locked && !this.lockFailed && this.mode === 'keyboard') this.requestLock();
    });
    addEventListener('mouseup', e => { if (e.button === 0) this.mouse.down = false; if (e.button === 2) this.mouse.right = false; });
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === canvas; if (was && !this.locked) this.onUnlock?.(); });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
  }
  requestLock() {
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  }
  releaseLock() { try { document.exitPointerLock?.(); } catch {} }

  // Returns per-frame controls in a unified shape.
  sample(dt) {
    const k = this.keys, c = { forward: 0, strafe: 0, turn: 0, lookDX: 0, lookDY: 0, pitchAbs: null, aim: null, fire: false, shield: false, nova: false, hands: null };
    if (k.has('KeyW') || k.has('ArrowUp')) c.forward += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) c.forward -= 1;
    if (k.has('KeyD')) c.strafe += 1;
    if (k.has('KeyA')) c.strafe -= 1;
    if (k.has('ArrowLeft')) c.turn += 1;
    if (k.has('ArrowRight')) c.turn -= 1;
    c.shield = k.has('Space') || k.has('ShiftLeft') || this.mouse.right;
    c.fire = this.mouse.down || k.has('KeyE') || k.has('Enter');
    c.nova = this.novaEdge; this.novaEdge = false;
    if (this.mode === 'keyboard') {
      if (this.locked) {
        c.lookDX = this.mouse.dx * 0.0022 * this.settings.mouseSens; c.lookDY = this.mouse.dy * 0.0022 * this.settings.mouseSens;
        c.aim = { x: 0.5, y: 0.5 };
      } else {
        // free cursor: aim follows the mouse, screen edges turn the view
        c.aim = { x: this.mouse.x, y: this.mouse.y };
        const ex = this.mouse.x < 0.12 ? (0.12 - this.mouse.x) / 0.12 : this.mouse.x > 0.88 ? -(this.mouse.x - 0.88) / 0.12 : 0;
        c.turn += ex * 0.9;
      }
    }
    this.mouse.dx = this.mouse.dy = 0;
    if (this.mode === 'gesture' && this.gesture) this.gesture.apply(c, dt, this.settings);
    return c;
  }
}

// ---------------- Gesture tracker ----------------
export class GestureTracker {
  constructor(video, overlay) {
    this.video = video; this.overlay = overlay; this.ctx = overlay.getContext('2d');
    this.face = null; this.hand = null;
    this.raw = { yaw: 0, pitch: 0, roll: 0, width: 0, ok: false };
    this.neutral = null; this.calib = null;
    this.s = { yaw: 0, pitch: 0, roll: 0, lean: 0 };
    this.hands = []; // [{x,y,gesture,lm,side}]
    this.lastVideoTime = -1; this.frame = 0;
    this.status = 'idle'; this.faceSeen = 0; this.handSeen = 0;
    this.fireLatch = false; this.novaLatch = false;
  }
  async start(onStatus) {
    onStatus?.('Requesting camera…');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    this.video.srcObject = stream; this.stream = stream;
    await this.video.play();
    onStatus?.('Loading hand & face tracking…');
    const vision = await import(/* @vite-ignore */ `${MP_URL}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
    const make = async (Cls, model, opts, delegate) => Cls.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', ...opts });
    const both = async (delegate) => Promise.all([
      make(vision.FaceLandmarker, FACE_MODEL, { numFaces: 1, minFaceDetectionConfidence: 0.5, minTrackingConfidence: 0.5 }, delegate),
      make(vision.HandLandmarker, HAND_MODEL, { numHands: 2, minHandDetectionConfidence: 0.55, minTrackingConfidence: 0.5 }, delegate),
    ]);
    try { [this.face, this.hand] = await both('GPU'); }
    catch (e) { console.warn('GPU delegate failed, using CPU', e); [this.face, this.hand] = await both('CPU'); }
    this.status = 'running';
    onStatus?.('Tracking ready');
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.status = 'idle'; }

  beginCalibration(done) { this.calib = { samples: [], done }; }

  update(now) {
    if (this.status !== 'running' || this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;
    this.frame++;
    const ts = performance.now();
    // alternate the two models to keep the frame rate up
    if (this.frame % 2 === 0) {
      const r = this.face.detectForVideo(this.video, ts);
      const lm = r.faceLandmarks?.[0];
      if (lm) { this.readFace(lm); this.faceSeen = ts; } else this.raw.ok = false;
    } else {
      const r = this.hand.detectForVideo(this.video, ts);
      this.readHands(r.landmarks || []);
      if (this.hands.length) this.handSeen = ts;
    }
    this.draw();
  }
  readFace(lm) {
    const n = lm[1], L = lm[234], R = lm[454], top = lm[10], chin = lm[152], eL = lm[33], eR = lm[263];
    const midX = (L.x + R.x) / 2, w = Math.hypot(R.x - L.x, R.y - L.y);
    const h = Math.hypot(chin.x - top.x, chin.y - top.y);
    const yaw = (n.x - midX) / w;                        // + when user turns to THEIR left
    const pitch = (n.y - (top.y + chin.y) / 2) / h;      // + when user looks down
    const roll = Math.atan2(eR.y - eL.y, eR.x - eL.x);   // + when user tilts head to THEIR left
    this.raw = { yaw, pitch, roll, width: w, ok: true, nose: n, box: [L, R, top, chin] };
    if (this.calib) {
      this.calib.samples.push({ yaw, pitch, roll, width: w });
      if (this.calib.samples.length >= 24) {
        const s = this.calib.samples, avg = k => s.reduce((a, b) => a + b[k], 0) / s.length;
        this.neutral = { yaw: avg('yaw'), pitch: avg('pitch'), roll: avg('roll'), width: avg('width') };
        const d = this.calib.done; this.calib = null; d?.();
      }
    }
    if (this.neutral) {
      const a = 0.35, N = this.neutral;
      this.s.yaw += (yaw - N.yaw - this.s.yaw) * a;
      this.s.pitch += (pitch - N.pitch - this.s.pitch) * a;
      this.s.roll += (roll - N.roll - this.s.roll) * a;
      this.s.lean += (w / N.width - 1 - this.s.lean) * a;
    }
  }
  readHands(list) {
    const out = [];
    for (const lm of list) {
      const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
      const size = d(0, 9) || 0.1;
      const ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([t, p]) => d(t, 0) > d(p, 0) * 1.12);
      const n = ext.filter(Boolean).length;
      const pinch = d(4, 8) < size * 0.32 && (ext[1] || ext[2] || ext[3]);
      let gesture = 'other';
      if (pinch) gesture = 'pinch';
      else if (n === 0) gesture = 'fist';
      else if (n >= 4) gesture = 'open';
      else if (ext[0] && n === 1) gesture = 'point';
      // palm centre, mirrored for display (user's right hand appears on the right)
      const px = 1 - (lm[0].x + lm[5].x + lm[9].x + lm[17].x) / 4, py = (lm[0].y + lm[5].y + lm[9].y + lm[17].y) / 4;
      out.push({ x: px, y: py, gesture, lm, size });
    }
    out.sort((a, b) => a.x - b.x);
    out.forEach((h, i) => { h.side = out.length === 2 ? (i === 0 ? 'left' : 'right') : (h.x < 0.5 ? 'left' : 'right'); });
    // debounce gestures: keep previous gesture unless new one seen twice
    for (const h of out) {
      const prev = this.hands.find(p => p.side === h.side);
      if (prev) {
        h.sx = prev.sx + (h.x - prev.sx) * 0.5; h.sy = prev.sy + (h.y - prev.sy) * 0.5;
        if (h.gesture !== prev.gesture) { h.cand = h.gesture; h.candN = prev.cand === h.gesture ? (prev.candN || 0) + 1 : 1; if (h.candN < 2) h.gesture = prev.gesture; }
      } else { h.sx = h.x; h.sy = h.y; }
    }
    this.hands = out;
  }
  // map tracking into controls
  apply(c, dt, set) {
    const now = performance.now();
    const faceOk = this.neutral && now - this.faceSeen < 600;
    const handsOk = now - this.handSeen < 400 ? this.hands : [];
    const st = this.stateText = { head: '', move: '', hands: '' };
    if (faceOk) {
      const yaw = dz(this.s.yaw, 0.06) * (set.invertTurn ? -1 : 1);
      c.turn += clamp(yaw * 6.5 * set.turnSens, -1.6, 1.6);
      c.pitchAbs = clamp(-this.s.pitch * 3.2, -0.55, 0.65);
      const roll = dz(this.s.roll, 0.12);
      c.strafe += clamp(-roll * 4, -1, 1);
      const lean = this.s.lean;
      const th = 0.08 / set.leanSens;
      if (lean > th) c.forward += clamp((lean - th) / 0.12, 0, 1);
      else if (lean < -th * 1.2) c.forward -= clamp((-lean - th * 1.2) / 0.12, 0, 1) * 0.7;
      st.head = yaw > 0 ? 'Turning left' : yaw < 0 ? 'Turning right' : 'Looking ahead';
      st.move = c.forward > 0.05 ? 'Leaning in: walking' : c.forward < -0.05 ? 'Leaning back: reversing' : roll ? (roll > 0 ? 'Tilt: strafing left' : 'Tilt: strafing right') : 'Standing still';
    } else st.head = this.neutral ? 'Face not found' : 'Not calibrated';
    const fists = handsOk.filter(h => h.gesture === 'fist' || h.gesture === 'pinch');
    const opens = handsOk.filter(h => h.gesture === 'open');
    if (handsOk.length) {
      // aim with the most active hand; map central 70% of camera to full screen
      const aimH = fists[0] || handsOk.find(h => h.side === 'right') || handsOk[0];
      c.aim = { x: clamp((aimH.sx - 0.15) / 0.7, 0, 1), y: clamp((aimH.sy - 0.12) / 0.7, 0, 1) };
      c.aimHand = aimH.side;
    }
    if (opens.length === 2) { c.shield = true; st.hands = 'Both palms open: SHIELD'; }
    else if (fists.length === 2) {
      if (!this.novaLatch) { c.nova = true; this.novaLatch = true; }
      st.hands = 'Two fists: SMOKE NOVA';
    } else if (fists.length === 1) { c.fire = true; st.hands = `${fists[0].gesture === 'pinch' ? 'Pinch' : 'Fist'}: casting smoke bolts`; }
    else st.hands = handsOk.length ? 'Open hand: aiming' : 'Raise a hand to aim';
    if (fists.length < 2) this.novaLatch = false;
    c.hands = handsOk;
  }
  draw() {
    const g = this.ctx, W = this.overlay.width, H = this.overlay.height;
    g.save(); g.clearRect(0, 0, W, H);
    g.translate(W, 0); g.scale(-1, 1);
    g.globalAlpha = 0.85; g.drawImage(this.video, 0, 0, W, H); g.globalAlpha = 1;
    g.restore();
    // landmarks drawn in mirrored space
    const mx = x => (1 - x) * W, my = y => y * H;
    if (this.raw.ok) {
      const [L, R, T, C] = this.raw.box;
      g.strokeStyle = 'rgba(126,249,255,0.9)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(mx((L.x + R.x) / 2), my((T.y + C.y) / 2), Math.abs(R.x - L.x) * W / 2, Math.abs(C.y - T.y) * H / 2, 0, 0, 7); g.stroke();
      g.fillStyle = '#ff7a18'; g.beginPath(); g.arc(mx(this.raw.nose.x), my(this.raw.nose.y), 4, 0, 7); g.fill();
    }
    const bones = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
    for (const h of this.hands) {
      const col = h.gesture === 'fist' || h.gesture === 'pinch' ? '#ff7a18' : h.gesture === 'open' ? '#7ef9ff' : '#d6c8ff';
      g.strokeStyle = col; g.lineWidth = 2.5; g.beginPath();
      for (const [a, b] of bones) { g.moveTo(mx(h.lm[a].x), my(h.lm[a].y)); g.lineTo(mx(h.lm[b].x), my(h.lm[b].y)); }
      g.stroke();
    }
  }
}
