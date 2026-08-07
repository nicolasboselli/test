// Bootstrap: canvas sizing, the frame loop, and the wiring between the DOM
// menus and the simulation.

import { Audio } from './core/audio.js';
import { Input, TouchControls } from './core/input.js';
import { Game, writeSave } from './game/game.js';
import { MISSION_COUNT } from './game/missions.js';
import { Hud } from './ui/hud.js';
import { Screens } from './ui/screens.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const uiRoot = document.getElementById('ui');

const audio = new Audio();
const input = new Input(window);
const touch = new TouchControls(uiRoot);
input.attachTouch(touch);

const game = new Game(audio, input);
const hud = new Hud();
const screens = new Screens(uiRoot);

let dpr = 1;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  game.camera.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ audio

let audioReady = false;
function wakeAudio() {
  if (audioReady) return;
  audioReady = true;
  audio.resume();
  audio.setMuted(game.save.settings.muted);
  audio.setVolume(game.save.settings.volume);
}
for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
  window.addEventListener(ev, wakeAudio, { once: true });
}

function toggleMute() {
  game.save.settings.muted = !game.save.settings.muted;
  audio.setMuted(game.save.settings.muted);
  writeSave(game.save);
  if (screens.current === 'pause') screens.pause(game, game.save.settings.muted);
}

// ------------------------------------------------------------ navigation

const DECK_PROMPT = 'THROTTLE UP · PRESS FIRE FOR THE CAT SHOT';

function goTitle() {
  audio.stopEngine();
  game.startMission(Math.min(game.save.unlocked, MISSION_COUNT - 1));
  screens.title(game.save);
  touch.show(false);
}

function openBriefing(index) {
  if (index !== undefined && index !== game.mission.index) game.startMission(index);
  else game.startMission(game.mission.index);
  screens.briefing(game.mission, game.save);
  touch.show(false);
}

function beginSortie(loadout) {
  game.player.rearm(loadout);
  screens.hide();
  game.setState('deck');
  game.notify(DECK_PROMPT, '#9fd8ff', 5);
  touch.show(true);
  wakeAudio();
}

game.onStateChange = (state) => {
  switch (state) {
    case 'rearm':
      screens.rearm(game);
      touch.show(false);
      break;
    case 'debrief':
      screens.debrief(game);
      touch.show(false);
      break;
    case 'failed':
      screens.failed(game);
      touch.show(false);
      break;
    case 'flight':
    case 'deck':
      // Nothing belongs on top of a live cockpit.
      if (screens.current) screens.hide();
      touch.show(true);
      break;
    default:
      break;
  }
};

screens.on('sound', (kind) => audio.ui(kind));
screens.on('continue', () => openBriefing(Math.min(game.save.unlocked, MISSION_COUNT - 1)));
screens.on('missionSelect', () => screens.missionSelect(game.save));
screens.on('controls', () => screens.controls());
screens.on('play', (v) => openBriefing(parseInt(v, 10)));
screens.on('launch', (v) => {
  if (screens.current === 'rearm') {
    game.finishRearm(v);
    screens.hide();
    game.notify(DECK_PROMPT, '#9fd8ff', 5);
    touch.show(true);
  } else {
    beginSortie(v);
  }
});
screens.on('back', () => {
  if (screens.current === 'briefing' || screens.current === 'missionSelect' || screens.current === 'controls') goTitle();
});
screens.on('resume', () => { game.setState(game.player.grounded ? 'deck' : 'flight'); screens.hide(); });
screens.on('mute', () => toggleMute());
screens.on('replay', () => openBriefing(game.mission.index));
screens.on('next', () => openBriefing(Math.min(game.mission.index + 1, MISSION_COUNT - 1)));
screens.on('menu', () => goTitle());

// -------------------------------------------------------------- game loop

const PLAYABLE = new Set(['flight', 'deck']);
let last = performance.now();

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  input.poll();

  if (input.once('mute')) toggleMute();
  if (input.once('pause')) {
    if (PLAYABLE.has(game.state)) {
      game.setState('paused');
      audio.stopEngine();
      screens.pause(game, game.save.settings.muted);
      touch.show(false);
    } else if (game.state === 'paused') {
      game.setState(game.player.grounded ? 'deck' : 'flight');
      screens.hide();
      touch.show(true);
    }
  }
  if (input.once('restart') && PLAYABLE.has(game.state)) openBriefing(game.mission.index);

  // A single bad frame must never stop the loop and freeze the game.
  try {
    game.update(dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    game.draw(ctx);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (PLAYABLE.has(game.state) || game.state === 'paused') hud.draw(ctx, game);
  } catch (err) {
    console.error('frame error', err);
  }

  input.endFrame();
  requestAnimationFrame(frame);
}

goTitle();
requestAnimationFrame(frame);

// Expose for debugging in the console; harmless in production.
window.__wof = { game, audio, screens };
