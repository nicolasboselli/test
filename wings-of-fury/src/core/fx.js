// Camera and particle systems. Everything here works in world space (y-up,
// sea level at y = 0); the camera installs a canvas transform that flips Y so
// draw code never has to think about screen coordinates.

import { clamp, damp, lerp, rnd, rndi, TAU } from './math.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 300;
    this.scale = 1;
    this.targetScale = 1;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.viewW = 1280;
    this.viewH = 720;
    this.flash = 0;
    this.flashColor = '#fff';
  }

  resize(w, h) {
    this.viewW = w;
    this.viewH = h;
  }

  /** Frame the subject, leading the camera in the direction of travel. */
  follow(target, dt, opts = {}) {
    const lead = opts.lead ?? 0.42;
    const rate = opts.rate ?? 4.5;
    const desiredX = target.x + target.vx * lead;
    const desiredY = target.y + target.vy * lead * 0.5;

    this.x = damp(this.x, desiredX, rate, dt);
    this.y = damp(this.y, clamp(desiredY, opts.minY ?? 120, opts.maxY ?? 1500), rate * 0.8, dt);
    this.scale = damp(this.scale, this.targetScale, 3, dt);

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.4);
      const s = this.shake * this.shake * 26;
      this.shakeX = rnd(-s, s);
      this.shakeY = rnd(-s, s);
    } else {
      this.shakeX = this.shakeY = 0;
    }

    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4.5);
  }

  addShake(amount) { this.shake = clamp(this.shake + amount, 0, 1.6); }
  addFlash(amount, color = '#fff') { this.flash = clamp(this.flash + amount, 0, 1); this.flashColor = color; }

  /** Map world -> screen with the Y axis flipped, so +y is up on screen. */
  applyTransform(ctx) {
    const s = this.scale;
    ctx.setTransform(
      s, 0, 0, -s,
      this.viewW / 2 - this.x * s + this.shakeX,
      this.viewH / 2 + this.y * s + this.shakeY,
    );
  }

  toScreen(wx, wy) {
    const s = this.scale;
    return {
      x: (wx - this.x) * s + this.viewW / 2 + this.shakeX,
      y: (this.y - wy) * s + this.viewH / 2 + this.shakeY,
    };
  }

  /** World-space rectangle currently visible, padded for off-screen spawns. */
  bounds(pad = 200) {
    const hw = this.viewW / 2 / this.scale + pad;
    const hh = this.viewH / 2 / this.scale + pad;
    return { left: this.x - hw, right: this.x + hw, bottom: this.y - hh, top: this.y + hh };
  }

  isVisible(x, y, r = 0) {
    const b = this.bounds(r + 40);
    return x >= b.left && x <= b.right && y >= b.bottom && y <= b.top;
  }
}

// Particle kinds are plain integers so the update loop can switch cheaply.
const SMOKE = 0, FIRE = 1, SPARK = 2, DEBRIS = 3, WATER = 4, RING = 5, FLASH = 6, TRACER = 7;

export class Particles {
  constructor(max = 3000) {
    this.max = max;
    this.pool = [];
    this.live = [];
    for (let i = 0; i < max; i++) this.pool.push(this._blank());
  }

  _blank() {
    return {
      kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1,
      size: 1, growth: 0, drag: 0, gravity: 0, rot: 0, spin: 0,
      r: 255, g: 255, b: 255, alpha: 1, fade: 1,
    };
  }

  _take() {
    if (this.pool.length) return this.pool.pop();
    // Recycle the oldest particle rather than dropping the effect entirely.
    return this.live.shift() || this._blank();
  }

  _emit(p) { this.live.push(p); return p; }

  clear() {
    while (this.live.length) this.pool.push(this.live.pop());
  }

  update(dt) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.live.splice(i, 1);
        if (this.pool.length < this.max) this.pool.push(p);
        continue;
      }
      p.vy -= p.gravity * dt;
      if (p.drag) {
        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      // Shrinking particles must never reach a negative radius.
      p.size = Math.max(0, p.size + p.growth * dt);

      // Debris and water skip along the surface instead of sinking through it.
      if ((p.kind === DEBRIS || p.kind === WATER) && p.y < 0) {
        p.y = 0;
        p.vy = Math.abs(p.vy) * 0.28;
        p.vx *= 0.7;
        if (Math.abs(p.vy) < 20) p.life = Math.min(p.life, 0.15);
      }
    }
  }

  draw(ctx, camera) {
    ctx.save();
    for (const p of this.live) {
      const t = p.life / p.maxLife;
      const a = Math.pow(clamp(t, 0, 1), p.fade) * p.alpha;
      if (a <= 0.01 || p.size <= 0.02) continue;
      if (!camera.isVisible(p.x, p.y, p.size * 2)) continue;

      const color = `rgba(${p.r | 0},${p.g | 0},${p.b | 0},${a.toFixed(3)})`;

      switch (p.kind) {
        case RING: {
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(0.6, p.size * 0.09);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.stroke();
          break;
        }
        case SPARK:
        case TRACER: {
          ctx.strokeStyle = color;
          ctx.lineWidth = p.kind === TRACER ? 1.6 : 1.1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.018, p.y - p.vy * 0.018);
          ctx.stroke();
          break;
        }
        case DEBRIS: {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = color;
          ctx.fillRect(-p.size * 0.5, -p.size * 0.32, p.size, p.size * 0.64);
          ctx.restore();
          break;
        }
        case FLASH: {
          const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grd.addColorStop(0, `rgba(255,244,214,${a})`);
          grd.addColorStop(0.4, `rgba(255,176,72,${a * 0.6})`);
          grd.addColorStop(1, 'rgba(255,120,40,0)');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.fill();
          break;
        }
        default: {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // ------------------------------------------------------------- emitters

  smoke(x, y, opts = {}) {
    const p = this._take();
    p.kind = SMOKE;
    p.x = x; p.y = y;
    p.vx = opts.vx ?? rnd(-18, 18);
    p.vy = opts.vy ?? rnd(10, 42);
    p.maxLife = p.life = opts.life ?? rnd(0.9, 2.1);
    p.size = opts.size ?? rnd(4, 9);
    p.growth = opts.growth ?? rnd(14, 30);
    p.drag = 1.1; p.gravity = -8; p.spin = 0; p.rot = 0;
    const shade = opts.shade ?? rnd(70, 130);
    p.r = shade; p.g = shade; p.b = shade * 1.02;
    p.alpha = opts.alpha ?? 0.5;
    p.fade = 1.4;
    return this._emit(p);
  }

  fire(x, y, opts = {}) {
    const p = this._take();
    p.kind = FIRE;
    p.x = x; p.y = y;
    p.vx = opts.vx ?? rnd(-40, 40);
    p.vy = opts.vy ?? rnd(30, 120);
    p.maxLife = p.life = opts.life ?? rnd(0.25, 0.6);
    p.size = opts.size ?? rnd(5, 13);
    p.growth = opts.growth ?? rnd(-6, 18);
    p.drag = 2.2; p.gravity = -30; p.spin = 0;
    p.r = 255; p.g = rnd(140, 215); p.b = rnd(40, 90);
    p.alpha = 0.95; p.fade = 0.8;
    return this._emit(p);
  }

  spark(x, y, opts = {}) {
    const p = this._take();
    p.kind = opts.tracer ? TRACER : SPARK;
    p.x = x; p.y = y;
    const sp = opts.speed ?? rnd(120, 480);
    const ang = opts.angle ?? rnd(0, TAU);
    p.vx = (opts.vx ?? Math.cos(ang) * sp);
    p.vy = (opts.vy ?? Math.sin(ang) * sp);
    p.maxLife = p.life = opts.life ?? rnd(0.15, 0.5);
    p.size = 1; p.growth = 0; p.drag = 1.6; p.gravity = opts.gravity ?? 420;
    p.r = 255; p.g = opts.g ?? rnd(200, 245); p.b = opts.b ?? rnd(120, 190);
    p.alpha = 1; p.fade = 1;
    return this._emit(p);
  }

  debris(x, y, opts = {}) {
    const p = this._take();
    p.kind = DEBRIS;
    p.x = x; p.y = y;
    const sp = opts.speed ?? rnd(80, 340);
    const ang = opts.angle ?? rnd(0, Math.PI);
    p.vx = Math.cos(ang) * sp;
    p.vy = Math.abs(Math.sin(ang)) * sp;
    p.maxLife = p.life = opts.life ?? rnd(1.1, 2.6);
    p.size = opts.size ?? rnd(3, 9);
    p.growth = 0; p.drag = 0.25; p.gravity = 620;
    p.rot = rnd(0, TAU); p.spin = rnd(-9, 9);
    const shade = opts.shade ?? rnd(45, 95);
    p.r = shade; p.g = shade * 0.95; p.b = shade * 0.9;
    p.alpha = 1; p.fade = 2.6;
    return this._emit(p);
  }

  water(x, y, opts = {}) {
    const p = this._take();
    p.kind = WATER;
    p.x = x; p.y = y;
    const sp = opts.speed ?? rnd(60, 300);
    const ang = opts.angle ?? rnd(Math.PI * 0.15, Math.PI * 0.85);
    p.vx = Math.cos(ang) * sp;
    p.vy = Math.sin(ang) * sp;
    p.maxLife = p.life = opts.life ?? rnd(0.5, 1.3);
    p.size = opts.size ?? rnd(2, 6);
    p.growth = 2; p.drag = 0.5; p.gravity = 700;
    p.r = 210; p.g = 238; p.b = 248;
    p.alpha = 0.8; p.fade = 1.4;
    return this._emit(p);
  }

  ring(x, y, opts = {}) {
    const p = this._take();
    p.kind = RING;
    p.x = x; p.y = y;
    p.vx = p.vy = 0;
    p.maxLife = p.life = opts.life ?? 0.45;
    p.size = opts.size ?? 6;
    p.growth = opts.growth ?? 620;
    p.drag = 0; p.gravity = 0;
    p.r = opts.r ?? 255; p.g = opts.g ?? 226; p.b = opts.b ?? 180;
    p.alpha = opts.alpha ?? 0.8; p.fade = 1.1;
    return this._emit(p);
  }

  flash(x, y, size = 60, life = 0.18) {
    const p = this._take();
    p.kind = FLASH;
    p.x = x; p.y = y;
    p.vx = p.vy = 0;
    p.maxLife = p.life = life;
    p.size = size; p.growth = size * 1.4;
    p.drag = 0; p.gravity = 0;
    p.alpha = 1; p.fade = 1.2;
    return this._emit(p);
  }

  // ------------------------------------------------------- composite bursts

  /** size ~ 0.3 for a soldier, ~1 for a battleship magazine. */
  explosion(x, y, size = 1, opts = {}) {
    const n = Math.round(lerp(8, 46, clamp(size, 0, 1.6)));
    this.flash(x, y, 40 * size + 20, 0.16 + size * 0.1);
    this.ring(x, y, { size: 8 * size, growth: 240 + 200 * size, life: 0.24 + size * 0.16 });
    for (let i = 0; i < n; i++) {
      this.fire(x + rnd(-8, 8) * size, y + rnd(-8, 8) * size, {
        size: rnd(6, 18) * size,
        vx: rnd(-1, 1) * 190 * size,
        vy: rnd(-0.4, 1.4) * 220 * size,
        life: rnd(0.3, 0.85) * (0.6 + size),
      });
    }
    for (let i = 0; i < n * 0.7; i++) {
      this.smoke(x + rnd(-12, 12) * size, y + rnd(-6, 20) * size, {
        size: rnd(7, 20) * size,
        life: rnd(1.2, 2.8) * (0.6 + size * 0.6),
        vy: rnd(20, 90) * size,
        shade: rnd(48, 105),
      });
    }
    for (let i = 0; i < n * 0.9; i++) {
      this.spark(x, y, { speed: rnd(120, 700) * (0.6 + size) });
    }
    if (opts.debris !== false) {
      for (let i = 0; i < rndi(4, 8 + 14 * size); i++) {
        this.debris(x, y, { speed: rnd(120, 480) * (0.5 + size), shade: opts.shade });
      }
    }
  }

  /** Column of spray thrown up when something hits the sea. */
  splash(x, size = 1) {
    for (let i = 0; i < Math.round(14 * size) + 6; i++) {
      this.water(x + rnd(-10, 10) * size, 0, {
        speed: rnd(120, 420) * size,
        angle: rnd(Math.PI * 0.25, Math.PI * 0.75),
        size: rnd(2, 7) * size,
        life: rnd(0.5, 1.4),
      });
    }
    this.ring(x, 6, { size: 6, growth: 260 * size, life: 0.5, r: 220, g: 245, b: 255, alpha: 0.5 });
  }

  /** Trailing smoke for a damaged aircraft; call every frame. */
  damageTrail(x, y, vx, vy, severity) {
    const shade = lerp(120, 30, severity);
    this.smoke(x, y, {
      vx: vx * 0.12 + rnd(-20, 20),
      vy: vy * 0.12 + rnd(0, 30),
      size: rnd(3, 6) + severity * 6,
      life: rnd(0.6, 1.6) * (0.6 + severity),
      shade,
      alpha: 0.35 + severity * 0.4,
      growth: 18 + severity * 26,
    });
    if (severity > 0.6 && Math.random() < 0.5) {
      this.fire(x, y, { size: rnd(3, 7), life: rnd(0.15, 0.35), vx: vx * 0.1, vy: vy * 0.1 });
    }
  }
}

/** Short-lived world-space labels: score pops, objective callouts. */
export class FloatingText {
  constructor() { this.items = []; }

  add(x, y, text, opts = {}) {
    this.items.push({
      x, y, text,
      vy: opts.vy ?? 60,
      life: opts.life ?? 1.1,
      maxLife: opts.life ?? 1.1,
      color: opts.color ?? '#ffe9b0',
      size: opts.size ?? 16,
      weight: opts.weight ?? 700,
    });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      it.y += it.vy * dt;
      it.vy *= Math.exp(-1.6 * dt);
      if (it.life <= 0) this.items.splice(i, 1);
    }
  }

  draw(ctx, camera) {
    for (const it of this.items) {
      if (!camera.isVisible(it.x, it.y, 120)) continue;
      const a = clamp(it.life / it.maxLife, 0, 1);
      ctx.save();
      ctx.translate(it.x, it.y);
      // Undo the camera's Y flip so glyphs read the right way up.
      ctx.scale(1 / camera.scale, -1 / camera.scale);
      ctx.globalAlpha = a;
      ctx.font = `${it.weight} ${it.size}px "Barlow Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6,12,22,0.85)';
      ctx.strokeText(it.text, 0, 0);
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, 0, 0);
      ctx.restore();
    }
  }

  clear() { this.items.length = 0; }
}
