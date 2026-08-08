// DOM overlay screens: title, mission select, briefing, deck rearm, pause,
// debrief. The canvas keeps rendering behind them, so menus sit over a live
// sea rather than a static image.

import { fmt } from '../core/math.js';
import { WEAPON_SPECS } from '../entities/ordnance.js';
import { MISSION_COUNT, RANKS, getMission } from '../game/missions.js';

const TOD_LABEL = { dawn: 'DAWN', day: 'DAY', dusk: 'DUSK', night: 'NIGHT' };

export class Screens {
  constructor(root) {
    this.root = root;
    this.el = document.createElement('div');
    this.el.className = 'screens';
    root.appendChild(this.el);
    this.current = null;
    this.handlers = {};
    this.el.addEventListener('click', (e) => this._onClick(e));
  }

  on(name, fn) { this.handlers[name] = fn; }
  _fire(name, arg) { if (this.handlers[name]) this.handlers[name](arg); }

  _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    this._fire('sound', 'confirm');
    this._fire(btn.dataset.action, btn.dataset.value);
  }

  hide() {
    this.current = null;
    this.el.innerHTML = '';
    this.el.classList.remove('visible');
  }

  _render(html, className = '') {
    this.el.className = `screens visible ${className}`;
    this.el.innerHTML = html;
  }

  // ---------------------------------------------------------------- title

  title(save) {
    this.current = 'title';
    const progress = Math.min(save.unlocked + 1, MISSION_COUNT);
    this._render(`
      <div class="scr scr-title">
        <div class="title-mark">
          <div class="title-kicker">PACIFIC · 1944</div>
          <h1>WINGS<span>OF</span>FURY</h1>
          <div class="title-sub">A modern reinterpretation of the Brøderbund classic</div>
        </div>
        <div class="menu">
          <button class="btn btn-primary" data-action="continue">${save.unlocked > 0 ? 'CONTINUE CAMPAIGN' : 'BEGIN CAMPAIGN'}</button>
          <button class="btn" data-action="missionSelect">SORTIE SELECT</button>
          <button class="btn" data-action="controls">FLIGHT MANUAL</button>
        </div>
        <div class="title-foot">
          <span>SORTIE ${progress} / ${MISSION_COUNT}</span>
          <span>CAREER ${fmt(save.totalScore)} PTS</span>
        </div>
      </div>`, 'backdrop-dim');
  }

  controls() {
    this.current = 'controls';
    this._render(`
      <div class="scr scr-panel">
        <h2>FLIGHT MANUAL</h2>
        <div class="cols">
          <div>
            <h3>CONTROLS</h3>
            <dl class="keys">
              <dt>W / S <i>or</i> ↑ ↓</dt><dd>Pitch nose up / down</dd>
              <dt>D / A <i>or</i> → ←</dt><dd>Throttle up / down</dd>
              <dt>SPACE</dt><dd>Fire machine guns</dd>
              <dt>ENTER <i>or</i> SHIFT</dt><dd>Release selected ordnance</dd>
              <dt>G</dt><dd>Landing gear and arrestor hook</dd>
              <dt>ESC / P</dt><dd>Pause</dd>
              <dt>M</dt><dd>Mute</dd>
            </dl>
            <p class="note">Gamepads and touch controls are detected automatically.</p>
          </div>
          <div>
            <h3>FLYING THE HELLCAT</h3>
            <p>The aircraft is a real aerofoil, not a cursor. Lift comes from
            speed and angle of attack — pull too hard at low speed and the wing
            stalls, the nose drops, and you fall out of the sky.</p>
            <p><b>Power controls altitude, attitude controls speed.</b> Trimmed
            and hands-off, the Hellcat holds one g — so surplus power turns
            into a climb. Ease the throttle back to stay level.</p>
            <h3>GETTING ABOARD</h3>
            <p>Line up on the deck from astern, gear down, under 520 knots
            indicated, wings level and sinking gently. Catch a wire and you
            refuel, rearm and repair. Miss, and you go around.</p>
            <h3>THE SORTIE</h3>
            <p>Destroy every installation and sink every ship, then get back
            aboard. The mission is not over until the aircraft is on the deck.</p>
          </div>
        </div>
        <div class="menu row">
          <button class="btn" data-action="back">BACK</button>
        </div>
      </div>`, 'backdrop-dim');
  }

  missionSelect(save) {
    this.current = 'missionSelect';
    let groups = '';
    for (let r = 0; r < RANKS.length; r++) {
      let cards = '';
      for (let i = r * 3; i < r * 3 + 3 && i < MISSION_COUNT; i++) {
        const m = getMission(i);
        const locked = i > save.unlocked;
        const best = save.best[String(i)] || 0;
        cards += `
          <button class="mission ${locked ? 'locked' : ''}" data-action="${locked ? '' : 'play'}" data-value="${i}" ${locked ? 'disabled' : ''}>
            <span class="mission-no">${String(i + 1).padStart(2, '0')}</span>
            <span class="mission-title">${locked ? 'CLASSIFIED' : m.title}</span>
            <span class="mission-meta">${locked ? '— — —' : `${TOD_LABEL[m.timeOfDay]} · ${m.weather.toUpperCase()}`}</span>
            <span class="mission-best">${best ? `BEST ${fmt(best)}` : ''}</span>
          </button>`;
      }
      groups += `<div class="rank-group"><h3>${RANKS[r].name}</h3><div class="mission-grid">${cards}</div></div>`;
    }
    this._render(`
      <div class="scr scr-panel wide">
        <h2>SORTIE SELECT</h2>
        <div class="scroll">${groups}</div>
        <div class="menu row"><button class="btn" data-action="back">BACK</button></div>
      </div>`, 'backdrop-dim');
  }

  // ------------------------------------------------------------- briefing

  briefing(mission, save) {
    this.current = 'briefing';
    const best = save.best[String(mission.index)] || 0;
    this._render(`
      <div class="scr scr-panel">
        <div class="brief-head">
          <div>
            <div class="kicker">${mission.rank.name} · SORTIE ${mission.number} OF ${mission.total}</div>
            <h2>${mission.title}</h2>
          </div>
          <div class="conditions">
            <span>${TOD_LABEL[mission.timeOfDay]}</span>
            <span>${mission.weather.toUpperCase()}</span>
            <span>${mission.aircraft} AIRCRAFT</span>
          </div>
        </div>
        <p class="brief-text">${mission.brief}</p>
        <div class="objectives">
          ${this._objectiveList(mission)}
        </div>
        <h3>SELECT ORDNANCE</h3>
        <div class="loadouts">${this._loadoutButtons(mission.loadouts)}</div>
        ${best ? `<div class="best-line">PREVIOUS BEST · ${fmt(best)}</div>` : ''}
        <div class="menu row">
          <button class="btn" data-action="back">ABORT</button>
        </div>
      </div>`, 'backdrop-dim');
  }

  _objectiveList(mission) {
    const p = mission.plan;
    const ground = (p.barracks || 0) + (p.bunkers || 0) + (p.aa || 0) + (p.radar || 0) + (p.fuel || 0) + (p.tanks || 0);
    const rows = [];
    if (ground) rows.push(`<li><b>${ground}</b> island installations</li>`);
    if (mission.ships.length) {
      const names = mission.ships.map((s) => s.type.toUpperCase()).join(', ');
      rows.push(`<li><b>${mission.ships.length}</b> enemy ships — ${names}</li>`);
    }
    rows.push('<li>Recover aboard the Valiant</li>');
    return `<h3>OBJECTIVES</h3><ul>${rows.join('')}</ul>`;
  }

  _loadoutButtons(loadouts) {
    return loadouts.map((k, i) => {
      const spec = WEAPON_SPECS[k];
      return `
        <button class="loadout ${i === 0 ? 'default' : ''}" data-action="launch" data-value="${k}">
          <span class="lo-name">${spec.label}</span>
          <span class="lo-count">${spec.capacity}×</span>
          <span class="lo-hint">${spec.hint || ''}</span>
          <span class="lo-go">LAUNCH →</span>
        </button>`;
    }).join('');
  }

  // ----------------------------------------------------------- deck rearm

  rearm(game) {
    this.current = 'rearm';
    const o = game.objectives;
    this._render(`
      <div class="scr scr-panel narrow">
        <div class="kicker">ON DECK · USS VALIANT</div>
        <h2>REARM AND REFUEL</h2>
        <div class="deck-status">
          <div><span>GROUND TARGETS</span><b>${o.groundKilled}/${o.ground}</b></div>
          <div><span>SHIPS</span><b>${o.shipsKilled}/${o.ships}</b></div>
          <div><span>AIRCRAFT LEFT</span><b>${game.aircraftLeft}</b></div>
          <div><span>SCORE</span><b>${fmt(game.score)}</b></div>
        </div>
        <p class="note">Deck crew will patch the airframe, top off the tanks and
        hang whatever you ask for. Choose and go.</p>
        <div class="loadouts">${this._loadoutButtons(game.mission.loadouts)}</div>
      </div>`, 'backdrop-none');
  }

  // -------------------------------------------------------------- results

  debrief(game) {
    this.current = 'debrief';
    const b = game.result.bonus || { aircraft: 0, accuracy: 0, time: 0, total: 0 };
    const s = game.stats;
    const last = game.mission.index >= MISSION_COUNT - 1;
    this._render(`
      <div class="scr scr-panel narrow">
        <div class="kicker">${game.mission.rank.name}</div>
        <h2 class="win">MISSION ACCOMPLISHED</h2>
        <div class="tally">
          <div><span>Ground targets</span><b>${s.groundKills}</b></div>
          <div><span>Aircraft downed</span><b>${s.airKills}</b></div>
          <div><span>Ships sunk</span><b>${s.shipKills}</b></div>
          <div><span>Traps</span><b>${s.traps}</b></div>
          <div><span>Gun accuracy</span><b>${Math.round(game.accuracy * 100)}%</b></div>
          <hr>
          <div><span>Aircraft preserved</span><b>+${fmt(b.aircraft)}</b></div>
          <div><span>Marksmanship</span><b>+${fmt(b.accuracy)}</b></div>
          <div><span>Time on target</span><b>+${fmt(b.time)}</b></div>
          <hr>
          <div class="total"><span>FINAL SCORE</span><b>${fmt(game.score)}</b></div>
        </div>
        <div class="menu row">
          ${last ? '' : '<button class="btn btn-primary" data-action="next">NEXT SORTIE</button>'}
          <button class="btn" data-action="replay">FLY AGAIN</button>
          <button class="btn" data-action="menu">RETURN TO PORT</button>
        </div>
        ${last ? '<p class="note center">You have flown the full tour. The fleet is yours, Captain.</p>' : ''}
      </div>`, 'backdrop-dim');
  }

  failed(game) {
    this.current = 'failed';
    this._render(`
      <div class="scr scr-panel narrow">
        <div class="kicker">SORTIE ${game.mission.number}</div>
        <h2 class="lose">MISSION FAILED</h2>
        <p class="reason">${game.result.reason}</p>
        <div class="tally">
          <div><span>Score</span><b>${fmt(game.score)}</b></div>
          <div><span>Targets destroyed</span><b>${game.objectives.groundKilled + game.objectives.shipsKilled}</b></div>
        </div>
        <div class="menu row">
          <button class="btn btn-primary" data-action="replay">TRY AGAIN</button>
          <button class="btn" data-action="menu">RETURN TO PORT</button>
        </div>
      </div>`, 'backdrop-dim');
  }

  pause(game, muted) {
    this.current = 'pause';
    this._render(`
      <div class="scr scr-panel narrow">
        <h2>PAUSED</h2>
        <div class="tally">
          <div><span>Sortie</span><b>${game.mission.number} — ${game.mission.title}</b></div>
          <div><span>Score</span><b>${fmt(game.score)}</b></div>
        </div>
        <div class="menu">
          <button class="btn btn-primary" data-action="resume">RESUME</button>
          <button class="btn" data-action="mute">SOUND: ${muted ? 'OFF' : 'ON'}</button>
          <button class="btn" data-action="replay">RESTART SORTIE</button>
          <button class="btn" data-action="menu">ABANDON SORTIE</button>
        </div>
      </div>`, 'backdrop-dim');
  }
}
