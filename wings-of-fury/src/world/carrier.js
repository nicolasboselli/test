// The player's home plate: CV-19 USS Valiant. Handles the catapult, the
// arrestor gear, its own anti-aircraft battery, and looking like a ship.

import { clamp, damp, lerp, rnd } from '../core/math.js';
import { Destructible } from '../entities/destructible.js';
import { FlakShell } from '../entities/ordnance.js';

export const DECK_Y = 58;

export class Carrier extends Destructible {
  constructor(x) {
    super(x, 20, {
      hw: 280, hh: 60, hp: 2600, kind: 'carrier', name: 'USS VALIANT',
      score: 0, faction: 'ally', objective: false, explosionSize: 1.5,
    });
    this.deckY = DECK_Y;
    this.deckLeft = x - 252;
    this.deckRight = x + 282;
    this.catapultX = this.deckLeft + 54;
    // The arrestor wires sit in the after third of the deck.
    this.wireStart = x - 130;
    this.wireEnd = x + 90;
    this.radarAngle = 0;
    this.smokeTimer = 0;
    this.wakeTimer = 0;
    this.alarm = 0;

    this.guns = [
      { x: x - 190, y: 46, cool: rnd(0, 1), angle: 1.2 },
      { x: x - 60, y: 44, cool: rnd(0, 1), angle: 1.4 },
      { x: x + 190, y: 46, cool: rnd(0, 1), angle: 1.6 },
      { x: x + 250, y: 40, cool: rnd(0, 1), angle: 1.4 },
    ];
  }

  /** Is this world position over the landing area of the deck? */
  overWires(px) { return px > this.wireStart && px < this.wireEnd; }
  overDeck(px) { return px > this.deckLeft && px < this.deckRight; }

  update(dt, game) {
    this.updateCommon(dt);
    this.radarAngle += dt * 1.6;
    this.alarm = Math.max(0, this.alarm - dt);

    // Funnel smoke, thickening as the ship takes damage.
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0) {
      this.smokeTimer = lerp(0.22, 0.05, this.wear);
      game.fx.smoke(this.x + 128, this.deckY + 54, {
        vx: rnd(-6, 14), vy: rnd(24, 52),
        size: rnd(3, 7) + this.wear * 8,
        life: rnd(1.4, 3.0),
        shade: lerp(150, 45, this.wear),
        alpha: 0.3 + this.wear * 0.4,
      });
    }

    // Bow wave.
    this.wakeTimer -= dt;
    if (this.wakeTimer <= 0) {
      this.wakeTimer = 0.09;
      game.fx.water(this.x + 268, 6, { speed: rnd(30, 90), angle: rnd(0.6, 1.5), size: rnd(2, 5), life: rnd(0.6, 1.3) });
      game.fx.water(this.x - 262, 4, { speed: rnd(20, 60), angle: rnd(1.2, 2.0), size: rnd(2, 4), life: rnd(0.8, 1.6) });
    }

    this._runGuns(dt, game);
  }

  _runGuns(dt, game) {
    let target = null, best = Infinity;
    for (const p of game.planes) {
      if (p.dead || p.faction !== 'enemy') continue;
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < 1500 && d < best) { best = d; target = p; }
    }

    for (const g of this.guns) {
      g.cool -= dt;
      if (!target) {
        g.angle = damp(g.angle, Math.PI / 2, 1.5, dt);
        continue;
      }
      const aim = Math.atan2(target.y - (this.y + g.y), target.x - g.x);
      g.angle = damp(g.angle, aim, 5, dt);
      if (g.cool <= 0) {
        g.cool = rnd(1.1, 2.2);
        const speed = 780;
        const shell = new FlakShell(
          g.x + Math.cos(g.angle) * 18, this.y + g.y + Math.sin(g.angle) * 18,
          Math.cos(g.angle) * speed, Math.sin(g.angle) * speed,
          'ally', this, target.y + rnd(-50, 50),
        );
        game.ordnance.push(shell);
        game.fx.flash(g.x, this.y + g.y + 14, 12, 0.06);
      }
    }
  }

  damage(amount, game, source) {
    // Friendly fire on your own deck is embarrassing but not fatal.
    if (source && source.faction === 'ally') amount *= 0.15;
    this.alarm = 2;
    super.damage(amount, game, source);
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    game.audio.explosion(1);
    for (let i = 0; i < 8; i++) {
      game.fx.explosion(this.x + rnd(-240, 260), this.deckY + rnd(-20, 40), rnd(0.8, 1.4));
    }
    game.camera.addShake(1.2);
    game.onCarrierLost();
  }

  draw(ctx, game) {
    const x = this.x;
    this.withFlash(ctx, (mask) => {
      ctx.save();
      ctx.translate(x, 0);

      // ---- hull ----
      if (!mask) {
        const hull = ctx.createLinearGradient(0, 52, 0, -30);
        hull.addColorStop(0, '#5d6b78');
        hull.addColorStop(0.55, '#39454f');
        hull.addColorStop(1, '#1d262e');
        ctx.fillStyle = hull;
      }
      ctx.beginPath();
      ctx.moveTo(-268, 22);
      ctx.lineTo(-250, -26);
      ctx.lineTo(240, -26);
      ctx.lineTo(276, 6);
      ctx.lineTo(276, 50);
      ctx.lineTo(-252, 50);
      ctx.closePath();
      ctx.fill();

      // Boot topping at the waterline.
      if (!mask) {
        ctx.fillStyle = '#151d24';
        ctx.fillRect(-262, -8, 536, 10);
      }

      // ---- flight deck ----
      if (!mask) {
        const deck = ctx.createLinearGradient(0, this.deckY, 0, 48);
        deck.addColorStop(0, '#6a6f74');
        deck.addColorStop(1, '#4a4f55');
        ctx.fillStyle = deck;
      }
      ctx.fillRect(-258, 48, 540, this.deckY - 48);

      if (!mask) {
        // Deck centreline and touchdown markings.
        ctx.strokeStyle = 'rgba(240,244,248,0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([16, 14]);
        ctx.beginPath();
        ctx.moveTo(-250, this.deckY - 3);
        ctx.lineTo(272, this.deckY - 3);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrestor wires.
        ctx.strokeStyle = 'rgba(20,24,30,0.8)';
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 4; i++) {
          const wx = lerp(this.wireStart - x, this.wireEnd - x, i / 3);
          ctx.beginPath();
          ctx.moveTo(wx, this.deckY);
          ctx.lineTo(wx, this.deckY + 3);
          ctx.stroke();
        }

        // Catapult track and hull number.
        ctx.fillStyle = 'rgba(230,236,242,0.35)';
        ctx.fillRect(this.catapultX - x - 34, this.deckY - 2, 120, 2);
        ctx.save();
        ctx.scale(1, -1);
        ctx.fillStyle = 'rgba(236,242,248,0.5)';
        ctx.font = '700 26px "Barlow Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('19', -170, -this.deckY + 22);
        ctx.restore();
      }

      // ---- island superstructure ----
      if (!mask) ctx.fillStyle = '#404b55';
      ctx.fillRect(96, this.deckY, 74, 34);
      if (!mask) ctx.fillStyle = '#4b5762';
      ctx.fillRect(104, this.deckY + 34, 46, 22);
      if (!mask) ctx.fillStyle = '#2f3841';
      ctx.fillRect(120, this.deckY + 44, 22, 30); // funnel

      if (!mask) {
        // Bridge windows.
        ctx.fillStyle = 'rgba(150,205,225,0.75)';
        for (let i = 0; i < 5; i++) ctx.fillRect(102 + i * 13, this.deckY + 18, 9, 7);
      }

      // Mast and rotating air-search radar.
      if (!mask) {
        ctx.strokeStyle = '#2a333c';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(132, this.deckY + 56);
        ctx.lineTo(132, this.deckY + 96);
        ctx.stroke();
        ctx.save();
        ctx.translate(132, this.deckY + 100);
        ctx.scale(clamp(Math.cos(this.radarAngle), -1, 1), 1);
        ctx.strokeStyle = '#8b98a5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-14, -5); ctx.lineTo(14, -5);
        ctx.moveTo(-14, 0); ctx.lineTo(14, 0);
        ctx.moveTo(-14, 5); ctx.lineTo(14, 5);
        ctx.moveTo(0, -6); ctx.lineTo(0, 6);
        ctx.stroke();
        ctx.restore();

        // Ensign.
        ctx.fillStyle = '#c8412f';
        const flutter = Math.sin(game.time * 5) * 2;
        ctx.beginPath();
        ctx.moveTo(133, this.deckY + 92);
        ctx.lineTo(155, this.deckY + 88 + flutter);
        ctx.lineTo(133, this.deckY + 84);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();

      // ---- AA sponsons ----
      for (const g of this.guns) {
        ctx.save();
        ctx.translate(g.x, this.y + g.y);
        if (!mask) ctx.fillStyle = '#333c45';
        ctx.fillRect(-9, -6, 18, 10);
        ctx.rotate(g.angle);
        if (!mask) ctx.fillStyle = '#5a656f';
        ctx.fillRect(0, -1.6, 20, 3.2);
        ctx.restore();
      }
    });

    // Damage fires on deck.
    if (this.wear > 0.4 && Math.random() < 0.3) {
      game.fx.fire(x + rnd(-200, 220), this.deckY + rnd(0, 8), { size: rnd(3, 8), life: rnd(0.2, 0.5) });
    }
  }
}
