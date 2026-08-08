// Unified input: keyboard, gamepad and on-screen touch pads all feed one
// action map, so the rest of the game never asks where a command came from.

import { clamp } from './math.js';

const KEY_MAP = {
  ArrowUp: 'pitchUp', KeyW: 'pitchUp',
  ArrowDown: 'pitchDown', KeyS: 'pitchDown',
  ArrowLeft: 'throttleDown', KeyA: 'throttleDown',
  ArrowRight: 'throttleUp', KeyD: 'throttleUp',
  Space: 'guns',
  Enter: 'ordnance', ShiftLeft: 'ordnance', ShiftRight: 'ordnance',
  KeyG: 'gear',
  KeyF: 'flaps',
  Escape: 'pause', KeyP: 'pause',
  KeyR: 'restart',
  KeyM: 'mute',
};

export class Input {
  constructor(target = window) {
    this.actions = Object.create(null);
    this.pressed = Object.create(null); // edge-triggered, cleared each frame
    this.axis = { pitch: 0, throttle: 0 };
    this.touch = null;
    this.lastDevice = 'keyboard';
    this._gamepadIndex = null;

    target.addEventListener('keydown', (e) => {
      const action = KEY_MAP[e.code];
      if (!action) return;
      e.preventDefault();
      this.lastDevice = 'keyboard';
      if (!this.actions[action]) this.pressed[action] = true;
      this.actions[action] = true;
    });

    target.addEventListener('keyup', (e) => {
      const action = KEY_MAP[e.code];
      if (!action) return;
      e.preventDefault();
      this.actions[action] = false;
    });

    // Losing focus mid-dive should not leave the stick jammed.
    target.addEventListener('blur', () => this.releaseAll());

    window.addEventListener('gamepadconnected', (e) => { this._gamepadIndex = e.gamepad.index; });
    window.addEventListener('gamepaddisconnected', () => { this._gamepadIndex = null; });
  }

  releaseAll() {
    for (const k of Object.keys(this.actions)) this.actions[k] = false;
    this.axis.pitch = 0;
    this.axis.throttle = 0;
  }

  down(action) { return !!this.actions[action]; }

  /** True only on the frame the action went down. */
  once(action) {
    if (this.pressed[action]) { this.pressed[action] = false; return true; }
    return false;
  }

  attachTouch(controls) { this.touch = controls; }

  /** Called once per frame before the game reads state. */
  poll() {
    let pitch = 0, throttle = 0;

    if (this.down('pitchUp')) pitch += 1;
    if (this.down('pitchDown')) pitch -= 1;
    if (this.down('throttleUp')) throttle += 1;
    if (this.down('throttleDown')) throttle -= 1;

    const pad = this._readGamepad();
    if (pad) {
      pitch += pad.pitch;
      throttle += pad.throttle;
      if (pad.guns) this._virtual('guns');
      if (pad.ordnance) this._virtual('ordnance');
      if (pad.gear) this._virtual('gear');
      if (pad.pause) this._virtual('pause');
    }

    if (this.touch) {
      pitch += this.touch.pitch;
      throttle += this.touch.throttle;
      if (this.touch.guns) this._virtual('guns');
      if (this.touch.ordnance) this._virtual('ordnance');
    }

    this.axis.pitch = clamp(pitch, -1, 1);
    this.axis.throttle = clamp(throttle, -1, 1);
  }

  _virtual(action) {
    if (!this.actions[action]) this.pressed[action] = true;
    this.actions[action] = true;
  }

  _readGamepad() {
    if (this._gamepadIndex === null || !navigator.getGamepads) return null;
    const gp = navigator.getGamepads()[this._gamepadIndex];
    if (!gp) return null;
    const dead = (v) => (Math.abs(v) < 0.18 ? 0 : v);
    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const state = {
      // Stick up is negative on the Y axis, and up should pitch up.
      pitch: -dead(gp.axes[1] || 0) + (btn(12) ? 1 : 0) + (btn(13) ? -1 : 0),
      throttle: dead(gp.axes[0] || 0) + (btn(15) ? 1 : 0) + (btn(14) ? -1 : 0),
      guns: btn(7) || btn(0),
      ordnance: btn(5) || btn(2) || btn(6),
      gear: btn(1),
      pause: btn(9),
    };
    if (state.pitch || state.throttle || state.guns || state.ordnance) this.lastDevice = 'gamepad';
    return state;
  }

  /** Clear edge-triggered state at the end of a frame. */
  endFrame() {
    for (const k of Object.keys(this.pressed)) this.pressed[k] = false;
    if (this.touch) this.touch.endFrame();
  }
}

/** Thumb-stick + buttons drawn in the DOM for phones and tablets. */
export class TouchControls {
  constructor(root) {
    this.pitch = 0;
    this.throttle = 0;
    this.guns = false;
    this.ordnance = false;
    this.enabled = matchMedia('(pointer: coarse)').matches;

    this.el = document.createElement('div');
    this.el.className = 'touch-layer';
    this.el.hidden = !this.enabled;
    this.el.innerHTML = `
      <div class="touch-stick" data-stick><div class="touch-knob"></div></div>
      <div class="touch-buttons">
        <button class="touch-btn" data-btn="guns">GUNS</button>
        <button class="touch-btn" data-btn="ordnance">DROP</button>
      </div>`;
    root.appendChild(this.el);

    const stick = this.el.querySelector('[data-stick]');
    const knob = this.el.querySelector('.touch-knob');
    let stickId = null, cx = 0, cy = 0;

    const startStick = (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e;
      stickId = t.identifier ?? 'mouse';
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      moveStick(e);
    };
    const moveStick = (e) => {
      if (stickId === null) return;
      const touches = e.changedTouches ? [...e.changedTouches] : [e];
      const t = touches.find((p) => (p.identifier ?? 'mouse') === stickId);
      if (!t) return;
      const dx = clamp((t.clientX - cx) / 48, -1, 1);
      const dy = clamp((t.clientY - cy) / 48, -1, 1);
      this.throttle = dx;
      this.pitch = -dy;
      knob.style.transform = `translate(${dx * 30}px, ${dy * 30}px)`;
      e.preventDefault();
    };
    const endStick = () => {
      stickId = null;
      this.pitch = this.throttle = 0;
      knob.style.transform = '';
    };

    stick.addEventListener('touchstart', startStick, { passive: false });
    stick.addEventListener('touchmove', moveStick, { passive: false });
    stick.addEventListener('touchend', endStick);
    stick.addEventListener('touchcancel', endStick);

    for (const btn of this.el.querySelectorAll('[data-btn]')) {
      const name = btn.dataset.btn;
      const set = (v) => (e) => { this[name] = v; e.preventDefault(); };
      btn.addEventListener('touchstart', set(true), { passive: false });
      btn.addEventListener('touchend', set(false));
      btn.addEventListener('touchcancel', set(false));
    }
  }

  show(visible) { this.el.hidden = !this.enabled || !visible; }
  endFrame() { /* buttons are level-triggered; nothing to reset */ }
}
