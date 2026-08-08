// Canvas HUD. Everything here is drawn in screen space at a scale derived
// from viewport height, so the instrument panel keeps its proportions from a
// phone to an ultrawide.

import { clamp, fmt, TAU } from '../core/math.js';
import { WEAPON_SPECS } from '../entities/ordnance.js';

// Matches the --font stack in the stylesheet; no webfont is loadable
// under the artifact CSP, so both must degrade the same way.
const FONT = '"Barlow Condensed", "Roboto Condensed", "Arial Narrow", "Liberation Sans Narrow", system-ui, sans-serif';
const AMBER = '#ffc861';
const CYAN = '#7fe0d6';
const RED = '#ff6a4a';
const INK = 'rgba(8,14,22,0.62)';

export class Hud {
  constructor() {
    this.s = 1;
  }

  draw(ctx, game) {
    const cam = game.camera;
    const W = cam.viewW, H = cam.viewH;
    this.s = clamp(H / 720, 0.62, 1.5);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.textBaseline = 'alphabetic';

    this._damageOverlay(ctx, game, W, H);
    this._topBar(ctx, game, W, H);
    this._instruments(ctx, game, W, H);
    this._weapons(ctx, game, W, H);
    this._tacticalStrip(ctx, game, W, H);
    this._offscreenMarkers(ctx, game, W, H);
    this._landingAid(ctx, game, W, H);
    this._notifications(ctx, game, W, H);
    this._warnings(ctx, game, W, H);
  }

  // ------------------------------------------------------------- helpers

  _panel(ctx, x, y, w, h, opts = {}) {
    ctx.fillStyle = opts.fill || INK;
    ctx.beginPath();
    const r = opts.radius ?? 3;
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = opts.stroke || 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  _label(ctx, text, x, y, size, color, align = 'left', weight = 600) {
    ctx.font = `${weight} ${size * this.s}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  }

  // ------------------------------------------------------------- sections

  _topBar(ctx, game, W) {
    const s = this.s;
    const h = 40 * s;
    this._panel(ctx, 0, 0, W, h, { fill: 'rgba(8,14,22,0.55)', radius: 0 });

    // Score and combo.
    this._label(ctx, 'SCORE', 16 * s, 16 * s, 11, 'rgba(255,255,255,0.45)');
    this._label(ctx, fmt(game.score), 16 * s, 33 * s, 21, '#fff', 'left', 700);

    if (game.combo > 3) {
      const mx = 16 * s + ctx.measureText(fmt(game.score)).width + 12 * s;
      this._label(ctx, `${game.multiplier.toFixed(1)}x`, mx, 33 * s, 17, CYAN, 'left', 700);
      const t = clamp(game.comboTimer / 5, 0, 1);
      ctx.fillStyle = 'rgba(127,224,214,0.5)';
      ctx.fillRect(mx, 36 * s, 34 * s * t, 2 * s);
    }

    // Mission and objectives.
    const m = game.mission;
    this._label(ctx, `${m.rank.abbr} · SORTIE ${m.number}/${m.total}`, W / 2, 15 * s, 11, 'rgba(255,255,255,0.45)', 'center');
    this._label(ctx, m.title, W / 2, 32 * s, 17, AMBER, 'center', 700);

    const o = game.objectives;
    const parts = [];
    if (o.ground > 0) parts.push(`GROUND ${o.groundKilled}/${o.ground}`);
    if (o.ships > 0) parts.push(`SHIPS ${o.shipsKilled}/${o.ships}`);
    const status = o.cleared ? 'RETURN TO BASE — TRAP TO FINISH' : parts.join('   ');
    this._label(ctx, status, W - 16 * s, 16 * s, 12, o.cleared ? CYAN : 'rgba(255,255,255,0.7)', 'right', 700);

    // Aircraft remaining.
    const icons = game.aircraftLeft;
    for (let i = 0; i < 3; i++) {
      const x = W - 16 * s - i * 16 * s;
      ctx.save();
      ctx.translate(x - 6 * s, 29 * s);
      ctx.scale(s, s);
      ctx.fillStyle = i < icons ? '#e8eef4' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(6, 0); ctx.lineTo(-3, 4); ctx.lineTo(-1, 0); ctx.lineTo(-3, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _instruments(ctx, game, W, H) {
    const s = this.s;
    const p = game.player;
    if (!p) return;

    const x = 16 * s;
    const y = H - 132 * s;
    const w = 176 * s;
    const h = 116 * s;
    this._panel(ctx, x, y, w, h);

    // Airspeed / altitude readouts.
    this._label(ctx, 'IAS', x + 12 * s, y + 20 * s, 11, 'rgba(255,255,255,0.45)');
    this._label(ctx, `${Math.round(p.speed / 2.2)}`, x + 12 * s, y + 44 * s, 26, p.stalled ? RED : '#fff', 'left', 700);
    this._label(ctx, 'KTS', x + 12 * s + 52 * s, y + 44 * s, 11, 'rgba(255,255,255,0.4)');

    this._label(ctx, 'ALT', x + 100 * s, y + 20 * s, 11, 'rgba(255,255,255,0.45)');
    this._label(ctx, `${Math.round(Math.max(0, p.y) * 3)}`, x + 100 * s, y + 44 * s, 26, '#fff', 'left', 700);
    this._label(ctx, 'FT', x + 100 * s + 52 * s, y + 44 * s, 11, 'rgba(255,255,255,0.4)');

    // Attitude / stall band.
    const gx = x + 12 * s, gy = y + 58 * s, gw = w - 24 * s;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(gx, gy, gw, 5 * s);
    const aoaT = clamp((p.aoa + 0.5) / 1.0, 0, 1);
    ctx.fillStyle = p.stalled ? RED : CYAN;
    ctx.fillRect(gx + aoaT * gw - 2 * s, gy - 2 * s, 4 * s, 9 * s);
    ctx.fillStyle = 'rgba(255,106,74,0.35)';
    const stallT = clamp((0.30 + 0.5) / 1.0, 0, 1);
    ctx.fillRect(gx + stallT * gw, gy, gw * (1 - stallT), 5 * s);
    ctx.fillRect(gx, gy, gw * (1 - stallT), 5 * s);
    this._label(ctx, 'AOA', gx, gy + 20 * s, 10, 'rgba(255,255,255,0.4)');

    // Throttle.
    const tx = gx, ty = y + 88 * s;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(tx, ty, gw, 6 * s);
    ctx.fillStyle = p.enginePower > 0.3 ? AMBER : RED;
    ctx.fillRect(tx, ty, gw * p.throttle * p.enginePower, 6 * s);
    this._label(ctx, 'THR', tx, ty + 20 * s, 10, 'rgba(255,255,255,0.4)');
    this._label(ctx, `${Math.round(p.throttle * 100)}%`, tx + gw, ty + 20 * s, 10, 'rgba(255,255,255,0.55)', 'right');

    // Damage state per system, on its own ground so it stays legible against
    // whatever the world happens to be doing behind it.
    const sysX = x + w + 16 * s;
    this._panel(ctx, x + w + 6 * s, y, 92 * s, 70 * s);
    const names = { engine: 'ENG', controls: 'CTL', fuel: 'FUEL' };
    let i = 0;
    for (const [k, v] of Object.entries(p.systems)) {
      const yy = y + 16 * s + i * 15 * s;
      this._label(ctx, names[k], sysX, yy, 10, 'rgba(255,255,255,0.4)');
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(sysX + 30 * s, yy - 7 * s, 40 * s, 5 * s);
      ctx.fillStyle = v > 0.66 ? CYAN : v > 0.33 ? AMBER : RED;
      ctx.fillRect(sysX + 30 * s, yy - 7 * s, 40 * s * v, 5 * s);
      i++;
    }
    // Airframe integrity.
    const yy = y + 16 * s + i * 15 * s;
    this._label(ctx, 'HULL', sysX, yy, 10, 'rgba(255,255,255,0.4)');
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(sysX + 30 * s, yy - 7 * s, 40 * s, 5 * s);
    const hpT = clamp(p.hp / p.maxHp, 0, 1);
    ctx.fillStyle = hpT > 0.6 ? '#9fe8b0' : hpT > 0.3 ? AMBER : RED;
    ctx.fillRect(sysX + 30 * s, yy - 7 * s, 40 * s * hpT, 5 * s);
  }

  _weapons(ctx, game, W, H) {
    const s = this.s;
    const p = game.player;
    if (!p) return;

    const w = 156 * s, h = 96 * s;
    const x = W - w - 16 * s, y = H - 132 * s;
    this._panel(ctx, x, y, w, h);

    // Fuel arc.
    const cx = x + 34 * s, cy = y + 46 * s, r = 26 * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();
    const fuelT = clamp(p.fuel / p.fuelCapacity, 0, 1);
    ctx.strokeStyle = fuelT > 0.4 ? CYAN : fuelT > 0.18 ? AMBER : RED;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * fuelT);
    ctx.stroke();
    this._label(ctx, `${Math.round(fuelT * 100)}`, cx, cy + 6 * s, 19, '#fff', 'center', 700);
    this._label(ctx, 'FUEL', cx, cy + 34 * s, 10, 'rgba(255,255,255,0.45)', 'center');

    // Guns and selected ordnance.
    const bx = x + 70 * s;
    this._label(ctx, 'GUNS', bx, y + 20 * s, 11, 'rgba(255,255,255,0.45)');
    const gT = clamp(p.ammo.guns / WEAPON_SPECS.guns.capacity, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(bx, y + 25 * s, 72 * s, 6 * s);
    ctx.fillStyle = gT > 0.25 ? '#e8eef4' : RED;
    ctx.fillRect(bx, y + 25 * s, 72 * s * gT, 6 * s);
    this._label(ctx, `${p.ammo.guns}`, bx + 72 * s, y + 22 * s, 11, 'rgba(255,255,255,0.6)', 'right');

    const spec = WEAPON_SPECS[p.loadout];
    const count = p.ammo[p.loadout] ?? 0;
    this._label(ctx, spec ? spec.short : '—', bx, y + 52 * s, 11, 'rgba(255,255,255,0.45)');
    this._label(ctx, `${count}`, bx, y + 78 * s, 28, count > 0 ? AMBER : RED, 'left', 700);
    // Remaining rounds as pips, right-aligned inside the panel so nothing
    // can run off the edge of the screen.
    if (spec) {
      const pips = Math.min(count, 15);
      for (let i = 0; i < pips; i++) {
        ctx.fillStyle = count > 0 ? 'rgba(255,200,97,0.75)' : 'rgba(255,255,255,0.15)';
        ctx.fillRect(bx + 44 * s + (i % 8) * 8 * s, y + (i < 8 ? 62 : 72) * s, 5 * s, 6 * s);
      }
    }
  }

  _tacticalStrip(ctx, game, W, H) {
    const s = this.s;
    const w = W * 0.44;
    const x = (W - w) / 2;
    const y = H - 34 * s;
    const h = 20 * s;
    this._panel(ctx, x, y, w, h, { fill: 'rgba(8,14,22,0.55)' });

    const L = game.worldLeft, R = game.worldRight;
    const map = (wx) => x + clamp((wx - L) / (R - L), 0, 1) * w;

    // Island footprint.
    const il = map(game.island.left), ir = map(game.island.right);
    ctx.fillStyle = 'rgba(120,170,110,0.30)';
    ctx.fillRect(il, y + h - 5 * s, ir - il, 4 * s);

    // Ground targets still standing.
    ctx.fillStyle = 'rgba(255,200,97,0.85)';
    for (const st of game.island.structures) {
      if (st.dead || !st.objective) continue;
      ctx.fillRect(map(st.x) - 1 * s, y + h - 11 * s, 2 * s, 5 * s);
    }
    // Ships.
    for (const sh of game.ships) {
      if (sh.dead) continue;
      ctx.fillStyle = '#ff9a6a';
      ctx.fillRect(map(sh.x) - 3 * s, y + h - 9 * s, 6 * s, 3 * s);
    }
    // Enemy aircraft.
    for (const pl of game.planes) {
      if (pl.dead || pl.faction !== 'enemy') continue;
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(map(pl.x), y + 7 * s, 2.4 * s, 0, TAU);
      ctx.fill();
    }
    // Carrier.
    ctx.fillStyle = CYAN;
    ctx.fillRect(map(game.carrier.x) - 5 * s, y + h - 7 * s, 10 * s, 3 * s);

    // Own aircraft.
    const p = game.player;
    if (p && !p.dead) {
      ctx.save();
      ctx.translate(map(p.x), y + 8 * s);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(p.facing * 6 * s, 0);
      ctx.lineTo(-p.facing * 4 * s, 4 * s);
      ctx.lineTo(-p.facing * 4 * s, -4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  /** Arrows at the screen edge for threats you cannot currently see. */
  _offscreenMarkers(ctx, game, W, H) {
    const s = this.s;
    const cam = game.camera;
    const pad = 42 * s;
    for (const pl of game.planes) {
      if (pl.dead || pl.faction !== 'enemy') continue;
      if (cam.isVisible(pl.x, pl.y, 80)) continue;
      const sp = cam.toScreen(pl.x, pl.y);
      const cx = clamp(sp.x, pad, W - pad);
      const cy = clamp(sp.y, pad + 40 * s, H - pad - 60 * s);
      const a = Math.atan2(sp.y - H / 2, sp.x - W / 2);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(255,106,74,0.85)';
      ctx.beginPath();
      ctx.moveTo(9 * s, 0); ctx.lineTo(-6 * s, 6 * s); ctx.lineTo(-6 * s, -6 * s);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  /** Approach guidance: the modern equivalent of calling the ball. */
  _landingAid(ctx, game, W, H) {
    const s = this.s;
    const p = game.player;
    const c = game.carrier;
    if (!p || p.dead || p.grounded || c.dead) return;
    const dx = p.x - c.x;
    // Only while actually flying an approach: within range, below pattern
    // altitude, and closing on the ship rather than departing it.
    const closing = dx * p.vx < 0;
    if (!closing || Math.abs(dx) > 1500 || p.y > c.deckY + 420) return;

    const x = W / 2;
    const y = H * 0.30;
    const w = 150 * s;

    this._panel(ctx, x - w / 2, y - 14 * s, w, 58 * s, { fill: 'rgba(8,14,22,0.5)' });
    this._label(ctx, 'APPROACH', x, y, 11, 'rgba(255,255,255,0.5)', 'center');

    // Glideslope ball: centred means on slope.
    const idealY = c.deckY + clamp(Math.abs(dx) * 0.22, 12, 260);
    const err = clamp((p.y - idealY) / 200, -1, 1);
    const bx = x, by = y + 22 * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(bx - 40 * s, by); ctx.lineTo(bx + 40 * s, by);
    ctx.stroke();
    ctx.fillStyle = Math.abs(err) < 0.18 ? '#7fe0c0' : Math.abs(err) < 0.5 ? AMBER : RED;
    ctx.beginPath();
    ctx.arc(bx, by - err * 18 * s, 5 * s, 0, TAU);
    ctx.fill();

    const cues = [];
    if (!p.gearDown) cues.push('GEAR');
    if (p.speed >= 520) cues.push('FAST');
    else if (p.speed <= 350) cues.push('SLOW');
    if (p.vy < -260) cues.push('SINK');
    // The ball and the words must never disagree.
    if (err > 0.3) cues.push('HIGH');
    else if (err < -0.3) cues.push('LOW');
    this._label(
      ctx,
      cues.length ? cues.join(' · ') : 'ON SLOPE',
      x, y + 44 * s, 12,
      cues.length ? RED : '#7fe0c0', 'center', 700,
    );
  }

  _notifications(ctx, game, W, H) {
    const s = this.s;
    let y = H * 0.42;
    for (let i = game.notifications.length - 1; i >= 0; i--) {
      const n = game.notifications[i];
      const a = clamp(n.life / Math.min(0.6, n.maxLife), 0, 1);
      ctx.globalAlpha = a;
      this._label(ctx, n.text, W / 2, y, 20, n.color, 'center', 700);
      ctx.globalAlpha = 1;
      y -= 26 * s;
    }
  }

  _warnings(ctx, game, W, H) {
    const s = this.s;
    const p = game.player;
    if (!p || p.dead || p.grounded) return;

    const flash = Math.sin(game.time * 9) > 0;
    const items = [];
    if (p.stalled) items.push(['STALL', RED]);
    if (p.fuel <= 0) items.push(['ENGINE OUT — NO FUEL', RED]);
    else if (p.fuel < 18) items.push(['BINGO FUEL', AMBER]);
    if (p.hp < p.maxHp * 0.28) items.push(['AIRFRAME CRITICAL', RED]);
    if (p.systems.engine < 0.4) items.push(['ENGINE DAMAGE', AMBER]);
    const alt = p.y - game.terrainHeight(p.x);
    if (alt < 90 && p.vy < -180) items.push(['PULL UP', RED]);

    let y = H * 0.55;
    for (const [text, color] of items) {
      if (color === RED && !flash) { y += 24 * s; continue; }
      this._label(ctx, text, W / 2, y, 18, color, 'center', 700);
      y += 24 * s;
    }
  }

  _damageOverlay(ctx, game, W, H) {
    const p = game.player;
    if (!p || p.grounded) return;
    const sev = p.dead ? 1 : clamp(1 - p.hp / p.maxHp, 0, 1);
    if (sev < 0.35) return;
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(150,20,10,${(sev - 0.35) * 0.75})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
}
