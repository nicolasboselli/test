// Flight model and aircraft. The physics is a small but genuine 2D
// aerodynamic sim -- thrust along the nose, lift perpendicular to the
// airflow, induced drag that rises with lift, and a real stall. That single
// change is what separates this from the original's arcade handling.

import {
  angleDiff, clamp, damp, lerp, rnd, smoothstep, TAU, wrapAngle,
} from '../core/math.js';
import { Bomb, Rocket, Torpedo, WEAPON_SPECS, fireBullet } from './ordnance.js';

export const FLIGHT = {
  gravity: 900,
  thrust: 1520,
  liftK: 0.0045,
  dragParasite: 0.0017,
  dragInduced: 0.0014,
  clSlope: 5.2,
  stallAoA: 0.30,
  pitchRate: 2.75,
  maxSpeed: 1010,
  stability: 2.2,
  stallStability: 3.6,
  gearDrag: 0.0006,
  ceiling: 1400,
};

/** Thin-airfoil lift curve with a post-stall collapse. */
export function liftCoefficient(aoa) {
  const a = Math.abs(aoa);
  const s = Math.sign(aoa);
  const peak = FLIGHT.stallAoA * FLIGHT.clSlope;
  if (a <= FLIGHT.stallAoA) return aoa * FLIGHT.clSlope;
  const t = smoothstep(clamp((a - FLIGHT.stallAoA) / 0.40, 0, 1));
  return s * lerp(peak, peak * 0.28, t);
}

export class Plane {
  constructor(x, y, opts = {}) {
    this.x = x; this.y = y;
    this.vx = opts.vx ?? 0;
    this.vy = opts.vy ?? 0;
    this.angle = opts.angle ?? 0;
    this.throttle = opts.throttle ?? 0;
    this.facing = 1;

    this.maxHp = opts.maxHp ?? 100;
    this.hp = this.maxHp;
    this.dead = false;
    this.faction = opts.faction ?? 'enemy';
    this.kind = 'plane';
    this.hw = 30; this.hh = 12;

    this.grounded = false;   // on the deck, physics suspended
    this.gearDown = false;
    this.stalled = false;
    this.aoa = 0;
    this.gLoad = 1;

    this.systems = { engine: 1, controls: 1, fuel: 1 };
    this.fuelCapacity = opts.fuelCapacity ?? 100;
    this.fuel = this.fuelCapacity;
    this.hasFuelSystem = opts.hasFuelSystem ?? false;

    this.input = { pitch: 0, throttle: 0 };
    this.gunCooldown = 0;
    this.ordCooldown = 0;
    this._trailTimer = 0;
    this._propPhase = 0;
    this._elevator = 0;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  get altitude() { return this.y; }
  get enginePower() {
    if (this.hasFuelSystem && this.fuel <= 0) return 0;
    return this.systems.engine;
  }
  get damageSeverity() { return clamp(1 - this.hp / this.maxHp, 0, 1); }

  // ------------------------------------------------------------- physics

  integrate(dt, game) {
    if (this.grounded) return;

    const speed = this.speed;
    const q = speed * speed;

    if (speed > 14) {
      const velAngle = Math.atan2(this.vy, this.vx);
      this.aoa = wrapAngle(this.angle - velAngle);
      // Flying backwards is meaningless here; fold the angle so a plane
      // pointing left with leftward velocity reads as zero incidence.
      if (Math.abs(this.aoa) > Math.PI / 2) {
        this.aoa = wrapAngle(Math.PI - this.aoa) * -1;
      }
    } else {
      this.aoa = 0;
    }

    const cl = liftCoefficient(this.aoa);
    this.stalled = Math.abs(this.aoa) > FLIGHT.stallAoA && speed > 20;

    // Air thins with altitude, which costs lift as well as power. That is
    // what gives the aircraft a real service ceiling instead of an arbitrary
    // height clamp.
    const density = 1 - clamp((this.y - 700) / FLIGHT.ceiling, 0, 0.74);

    // Ground effect: the cushion under the wing near the deck or the waves.
    const alt = this.y - game.terrainHeight(this.x);
    const ge = alt < 60 ? lerp(1.30, 1.0, clamp(alt / 60, 0, 1)) : 1;

    const lift = FLIGHT.liftK * q * cl * ge * density;
    const dragCoef =
      FLIGHT.dragParasite +
      FLIGHT.dragInduced * cl * cl +
      (this.gearDown ? FLIGHT.gearDrag : 0) +
      this.damageSeverity * 0.0004;
    const drag = dragCoef * q * (ge > 1 ? 0.92 : 1) * density;

    let ax = 0, ay = -FLIGHT.gravity;

    const thrust = FLIGHT.thrust * this.throttle * this.enginePower * density;
    ax += Math.cos(this.angle) * thrust;
    ay += Math.sin(this.angle) * thrust;

    if (speed > 6) {
      const inv = 1 / speed;
      const dx = -this.vx * inv, dy = -this.vy * inv;
      ax += dx * drag;
      ay += dy * drag;
      // Lift acts 90 degrees counter-clockwise from the velocity vector.
      const lx = -this.vy * inv, ly = this.vx * inv;
      ax += lx * lift;
      ay += ly * lift;
      this.gLoad = 1 + lift / FLIGHT.gravity;
    } else {
      this.gLoad = 1;
    }

    this.vx += ax * dt;
    this.vy += ay * dt;

    // Soft terminal velocity so vertical dives stay controllable.
    const sp = this.speed;
    if (sp > FLIGHT.maxSpeed) {
      const k = 1 - (sp - FLIGHT.maxSpeed) / FLIGHT.maxSpeed * dt * 3;
      this.vx *= k; this.vy *= k;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  /**
   * Angle of attack the aircraft is trimmed to hold: whatever produces 1g of
   * lift at the current airspeed. Without this the tail would drive incidence
   * to zero and a hands-off aircraft would simply fall out of the sky.
   */
  trimAoA() {
    const q = this.vx * this.vx + this.vy * this.vy;
    if (q < 100) return 0;
    const density = 1 - clamp((this.y - 700) / FLIGHT.ceiling, 0, 0.74);
    const neededCl = FLIGHT.gravity / (FLIGHT.liftK * q * density);
    // Trim can command almost, but not quite, the full stall incidence --
    // below roughly 360 px/s the wing can no longer hold the aircraft up.
    const a = clamp(neededCl / FLIGHT.clSlope, 0, FLIGHT.stallAoA * 0.92);
    // Lift acts 90 degrees from the airflow, so the sign follows the direction
    // of travel: nose-up trim is positive going right, negative going left.
    return a * (Math.sign(this.vx) || 1);
  }

  steer(dt) {
    if (this.grounded) return;
    const speed = this.speed;
    const authority = clamp(speed / 300, 0, 1) * this.systems.controls;
    const facingSign = Math.cos(this.angle) >= 0 ? 1 : -1;

    this.angle += this.input.pitch * FLIGHT.pitchRate * authority * facingSign * dt;
    this._elevator = damp(this._elevator, this.input.pitch, 12, dt);

    // Static stability: the tail pulls incidence back toward the trimmed
    // value, or toward zero once the wing has stopped flying.
    const stability = this.stalled ? FLIGHT.stallStability : FLIGHT.stability;
    const trim = this.stalled ? 0 : this.trimAoA();
    this.angle -= (this.aoa - trim) * stability * clamp(speed / 350, 0, 1) * dt;

    // With no airspeed the nose simply falls.
    if (speed < 150) {
      const drop = angleDiff(this.angle, -Math.PI / 2);
      this.angle += drop * clamp(1 - speed / 150, 0, 1) * 1.4 * dt;
    }

    this.angle = wrapAngle(this.angle);

    const c = Math.cos(this.angle);
    if (c > 0.1) this.facing = 1;
    else if (c < -0.1) this.facing = -1;
  }

  consumeFuel(dt) {
    if (!this.hasFuelSystem || this.fuel <= 0) return;
    const burn = (0.28 + this.throttle * 1.05) * (2 - this.systems.fuel) ;
    this.fuel = Math.max(0, this.fuel - burn * dt);
  }

  updateVisuals(dt, game) {
    this._propPhase += dt * (6 + this.throttle * 40);
    const sev = this.damageSeverity;
    if (sev > 0.3) {
      this._trailTimer -= dt;
      if (this._trailTimer <= 0) {
        this._trailTimer = lerp(0.09, 0.02, sev);
        game.fx.damageTrail(
          this.x - Math.cos(this.angle) * 18,
          this.y - Math.sin(this.angle) * 18,
          -this.vx, -this.vy, sev,
        );
      }
    }
    // Condensation trails in the thin cold air up high.
    if (this.y > 1150 && this.speed > 420 && Math.random() < 0.5) {
      game.fx.smoke(this.x - Math.cos(this.angle) * 22, this.y - Math.sin(this.angle) * 22, {
        size: 3, growth: 9, life: rnd(1.6, 3.2), shade: 235, alpha: 0.22, vx: 0, vy: 0,
      });
    }
  }

  damage(amount, game, source) {
    if (this.dead) return;
    this.hp -= amount;

    // Distribute a share of the hit to a random subsystem.
    if (Math.random() < 0.45) {
      const keys = Object.keys(this.systems);
      const k = keys[(Math.random() * keys.length) | 0];
      this.systems[k] = clamp(this.systems[k] - amount / 260, 0.15, 1);
    }

    if (this.hp <= 0) this.destroy(game, source);
  }

  destroy(game, source) {
    if (this.dead) return;
    this.dead = true;
    game.explode(this.x, this.y, { size: 0.85, radius: 0, damage: 0, faction: this.faction, noDamage: true });
    game.fx.debris(this.x, this.y, { speed: rnd(200, 460), shade: 70 });
    game.audio.explosion(0.7);
  }

  // ------------------------------------------------------------- weapons

  fireGuns(game, spec = WEAPON_SPECS.guns) {
    if (this.gunCooldown > 0) return false;
    this.gunCooldown = 1 / spec.rate;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    // Two visible streams, converging slightly ahead of the nose.
    for (let i = -1; i <= 1; i += 2) {
      const ox = c * 26 - s * (i * 6) * this.facing;
      const oy = s * 26 + c * (i * 6) * this.facing;
      fireBullet(game, this.x + ox, this.y + oy, this.angle, spec.speed, this.faction, this, {
        spread: spec.spread,
        damage: spec.damage,
        tracer: Math.random() < 0.32,
        inheritVx: this.vx * 0.35,
        inheritVy: this.vy * 0.35,
        color: this.faction === 'ally' ? [255, 236, 160] : [255, 148, 108],
      });
    }
    game.fx.flash(this.x + c * 30, this.y + s * 30, 13, 0.05);
    // Recoil from six fifties is worth feeling.
    this.vx -= c * 5; this.vy -= s * 5;
    return true;
  }

  drawShape(ctx, style) {
    const f = this.facing;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    // Mirror vertically when heading left so the aircraft is never upside down.
    if (f < 0) ctx.scale(1, -1);

    const ev = this._elevator * 5;

    // --- tail surfaces ---
    ctx.fillStyle = style.dark;
    ctx.beginPath();
    ctx.moveTo(-20, 1);
    ctx.lineTo(-33, 20);
    ctx.lineTo(-25, 20);
    ctx.lineTo(-15, 2);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.lineTo(-36, ev - 2);
    ctx.lineTo(-36, ev + 3);
    ctx.lineTo(-20, 4);
    ctx.closePath();
    ctx.fill();

    // --- wing, seen close to edge-on ---
    ctx.fillStyle = style.wing;
    ctx.beginPath();
    ctx.moveTo(14, -1);
    ctx.quadraticCurveTo(4, -7, -12, -5);
    ctx.lineTo(-12, -1);
    ctx.quadraticCurveTo(2, -1, 14, 2);
    ctx.closePath();
    ctx.fill();

    // --- fuselage ---
    const body = ctx.createLinearGradient(0, 9, 0, -9);
    body.addColorStop(0, style.light);
    body.addColorStop(0.55, style.mid);
    body.addColorStop(1, style.dark);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.quadraticCurveTo(26, 8, 10, 9);
    ctx.quadraticCurveTo(-8, 9, -30, 3);
    ctx.lineTo(-30, -1);
    ctx.quadraticCurveTo(-8, -7, 10, -7);
    ctx.quadraticCurveTo(26, -6, 30, 0);
    ctx.closePath();
    ctx.fill();

    // --- canopy ---
    ctx.fillStyle = style.glass;
    ctx.beginPath();
    ctx.moveTo(11, 8);
    ctx.quadraticCurveTo(8, 15, -1, 15);
    ctx.quadraticCurveTo(-9, 15, -11, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(9, 9);
    ctx.quadraticCurveTo(6, 13, 1, 13.4);
    ctx.lineTo(2, 9);
    ctx.closePath();
    ctx.fill();

    // --- markings ---
    if (style.marking) {
      ctx.fillStyle = style.marking;
      ctx.beginPath();
      ctx.arc(-6, 1, 3.6, 0, TAU);
      ctx.fill();
      if (style.markingInner) {
        ctx.fillStyle = style.markingInner;
        ctx.beginPath();
        ctx.arc(-6, 1, 1.6, 0, TAU);
        ctx.fill();
      }
    }

    // --- cowling and propeller ---
    ctx.fillStyle = style.dark;
    ctx.beginPath();
    ctx.ellipse(27, 0, 5, 8, 0, 0, TAU);
    ctx.fill();

    const blur = clamp(this.throttle * this.enginePower, 0, 1);
    if (blur > 0.02) {
      ctx.fillStyle = `rgba(210,220,230,${0.10 + blur * 0.16})`;
      ctx.beginPath();
      ctx.ellipse(32, 0, 3.2, 20, 0, 0, TAU);
      ctx.fill();
    }
    // Blades read as a faint smear once the disc is up to speed.
    ctx.strokeStyle = `rgba(30,38,48,${lerp(0.85, 0.3, blur)})`;
    ctx.lineWidth = 1.4;
    const pp = this._propPhase;
    ctx.beginPath();
    ctx.moveTo(32, Math.sin(pp) * 20);
    ctx.lineTo(32, -Math.sin(pp) * 20);
    ctx.stroke();

    // --- exhaust flame at high power ---
    if (this.throttle > 0.75 && this.enginePower > 0.2) {
      ctx.fillStyle = `rgba(255,170,80,${(this.throttle - 0.75) * 2})`;
      ctx.beginPath();
      ctx.moveTo(18, -5);
      ctx.lineTo(8, -3.5);
      ctx.lineTo(18, -2);
      ctx.closePath();
      ctx.fill();
    }

    // --- landing gear ---
    if (this.gearDown) {
      ctx.strokeStyle = style.dark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, -5); ctx.lineTo(6, -14);
      ctx.moveTo(-24, -2); ctx.lineTo(-26, -8);
      ctx.stroke();
      ctx.fillStyle = '#14181f';
      ctx.beginPath(); ctx.arc(6, -15, 3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-26, -9, 1.8, 0, TAU); ctx.fill();
      // Arrestor hook.
      ctx.strokeStyle = '#20262e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-28, 1); ctx.lineTo(-40, -7);
      ctx.stroke();
    }

    ctx.restore();
  }
}

const HELLCAT_STYLE = {
  light: '#7f97ad', mid: '#3f5a75', dark: '#25384c', wing: '#33506b',
  glass: 'rgba(150,200,225,0.75)', marking: '#e8edf2', markingInner: '#2b4a7a',
};

export class PlayerPlane extends Plane {
  constructor(x, y) {
    super(x, y, { faction: 'ally', maxHp: 100, hasFuelSystem: true, fuelCapacity: 100 });
    this.kind = 'player';
    this.loadout = 'bombs';
    this.ammo = { guns: WEAPON_SPECS.guns.capacity, bombs: 0, rockets: 0, torpedo: 0 };
    this.hookedBy = null;
    this.invuln = 0;
  }

  rearm(loadout) {
    this.loadout = loadout;
    this.ammo.guns = WEAPON_SPECS.guns.capacity;
    this.ammo.bombs = loadout === 'bombs' ? WEAPON_SPECS.bombs.capacity : 0;
    this.ammo.rockets = loadout === 'rockets' ? WEAPON_SPECS.rockets.capacity : 0;
    this.ammo.torpedo = loadout === 'torpedo' ? WEAPON_SPECS.torpedo.capacity : 0;
    this.fuel = this.fuelCapacity;
  }

  repair(amount = 1) {
    this.hp = clamp(this.hp + this.maxHp * amount, 0, this.maxHp);
    for (const k of Object.keys(this.systems)) {
      this.systems[k] = clamp(this.systems[k] + amount, 0, 1);
    }
  }

  update(dt, game) {
    if (this.dead) return;
    if (this.invuln > 0) this.invuln -= dt;

    this.gunCooldown = Math.max(0, this.gunCooldown - dt);
    this.ordCooldown = Math.max(0, this.ordCooldown - dt);

    if (!this.grounded) {
      this.steer(dt);
      this.integrate(dt, game);
      this.consumeFuel(dt);
    }
    this.updateVisuals(dt, game);
  }

  applyControls(input, dt) {
    this.input.pitch = input.axis.pitch;
    this.throttle = clamp(this.throttle + input.axis.throttle * 0.85 * dt, 0, 1);
  }

  tryFireGuns(game) {
    if (this.ammo.guns <= 0) return;
    if (this.fireGuns(game)) {
      this.ammo.guns -= WEAPON_SPECS.guns.burst;
      game.audio.gun();
      game.camera.addShake(0.035);
    }
  }

  tryFireOrdnance(game) {
    if (this.ordCooldown > 0 || this.grounded) return;
    const kind = this.loadout;
    const spec = WEAPON_SPECS[kind];
    if (!spec || this.ammo[kind] <= 0) {
      game.audio.ui('deny');
      return;
    }
    this.ammo[kind] -= 1;
    this.ordCooldown = 1 / spec.rate;

    const c = Math.cos(this.angle), s = Math.sin(this.angle);

    if (kind === 'rockets') {
      // One rail at a time, alternating wings, so the count on the HUD is the
      // count under the wing.
      this._rocketSide = -(this._rocketSide || 1);
      const side = this._rocketSide;
      const ox = c * 12 - s * side * 7 * this.facing;
      const oy = s * 12 + c * side * 7 * this.facing;
      game.ordnance.push(new Rocket(
        this.x + ox, this.y + oy,
        this.vx + c * spec.speed, this.vy + s * spec.speed,
        'ally', this,
      ));
      game.audio.rocket();
      game.camera.addShake(0.1);
    } else if (kind === 'bombs') {
      const b = new Bomb(
        this.x - s * 8 * this.facing, this.y + c * -8 * this.facing,
        this.vx * 0.98, this.vy * 0.98, 'ally', this,
      );
      game.ordnance.push(b);
      game.audio.beep(220, 0.06, 0.05, 'triangle');
    } else if (kind === 'torpedo') {
      const t = new Torpedo(this.x, this.y - 6, this.vx * 0.95, this.vy * 0.95 - 30, 'ally', this);
      // A good drop is low, level and slow. What matters is the flight path
      // the weapon inherits, not the attitude of the aircraft.
      const flightPath = Math.abs(Math.atan2(this.vy, this.vx || 1));
      t.badDrop = this.y > 130 || Math.abs(this.vy) > 130 ||
        (flightPath > 0.22 && flightPath < Math.PI - 0.22) || this.speed > 700;
      game.ordnance.push(t);
      game.audio.beep(180, 0.1, 0.06, 'triangle');
      if (t.badDrop) game.notify('BAD DROP — TOO HIGH OR TOO STEEP', '#ffb066');
    }
  }

  draw(ctx) {
    if (this.dead) return;
    if (this.invuln > 0) {
      // Pulse rather than blink out -- losing sight of your own aircraft
      // mid-flight is worse than a subtle shimmer.
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(this.invuln * 9));
      this.drawShape(ctx, HELLCAT_STYLE);
      ctx.restore();
      return;
    }
    this.drawShape(ctx, HELLCAT_STYLE);
  }
}

const ZERO_STYLE = {
  light: '#c8c6a4', mid: '#8f9070', dark: '#4d5340', wing: '#7e8264',
  glass: 'rgba(160,200,210,0.7)', marking: '#c0392b', markingInner: null,
};
const BOMBER_STYLE = {
  light: '#a9ada6', mid: '#6c7268', dark: '#3a4038', wing: '#5c6358',
  glass: 'rgba(170,205,215,0.7)', marking: '#c0392b', markingInner: null,
};

export class EnemyPlane extends Plane {
  /** role: 'fighter' hunts the player, 'bomber' goes for the carrier. */
  constructor(x, y, role = 'fighter', skill = 0.5) {
    const hp = role === 'bomber' ? 120 : 58;
    super(x, y, { faction: 'enemy', maxHp: hp });
    this.kind = 'enemy';
    this.role = role;
    this.skill = clamp(skill, 0, 1);
    this.throttle = 0.8;
    this.state = 'approach';
    this.stateTime = 0;
    this.fireTimer = 0;
    this.bombTimer = 2;
    this.score = role === 'bomber' ? 600 : 350;
    this.name = role === 'bomber' ? 'BOMBER' : 'ZERO';
    this.style = role === 'bomber' ? BOMBER_STYLE : ZERO_STYLE;
    this.gunSpec = { ...WEAPON_SPECS.guns, rate: 9, damage: role === 'bomber' ? 5 : 7, spread: lerp(0.055, 0.016, this.skill) };
    this.hw = 28; this.hh = 12;
    // Slight per-pilot variation so a flight of four does not fly as one.
    this.aggression = rnd(0.75, 1.25);
    this.preferredAlt = rnd(300, 900);
  }

  update(dt, game) {
    if (this.dead) return;
    this.stateTime += dt;
    this.gunCooldown = Math.max(0, this.gunCooldown - dt);
    this.fireTimer = Math.max(0, this.fireTimer - dt);

    this._think(dt, game);
    this.steer(dt);
    this.integrate(dt, game);
    this.updateVisuals(dt, game);

    if (this.y <= game.terrainHeight(this.x) + 6) {
      this.destroy(game);
      game.fx.splash(this.x, 1.4);
    }
    if (this.x < game.worldLeft - 2500 || this.x > game.worldRight + 2500) this.dead = true;
  }

  _think(dt, game) {
    const player = game.player;
    let tx, ty;

    if (this.role === 'bomber') {
      const carrier = game.carrier;
      tx = carrier.x; ty = carrier.deckY + 60;
      if (this.state === 'approach' && Math.abs(this.x - carrier.x) < 900) this.state = 'bombRun';
    } else if (player && !player.dead) {
      // Lead the target: aim where they will be, not where they are.
      const lead = clamp(Math.hypot(player.x - this.x, player.y - this.y) / 1400, 0, 0.9) * this.skill;
      tx = player.x + player.vx * lead;
      ty = player.y + player.vy * lead;
    } else {
      tx = game.carrier.x; ty = 500;
    }

    const dx = tx - this.x, dy = ty - this.y;
    const range = Math.hypot(dx, dy);

    // Break off after an overshoot, then come back around.
    if (this.state === 'attack' && range < 140) { this.state = 'extend'; this.stateTime = 0; }
    if (this.state === 'extend' && this.stateTime > lerp(2.2, 1.1, this.skill)) { this.state = 'attack'; this.stateTime = 0; }
    if (this.state === 'approach' && range < 1400 && this.role !== 'bomber') { this.state = 'attack'; this.stateTime = 0; }
    if (this.hp < this.maxHp * 0.3 && this.state !== 'flee' && Math.random() < dt * 0.6) {
      this.state = 'flee'; this.stateTime = 0;
    }

    let desired;
    if (this.state === 'extend') {
      desired = Math.atan2(-dy, -dx);
    } else if (this.state === 'flee') {
      desired = Math.atan2(0.4, -Math.sign(dx) || 1);
      this.throttle = 1;
    } else if (this.role === 'bomber' && this.state === 'bombRun') {
      desired = Math.atan2((ty + 140 - this.y) * 0.5, dx);
    } else {
      desired = Math.atan2(dy, dx);
    }

    // Ground and sea avoidance. Look ahead along the flight path rather than
    // straight down, and blend toward a climb the closer it gets -- turning
    // through the short way round, which a raw lerp between angles will not do.
    const lookahead = clamp(this.speed * 1.1, 240, 800);
    const aheadX = this.x + Math.sign(this.vx || 1) * lookahead;
    const ground = Math.max(game.terrainHeight(this.x), game.terrainHeight(aheadX));
    const clearance = this.y - ground;
    const MIN_CLEAR = 280;
    const diving = this.vy < -200;
    if (clearance < MIN_CLEAR || (diving && clearance < 460)) {
      const urgency = clamp(1 - clearance / MIN_CLEAR, 0.3, 1);
      const climb = this.facing > 0 ? 0.85 : Math.PI - 0.85;
      desired = wrapAngle(desired + angleDiff(desired, climb) * urgency);
      this.throttle = 1;
    } else if (this.y > FLIGHT.ceiling + 200) {
      const descend = this.facing > 0 ? -0.3 : Math.PI + 0.3;
      desired = wrapAngle(desired + angleDiff(desired, descend) * 0.5);
    }

    const err = angleDiff(this.angle, desired);
    const facingSign = Math.cos(this.angle) >= 0 ? 1 : -1;
    this.input.pitch = clamp(err * 2.4 * facingSign, -1, 1) * lerp(0.6, 1, this.skill);

    this.throttle = damp(this.throttle, this.state === 'extend' || this.state === 'flee' ? 1 : clamp(0.55 + range / 1600, 0.5, 1), 2, dt);

    // Guns: only when nose-on and inside effective range.
    if (this.state !== 'flee' && player && !player.dead) {
      const toPlayer = Math.atan2(player.y - this.y, player.x - this.x);
      const aim = Math.abs(angleDiff(this.angle, toPlayer));
      const dist = Math.hypot(player.x - this.x, player.y - this.y);
      if (aim < lerp(0.20, 0.09, this.skill) && dist < 950 && dist > 90 && this.fireTimer <= 0) {
        if (this.fireGuns(game, this.gunSpec)) {
          if (game.camera.isVisible(this.x, this.y, 200)) game.audio.gun();
        }
        if (Math.random() < 0.06) this.fireTimer = rnd(0.4, 1.2);
      }
    }

    if (this.role === 'bomber' && this.state === 'bombRun') {
      this.bombTimer -= dt;
      const carrier = game.carrier;
      if (this.bombTimer <= 0 && Math.abs(this.x - carrier.x) < 260 && this.y > 80) {
        this.bombTimer = 1.6;
        const b = new Bomb(this.x, this.y - 8, this.vx, this.vy, 'enemy', this);
        game.ordnance.push(b);
      }
    }
  }

  destroy(game, source) {
    if (this.dead) return;
    super.destroy(game, source);
    game.onKill(this, source);
  }

  draw(ctx) {
    if (this.dead) return;
    this.drawShape(ctx, this.style);
  }
}
