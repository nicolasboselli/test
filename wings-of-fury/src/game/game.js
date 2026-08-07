// Mission orchestration: builds the world, runs the simulation, resolves all
// damage in one place, and owns the flight/deck/debrief state machine.

import { clamp, damp, dist, lerp, rnd } from '../core/math.js';
import { Camera, FloatingText, Particles } from '../core/fx.js';
import { Backdrop, HorizonIslands } from '../world/backdrop.js';
import { Carrier } from '../world/carrier.js';
import { Island } from '../world/island.js';
import { Ship } from '../world/ships.js';
import { EnemyPlane, PlayerPlane } from '../entities/plane.js';
import { WEAPON_SPECS } from '../entities/ordnance.js';
import { getMission, MISSION_COUNT } from './missions.js';

export const SAVE_KEY = 'wings-of-fury-modern.save.v1';

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) throw new Error('empty');
    const s = JSON.parse(raw);
    return {
      unlocked: clamp(s.unlocked | 0, 0, MISSION_COUNT - 1),
      best: s.best && typeof s.best === 'object' ? s.best : {},
      totalScore: s.totalScore | 0,
      settings: { muted: !!(s.settings && s.settings.muted), volume: s.settings?.volume ?? 0.7 },
    };
  } catch {
    return { unlocked: 0, best: {}, totalScore: 0, settings: { muted: false, volume: 0.7 } };
  }
}

export function writeSave(save) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}

export class Game {
  constructor(audio, input) {
    this.audio = audio;
    this.input = input;
    this.camera = new Camera();
    this.fx = new Particles(3200);
    this.text = new FloatingText();

    this.state = 'idle';
    this.time = 0;
    this.missionTime = 0;
    this.timeScale = 1;
    this.save = loadSave();

    this.planes = [];
    this.ordnance = [];
    this.ships = [];
    this.notifications = [];

    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.aircraftLeft = 3;
    this.stats = null;
    this.deckPhase = 'rearm';
    this.deckTimer = 0;
    this.respawnTimer = 0;
    this.launchImmunity = 0;
    this.gearRetract = 0;
    this.endTimer = 0;
    this.result = null;
    this.onStateChange = () => {};
  }

  get multiplier() { return 1 + Math.min(4, this.combo * 0.15); }
  get worldLeft() { return this.mission.world.worldLeft; }
  get worldRight() { return this.mission.world.worldRight; }

  // --------------------------------------------------------------- setup

  startMission(index) {
    const m = getMission(index);
    this.mission = m;
    this.missionTime = 0;
    this.timeScale = 1;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.aircraftLeft = m.aircraft;
    this.result = null;
    this.endTimer = 0;
    this.wavesSpawned = new Set();

    this.backdrop = new Backdrop(m.timeOfDay, m.weather, m.seed);
    this.horizon = new HorizonIslands(m.seed);
    this.carrier = new Carrier(m.world.carrierX);

    this.island = new Island(m.world.islandLeft, m.world.islandRight, m.seed, {
      maxHeight: m.islandHeight,
    });
    this.island.populate(m.plan, this);

    this.ships = m.ships.map((s) => new Ship(s.type, s.x, s.dir > 0));

    this.planes = [];
    this.ordnance = [];
    this.notifications = [];
    this.fx.clear();
    this.text.clear();

    this.player = new PlayerPlane(this.carrier.catapultX, this.carrier.deckY + 8);
    this.player.rearm(m.loadouts[0]);
    this.planes.push(this.player);

    this.objectives = {
      ground: this.island.structures.filter((s) => s.objective).length,
      groundKilled: 0,
      ships: this.ships.length,
      shipsKilled: 0,
      cleared: false,
      rtb: false,
    };

    this.stats = {
      kills: 0, groundKills: 0, airKills: 0, shipKills: 0,
      shotsFired: 0, hits: 0, traps: 0, bolters: 0, aircraftLost: 0,
    };

    this.camera.x = this.player.x;
    this.camera.y = 260;
    this.camera.scale = 1;

    this._enterDeck('launch');
    this.setState('briefing');
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.onStateChange(s);
  }

  // ------------------------------------------------------- world queries

  /** Height of the island at x; 0 over open water. */
  terrainHeight(x) {
    return this.island ? this.island.heightAt(x) : 0;
  }

  /** Top of the world surface at x -- land if there is any, otherwise sea. */
  waveTop(x) {
    const land = this.terrainHeight(x);
    if (land > 0.5) return land;
    return this.backdrop ? this.backdrop.waveHeight(x) : 0;
  }

  /** Every destructible thing, for blast resolution. */
  *targets() {
    if (this.island) for (const s of this.island.structures) if (!s.dead) yield s;
    for (const s of this.ships) {
      if (!s.dead) yield s;
      for (const t of s.turrets) if (!t.dead) yield t;
    }
    for (const p of this.planes) if (!p.dead && p !== this.player) yield p;
    if (this.player && !this.player.dead && !this.player.grounded) yield this.player;
    if (this.carrier && !this.carrier.dead) yield this.carrier;
  }

  // ------------------------------------------------------------- damage

  pointDamage(target, amount, source) {
    if (!target || target.dead) return;
    if (target === this.player && this.player.invuln > 0) return;
    target.damage(amount, this, source);
    if (source && source.faction === 'ally' && this.stats) this.stats.hits++;
    if (target === this.player) {
      this.audio.hit();
      this.camera.addShake(0.18);
      // Kept small: taking fire in a sustained turn would otherwise stack
      // these into a full-screen red wash.
      this.camera.addFlash(0.08, '#ff5a3c');
    }
  }

  /**
   * Central blast resolution. Anything of an opposing faction inside the
   * radius takes falloff damage; the player also eats their own blast, which
   * is what makes low bomb passes a real decision.
   */
  explode(x, y, opts = {}) {
    const size = opts.size ?? 0.7;
    this.fx.explosion(x, y, size, { debris: opts.debris, shade: opts.shade });

    const d = dist(x, y, this.camera.x, this.camera.y);
    const falloff = clamp(1 - d / 1400, 0, 1);
    this.camera.addShake(size * 0.45 * falloff);
    if (size > 0.8) this.camera.addFlash(size * 0.14 * falloff, '#ffcf90');

    if (opts.crater && this.island && this.terrainHeight(x) > 1) {
      this.island.crater(x, (opts.radius || 90) * 0.75);
    }

    if (opts.noDamage) return;

    const radius = opts.radius ?? 0;
    if (opts.preferred && !opts.preferred.dead && opts.direct) {
      this.pointDamage(opts.preferred, opts.direct, opts.source);
    }
    if (radius <= 0) return;

    for (const t of this.targets()) {
      if (t === opts.preferred) continue;
      const selfHarm = t === this.player && opts.faction === 'ally' && !opts.airburst;
      if (t.faction === opts.faction && !selfHarm) continue;

      const reach = radius + (t.hw ? Math.min(t.hw, 90) : 0);
      const dd = dist(x, y, t.x, t.y);
      if (dd > reach) continue;
      const scale = 1 - clamp(dd / reach, 0, 1);
      const dmg = (opts.damage ?? 0) * scale * scale;
      if (dmg > 0.5) this.pointDamage(t, dmg, opts.source);
    }
  }

  // -------------------------------------------------------------- scoring

  onKill(entity, source) {
    const byPlayer = !source || source.faction === 'ally' || source === this.player;
    if (!byPlayer) return;

    this.combo++;
    this.comboTimer = 5;
    const pts = Math.round((entity.score || 0) * this.multiplier);
    this.score += pts;
    this.stats.kills++;

    if (entity.kind === 'ship') this.stats.shipKills++;
    else if (entity.kind === 'enemy') this.stats.airKills++;
    else this.stats.groundKills++;

    if (pts > 0) {
      this.text.add(entity.x, entity.y + 20, `+${pts}`, {
        color: this.combo > 3 ? '#ffd05a' : '#ffe9b0',
        size: clamp(14 + pts / 160, 14, 30),
      });
      if (this.combo > 3) {
        this.text.add(entity.x, entity.y + 44, `${this.multiplier.toFixed(1)}x`, {
          color: '#7fe0c0', size: 13, life: 0.9,
        });
      }
    }

    if (entity.objective) {
      if (entity.kind === 'ship') this.objectives.shipsKilled++;
      else this.objectives.groundKilled++;
      this._checkObjectives();
    }
  }

  _checkObjectives() {
    if (this.objectives.cleared) return;
    const o = this.objectives;
    if (o.groundKilled >= o.ground && o.shipsKilled >= o.ships) {
      o.cleared = true;
      this.notify('ALL TARGETS DESTROYED — RETURN TO BASE', '#7fe0c0', 4.5);
      this.audio.ui('confirm');
      // A brief slow-motion beat on the last target of the sortie.
      this.timeScale = 0.35;
      this.camera.addFlash(0.25, '#ffffff');
    }
  }

  notify(text, color = '#ffe9b0', life = 2.6) {
    this.notifications.push({ text, color, life, maxLife: life });
    if (this.notifications.length > 4) this.notifications.shift();
  }

  onCarrierLost() {
    if (this.result) return;
    this.notify('VALIANT IS LOST', '#ff6a4a', 6);
    this._endMission(false, 'THE VALIANT WENT DOWN');
  }

  // ---------------------------------------------------------- deck states

  _enterDeck(phase) {
    const p = this.player;
    p.dead = false;
    p.grounded = true;
    p.x = this.carrier.catapultX;
    p.y = this.carrier.deckY + 9;
    p.vx = 0; p.vy = 0;
    p.angle = 0;
    p.facing = 1;
    p.throttle = 0;
    p.gearDown = true;
    p.invuln = 3;
    this.deckPhase = phase;
    this.deckTimer = 0;
    this.respawnTimer = 0;
    this.launchImmunity = 0;
    this.gearRetract = 0;
  }

  launch() {
    const p = this.player;
    if (!p.grounded) return;
    p.grounded = false;
    // The catapult does the work the deck run cannot.
    p.vx = 430 + p.throttle * 130;
    p.vy = 26;
    p.angle = 0.10;
    p.throttle = Math.max(p.throttle, 0.85);
    this.setState('flight');
    this.audio.startEngine();
    this.audio.explosion(0.25);
    this.camera.addShake(0.35);
    this.notify('LAUNCH', '#9fd8ff', 1.4);
    // The aircraft is still over its own deck on the way out; keep the
    // arrestor gear and the hull out of the way until it is clear.
    this.launchImmunity = 1.8;
    this.gearRetract = 1.4;
  }

  /** Called from the deck screen: patch, refuel, re-hang and taxi to the cat. */
  finishRearm(loadout) {
    this.player.rearm(loadout);
    this.player.repair(0.45);
    this._enterDeck('launch');
    this.setState('deck');
  }

  // -------------------------------------------------------------- update

  update(rawDt) {
    const dt = Math.min(rawDt, 1 / 30);
    this.time += dt;

    if (this.state === 'briefing' || this.state === 'paused' ||
        this.state === 'debrief' || this.state === 'failed') {
      // The sea and sky keep moving behind menus.
      if (this.backdrop) this.backdrop.update(dt * 0.5);
      this.camera.follow(this.player || { x: 0, y: 300, vx: 0, vy: 0 }, dt, { rate: 2 });
      return;
    }

    this.timeScale = damp(this.timeScale, 1, 2.2, dt);
    const sdt = dt * this.timeScale;
    this.missionTime += sdt;

    this.backdrop.update(sdt);
    this.island.update(sdt, this);
    this.carrier.update(sdt, this);

    for (const s of this.ships) s.update(sdt, this);
    this.ships = this.ships.filter((s) => !s.removed);

    this._updatePlayer(sdt);
    for (const p of this.planes) {
      if (p === this.player || p.dead) continue;
      p.update(sdt, this);
    }
    this.planes = this.planes.filter((p) => p === this.player || !p.dead);

    for (const o of this.ordnance) o.update(sdt, this);
    this._resolveCollisions();
    this.ordnance = this.ordnance.filter((o) => !o.dead);
    if (this.ordnance.length > 900) this.ordnance.splice(0, this.ordnance.length - 900);

    this.fx.update(sdt);
    this.text.update(sdt);
    this._spawnWaves();

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    for (let i = this.notifications.length - 1; i >= 0; i--) {
      this.notifications[i].life -= dt;
      if (this.notifications[i].life <= 0) this.notifications.splice(i, 1);
    }

    this._updateCamera(dt);

    if (this.result) {
      this.endTimer += dt;
      if (this.endTimer > 1.8) {
        this.setState(this.result.won ? 'debrief' : 'failed');
      }
    }
  }

  _updatePlayer(dt) {
    const p = this.player;

    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0 && !this.result) {
        this._enterDeck('launch');
        this.setState('deck');
        this.notify('THROTTLE UP · PRESS FIRE FOR THE CAT SHOT', '#9fd8ff', 5);
      }
      return;
    }

    if (p.grounded) {
      this.deckTimer += dt;
      p.y = this.carrier.deckY + 9;
      if (this.deckPhase === 'rearm') {
        // Arrested rollout: the wire pulls the aircraft up short.
        p.x = clamp(p.x + p.vx * dt, this.carrier.deckLeft + 20, this.carrier.deckRight - 20);
        p.vx = damp(p.vx, 0, 7, dt);
      } else {
        p.x = this.carrier.catapultX;
        p.vx = 0;
      }
      p.applyControls(this.input, dt);
      // Deck crew hold the aircraft until the pilot calls for the shot.
      if (this.deckPhase === 'launch' && this.state === 'deck') {
        if (this.input.once('ordnance') || this.input.once('guns')) {
          if (p.throttle > 0.5) this.launch();
          else this.notify('THROTTLE UP BEFORE LAUNCH', '#ffb066', 1.6);
        }
      }
      this.audio.updateEngine(p.throttle, 0, p.systems.engine);
      return;
    }

    if (p.dead) return;

    p.applyControls(this.input, dt);
    if (this.input.down('guns')) {
      const before = p.ammo.guns;
      p.tryFireGuns(this);
      if (p.ammo.guns < before) this.stats.shotsFired += WEAPON_SPECS.guns.burst;
    }
    if (this.input.down('ordnance')) p.tryFireOrdnance(this);
    if (this.input.once('gear')) {
      p.gearDown = !p.gearDown;
      this.audio.beep(p.gearDown ? 420 : 300, 0.09, 0.06, 'triangle');
    }

    if (this.gearRetract > 0) {
      this.gearRetract -= dt;
      if (this.gearRetract <= 0) p.gearDown = false;
    }
    if (this.launchImmunity > 0) this.launchImmunity -= dt;

    p.update(dt, this);
    this.audio.updateEngine(p.throttle * p.enginePower, p.speed, p.systems.engine);

    // Warnings.
    if (p.fuel < 18 && p.fuel > 0) this.audio.warn(this.time, 0.7, 640);
    else if (p.hp < p.maxHp * 0.28) this.audio.warn(this.time, 0.9, 520);
    if (p.stalled && p.y < 260) this.audio.warn(this.time, 0.4, 900);

    this._handleCarrierInteraction(dt);
    this._handleCrash();
  }

  _handleCarrierInteraction(dt) {
    const p = this.player;
    const c = this.carrier;
    if (c.dead || this.launchImmunity > 0) return;

    const dy = p.y - c.deckY;
    const overDeck = c.overDeck(p.x);
    // Only an aircraft that is settling onto the deck can trap or crash on
    // it; anything climbing away is simply passing overhead.
    const settling = p.vy < 80;

    // Automatic gear extension inside the landing pattern.
    if (overDeck && p.y < c.deckY + 240 && p.speed < 560 && !p.gearDown) {
      p.gearDown = true;
      this.notify('GEAR DOWN', '#9fd8ff', 1.2);
    }

    if (settling && overDeck && c.overWires(p.x) && dy > -8 && dy < 34) {
      const levelish = Math.abs(Math.sin(p.angle)) < 0.45;
      const goodSink = p.vy > -260;
      const goodSpeed = p.speed < 540;
      if (p.gearDown && levelish && goodSink && goodSpeed) {
        this._trap();
        return;
      }
      if (dy < 8 && (!p.gearDown || !levelish || !goodSink || p.speed >= 540)) {
        this.notify(!p.gearDown ? 'NO GEAR' : p.speed >= 540 ? 'TOO FAST' : 'TOO STEEP', '#ff8a5a', 1.6);
        this._crashPlayer('DECK CRASH');
        return;
      }
    }

    // Sinking below deck level over the ship means hitting the ramp or the
    // hull. Above that there is a band where a bad pass is merely a bolter.
    if (overDeck && p.y < c.deckY - 18 && p.y > -24) {
      this._crashPlayer('STRUCK THE SHIP');
    }
  }

  _trap() {
    const p = this.player;
    p.grounded = true;
    this.deckPhase = 'rearm';
    p.y = this.carrier.deckY + 9;
    // Keep the forward velocity so the wire visibly drags the aircraft down.
    p.vy = 0;
    p.angle = 0;
    p.throttle = 0;
    this.stats.traps++;
    this.audio.trap();
    this.audio.stopEngine();
    this.camera.addShake(0.4);
    this.notify('TRAPPED — WIRE THREE', '#7fe0c0', 2.2);

    const bonus = Math.round(250 * this.multiplier);
    this.score += bonus;
    this.text.add(p.x, p.y + 40, `TRAP +${bonus}`, { color: '#7fe0c0', size: 20 });

    if (this.objectives.cleared) {
      this._endMission(true, 'MISSION ACCOMPLISHED');
    } else {
      this.deckPhase = 'rearm';
      this.setState('rearm');
    }
  }

  _handleCrash() {
    const p = this.player;
    if (p.grounded || p.dead) return;
    const ground = this.terrainHeight(p.x);
    const surface = Math.max(ground, this.backdrop.waveHeight(p.x));
    if (p.y <= surface + 6) {
      this._crashPlayer(ground > 2 ? 'FLEW INTO TERRAIN' : 'DITCHED');
      if (ground <= 2) this.fx.splash(p.x, 2.2);
    }
    if (p.x < this.worldLeft - 900 || p.x > this.worldRight + 900) {
      this.notify('RETURN TO THE OPERATING AREA', '#ffb066', 2);
      p.vx *= 0.985;
      // Nudge the aircraft back rather than killing the player outright.
      p.x = clamp(p.x, this.worldLeft - 900, this.worldRight + 900);
    }
  }

  _crashPlayer(reason) {
    const p = this.player;
    if (p.dead || this.result) return;
    p.dead = true;
    p.destroy(this, null);
    this.audio.stopEngine();
    this.camera.addShake(0.9);
    this.camera.addFlash(0.4, '#ff7a4a');
    this.aircraftLeft--;
    this.stats.aircraftLost++;
    this.combo = 0;
    this.notify(reason, '#ff6a4a', 3);

    if (this.aircraftLeft <= 0) {
      this._endMission(false, 'NO AIRCRAFT REMAINING');
    } else {
      this.respawnTimer = 2.6;
    }
  }

  _endMission(won, reason) {
    if (this.result) return;
    this.result = { won, reason };
    this.endTimer = 0;
    this.audio.stopEngine();

    if (won) {
      const bonus = {
        aircraft: this.aircraftLeft * 500,
        accuracy: Math.round(this.accuracy * 1000),
        time: Math.max(0, Math.round((300 - this.missionTime) * 4)),
      };
      bonus.total = bonus.aircraft + bonus.accuracy + bonus.time;
      this.score += bonus.total;
      this.result.bonus = bonus;

      const key = String(this.mission.index);
      const best = this.save.best[key] || 0;
      if (this.score > best) this.save.best[key] = this.score;
      this.save.unlocked = Math.max(this.save.unlocked, Math.min(MISSION_COUNT - 1, this.mission.index + 1));
      this.save.totalScore = Object.values(this.save.best).reduce((a, b) => a + b, 0);
      writeSave(this.save);
    }
  }

  get accuracy() {
    if (!this.stats || this.stats.shotsFired < 20) return 0;
    return clamp(this.stats.hits / this.stats.shotsFired, 0, 1);
  }

  // ---------------------------------------------------------- collisions

  _resolveCollisions() {
    for (const o of this.ordnance) {
      if (o.dead) continue;
      const r = o.radius;

      if (o.faction === 'ally') {
        for (const p of this.planes) {
          if (p.dead || p.faction !== 'enemy') continue;
          if (dist(o.x, o.y, p.x, p.y) < 24 + r) { o.impact(this, p); break; }
        }
        if (o.dead) continue;

        for (const s of this.ships) {
          if (s.dead) continue;
          for (const t of s.turrets) {
            if (t.dead) continue;
            if (this._boxHit(o, t, r)) { o.impact(this, t); break; }
          }
          if (o.dead) break;
          if (this._boxHit(o, s, r)) { o.impact(this, s); break; }
        }
        if (o.dead) continue;

        for (const st of this.island.structures) {
          if (st.dead) continue;
          if (this._boxHit(o, st, r)) { o.impact(this, st); break; }
        }
      } else {
        const p = this.player;
        if (p && !p.dead && !p.grounded && p.invuln <= 0 &&
            dist(o.x, o.y, p.x, p.y) < 22 + r) {
          o.impact(this, p);
          continue;
        }
        const c = this.carrier;
        if (c && !c.dead && Math.abs(o.x - c.x) < c.hw && o.y < c.deckY + 8 && o.y > -20) {
          o.impact(this, c);
        }
      }
    }
  }

  _boxHit(o, t, r) {
    return Math.abs(o.x - t.x) <= t.hw + r && Math.abs(o.y - t.y) <= t.hh + r;
  }

  // -------------------------------------------------------------- spawns

  _spawnWaves() {
    if (this.result) return;
    const airborne = this.planes.filter((p) => p.faction === 'enemy' && !p.dead).length;
    for (let i = 0; i < this.mission.waves.length; i++) {
      const w = this.mission.waves[i];
      if (this.wavesSpawned.has(i)) continue;
      if (this.missionTime < w.at) continue;
      if (airborne >= this.mission.maxAirborne) continue;

      this.wavesSpawned.add(i);
      for (let k = 0; k < w.count; k++) {
        const fromRight = w.role === 'bomber' ? true : Math.random() < 0.65;
        const x = fromRight ? this.worldRight + 300 + k * 180 : this.worldLeft - 300 - k * 180;
        const y = rnd(320, 900);
        const e = new EnemyPlane(x, y, w.role, w.skill);
        e.angle = fromRight ? Math.PI : 0;
        e.facing = fromRight ? -1 : 1;
        const sp = 460;
        e.vx = Math.cos(e.angle) * sp;
        e.vy = 0;
        this.planes.push(e);
      }
      this.notify(w.role === 'bomber' ? 'BOGEYS INBOUND — BOMBERS' : 'BANDITS INBOUND', '#ff9a6a', 3);
      this.audio.ui('deny');
    }
  }

  // ---------------------------------------------------------------- draw

  _updateCamera(dt) {
    const p = this.player;
    const subject = p && !p.dead ? p : { x: this.camera.x, y: this.camera.y, vx: 0, vy: 0 };
    // Pull back a little at speed so there is room to see what is coming.
    this.camera.targetScale = lerp(1.0, 0.78, clamp((p ? p.speed : 0) / 950, 0, 1));
    this.camera.follow(subject, dt, {
      lead: p && p.grounded ? 0.1 : 0.42,
      rate: 5,
      minY: 190,
      maxY: 1650,
    });
    this.camera.x = clamp(this.camera.x, this.worldLeft - 400, this.worldRight + 400);
  }

  draw(ctx) {
    const cam = this.camera;
    this.backdrop.drawSky(ctx, cam);

    cam.applyTransform(ctx);
    this.horizon.draw(ctx, cam, this.backdrop.palette);
    this.backdrop.drawSea(ctx, cam);
    this.island.draw(ctx, cam, this.backdrop.palette);

    for (const s of this.ships) s.draw(ctx);
    for (const st of this.island.structures) if (!st.dead) st.draw(ctx);
    this.carrier.draw(ctx, this);

    for (const o of this.ordnance) if (!o.dead) o.draw(ctx);
    for (const p of this.planes) if (!p.dead) p.draw(ctx);

    this.fx.draw(ctx, cam);
    this.text.draw(ctx, cam);

    this.backdrop.drawRain(ctx, cam);
    this.backdrop.drawGrade(ctx, cam);
  }
}
