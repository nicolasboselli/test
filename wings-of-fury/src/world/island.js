// Procedurally built island: terrain, installations and the men manning them.
// The terrain is a sampled polyline so bombs can actually dig craters into it.

import {
  angleDiff, clamp, fbm1D, lerp, makeNoise1D, mulberry32, rnd, TAU,
} from '../core/math.js';
import { Destructible } from '../entities/destructible.js';
import { FlakShell, fireBullet } from '../entities/ordnance.js';

const SAMPLE_STEP = 10;

export class Island {
  constructor(left, right, seed, opts = {}) {
    this.left = left;
    this.right = right;
    this.maxHeight = opts.maxHeight ?? 230;
    this.rand = mulberry32(seed);
    this.noise = makeNoise1D(this.rand);
    this.structures = [];
    this.decor = [];
    this.craters = [];

    this._buildTerrain();
    this._buildDecor();
  }

  _buildTerrain() {
    this.sampleLeft = this.left - 400;
    this.sampleRight = this.right + 400;
    this.count = Math.ceil((this.sampleRight - this.sampleLeft) / SAMPLE_STEP) + 1;
    this.samples = new Float32Array(this.count);

    const span = this.right - this.left;
    for (let i = 0; i < this.count; i++) {
      const x = this.sampleLeft + i * SAMPLE_STEP;
      const t = (x - this.left) / span;
      if (t <= 0 || t >= 1) { this.samples[i] = 0; continue; }
      // Bell envelope keeps the island an island; fBm gives it a skyline.
      const env = Math.pow(Math.sin(Math.PI * t), 0.72);
      const ridge = 0.7 + 0.5 * fbm1D(this.noise, x * 0.0009, 3);
      const detail = fbm1D(this.noise, x * 0.006, 3) * 26;
      this.samples[i] = Math.max(0, this.maxHeight * env * ridge + detail * env);
    }
  }

  heightAt(x) {
    if (x <= this.sampleLeft || x >= this.sampleRight) return 0;
    const f = (x - this.sampleLeft) / SAMPLE_STEP;
    const i = Math.floor(f);
    const frac = f - i;
    const a = this.samples[i] ?? 0;
    const b = this.samples[i + 1] ?? 0;
    return lerp(a, b, frac);
  }

  slopeAt(x) {
    return (this.heightAt(x + 12) - this.heightAt(x - 12)) / 24;
  }

  /** Flatten a pad so a building does not float or sink into the hillside. */
  flatten(x, halfWidth) {
    const h = this.heightAt(x);
    const i0 = Math.max(0, Math.floor((x - halfWidth - this.sampleLeft) / SAMPLE_STEP));
    const i1 = Math.min(this.count - 1, Math.ceil((x + halfWidth - this.sampleLeft) / SAMPLE_STEP));
    for (let i = i0; i <= i1; i++) {
      const sx = this.sampleLeft + i * SAMPLE_STEP;
      const d = Math.abs(sx - x) / (halfWidth + 1);
      this.samples[i] = lerp(h, this.samples[i], clamp(d * d, 0, 1));
    }
    return h;
  }

  /** Blast a depression into the ground and remember the scorch mark. */
  crater(x, radius) {
    const depth = clamp(radius * 0.22, 3, 22);
    const i0 = Math.max(0, Math.floor((x - radius - this.sampleLeft) / SAMPLE_STEP));
    const i1 = Math.min(this.count - 1, Math.ceil((x + radius - this.sampleLeft) / SAMPLE_STEP));
    for (let i = i0; i <= i1; i++) {
      const sx = this.sampleLeft + i * SAMPLE_STEP;
      const d = clamp(1 - Math.abs(sx - x) / radius, 0, 1);
      this.samples[i] = Math.max(0, this.samples[i] - depth * d * d);
    }
    this.craters.push({ x, r: radius, y: this.heightAt(x) });
    if (this.craters.length > 90) this.craters.shift();
  }

  _buildDecor() {
    const rand = this.rand;
    for (let x = this.left + 60; x < this.right - 60; x += 40 + rand() * 90) {
      const h = this.heightAt(x);
      if (h < 12) continue;
      const roll = rand();
      if (roll < 0.55) {
        this.decor.push({ kind: 'palm', x, y: h, size: 0.7 + rand() * 0.7, lean: rand() * 0.5 - 0.25, phase: rand() * TAU });
      } else if (roll < 0.8) {
        this.decor.push({ kind: 'brush', x, y: h, size: 0.5 + rand() * 0.9 });
      } else {
        this.decor.push({ kind: 'rock', x, y: h, size: 0.6 + rand() * 1.2 });
      }
    }
  }

  /** Lay out the mission's installations across the island. */
  populate(plan, game) {
    const rand = this.rand;
    const usable = [];
    for (let x = this.left + 120; x < this.right - 120; x += 30) {
      if (this.heightAt(x) > 18 && Math.abs(this.slopeAt(x)) < 0.55) usable.push(x);
    }
    if (!usable.length) return;

    const takeSpot = () => {
      const i = Math.floor(rand() * usable.length);
      const x = usable[i];
      // Keep a clear margin so buildings do not stack on top of each other.
      for (let k = usable.length - 1; k >= 0; k--) {
        if (Math.abs(usable[k] - x) < 110) usable.splice(k, 1);
      }
      return x;
    };

    const spawn = (Ctor, count) => {
      for (let i = 0; i < count && usable.length; i++) {
        const x = takeSpot();
        const y = this.flatten(x, 46);
        const s = new Ctor(x, y, this);
        this.structures.push(s);
      }
    };

    spawn(Barracks, plan.barracks ?? 0);
    spawn(Bunker, plan.bunkers ?? 0);
    spawn(AAGun, plan.aa ?? 0);
    spawn(RadarTower, plan.radar ?? 0);
    spawn(FuelDepot, plan.fuel ?? 0);

    for (let i = 0; i < (plan.tanks ?? 0); i++) {
      const x = lerp(this.left + 200, this.right - 200, rand());
      this.structures.push(new Tank(x, this.heightAt(x), this));
    }
    for (let i = 0; i < (plan.soldiers ?? 0); i++) {
      const x = lerp(this.left + 100, this.right - 100, rand());
      this.structures.push(new Soldier(x, this.heightAt(x), this));
    }
  }

  update(dt, game) {
    for (const s of this.structures) if (!s.dead) s.update(dt, game);
  }

  draw(ctx, camera, palette) {
    const b = camera.bounds(200);
    if (b.right < this.sampleLeft || b.left > this.sampleRight) return;

    const from = Math.max(this.sampleLeft, b.left);
    const to = Math.min(this.sampleRight, b.right);

    // ---- landmass ----
    // The polygon stops just under the waterline: the sea is painted first,
    // so anything drawn deeper would sit on top of the water as a sand band.
    const BASE = -16;
    const g = ctx.createLinearGradient(0, this.maxHeight * 1.25, 0, BASE);
    g.addColorStop(0, '#7d8b63');
    g.addColorStop(0.38, '#4f6b42');
    g.addColorStop(0.86, '#33502f');
    g.addColorStop(0.95, '#c9b184');
    g.addColorStop(1, '#9d8862');
    ctx.fillStyle = g;

    ctx.beginPath();
    ctx.moveTo(from, BASE);
    for (let x = from; x <= to; x += SAMPLE_STEP) ctx.lineTo(x, this.heightAt(x));
    ctx.lineTo(to, BASE);
    ctx.closePath();
    ctx.fill();

    // Ridge highlight catches the light.
    ctx.strokeStyle = 'rgba(200,225,170,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = from; x <= to; x += SAMPLE_STEP) {
      const y = this.heightAt(x);
      if (x === from) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // ---- craters ----
    ctx.fillStyle = 'rgba(28,24,20,0.35)';
    for (const c of this.craters) {
      if (c.x < from - 100 || c.x > to + 100) continue;
      ctx.beginPath();
      ctx.ellipse(c.x, this.heightAt(c.x) - 2, c.r * 0.8, c.r * 0.22, 0, 0, TAU);
      ctx.fill();
    }

    // ---- surf where the land meets the sea ----
    ctx.strokeStyle = palette.foam;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 3;
    for (const edge of [this.left, this.right]) {
      ctx.beginPath();
      ctx.moveTo(edge - 70, 1);
      ctx.lineTo(edge + 70, 1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    this._drawDecor(ctx, from, to);
  }

  _drawDecor(ctx, from, to) {
    for (const d of this.decor) {
      if (d.x < from - 60 || d.x > to + 60) continue;
      if (d.kind === 'palm') {
        const h = 34 * d.size;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.lean * 0.3);
        ctx.strokeStyle = '#5b4b33';
        ctx.lineWidth = 2.4 * d.size;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(3 * d.size, h * 0.6, 6 * d.size, h);
        ctx.stroke();
        ctx.fillStyle = '#2f5a30';
        for (let i = 0; i < 5; i++) {
          const a = Math.PI * (0.15 + i * 0.175);
          ctx.beginPath();
          ctx.moveTo(6 * d.size, h);
          ctx.quadraticCurveTo(
            6 * d.size + Math.cos(a) * 16 * d.size, h + Math.sin(a) * 12 * d.size,
            6 * d.size + Math.cos(a) * 26 * d.size, h + Math.sin(a) * 4 * d.size,
          );
          ctx.quadraticCurveTo(
            6 * d.size + Math.cos(a) * 15 * d.size, h + Math.sin(a) * 6 * d.size,
            6 * d.size, h,
          );
          ctx.fill();
        }
        ctx.restore();
      } else if (d.kind === 'brush') {
        ctx.fillStyle = '#35542f';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y + 5 * d.size, 14 * d.size, 7 * d.size, 0, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = '#6a6a62';
        ctx.beginPath();
        ctx.moveTo(d.x - 11 * d.size, d.y);
        ctx.lineTo(d.x - 3 * d.size, d.y + 11 * d.size);
        ctx.lineTo(d.x + 7 * d.size, d.y + 8 * d.size);
        ctx.lineTo(d.x + 12 * d.size, d.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// --------------------------------------------------------------- structures

class Structure extends Destructible {
  constructor(x, y, island, opts) {
    super(x, y + (opts.hh ?? 20), opts);
    this.island = island;
    this.groundY = y;
    this.smokeTimer = rnd(0, 1);
  }

  update(dt, game) {
    this.updateCommon(dt);
    if (this.wear > 0.5) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = rnd(0.2, 0.5);
        game.fx.smoke(this.x + rnd(-this.hw, this.hw), this.y + this.hh, {
          size: rnd(3, 7), life: rnd(1, 2.2), shade: 90, alpha: 0.4,
        });
      }
    }
  }
}

export class Barracks extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 42, hh: 20, hp: 130, kind: 'barracks', name: 'BARRACKS',
      score: 250, explosionSize: 0.75, debrisShade: 96,
    });
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      const x = this.x, y = this.groundY;
      if (!mask) ctx.fillStyle = '#7a6242';
      ctx.fillRect(x - 40, y, 80, 28);
      if (!mask) ctx.fillStyle = '#8f7350';
      for (let i = 0; i < 6; i++) ctx.fillRect(x - 40, y + i * 5, 80, 2);
      if (!mask) ctx.fillStyle = '#4a3c28';
      ctx.beginPath();
      ctx.moveTo(x - 46, y + 28);
      ctx.lineTo(x, y + 42);
      ctx.lineTo(x + 46, y + 28);
      ctx.closePath();
      ctx.fill();
      if (!mask) {
        ctx.fillStyle = '#2b2317';
        ctx.fillRect(x - 8, y, 16, 18);
      }
    });
  }
}

export class Bunker extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 30, hh: 15, hp: 260, kind: 'bunker', name: 'PILLBOX',
      score: 400, explosionSize: 0.8, debrisShade: 120,
    });
    this.cool = rnd(0.5, 2);
  }

  update(dt, game) {
    super.update(dt, game);
    const p = game.player;
    if (!p || p.dead) return;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    this.cool -= dt;
    if (d < 620 && p.y > this.y && this.cool <= 0) {
      this.cool = rnd(0.11, 0.2);
      const a = Math.atan2(p.y - this.y - 6, p.x - this.x) + rnd(-0.09, 0.09);
      fireBullet(game, this.x, this.y + 14, a, 1150, 'enemy', this, { damage: 5, tracer: Math.random() < 0.5, life: 1.4 });
      game.fx.flash(this.x + Math.cos(a) * 16, this.y + 14 + Math.sin(a) * 16, 8, 0.05);
    }
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      const x = this.x, y = this.groundY;
      if (!mask) ctx.fillStyle = '#6d7068';
      ctx.beginPath();
      ctx.moveTo(x - 32, y);
      ctx.lineTo(x - 26, y + 26);
      ctx.lineTo(x + 26, y + 26);
      ctx.lineTo(x + 32, y);
      ctx.closePath();
      ctx.fill();
      if (!mask) {
        ctx.fillStyle = '#22262a';
        ctx.fillRect(x - 20, y + 13, 40, 6);
        ctx.fillStyle = '#585c55';
        ctx.fillRect(x - 34, y + 24, 68, 5);
      }
    });
  }
}

export class AAGun extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 26, hh: 18, hp: 300, kind: 'aa', name: 'AA BATTERY',
      score: 550, explosionSize: 0.9, debrisShade: 105,
    });
    this.angle = Math.PI / 2;
    this.cool = rnd(0.6, 2.4);
  }

  update(dt, game) {
    super.update(dt, game);
    const p = game.player;
    if (!p || p.dead) return;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (d > 1500) return;
    // Lead the aircraft by shell time-of-flight.
    const flight = d / 700;
    const aim = Math.atan2((p.y + p.vy * flight) - this.y - 10, (p.x + p.vx * flight) - this.x);
    this.angle += angleDiff(this.angle, clamp(aim, -Math.PI, Math.PI)) * Math.min(1, dt * 3.2);

    this.cool -= dt;
    if (this.cool <= 0 && p.y > this.y + 20) {
      this.cool = rnd(1.2, 2.4);
      const speed = 700;
      game.ordnance.push(new FlakShell(
        this.x + Math.cos(this.angle) * 22, this.y + 12 + Math.sin(this.angle) * 22,
        Math.cos(this.angle) * speed, Math.sin(this.angle) * speed,
        'enemy', this, p.y + rnd(-60, 60),
      ));
      game.fx.flash(this.x + Math.cos(this.angle) * 26, this.y + 12 + Math.sin(this.angle) * 26, 14, 0.07);
    }
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      const x = this.x, y = this.groundY;
      if (!mask) ctx.fillStyle = '#5f6357';
      ctx.beginPath();
      ctx.moveTo(x - 28, y);
      ctx.lineTo(x - 22, y + 16);
      ctx.lineTo(x + 22, y + 16);
      ctx.lineTo(x + 28, y);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.translate(x, y + 16);
      ctx.rotate(this.angle);
      if (!mask) ctx.fillStyle = '#3d4139';
      ctx.fillRect(-4, -3.5, 30, 7);
      if (!mask) ctx.fillStyle = '#797e70';
      ctx.fillRect(24, -2, 10, 4);
      ctx.restore();
      if (!mask) {
        ctx.fillStyle = '#4a4e45';
        ctx.beginPath();
        ctx.arc(x, y + 16, 9, 0, Math.PI, true);
        ctx.fill();
      }
    });
  }
}

export class RadarTower extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 20, hh: 32, hp: 100, kind: 'radar', name: 'RADAR',
      score: 350, explosionSize: 0.6, debrisShade: 130,
    });
    this.spin = rnd(0, TAU);
  }

  update(dt, game) {
    super.update(dt, game);
    this.spin += dt * 1.9;
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      const x = this.x, y = this.groundY;
      if (!mask) ctx.strokeStyle = '#6a6f66';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x - 12, y); ctx.lineTo(x - 3, y + 48);
      ctx.moveTo(x + 12, y); ctx.lineTo(x + 3, y + 48);
      ctx.moveTo(x - 9, y + 16); ctx.lineTo(x + 9, y + 16);
      ctx.moveTo(x - 6, y + 32); ctx.lineTo(x + 6, y + 32);
      ctx.stroke();
      ctx.save();
      ctx.translate(x, y + 54);
      ctx.scale(clamp(Math.cos(this.spin), -1, 1), 1);
      if (!mask) ctx.strokeStyle = '#9aa4ab';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 13, -1.1, 1.1);
      ctx.moveTo(0, -8); ctx.lineTo(0, 8);
      ctx.stroke();
      ctx.restore();
    });
  }
}

export class FuelDepot extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 34, hh: 18, hp: 80, kind: 'fuel', name: 'FUEL DEPOT',
      score: 300, explosionSize: 1.25, debrisShade: 60,
    });
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    // Stored aviation fuel takes the neighbourhood with it.
    game.explode(this.x, this.y, {
      size: 1.35, radius: 190, damage: 220, faction: 'enemy', source: this, crater: true,
    });
    game.audio.explosion(1);
    game.camera.addShake(0.5);
    game.onKill(this, source);
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      const x = this.x, y = this.groundY;
      for (let i = -1; i <= 1; i++) {
        if (!mask) ctx.fillStyle = i === 0 ? '#8a5a3a' : '#6f4d33';
        ctx.beginPath();
        ctx.ellipse(x + i * 22, y + 15, 11, 15, 0, 0, TAU);
        ctx.fill();
        if (!mask) {
          ctx.strokeStyle = 'rgba(20,16,12,0.5)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x + i * 22 - 10, y + 15);
          ctx.lineTo(x + i * 22 + 10, y + 15);
          ctx.stroke();
        }
      }
    });
  }
}

export class Tank extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 24, hh: 13, hp: 220, kind: 'tank', name: 'TANK',
      score: 450, explosionSize: 0.85, debrisShade: 70,
    });
    this.dir = Math.random() < 0.5 ? -1 : 1;
    this.speed = rnd(18, 34);
    this.turret = Math.PI / 3;
    this.cool = rnd(1, 3);
  }

  update(dt, game) {
    super.update(dt, game);
    this.x += this.dir * this.speed * dt;
    if (this.x < this.island.left + 120 || this.x > this.island.right - 120) this.dir *= -1;
    this.groundY = this.island.heightAt(this.x);
    this.y = this.groundY + this.hh;
    this.tilt = Math.atan(this.island.slopeAt(this.x));

    const p = game.player;
    if (!p || p.dead) return;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (d > 950) return;
    const aim = Math.atan2(p.y - this.y - 10, p.x - this.x);
    this.turret += angleDiff(this.turret, aim) * Math.min(1, dt * 2.6);
    this.cool -= dt;
    if (this.cool <= 0 && p.y > this.y) {
      this.cool = rnd(1.4, 2.6);
      fireBullet(game, this.x, this.y + 10, this.turret, 1000, 'enemy', this, { damage: 12, tracer: true, life: 1.6 });
      game.fx.flash(this.x + Math.cos(this.turret) * 24, this.y + 10 + Math.sin(this.turret) * 24, 14, 0.07);
    }
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      ctx.save();
      ctx.translate(this.x, this.groundY);
      ctx.rotate(this.tilt || 0);
      if (!mask) ctx.fillStyle = '#3f4636';
      ctx.fillRect(-24, 2, 48, 10);
      if (!mask) ctx.fillStyle = '#20241b';
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(i * 9, 3, 3.4, 0, TAU);
        ctx.fill();
      }
      if (!mask) ctx.fillStyle = '#4c5441';
      ctx.beginPath();
      ctx.moveTo(-14, 12); ctx.lineTo(-10, 21); ctx.lineTo(11, 21); ctx.lineTo(15, 12);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.translate(0, 19);
      ctx.rotate(this.turret - (this.tilt || 0));
      if (!mask) ctx.fillStyle = '#5a6250';
      ctx.fillRect(0, -2, 30, 4);
      ctx.restore();
      ctx.restore();
    });
  }
}

export class Soldier extends Structure {
  constructor(x, y, island) {
    super(x, y, island, {
      hw: 7, hh: 12, hp: 14, kind: 'soldier', name: 'INFANTRY',
      score: 50, explosionSize: 0.22, debrisShade: 110, objective: false,
    });
    this.dir = Math.random() < 0.5 ? -1 : 1;
    this.speed = rnd(24, 52);
    this.phase = rnd(0, TAU);
    this.cool = rnd(1, 4);
    this.panic = 0;
  }

  update(dt, game) {
    this.updateCommon(dt);
    const p = game.player;
    // Men scatter when an aircraft comes in low overhead.
    if (p && !p.dead && Math.abs(p.x - this.x) < 340 && p.y - this.y < 260) {
      this.panic = 1.6;
      this.dir = Math.sign(this.x - p.x) || 1;
    }
    this.panic = Math.max(0, this.panic - dt);

    this.x += this.dir * this.speed * (1 + this.panic) * dt;
    if (this.x < this.island.left + 60 || this.x > this.island.right - 60) this.dir *= -1;
    this.groundY = this.island.heightAt(this.x);
    this.y = this.groundY + this.hh;
    this.phase += dt * (6 + this.panic * 8);

    this.cool -= dt;
    if (this.cool <= 0 && p && !p.dead && this.panic <= 0) {
      this.cool = rnd(1.5, 4);
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < 420) {
        const a = Math.atan2(p.y - this.y, p.x - this.x) + rnd(-0.12, 0.12);
        fireBullet(game, this.x, this.y + 8, a, 900, 'enemy', this, { damage: 2, life: 1 });
      }
    }
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    game.fx.explosion(this.x, this.y, 0.22, { debris: false });
    game.onKill(this, source);
  }

  draw(ctx) {
    const x = this.x, y = this.groundY;
    const swing = Math.sin(this.phase) * 3.2;
    ctx.save();
    ctx.strokeStyle = this.hitFlash > 0.1 ? '#fff' : '#6b6348';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y + 6); ctx.lineTo(x - swing * 0.5, y);
    ctx.moveTo(x, y + 6); ctx.lineTo(x + swing * 0.5, y);
    ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 15);
    ctx.moveTo(x, y + 13); ctx.lineTo(x + swing * 0.4, y + 9);
    ctx.stroke();
    ctx.fillStyle = this.hitFlash > 0.1 ? '#fff' : '#5c5540';
    ctx.beginPath();
    ctx.arc(x, y + 18, 3.1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}
