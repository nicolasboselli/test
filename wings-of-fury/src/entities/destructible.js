// Shared base for anything that soaks damage and eventually blows up:
// island structures, ship hulls, gun turrets, the carrier itself.

import { clamp, rnd } from '../core/math.js';

export class Destructible {
  constructor(x, y, opts = {}) {
    this.x = x; this.y = y;
    this.hw = opts.hw ?? 20;
    this.hh = opts.hh ?? 20;
    this.hp = opts.hp ?? 100;
    this.maxHp = this.hp;
    this.kind = opts.kind ?? 'structure';
    this.name = opts.name ?? 'TARGET';
    this.score = opts.score ?? 100;
    this.faction = opts.faction ?? 'enemy';
    this.dead = false;
    this.hitFlash = 0;
    this.explosionSize = opts.explosionSize ?? 0.7;
    this.debrisShade = opts.debrisShade ?? 70;
    // Counts toward the mission objective tally.
    this.objective = opts.objective ?? true;
  }

  get bounds() { return { x: this.x, y: this.y, hw: this.hw, hh: this.hh }; }

  contains(px, py) {
    return Math.abs(px - this.x) <= this.hw && Math.abs(py - this.y) <= this.hh;
  }

  damage(amount, game, source) {
    if (this.dead) return;
    this.hp -= amount;
    this.hitFlash = 1;
    game.fx.spark(
      this.x + rnd(-this.hw, this.hw),
      this.y + rnd(-this.hh, this.hh),
      { speed: rnd(60, 220) },
    );
    if (this.hp <= 0) this.destroy(game, source);
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    game.explode(this.x, this.y, {
      size: this.explosionSize,
      radius: 0,
      damage: 0,
      noDamage: true,
      shade: this.debrisShade,
      faction: this.faction,
    });
    game.audio.explosion(clamp(this.explosionSize, 0.2, 1));
    game.onKill(this, source);
  }

  updateCommon(dt) {
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
  }

  /** Wrap a draw call so damaged targets flash white when struck. */
  withFlash(ctx, fn) {
    fn();
    if (this.hitFlash > 0.01) {
      ctx.save();
      ctx.globalAlpha = this.hitFlash * 0.55;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#fff';
      fn(true);
      ctx.restore();
    }
  }

  /** 0 = pristine, 1 = about to die. Used to add scorch and smoke. */
  get wear() { return clamp(1 - this.hp / this.maxHp, 0, 1); }
}
