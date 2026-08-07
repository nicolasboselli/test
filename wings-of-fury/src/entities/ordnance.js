// Everything that leaves a gun, a rack or a tube. Projectiles never apply
// damage themselves -- they call game.explode() or game.pointDamage(), which
// keeps all damage resolution in one place.

import { clamp, rnd, TAU } from '../core/math.js';

export const WEAPON_SPECS = {
  guns: {
    label: 'M2 .50 CAL', short: 'GUNS',
    speed: 1750, damage: 7, spread: 0.011, rate: 13, capacity: 1400, burst: 2,
  },
  bombs: {
    label: '100 LB BOMBS', short: 'BOMBS',
    damage: 190, splashRadius: 125, splashDamage: 120, rate: 2.6, capacity: 30,
    hint: 'Level flight, low pass. Best against barracks, huts and soft targets.',
  },
  rockets: {
    label: '5" HVAR ROCKETS', short: 'RKTS',
    speed: 1250, damage: 165, splashRadius: 75, splashDamage: 60, rate: 3.2, capacity: 15,
    hint: 'Fires along the nose. Punches through bunkers, flak pits and armour.',
  },
  torpedo: {
    label: 'MK-13 TORPEDOES', short: 'TORP',
    speed: 400, damage: 900, splashRadius: 90, splashDamage: 160, rate: 0.7, capacity: 3,
    hint: 'Drop low and level over water. The only reliable ship killer.',
  },
};

class Projectile {
  constructor(x, y, vx, vy, faction, owner) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.faction = faction;
    this.owner = owner;
    this.dead = false;
    this.age = 0;
    this.radius = 2;
    this.damage = 0;
    this.kind = 'projectile';
    this.armed = true;
  }

  get angle() { return Math.atan2(this.vy, this.vx); }

  /** Subclasses call this when they reach the end of their life. */
  expire() { this.dead = true; }

  /** Called by the game when this projectile overlaps something solid. */
  impact(game, target) {
    this.dead = true;
    if (target) game.pointDamage(target, this.damage, this);
    game.fx.spark(this.x, this.y, { speed: rnd(60, 260) });
  }

  hitWater(game) {
    this.dead = true;
    game.fx.splash(this.x, 0.35);
  }
}

export class Bullet extends Projectile {
  constructor(x, y, vx, vy, faction, owner, opts = {}) {
    super(x, y, vx, vy, faction, owner);
    this.kind = 'bullet';
    this.life = opts.life ?? 1.1;
    this.damage = opts.damage ?? WEAPON_SPECS.guns.damage;
    this.radius = 2.5;
    this.tracer = opts.tracer ?? false;
    this.color = opts.color ?? (faction === 'ally' ? [255, 232, 150] : [255, 150, 110]);
  }

  update(dt, game) {
    this.age += dt;
    this.vy -= 240 * dt; // rounds drop a little over range
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.age > this.life) this.expire();
    if (this.y <= game.waveTop(this.x)) {
      this.dead = true;
      if (Math.random() < 0.35) game.fx.water(this.x, 0, { speed: rnd(40, 120) });
    }
  }

  draw(ctx) {
    const [r, g, b] = this.color;
    const t = clamp(1 - this.age / this.life, 0, 1);
    const len = this.tracer ? 22 : 13;
    const inv = 1 / Math.hypot(this.vx, this.vy || 1);
    ctx.strokeStyle = `rgba(${r},${g},${b},${(this.tracer ? 0.95 : 0.7) * t})`;
    ctx.lineWidth = this.tracer ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y);
    ctx.lineTo(this.x - this.vx * inv * len, this.y - this.vy * inv * len);
    ctx.stroke();
  }
}

export class Rocket extends Projectile {
  constructor(x, y, vx, vy, faction, owner) {
    super(x, y, vx, vy, faction, owner);
    this.kind = 'rocket';
    this.spec = WEAPON_SPECS.rockets;
    this.damage = this.spec.damage;
    this.life = 2.4;
    this.radius = 5;
    this._smoke = 0;
  }

  update(dt, game) {
    this.age += dt;
    this.vy -= 120 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this._smoke -= dt;
    if (this._smoke <= 0) {
      this._smoke = 0.012;
      game.fx.smoke(this.x, this.y, { size: rnd(2.5, 5), life: rnd(0.5, 1.1), vx: rnd(-14, 14), vy: rnd(-6, 14), shade: rnd(150, 205), alpha: 0.45, growth: 26 });
      game.fx.fire(this.x, this.y, { size: rnd(2, 4), life: 0.09, vx: 0, vy: 0 });
    }

    if (this.age > this.life) this.detonate(game);
    else if (this.y <= game.waveTop(this.x)) { this.y = game.waveTop(this.x); this.detonate(game); }
  }

  impact(game, target) { this.detonate(game, target); }
  hitWater(game) { this.detonate(game); }

  detonate(game, target) {
    if (this.dead) return;
    this.dead = true;
    game.explode(this.x, this.y, {
      radius: this.spec.splashRadius,
      damage: this.spec.splashDamage,
      direct: this.damage,
      size: 0.55,
      faction: this.faction,
      source: this,
      // Whatever the warhead actually struck takes the full charge, not the
      // distance-scaled share the blast hands everything else.
      preferred: target,
    });
  }

  draw(ctx) {
    const a = this.angle;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(a);
    ctx.fillStyle = '#d9dee6';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, 2.6);
    ctx.lineTo(-6, -2.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8f99a6';
    ctx.fillRect(-9, -1.6, 4, 3.2);
    ctx.restore();
  }
}

export class Bomb extends Projectile {
  constructor(x, y, vx, vy, faction, owner) {
    super(x, y, vx, vy, faction, owner);
    this.kind = 'bomb';
    this.spec = WEAPON_SPECS.bombs;
    this.damage = this.spec.damage;
    this.radius = 6;
    this.armed = false;
    this.rot = Math.atan2(vy, vx);
    this.life = 12;
  }

  update(dt, game) {
    this.age += dt;
    if (this.age > 0.22) this.armed = true;
    this.vy -= 900 * dt;
    this.vx *= Math.exp(-0.25 * dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // The fin assembly weathercocks the bomb nose-down as it falls.
    const target = Math.atan2(this.vy, this.vx);
    this.rot += (target - this.rot) * Math.min(1, dt * 6);

    const ground = game.terrainHeight(this.x);
    if (this.y <= Math.max(ground, game.waveTop(this.x))) {
      this.y = Math.max(ground, 0);
      this.detonate(game, ground > 2);
    }
    if (this.age > this.life) this.dead = true;
  }

  impact(game, target) { if (this.armed) this.detonate(game, true, target); }
  hitWater(game) { this.detonate(game, false); }

  detonate(game, onLand, target) {
    if (this.dead) return;
    this.dead = true;
    if (!onLand && this.y <= 4) {
      game.fx.splash(this.x, 1.5);
      game.audio.splash();
    }
    game.explode(this.x, this.y, {
      radius: this.spec.splashRadius,
      damage: this.spec.splashDamage,
      direct: this.damage,
      size: onLand ? 0.85 : 0.6,
      faction: this.faction,
      crater: onLand,
      source: this,
      preferred: target,
    });
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);
    ctx.fillStyle = '#5c6570';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#3d444d';
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(-11, 3.4);
    ctx.lineTo(-11, -3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export class Torpedo extends Projectile {
  constructor(x, y, vx, vy, faction, owner) {
    super(x, y, vx, vy, faction, owner);
    this.kind = 'torpedo';
    this.spec = WEAPON_SPECS.torpedo;
    this.damage = this.spec.damage;
    this.radius = 7;
    this.state = 'falling';
    this.life = 22;
    this.rot = Math.atan2(vy, vx);
    this._wake = 0;
    // A torpedo dropped too high or too fast tumbles and is wasted.
    this.badDrop = false;
  }

  update(dt, game) {
    this.age += dt;

    if (this.state === 'falling') {
      this.vy -= 900 * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.rot += (Math.atan2(this.vy, this.vx) - this.rot) * Math.min(1, dt * 5);
      if (this.badDrop) this.rot += dt * 9;

      if (this.y <= 2) {
        if (this.badDrop) {
          this.dead = true;
          game.fx.splash(this.x, 1.1);
          game.audio.splash();
          game.notify('TORPEDO BROACHED', '#ff9a6a');
          return;
        }
        this.y = 1.5;
        this.state = 'running';
        this.vy = 0;
        this.vx = Math.sign(this.vx || 1) * this.spec.speed;
        this.rot = this.vx > 0 ? 0 : Math.PI;
        game.fx.splash(this.x, 0.9);
        game.audio.splash();
      }
    } else {
      this.x += this.vx * dt;
      this.y = 1.5;
      this._wake -= dt;
      if (this._wake <= 0) {
        this._wake = 0.035;
        game.fx.water(this.x - Math.sign(this.vx) * 8, 3, { speed: rnd(15, 55), angle: rnd(1.1, 2.0), size: rnd(2, 4), life: rnd(0.7, 1.5) });
      }
    }

    if (this.age > this.life) this.dead = true;
  }

  impact(game, target) {
    if (this.dead) return;
    this.dead = true;
    game.explode(this.x, Math.max(this.y, 6), {
      radius: this.spec.splashRadius,
      damage: this.spec.splashDamage,
      direct: this.damage,
      size: 1.3,
      faction: this.faction,
      source: this,
      preferred: target,
    });
    game.fx.splash(this.x, 2.4);
  }

  hitWater() { /* a running torpedo lives in the water */ }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);
    ctx.fillStyle = '#4a545f';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 3.4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#2e353d';
    ctx.fillRect(-15, -3.6, 4, 7.2);
    ctx.restore();
  }
}

/** Anti-aircraft shell with a proximity fuse -- it bursts near its target. */
export class FlakShell extends Projectile {
  constructor(x, y, vx, vy, faction, owner, fuseY) {
    super(x, y, vx, vy, faction, owner);
    this.kind = 'flak';
    this.damage = 24;
    this.radius = 4;
    this.splashRadius = 92;
    this.fuseY = fuseY;
    this.life = 4.2;
    this._rising = vy > 0;
  }

  update(dt, game) {
    this.age += dt;
    this.vy -= 620 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const player = game.player;
    const nearPlayer = player && !player.dead &&
      Math.hypot(player.x - this.x, player.y - this.y) < 60;
    const passedFuse = this._rising && this.vy <= 0 && this.y >= this.fuseY - 40;

    if (nearPlayer || passedFuse || this.age > this.life) this.burst(game);
    else if (this.y <= game.terrainHeight(this.x)) this.dead = true;
  }

  impact(game) { this.burst(game); }

  burst(game) {
    if (this.dead) return;
    this.dead = true;
    game.explode(this.x, this.y, {
      radius: this.splashRadius,
      damage: this.damage,
      size: 0.32,
      faction: this.faction,
      airburst: true,
      source: this,
    });
    game.audio.flak();
  }

  draw(ctx) {
    ctx.fillStyle = 'rgba(255,214,150,0.9)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, 2.2, 0, TAU);
    ctx.fill();
  }
}

/** Factory used by planes, ships and ground guns alike. */
export function fireBullet(game, x, y, angle, speed, faction, owner, opts = {}) {
  const spread = opts.spread ?? 0;
  const a = angle + rnd(-spread, spread);
  const b = new Bullet(
    x, y,
    Math.cos(a) * speed + (opts.inheritVx || 0),
    Math.sin(a) * speed + (opts.inheritVy || 0),
    faction, owner, opts,
  );
  game.ordnance.push(b);
  return b;
}
