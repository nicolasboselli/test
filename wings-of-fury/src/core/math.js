// Small math helpers shared by every system. Angles are radians, world is y-up.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// Frame-rate independent exponential approach.
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

export const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const rndi = (a, b) => Math.floor(rnd(a, b));
export const rndSign = () => (Math.random() < 0.5 ? -1 : 1);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const chance = (p) => Math.random() < p;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
export const angleDiff = (from, to) => wrapAngle(to - from);

export const len = (x, y) => Math.hypot(x, y);
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
export const dist2 = (ax, ay, bx, by) => (bx - ax) ** 2 + (by - ay) ** 2;

// Axis-aligned overlap test. Boxes are centre + half-extents.
export function overlaps(a, b) {
  return Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh;
}

export function pointInBox(px, py, b) {
  return Math.abs(px - b.x) <= b.hw && Math.abs(py - b.y) <= b.hh;
}

// Deterministic PRNG so a given mission always builds the same island.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1D value noise with smooth interpolation, used for terrain and swell.
export function makeNoise1D(rand) {
  const table = new Float32Array(512);
  for (let i = 0; i < 512; i++) table[i] = rand() * 2 - 1;
  return (x) => {
    const i = Math.floor(x);
    const f = smoothstep(x - i);
    return lerp(table[i & 511], table[(i + 1) & 511], f);
  };
}

// Layered noise: broad shape plus finer detail.
export function fbm1D(noise, x, octaves = 4, gain = 0.5, lacunarity = 2) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export const fmt = (n) => Math.round(n).toLocaleString('en-US');
