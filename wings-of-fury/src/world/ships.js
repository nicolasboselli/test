// Enemy surface units. A hull only really dies to torpedoes; the turrets are
// separate targets, so clearing the flak before the torpedo run is a genuine
// tactical choice rather than a scripted step.

import { angleDiff, clamp, lerp, rnd } from '../core/math.js';
import { Destructible } from '../entities/destructible.js';
import { FlakShell } from '../entities/ordnance.js';

export const SHIP_TYPES = {
  destroyer: { length: 220, hp: 900, score: 1500, name: 'DESTROYER', turrets: 2, deck: 26, speed: 16 },
  cruiser: { length: 300, hp: 1700, score: 2600, name: 'CRUISER', turrets: 3, deck: 32, speed: 13 },
  battleship: { length: 380, hp: 2900, score: 4200, name: 'BATTLESHIP', turrets: 4, deck: 38, speed: 10 },
  carrier: { length: 400, hp: 2300, score: 5000, name: 'ENEMY CARRIER', turrets: 3, deck: 46, speed: 12, flat: true },
};

class ShipGun extends Destructible {
  constructor(ship, offsetX, offsetY) {
    super(ship.x + offsetX, ship.y + offsetY, {
      hw: 15, hh: 12, hp: 150, kind: 'shipgun', name: 'AA MOUNT',
      score: 200, explosionSize: 0.5, debrisShade: 90, objective: false,
    });
    this.ship = ship;
    this.ox = offsetX;
    this.oy = offsetY;
    this.angle = Math.PI / 2;
    this.cool = rnd(0.5, 2.5);
  }

  update(dt, game) {
    this.updateCommon(dt);
    this.x = this.ship.x + this.ox;
    this.y = this.ship.y + this.oy;

    const p = game.player;
    if (!p || p.dead || this.ship.sinking) return;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (d > 1400) return;

    const flight = d / 720;
    const aim = Math.atan2((p.y + p.vy * flight) - this.y, (p.x + p.vx * flight) - this.x);
    this.angle += angleDiff(this.angle, aim) * Math.min(1, dt * 3);

    this.cool -= dt;
    if (this.cool <= 0 && p.y > this.y) {
      this.cool = rnd(1.0, 2.0);
      game.ordnance.push(new FlakShell(
        this.x + Math.cos(this.angle) * 18, this.y + Math.sin(this.angle) * 18,
        Math.cos(this.angle) * 720, Math.sin(this.angle) * 720,
        'enemy', this, p.y + rnd(-50, 50),
      ));
      game.fx.flash(this.x + Math.cos(this.angle) * 20, this.y + Math.sin(this.angle) * 20, 12, 0.06);
    }
  }

  draw(ctx) {
    this.withFlash(ctx, (mask) => {
      ctx.save();
      ctx.translate(this.x, this.y);
      if (!mask) ctx.fillStyle = '#4a535c';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI);
      ctx.fill();
      ctx.rotate(this.angle);
      if (!mask) ctx.fillStyle = '#6d7883';
      ctx.fillRect(0, -2.4, 22, 4.8);
      ctx.restore();
    });
  }
}

export class Ship extends Destructible {
  constructor(type, x, headingRight = true) {
    const spec = SHIP_TYPES[type] || SHIP_TYPES.destroyer;
    super(x, spec.deck * 0.5, {
      hw: spec.length / 2, hh: spec.deck,
      hp: spec.hp, kind: 'ship', name: spec.name,
      score: spec.score, explosionSize: 1.4, debrisShade: 60,
    });
    this.type = type;
    this.spec = spec;
    this.dir = headingRight ? 1 : -1;
    this.speed = spec.speed;
    this.roll = 0;
    this.sinkY = 0;
    this.sinking = false;
    this.sinkTime = 0;
    this.wakeTimer = 0;
    this.fireTimer = 0;

    this.turrets = [];
    const n = spec.turrets;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const ox = lerp(-spec.length * 0.34, spec.length * 0.34, t);
      this.turrets.push(new ShipGun(this, ox, spec.deck * 0.62));
    }
  }

  get children() { return this.turrets; }

  update(dt, game) {
    this.updateCommon(dt);

    if (this.sinking) {
      this.sinkTime += dt;
      this.roll = lerp(0, 0.55 * this.dir, clamp(this.sinkTime / 5, 0, 1));
      this.sinkY = -clamp(this.sinkTime / 5, 0, 1) * (this.spec.deck + 34);
      if (Math.random() < dt * 4) {
        game.fx.explosion(this.x + rnd(-this.hw, this.hw), this.y + rnd(0, 20), rnd(0.3, 0.8));
      }
      if (Math.random() < dt * 12) game.fx.water(this.x + rnd(-this.hw, this.hw), 2, { speed: rnd(40, 140) });
      if (this.sinkTime > 6) this.removed = true;
      return;
    }

    this.x += this.dir * this.speed * dt;

    this.wakeTimer -= dt;
    if (this.wakeTimer <= 0) {
      this.wakeTimer = 0.12;
      game.fx.water(this.x + this.dir * (this.hw + 6), 4, { speed: rnd(20, 70), angle: rnd(0.7, 1.6), size: rnd(2, 4), life: rnd(0.6, 1.4) });
      game.fx.water(this.x - this.dir * this.hw, 3, { speed: rnd(10, 40), angle: rnd(1.1, 2.0), size: rnd(2, 5), life: rnd(0.8, 1.8) });
    }

    if (this.wear > 0.45 && Math.random() < dt * 6) {
      game.fx.smoke(this.x + rnd(-this.hw * 0.6, this.hw * 0.6), this.y + this.hh, {
        size: rnd(5, 12), life: rnd(1.6, 3), shade: lerp(120, 40, this.wear), alpha: 0.5,
      });
    }

    for (const t of this.turrets) if (!t.dead) t.update(dt, game);
  }

  damage(amount, game, source) {
    if (this.dead) return;
    // Armour shrugs off strafing; only heavy ordnance really counts.
    if (source && source.kind === 'bullet') amount *= 0.12;
    super.damage(amount, game, source);
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    this.sinking = true;
    game.audio.explosion(1);
    game.camera.addShake(0.7);
    for (let i = 0; i < 5; i++) {
      game.fx.explosion(this.x + rnd(-this.hw, this.hw), this.y + rnd(-6, 26), rnd(0.7, 1.3));
    }
    for (const t of this.turrets) t.dead = true;
    game.onKill(this, source);
  }

  draw(ctx) {
    const hidden = this.sinking && this.sinkTime > 5.6;
    if (hidden) return;

    ctx.save();
    ctx.translate(this.x, this.sinkY);
    ctx.rotate(this.roll);
    ctx.translate(-this.x, 0);

    this.withFlash(ctx, (mask) => {
      const L = this.spec.length;
      const D = this.spec.deck;
      const x = this.x;

      // ---- hull ----
      if (!mask) {
        const g = ctx.createLinearGradient(0, D, 0, -22);
        g.addColorStop(0, '#5b6773');
        g.addColorStop(0.6, '#38424c');
        g.addColorStop(1, '#1b2229');
        ctx.fillStyle = g;
      }
      ctx.beginPath();
      ctx.moveTo(x - L / 2 - 8, 6);
      ctx.lineTo(x - L / 2, -20);
      ctx.lineTo(x + L / 2 - 14, -20);
      ctx.lineTo(x + L / 2 + 14, 4);
      ctx.lineTo(x + L / 2 + 10, D * 0.55);
      ctx.lineTo(x - L / 2 - 4, D * 0.55);
      ctx.closePath();
      ctx.fill();

      if (!mask) {
        ctx.fillStyle = '#141a20';
        ctx.fillRect(x - L / 2 - 6, -4, L + 20, 8);
      }

      if (this.spec.flat) {
        // Flight deck plus a small starboard island.
        if (!mask) ctx.fillStyle = '#585f66';
        ctx.fillRect(x - L / 2 - 10, D * 0.55, L + 24, 9);
        if (!mask) ctx.fillStyle = '#3d454e';
        ctx.fillRect(x + L * 0.16, D * 0.55 + 9, 34, 22);
        if (!mask) ctx.fillStyle = '#2b323a';
        ctx.fillRect(x + L * 0.22, D * 0.55 + 31, 12, 18);
        if (!mask) {
          ctx.strokeStyle = 'rgba(235,240,245,0.4)';
          ctx.setLineDash([12, 10]);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x - L / 2, D * 0.55 + 5);
          ctx.lineTo(x + L / 2 + 8, D * 0.55 + 5);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        // Superstructure, funnels, mast.
        if (!mask) ctx.fillStyle = '#454f59';
        ctx.fillRect(x - L * 0.10, D * 0.55, L * 0.30, D * 0.42);
        if (!mask) ctx.fillStyle = '#515c67';
        ctx.fillRect(x - L * 0.04, D * 0.97, L * 0.16, D * 0.36);
        if (!mask) ctx.fillStyle = '#2c333b';
        ctx.fillRect(x + L * 0.02, D * 1.33, L * 0.06, D * 0.42);
        if (this.type !== 'destroyer' && !mask) {
          ctx.fillRect(x - L * 0.09, D * 1.33, L * 0.05, D * 0.3);
        }
        if (!mask) {
          ctx.strokeStyle = '#333b44';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x + L * 0.05, D * 1.75);
          ctx.lineTo(x + L * 0.05, D * 2.35);
          ctx.stroke();
          ctx.fillStyle = 'rgba(150,205,225,0.6)';
          for (let i = 0; i < 4; i++) ctx.fillRect(x - L * 0.03 + i * 10, D * 1.05, 6, 5);
        }

        // Main battery.
        if (!mask) ctx.fillStyle = '#4d5761';
        for (let i = 0; i < (this.type === 'battleship' ? 3 : 2); i++) {
          const bx = x + lerp(-L * 0.36, L * 0.30, i / 2);
          ctx.beginPath();
          ctx.moveTo(bx - 16, D * 0.55);
          ctx.lineTo(bx - 12, D * 0.55 + 14);
          ctx.lineTo(bx + 12, D * 0.55 + 14);
          ctx.lineTo(bx + 16, D * 0.55);
          ctx.closePath();
          ctx.fill();
          if (!mask) {
            ctx.fillStyle = '#6a757f';
            ctx.fillRect(bx + 10, D * 0.55 + 6, 30, 4);
            ctx.fillStyle = '#4d5761';
          }
        }
      }
    });

    ctx.restore();

    if (!this.sinking) {
      for (const t of this.turrets) if (!t.dead) t.draw(ctx);
    }
  }
}
