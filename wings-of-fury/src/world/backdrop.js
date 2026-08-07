// Sky, weather and sea. The sky and clouds are drawn in screen space with a
// parallax factor; the sea is drawn in world space because gameplay collides
// with it. Sea level is y = 0.

import { clamp, lerp, makeNoise1D, mulberry32, TAU } from '../core/math.js';

export const PALETTES = {
  dawn: {
    name: 'DAWN',
    skyTop: '#16255c', skyMid: '#8a5a86', skyLow: '#f0916a', skyHorizon: '#ffc98a',
    sun: '#fff0c0', sunGlow: 'rgba(255,183,110,0.55)', sunY: 0.74, sunX: 0.78,
    seaDeep: '#0a1c33', seaMid: '#154a68', seaHigh: '#3d8ba0', foam: '#cfe9f2',
    haze: 'rgba(255,190,140,0.45)', cloud: '#e3a98f', cloudDark: '#7b5273',
    ambient: 'rgba(255,176,120,0.10)', ink: '#0d1626',
  },
  day: {
    name: 'DAY',
    skyTop: '#0d3b7a', skyMid: '#2f7fc4', skyLow: '#7fc0e4', skyHorizon: '#cfe9f5',
    sun: '#ffffff', sunGlow: 'rgba(255,250,220,0.4)', sunY: 0.9, sunX: 0.3,
    seaDeep: '#062138', seaMid: '#0e5a80', seaHigh: '#2ba3bd', foam: '#ffffff',
    haze: 'rgba(200,230,245,0.5)', cloud: '#ffffff', cloudDark: '#a9c3d6',
    ambient: 'rgba(255,255,255,0.0)', ink: '#0a1420',
  },
  dusk: {
    name: 'DUSK',
    skyTop: '#0b1738', skyMid: '#3a2a6b', skyLow: '#a44a63', skyHorizon: '#ff9257',
    sun: '#ffd08a', sunGlow: 'rgba(255,120,70,0.55)', sunY: 0.68, sunX: 0.2,
    seaDeep: '#050f22', seaMid: '#173347', seaHigh: '#4a6f83', foam: '#f0d8c8',
    haze: 'rgba(255,140,90,0.4)', cloud: '#c9707a', cloudDark: '#4d2f5c',
    ambient: 'rgba(255,120,80,0.12)', ink: '#080f1c',
  },
  night: {
    name: 'NIGHT',
    skyTop: '#02060f', skyMid: '#061428', skyLow: '#0d2340', skyHorizon: '#173a56',
    sun: '#dfe9ff', sunGlow: 'rgba(180,205,255,0.25)', sunY: 0.8, sunX: 0.68,
    seaDeep: '#01060e', seaMid: '#04182b', seaHigh: '#0b3348', foam: '#9fc4d8',
    haze: 'rgba(90,130,170,0.3)', cloud: '#2b3d55', cloudDark: '#101c2e',
    ambient: 'rgba(90,130,200,0.14)', ink: '#03070e',
    stars: true, moon: true,
  },
};

export const WEATHER = {
  clear: { name: 'CLEAR', cloudCount: 14, cloudAlpha: 0.85, overcast: 0, wind: 20, rain: 0, visibility: 1 },
  scattered: { name: 'SCATTERED', cloudCount: 30, cloudAlpha: 0.9, overcast: 0.15, wind: 45, rain: 0, visibility: 0.94 },
  overcast: { name: 'OVERCAST', cloudCount: 42, cloudAlpha: 0.95, overcast: 0.45, wind: 70, rain: 0, visibility: 0.82 },
  squall: { name: 'SQUALL', cloudCount: 46, cloudAlpha: 1, overcast: 0.62, wind: 120, rain: 0.8, visibility: 0.66 },
};

export class Backdrop {
  constructor(paletteKey = 'day', weatherKey = 'clear', seed = 1) {
    this.setConditions(paletteKey, weatherKey, seed);
    this.time = 0;
  }

  setConditions(paletteKey, weatherKey, seed = 1) {
    this.palette = PALETTES[paletteKey] || PALETTES.day;
    this.weather = WEATHER[weatherKey] || WEATHER.clear;
    const rand = mulberry32(seed * 7919 + 13);
    this.noise = makeNoise1D(rand);

    this.clouds = [];
    for (let i = 0; i < this.weather.cloudCount; i++) {
      const layer = i % 3; // 0 = far, 2 = near
      this.clouds.push({
        x: rand() * 16000 - 2000,
        y: 260 + rand() * 1250 + layer * 90,
        w: (140 + rand() * 420) * (1 + layer * 0.5),
        h: (40 + rand() * 90) * (1 + layer * 0.35),
        layer,
        parallax: [0.18, 0.36, 0.62][layer],
        drift: (0.4 + rand() * 0.9) * (layer + 1),
        seed: rand() * 1000,
        puffs: 5 + Math.floor(rand() * 4),
      });
    }

    this.stars = [];
    if (this.palette.stars) {
      for (let i = 0; i < 190; i++) {
        this.stars.push({ x: rand(), y: rand(), r: rand() * 1.3 + 0.3, tw: rand() * TAU });
      }
    }

    this.rainDrops = [];
    if (this.weather.rain > 0) {
      for (let i = 0; i < Math.round(360 * this.weather.rain); i++) {
        this.rainDrops.push({ x: rand(), y: rand(), len: 12 + rand() * 22, sp: 900 + rand() * 700 });
      }
    }
  }

  update(dt) {
    this.time += dt;
    const w = this.weather.wind;
    for (const c of this.clouds) {
      c.x -= w * c.drift * dt * 0.35;
      if (c.x < -3000) c.x += 19000;
    }
  }

  /** Sea surface height at a given world x -- gentle swell, purely cosmetic. */
  waveHeight(x) {
    const w = this.weather.wind / 60;
    return (
      Math.sin(x * 0.0035 + this.time * 0.9) * 3.2 * w +
      Math.sin(x * 0.011 - this.time * 1.7) * 1.6 * w +
      this.noise(x * 0.002 + this.time * 0.15) * 2.4 * w
    );
  }

  // ------------------------------------------------------------------ sky

  drawSky(ctx, camera) {
    const { viewW: W, viewH: H } = camera;
    const p = this.palette;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // The gradient is anchored to the horizon so climbing darkens the sky.
    const horizonY = camera.toScreen(0, 0).y;
    const skyTopY = horizonY - 2600 * camera.scale;

    const g = ctx.createLinearGradient(0, skyTopY, 0, horizonY);
    g.addColorStop(0, p.skyTop);
    g.addColorStop(0.45, p.skyMid);
    g.addColorStop(0.82, p.skyLow);
    g.addColorStop(1, p.skyHorizon);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, Math.max(0, Math.min(H, horizonY)));

    // Above the gradient's top the sky is simply the deepest tone.
    if (skyTopY > 0) {
      ctx.fillStyle = p.skyTop;
      ctx.fillRect(0, 0, W, Math.min(H, skyTopY));
    }

    if (this.stars.length) this._drawStars(ctx, camera, horizonY);
    this._drawSun(ctx, camera, horizonY);
    this._drawClouds(ctx, camera);

    if (this.weather.overcast > 0) {
      ctx.fillStyle = `rgba(24,32,48,${this.weather.overcast * 0.45})`;
      ctx.fillRect(0, 0, W, Math.max(0, Math.min(H, horizonY)));
    }
  }

  _drawStars(ctx, camera, horizonY) {
    const { viewW: W } = camera;
    const visible = Math.min(horizonY, camera.viewH);
    if (visible <= 0) return;
    ctx.save();
    for (const s of this.stars) {
      // Slow parallax keeps the starfield from feeling painted on.
      const sx = ((s.x * W - camera.x * 0.04) % W + W) % W;
      const sy = s.y * visible * 0.85;
      const tw = 0.55 + 0.45 * Math.sin(this.time * 1.7 + s.tw);
      ctx.fillStyle = `rgba(226,238,255,${tw * 0.9})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawSun(ctx, camera, horizonY) {
    const { viewW: W, viewH: H } = camera;
    const p = this.palette;
    const sx = W * p.sunX;
    // The sun drifts slightly with altitude but never leaves the sky.
    const sy = clamp(horizonY - (H * p.sunY) + camera.y * camera.scale * 0.06, -200, H);
    const r = p.moon ? 34 : 46;

    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 7);
    glow.addColorStop(0, p.sunGlow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 7, 0, TAU);
    ctx.fill();

    ctx.fillStyle = p.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fill();

    if (p.moon) {
      // Bite a crescent out of the disc.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(sx + r * 0.42, sy - r * 0.22, r * 0.92, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    this._sun = { x: sx, y: sy };
  }

  _drawClouds(ctx, camera) {
    const { viewW: W } = camera;
    const p = this.palette;
    ctx.save();
    for (const c of this.clouds) {
      const sx = (c.x - camera.x * c.parallax) * camera.scale + W / 2;
      const sy = camera.toScreen(0, c.y).y + camera.y * camera.scale * (1 - c.parallax);
      const w = c.w * camera.scale;
      const h = c.h * camera.scale;
      if (sx + w < -200 || sx - w > W + 200) continue;
      if (sy + h < -200 || sy - h > camera.viewH + 200) continue;

      const alpha = this.weather.cloudAlpha * lerp(0.5, 1, c.layer / 2);
      const grd = ctx.createLinearGradient(0, sy - h, 0, sy + h);
      grd.addColorStop(0, p.cloud);
      grd.addColorStop(1, p.cloudDark);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grd;

      // Lay the puffs out so neighbours overlap, otherwise a cloud reads as a
      // row of separate discs rather than one mass.
      // Cap each puff against the cloud's own width, or a short cloud built
      // from tall puffs renders as one enormous perfect circle.
      const maxR = w / Math.max(2.2, c.puffs * 0.75);
      const radii = [];
      for (let i = 0; i < c.puffs; i++) {
        const t = c.puffs === 1 ? 0.5 : i / (c.puffs - 1);
        const bump = Math.sin(t * Math.PI) * 0.7 + 0.35;
        radii.push(Math.min(maxR, h * bump * (0.85 + 0.35 * Math.sin(c.seed + i * 2.1))));
      }
      const inset = Math.max(radii[0], radii[radii.length - 1]) * 0.7;
      const usable = Math.max(0, w - inset * 2);

      ctx.beginPath();
      for (let i = 0; i < c.puffs; i++) {
        const t = c.puffs === 1 ? 0.5 : i / (c.puffs - 1);
        const px = sx - usable / 2 + usable * t;
        // Ride the puffs along a gentle arc so the top is not a flat line.
        const py = sy - Math.sin(t * Math.PI) * h * 0.18;
        ctx.moveTo(px + radii[i], py);
        ctx.arc(px, py, radii[i], 0, TAU);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawRain(ctx, camera) {
    if (!this.rainDrops.length) return;
    const { viewW: W, viewH: H } = camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.strokeStyle = `rgba(180,210,235,${0.3 * this.weather.rain})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const slant = this.weather.wind * 0.012;
    for (const d of this.rainDrops) {
      const y = (d.y * H + this.time * d.sp) % H;
      const x = (d.x * W - this.time * d.sp * slant) % W;
      const px = (x + W) % W;
      ctx.moveTo(px, y);
      ctx.lineTo(px + d.len * slant, y + d.len);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------ sea

  /** Called with the camera transform installed (world space, y-up). */
  drawSea(ctx, camera) {
    const p = this.palette;
    const b = camera.bounds(120);
    if (b.bottom > 8) return; // sea entirely below the view

    const top = 8;
    const bottom = Math.min(b.bottom, -40);
    const left = b.left;
    const right = b.right;

    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, p.seaHigh);
    g.addColorStop(0.18, p.seaMid);
    g.addColorStop(1, p.seaDeep);
    ctx.fillStyle = g;
    ctx.fillRect(left, bottom, right - left, top - bottom);

    // Sun glitter: a bright band that tracks the light's horizontal position.
    if (this._sun) {
      const glitterX = camera.x + (this._sun.x - camera.viewW / 2) / camera.scale;
      const gg = ctx.createRadialGradient(glitterX, 0, 0, glitterX, 0, 900);
      gg.addColorStop(0, 'rgba(255,240,200,0.20)');
      gg.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = gg;
      ctx.fillRect(left, -300, right - left, 320);
    }

    this._drawWaves(ctx, camera, left, right);

    // Horizon haze softens the join between sea and sky.
    const hz = ctx.createLinearGradient(0, 42, 0, -30);
    hz.addColorStop(0, 'rgba(0,0,0,0)');
    hz.addColorStop(0.5, p.haze);
    hz.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hz;
    ctx.fillRect(left, -30, right - left, 72);
  }

  _drawWaves(ctx, camera, left, right) {
    const p = this.palette;
    const step = 26 / Math.max(0.35, camera.scale);
    const rows = 7;
    ctx.save();
    ctx.lineCap = 'round';
    for (let r = 0; r < rows; r++) {
      const depth = r / rows;
      const y = -8 - depth * depth * 210;
      const amp = lerp(4.5, 1.2, depth) * (this.weather.wind / 55);
      ctx.strokeStyle = p.foam;
      ctx.globalAlpha = lerp(0.30, 0.05, depth);
      ctx.lineWidth = lerp(2.2, 0.8, depth);
      ctx.beginPath();
      const phase = this.time * lerp(1.6, 0.5, depth) + r * 1.9;
      for (let x = left; x < right; x += step) {
        const yy = y + Math.sin(x * lerp(0.012, 0.004, depth) + phase) * amp
                     + this.noise(x * 0.004 + r) * amp * 0.6;
        if (x === left) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** Full-screen colour grade applied after the world is drawn. */
  drawGrade(ctx, camera) {
    const { viewW: W, viewH: H } = camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const p = this.palette;

    if (p.ambient !== 'rgba(255,255,255,0.0)') {
      ctx.fillStyle = p.ambient;
      ctx.fillRect(0, 0, W, H);
    }

    // Vignette.
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    if (camera.flash > 0) {
      ctx.globalAlpha = clamp(camera.flash, 0, 1) * 0.28;
      ctx.fillStyle = camera.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }
}

/** Distant islands on the horizon; pure decoration, drawn in world space. */
export class HorizonIslands {
  constructor(seed = 1) {
    const rand = mulberry32(seed * 104729 + 7);
    this.shapes = [];
    for (let i = 0; i < 7; i++) {
      const pts = [];
      const w = 400 + rand() * 900;
      const h = 40 + rand() * 90;
      const n = 8;
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        pts.push({ x: (t - 0.5) * w, y: Math.sin(t * Math.PI) * h * (0.6 + rand() * 0.7) });
      }
      this.shapes.push({ x: rand() * 15000 - 1000, pts, parallax: 0.72 + rand() * 0.1 });
    }
  }

  draw(ctx, camera, palette) {
    ctx.save();
    ctx.fillStyle = palette.haze;
    ctx.globalAlpha = 0.55;
    for (const s of this.shapes) {
      const ox = s.x - camera.x * (1 - s.parallax);
      ctx.beginPath();
      ctx.moveTo(ox + s.pts[0].x, 0);
      for (const p of s.pts) ctx.lineTo(ox + p.x, p.y);
      ctx.lineTo(ox + s.pts[s.pts.length - 1].x, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
