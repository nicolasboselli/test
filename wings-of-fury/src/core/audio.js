// Every sound is synthesised at runtime with the Web Audio API -- there are no
// audio files anywhere in this project. The engine is a pair of detuned saws
// driven by RPM, and everything percussive is shaped noise.

import { clamp, lerp, rnd } from './math.js';

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.7;
    this._engine = null;
    this._wind = null;
    this._noise = null;
    this._alarmUntil = 0;
    this._lastAlarm = 0;
  }

  /** Browsers only allow audio after a gesture, so this is called from the UI. */
  resume() {
    if (!this.ctx) this._build();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _build() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);

    // One second of white noise, reused by every percussive sound.
    const len = this.ctx.sampleRate;
    this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this._noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master && !this.muted) this.master.gain.value = this.volume;
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  _noiseSource(duration) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    src.loop = true;
    src.playbackRate.value = rnd(0.8, 1.25);
    src.start(this.now, rnd(0, 0.8));
    src.stop(this.now + duration);
    return src;
  }

  // ---------------------------------------------------------------- engine

  startEngine() {
    if (!this.ctx || this._engine) return;
    const t = this.now;
    const g = this.ctx.createGain();
    g.gain.value = 0;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.Q.value = 3;

    const oscs = [];
    for (const detune of [-7, 6]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 70;
      o.detune.value = detune;
      o.start(t);
      o.connect(lp);
      oscs.push(o);
    }
    // A sub-oscillator gives the radial its chest-thump.
    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = 35;
    sub.start(t);
    sub.connect(lp);
    oscs.push(sub);

    lp.connect(g);
    g.connect(this.master);
    this._engine = { g, lp, oscs };
  }

  stopEngine() {
    if (!this._engine) return;
    const { g, oscs } = this._engine;
    const t = this.now;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0, t, 0.08);
    for (const o of oscs) o.stop(t + 0.5);
    this._engine = null;
  }

  /** rpm 0..1, load 0..1 (how hard the engine is working), airspeed in px/s. */
  updateEngine(rpm, airspeed, health = 1) {
    if (!this._engine) return;
    const t = this.now;
    const { g, lp, oscs } = this._engine;
    const base = lerp(46, 138, rpm) * lerp(0.82, 1, health);
    oscs[0].frequency.setTargetAtTime(base, t, 0.06);
    oscs[1].frequency.setTargetAtTime(base * 1.01, t, 0.06);
    oscs[2].frequency.setTargetAtTime(base * 0.5, t, 0.06);
    lp.frequency.setTargetAtTime(lerp(420, 2100, rpm), t, 0.1);
    g.gain.setTargetAtTime(lerp(0.05, 0.16, rpm) * lerp(0.5, 1, health), t, 0.08);

    if (!this._wind) this._startWind();
    if (this._wind) {
      const w = clamp(airspeed / 900, 0, 1.2);
      this._wind.g.gain.setTargetAtTime(w * w * 0.09, t, 0.15);
      this._wind.f.frequency.setTargetAtTime(lerp(300, 1400, clamp(w, 0, 1)), t, 0.2);
    }
  }

  _startWind() {
    if (!this.ctx || this._wind) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 600;
    f.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    this._wind = { src, f, g };
  }

  // ------------------------------------------------------------------ sfx

  gun() {
    if (!this.ctx) return;
    const t = this.now;
    const src = this._noiseSource(0.09);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = rnd(1100, 1700);
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.13, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  /** size 0..1 scales both length and how much low end survives. */
  explosion(size = 0.5) {
    if (!this.ctx) return;
    const t = this.now;
    const dur = lerp(0.35, 1.7, size);
    const src = this._noiseSource(dur);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lerp(900, 2200, size), t);
    lp.frequency.exponentialRampToValueAtTime(lerp(120, 60, size), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(lerp(0.22, 0.55, size), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(lp); lp.connect(g); g.connect(this.master);

    // Low thump underneath the noise.
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(lerp(120, 70, size), t);
    o.frequency.exponentialRampToValueAtTime(lerp(45, 24, size), t + dur * 0.6);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(lerp(0.2, 0.5, size), t);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.7);
    o.connect(og); og.connect(this.master);
    o.start(t); o.stop(t + dur);
  }

  rocket() {
    if (!this.ctx) return;
    const t = this.now;
    const src = this._noiseSource(0.6);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.45);
    f.Q.value = 2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  flak() {
    if (!this.ctx) return;
    const t = this.now;
    const src = this._noiseSource(0.3);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1600, t);
    f.frequency.exponentialRampToValueAtTime(200, t + 0.28);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  splash() {
    if (!this.ctx) return;
    const t = this.now;
    const src = this._noiseSource(0.5);
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  /** Metallic ping when rounds hit our own airframe. */
  hit() {
    if (!this.ctx) return;
    const t = this.now;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(rnd(1400, 2400), t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.14);
  }

  /** Arrestor cable grabbing the hook. */
  trap() {
    if (!this.ctx) return;
    const t = this.now;
    const src = this._noiseSource(0.7);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.65);
    f.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    src.connect(f); f.connect(g); g.connect(this.master);
  }

  beep(freq = 880, dur = 0.09, gain = 0.1, type = 'square') {
    if (!this.ctx) return;
    const t = this.now;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  ui(kind = 'move') {
    if (kind === 'move') this.beep(520, 0.05, 0.05, 'triangle');
    else if (kind === 'confirm') { this.beep(660, 0.07, 0.07); this.beep(990, 0.12, 0.06); }
    else if (kind === 'deny') this.beep(160, 0.16, 0.08, 'sawtooth');
  }

  /** Repeating warning tone; call every frame while the condition holds. */
  warn(time, period = 0.55, freq = 720) {
    if (!this.ctx) return;
    if (time - this._lastAlarm < period) return;
    this._lastAlarm = time;
    this.beep(freq, 0.13, 0.07, 'square');
  }
}
