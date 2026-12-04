// Procedural WebAudio: ambience, spell whooshes, explosions, ghost wails. No audio files needed.
export class Audio {
  constructor() { this.ctx = null; this.listener = { x: 0, z: 0, yaw: 0 }; this.muted = false; }
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.8; this.master.connect(c.destination);
    // reverb
    const len = c.sampleRate * 2.6, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.45; this.verb.connect(this.verbGain).connect(this.master);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const nd = this.noiseBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; nd[i] = w * 0.5 + last * 3; }
    this.ambient();
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; }
  out(pan = 0, gain = 1, wet = 0.3) {
    const c = this.ctx, g = c.createGain(); g.gain.value = gain;
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p).connect(this.master); } else g.connect(this.master);
    if (wet > 0) { const s = c.createGain(); s.gain.value = wet; g.connect(s).connect(this.verb); }
    return g;
  }
  spatial(pos, range = 60) {
    const L = this.listener; const dx = pos.x - L.x, dz = pos.z - L.z; const d = Math.hypot(dx, dz);
    const ang = Math.atan2(dx, dz) - (L.yaw + Math.PI);
    const pan = -Math.sin(ang);
    return { pan, gain: Math.max(0, 1 - d / range) ** 1.5 };
  }
  noise(dur, filterType, f0, f1, gain, pan = 0, q = 1, wet = 0.3, delay = 0) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = filterType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out(pan, 1, wet)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(type, f0, f1, dur, gain, pan = 0, wet = 0.3, vib = 0) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 6; lg.gain.value = vib; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur); }
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.08, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out(pan, 1, wet)); o.start(t); o.stop(t + dur + 0.05);
  }
  ambient() {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 0.6;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 260; lfo.connect(lg).connect(f.frequency); lfo.start();
    const g = c.createGain(); g.gain.value = 0.05; s.connect(f).connect(g).connect(this.master); s.start();
    for (const fr of [55, 55.4, 82.6]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
      const og = c.createGain(); og.gain.value = 0.018; o.connect(lp).connect(og).connect(this.master); o.start();
    }
    this.shieldOsc = null;
    setInterval(() => { if (this.ctx && !this.muted && Math.random() < 0.35) this.tone('sine', 300 + Math.random() * 200, 180, 3.5, 0.025, Math.random() * 2 - 1, 0.9, 12); }, 7000);
  }
  cast() { this.noise(0.35, 'bandpass', 2400, 300, 0.35, 0.25, 2, 0.2); this.tone('sine', 900, 220, 0.25, 0.08, 0.2, 0.3); }
  ghostCast(pos) { const s = this.spatial(pos); if (s.gain < 0.01) return; this.noise(0.5, 'bandpass', 600, 1800, 0.25 * s.gain, s.pan, 4, 0.4); this.tone('triangle', 200, 520, 0.4, 0.06 * s.gain, s.pan, 0.5); }
  explosion(pos, big) {
    const s = this.spatial(pos, 120); const g = Math.max(0.15, s.gain);
    this.noise(big ? 2.4 : 1.6, 'lowpass', 2600, 60, 0.9 * g, s.pan, 0.7, 0.5);
    this.tone('sine', 110, 28, big ? 1.4 : 1.0, 0.7 * g, s.pan, 0.2);
    this.noise(0.25, 'highpass', 3000, 1200, 0.3 * g, s.pan, 0.7, 0.2);
  }
  ghostHit(pos) { const s = this.spatial(pos); this.tone('square', 1400, 500, 0.12, 0.05 * Math.max(0.3, s.gain), s.pan, 0.3); }
  ghostDie(pos, boss) { const s = this.spatial(pos); this.tone('sine', boss ? 500 : 900, boss ? 60 : 150, boss ? 3 : 1.4, 0.18 * Math.max(0.3, s.gain), s.pan, 0.8, 30); this.noise(1.2, 'bandpass', 3000, 300, 0.2, s.pan, 3, 0.6); }
  wail(pos, loud) { const s = this.spatial(pos, 90); this.tone('sine', 420, 260, 2.2, (loud ? 0.22 : 0.1) * Math.max(0.2, s.gain), s.pan, 0.9, 25); this.tone('triangle', 630, 380, 2.0, 0.05 * Math.max(0.2, s.gain), s.pan, 0.9, 20); }
  blink(pos) { const s = this.spatial(pos); this.noise(0.3, 'highpass', 800, 5000, 0.2 * s.gain, s.pan, 1, 0.5); }
  hurt() { this.tone('sine', 140, 50, 0.4, 0.4, 0, 0.1); this.noise(0.2, 'lowpass', 900, 100, 0.3, 0, 1, 0.1); }
  block() { this.tone('triangle', 700, 1300, 0.18, 0.12, 0, 0.4); }
  pickup() { this.tone('sine', 660, 1320, 0.25, 0.1, 0, 0.5); }
  nova() { this.noise(1.2, 'bandpass', 200, 3000, 0.6, 0, 1.2, 0.6); this.tone('sawtooth', 80, 400, 0.9, 0.12, 0, 0.5); }
  wave() { [0, 0.25, 0.5].forEach((d, i) => setTimeout(() => this.tone('triangle', [196, 233, 147][i], [196, 233, 110][i], 1.4, 0.1, 0, 0.8), d * 1000)); }
  heartbeat() { this.tone('sine', 70, 40, 0.15, 0.4, 0, 0); setTimeout(() => this.tone('sine', 65, 38, 0.15, 0.3, 0, 0), 180); }
  shield(on) {
    if (!this.ctx) return;
    if (on && !this.shieldOsc) {
      const c = this.ctx, o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 110;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 6;
      const g = c.createGain(); g.gain.value = 0.05; o.connect(f).connect(g).connect(this.master); o.start();
      this.shieldOsc = { o, g };
    } else if (!on && this.shieldOsc) { this.shieldOsc.o.stop(); this.shieldOsc = null; }
  }
}
