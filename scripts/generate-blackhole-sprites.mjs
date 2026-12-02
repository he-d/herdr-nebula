#!/usr/bin/env node
// Art for the black hole effect (mods/nebula-blackhole), rendered with the wallpaper generator.
//
//   node scripts/generate-blackhole-sprites.mjs [--seed 20261127] [--out <dir>] [--only sheet|stars|flash]
//                                               [--flat <file.png>]
//
// --flat also writes the sheet over the wallpaper's darkest colour, without alpha, to look at.
//
// Writes into mods/nebula-blackhole/:
//   collapse.png  a sheet of SHEET.frames square cells (RGBA): the wallpaper's galaxy turning
//                 counterclockwise in its own plane, winding up, shrinking and becoming a
//                 ray-traced black hole with a spinning accretion disk. Each frame is what
//                 frameParams(u) in effect.js says, so the mod's motion and the art agree.
//   stars.png     the galaxy wallpaper without its galaxy: same backdrop, same stars.
//   flash.png     a soft round glow (RGBA), for the flash when the hole collapses.
// No dependencies; a seeded PRNG makes reruns byte-identical.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GALAXY, PALETTE, clamp, mix3, smoothstep, tonemap, quantize, encodePNG, renderGalaxy, renderBlackHole } from './generate-backgrounds.mjs';
import { SHEET, STARS, FLASH, GALAXY as PLACE, frameParams } from '../mods/nebula-blackhole/effect.js';

const SUPER = 2; // each cell is rendered this many times larger, then averaged down

// One frame as float RGBA (straight alpha), cell x cell.
function renderFrame(u, seed) {
  const f = frameParams(u);
  const n = SHEET.cell * SUPER;
  // A cell shows PLACE.span wallpaper heights; the galaxy's radius is GALAXY.radius of one.
  const radiusPx = (n * GALAXY.radius) / PLACE.span;
  const hot = mix3(PALETTE.carpYellow, PALETTE.surimiOrange, 0.35);
  const warm = smoothstep(0.3, 0.75, u);
  // Plane coordinates: v points down the screen, so a counterclockwise turn lowers the angle.
  const turn = (r) => f.phi + f.wind / (r + 0.25);
  const warp = {
    // where the light at (u, v) came from
    inverse(a, b, out) {
      const r = Math.hypot(a, b) / f.scale, th = Math.atan2(b, a) + turn(r);
      out[0] = r * Math.cos(th);
      out[1] = r * Math.sin(th);
    },
    // where a star cluster at (u, v) is now
    forward(a, b, out) {
      const r = Math.hypot(a, b), th = Math.atan2(b, a) - turn(r);
      out[0] = r * f.scale * Math.cos(th);
      out[1] = r * f.scale * Math.sin(th);
    },
  };
  const fade = 1 - 0.9 * smoothstep(0.62, 0.92, u);
  const light = renderGalaxy(n, n, seed, {
    centerX: 0.5, centerY: 0.5, radiusPx, tilt: f.tilt, backdrop: false, stars: false, warp,
    // The collapsing galaxy heats up: blue arms turn to the disk's yellow and orange.
    tint: (c) => mix3(c, hot, 0.85 * warm),
    // Squeezed into less room, the same light is brighter.
    gain: fade * (1 + 1.4 * smoothstep(0.3, 0.7, u)),
    minSigma: 0.55 * SUPER,
  });
  const trans = new Float32Array(n * n).fill(1);
  let hole = null;
  if (f.shadow * n >= 1.5) {
    hole = renderBlackHole(n, n, seed, {
      centerX: 0.5, centerY: 0.5, shadowPx: f.shadow * n, inclination: f.incline, roll: GALAXY.rotation,
      diskOuter: 8, diskBrightness: f.glow, ringBrightness: 0.75 * Math.min(1, f.glow), spin: f.spin, scene: false, trans,
    });
  }
  const cell = SHEET.cell, out = new Float32Array(cell * cell * 4);
  for (let y = 0; y < cell; y++) {
    for (let x = 0; x < cell; x++) {
      let r = 0, g = 0, b = 0, block = 0;
      for (let sy = 0; sy < SUPER; sy++) {
        for (let sx = 0; sx < SUPER; sx++) {
          const j = (y * SUPER + sy) * n + x * SUPER + sx, i = j * 3;
          // The hole stands in front of the galaxy: its shadow and disk hide what is behind.
          const T = 1 - (1 - trans[j]) * f.morph;
          r += light.d[i] * T + (hole ? hole.d[i] : 0);
          g += light.d[i + 1] * T + (hole ? hole.d[i + 1] : 0);
          b += light.d[i + 2] * T + (hole ? hole.d[i + 2] : 0);
          block += 1 - T;
        }
      }
      const k = 1 / (SUPER * SUPER);
      r = tonemap(r * k); g = tonemap(g * k); b = tonemap(b * k); block *= k;
      // Light adds to what is behind the sprite; the shadow covers it. Fade out at the cell's rim.
      const d = Math.hypot(x + 0.5 - cell / 2, y + 0.5 - cell / 2) / (cell / 2);
      const rim = 1 - smoothstep(0.86, 1, d);
      const a = clamp(Math.max(Math.max(r, g, b) * 1.7, block), 0, 1) * rim;
      const o = (y * cell + x) * 4;
      if (a > 0) {
        out[o] = Math.min(1, (r * rim) / a);
        out[o + 1] = Math.min(1, (g * rim) / a);
        out[o + 2] = Math.min(1, (b * rim) / a);
      }
      out[o + 3] = a;
    }
  }
  return out;
}

function renderSheet(seed, flat) {
  const { cols, rows, cell, frames } = SHEET;
  const w = cols * cell, h = rows * cell, rgba = new Uint8Array(w * h * 4);
  for (let k = 0; k < frames; k++) {
    const frame = renderFrame(k / (frames - 1), seed);
    const ox = (k % cols) * cell, oy = Math.floor(k / cols) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const i = (y * cell + x) * 4, o = ((oy + y) * w + ox + x) * 4;
        const a = Math.round(frame[i + 3] * 255);
        // Fully transparent pixels stay black: it compresses better and nothing shows.
        for (let c = 0; c < 3; c++) rgba[o + c] = a ? Math.round(frame[i + c] * 255) : 0;
        rgba[o + 3] = a;
      }
    }
    process.stdout.write(`\rframe ${k + 1}/${frames}`);
  }
  process.stdout.write('\n');
  if (flat) {
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const a = rgba[i * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(rgba[i * 4 + c] * a + PALETTE.ink0[c] * 255 * (1 - a));
    }
    writeFileSync(flat, encodePNG(w, h, rgb));
  }
  return encodePNG(w, h, rgba, 4);
}

function renderStars(seed) {
  const { width, height } = STARS;
  const { rgb } = quantize(renderGalaxy(width, height, seed, { galaxy: false }));
  return encodePNG(width, height, rgb);
}

// A warm white core with a wide halo, fading to nothing at the rim.
function renderFlash() {
  const n = FLASH.size, rgba = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const a = clamp(Math.exp(-d * d / 0.018) + 0.55 * Math.exp(-d * d / 0.16), 0, 1) * (1 - smoothstep(0.75, 1, d));
      const white = Math.exp(-d * d / 0.05);
      const c = mix3(PALETTE.carpYellow, [1, 0.98, 0.92], white);
      const o = (y * n + x) * 4;
      for (let k = 0; k < 3; k++) rgba[o + k] = a > 0 ? Math.round(c[k] * 255) : 0;
      rgba[o + 3] = Math.round(a * 255);
    }
  }
  return encodePNG(n, n, rgba, 4);
}

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const m = /^--([a-z]+)(?:=(.*))?$/.exec(process.argv[i]);
  if (!m) throw new Error(`Unknown argument: ${process.argv[i]}`);
  args[m[1]] = m[2] !== undefined ? m[2] : process.argv[++i];
}
const seed = parseInt(args.seed ?? '20261127', 10);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = args.out ? resolve(args.out) : join(repoRoot, 'mods', 'nebula-blackhole');
mkdirSync(outDir, { recursive: true });
for (const [key, path, render] of [['sheet', SHEET.file, renderSheet], ['stars', STARS.file, renderStars], ['flash', FLASH.file, renderFlash]]) {
  if (args.only && args.only !== key) continue;
  const t0 = performance.now();
  const png = render(seed, args.flat ? resolve(args.flat) : null);
  const target = join(outDir, path.split('/').pop());
  writeFileSync(target, png);
  console.log(`${target}  ${(png.length / 1048576).toFixed(2)} MB  ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
