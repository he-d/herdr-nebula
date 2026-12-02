#!/usr/bin/env node
// Procedural wallpaper generator for the "nebula" layout (Kanagawa palette).
//
//   node scripts/generate-backgrounds.mjs [--width 1920] [--height 1080]
//                                         [--seed 20261127] [--out <dir>]
//                                         [--only galaxy|blackhole]
//
// Writes backgrounds/nebula/1-spiral-galaxy.png and 2-black-hole.png.
// No dependencies, no input images: every pixel is computed here, and the PNG
// container is written by hand (zlib from Node core only). A seeded PRNG makes
// reruns byte-identical.

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---------------------------------------------------------------- parameters
// The values a person would most likely tweak live here.

export const PALETTE = {
  ink0: hex('#0d0d14'), // darkest background
  ink1: hex('#1f1f28'), // sumiInk, lightest background
  crystalBlue: hex('#7e9cd8'),
  lightBlue: hex('#7fb4ca'),
  oniViolet: hex('#957fb8'),
  springViolet: hex('#938aa9'),
  fujiWhite: hex('#dcd7ba'),
  carpYellow: hex('#e6c384'),
  boatYellow: hex('#c0a36e'),
  surimiOrange: hex('#ffa066'),
};

export const GALAXY = {
  centerX: 0.63, // fraction of width
  centerY: 0.5, // fraction of height
  radius: 0.5, // semi-major axis, fraction of height
  tilt: 0.6, // minor/major axis ratio (1 = face-on)
  rotation: -24, // degrees
  pitch: 17, // arm pitch angle in degrees (smaller = tighter winding)
  brightness: 0.8, // arm gain
  coreBrightness: 0.8,
  clusterCount: 2200, // star clusters along the arms
  starCount: 1500, // background stars (at 1920x1080, scales with area)
  nebulaStrength: 0.08,
};

export const BLACKHOLE = {
  centerX: 0.66,
  centerY: 0.5,
  shadowRadius: 0.095, // apparent shadow radius, fraction of height
  inclination: 8, // camera elevation above the disk plane, degrees
  roll: -9, // rotation of the whole system in the image, degrees
  diskOuter: 12, // disk outer radius in Schwarzschild radii
  diskBrightness: 1.0,
  ringBrightness: 0.75, // photon ring
  starCount: 1300,
  lensStrength: 1.5, // Einstein radius of the star lensing, in shadow radii
  nebulaStrength: 0.03,
};

// --------------------------------------------------------------------- utils

export function hex(s) {
  const n = parseInt(s.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const mix = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export function mix3(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

// Seeded value noise (2D / 3D) and fBm.
export function makeNoise(seed) {
  const s = seed | 0;
  const h2 = (x, y) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ s;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  };
  const h3 = (x, y, z) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ s;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const n2 = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = fade(x - ix), fy = fade(y - iy);
    const a = h2(ix, iy), b = h2(ix + 1, iy), c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
  };
  const n3 = (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
    const l = (a, b, t) => a + (b - a) * t;
    const z0 = l(l(h3(ix, iy, iz), h3(ix + 1, iy, iz), fx), l(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), fx), fy);
    const z1 = l(l(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), fx), l(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), fx), fy);
    return l(z0, z1, fz);
  };
  const fbm2 = (x, y, oct) => {
    let sum = 0, amp = 0.5, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * n2(x, y);
      norm += amp;
      x = x * 2.03 + 17.3;
      y = y * 2.03 - 9.1;
      amp *= 0.5;
    }
    return sum / norm;
  };
  const fbm3 = (x, y, z, oct) => {
    let sum = 0, amp = 0.5, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * n3(x, y, z);
      norm += amp;
      x = x * 2.03 + 17.3;
      y = y * 2.03 - 9.1;
      z = z * 2.03 + 4.7;
      amp *= 0.5;
    }
    return sum / norm;
  };
  return { n2, n3, fbm2, fbm3 };
}

// Float RGB image helpers -----------------------------------------------------

export function newImage(w, h) {
  return { w, h, d: new Float32Array(w * h * 3) };
}

// Anti-aliased (optionally elliptical) gaussian splat, additive.
// (tx, ty) is the unit direction of the long axis with sigma `st`; `sr` is the
// sigma across it.
export function splat(img, x, y, st, sr, tx, ty, col, amp) {
  const { w, h, d } = img;
  const rad = Math.ceil(Math.max(st, sr) * 3.2) + 1;
  const x0 = Math.max(0, Math.floor(x - rad)), x1 = Math.min(w - 1, Math.ceil(x + rad));
  const y0 = Math.max(0, Math.floor(y - rad)), y1 = Math.min(h - 1, Math.ceil(y + rad));
  const it = 0.5 / (st * st), ir = 0.5 / (sr * sr);
  const r = col[0] * amp, g = col[1] * amp, b = col[2] * amp;
  for (let py = y0; py <= y1; py++) {
    const dy = py + 0.5 - y;
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - x;
      const a = dx * tx + dy * ty, c = -dx * ty + dy * tx;
      const e = a * a * it + c * c * ir;
      if (e > 6) continue;
      const k = Math.exp(-e);
      const i = (py * w + px) * 3;
      d[i] += r * k;
      d[i + 1] += g * k;
      d[i + 2] += b * k;
    }
  }
}

export function star(img, x, y, sigma, col, amp) {
  splat(img, x, y, sigma, sigma, 1, 0, col, amp);
}

// Soft glow: downsample, blur (3 box passes ~ gaussian), bilinear upsample, add.
export function bloom(src, dst, ds, rad, strength) {
  const { w, h } = src;
  const dw = Math.ceil(w / ds), dh = Math.ceil(h / ds);
  let a = new Float32Array(dw * dh * 3);
  const cnt = new Float32Array(dw * dh);
  for (let y = 0; y < h; y++) {
    const yy = (y / ds) | 0;
    for (let x = 0; x < w; x++) {
      const j = yy * dw + ((x / ds) | 0), i = (y * w + x) * 3;
      a[j * 3] += src.d[i];
      a[j * 3 + 1] += src.d[i + 1];
      a[j * 3 + 2] += src.d[i + 2];
      cnt[j]++;
    }
  }
  for (let j = 0; j < dw * dh; j++) {
    a[j * 3] /= cnt[j];
    a[j * 3 + 1] /= cnt[j];
    a[j * 3 + 2] /= cnt[j];
  }
  let b = new Float32Array(a.length);
  const pass = (from, to, n, lines, stepN, stepL) => {
    // blur along an axis of length n, for `lines` lines
    const win = 2 * rad + 1;
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 3; c++) {
        const base = l * stepL + c;
        let sum = 0;
        for (let k = -rad; k <= rad; k++) sum += from[base + clamp(k, 0, n - 1) * stepN];
        for (let k = 0; k < n; k++) {
          to[base + k * stepN] = sum / win;
          sum += from[base + Math.min(n - 1, k + rad + 1) * stepN] - from[base + Math.max(0, k - rad) * stepN];
        }
      }
    }
  };
  for (let p = 0; p < 3; p++) {
    pass(a, b, dw, dh, 3, dw * 3); // horizontal
    pass(b, a, dh, dw, dw * 3, 3); // vertical
  }
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / ds - 0.5, 0, dh - 1);
    const y0 = Math.floor(fy), y1 = Math.min(dh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp((x + 0.5) / ds - 0.5, 0, dw - 1);
      const x0 = Math.floor(fx), x1 = Math.min(dw - 1, x0 + 1), tx = fx - x0;
      const i = (y * w + x) * 3;
      const i00 = (y0 * dw + x0) * 3, i10 = (y0 * dw + x1) * 3, i01 = (y1 * dw + x0) * 3, i11 = (y1 * dw + x1) * 3;
      for (let c = 0; c < 3; c++) {
        const top = a[i00 + c] + (a[i10 + c] - a[i00 + c]) * tx;
        const bot = a[i01 + c] + (a[i11 + c] - a[i01 + c]) * tx;
        dst.d[i + c] += (top + (bot - top) * ty) * strength;
      }
    }
  }
}

// Soft shoulder so highlights roll off instead of clipping.
export function tonemap(x) {
  if (x <= 0) return 0;
  return x < 0.55 ? x : 0.55 + 0.45 * (1 - Math.exp(-(x - 0.55) / 0.45));
}

// Float image -> 8-bit RGB with 1-LSB ordered dither (kills banding, and its
// regular pattern compresses far better than random noise).
export function quantize(img) {
  const { w, h, d } = img;
  const bayer = new Float32Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let v = 0;
      for (let bit = 0; bit < 3; bit++) {
        const xb = (x >> bit) & 1, yb = (y >> bit) & 1;
        v = (v << 2) | ((xb ^ yb) << 1) | yb;
      }
      // bit-reverse the pair order
      const r = ((v & 3) << 4) | (v & 12) | ((v >> 4) & 3);
      bayer[y * 8 + x] = (r + 0.5) / 64;
    }
  }
  const out = new Uint8Array(w * h * 3);
  let luma = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const r = clamp(Math.floor(tonemap(d[i]) * 255 + bayer[(y & 7) * 8 + (x & 7)]), 0, 255);
      const g = clamp(Math.floor(tonemap(d[i + 1]) * 255 + bayer[((y + 5) & 7) * 8 + ((x + 3) & 7)]), 0, 255);
      const b = clamp(Math.floor(tonemap(d[i + 2]) * 255 + bayer[((y + 2) & 7) * 8 + ((x + 6) & 7)]), 0, 255);
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      luma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }
  return { rgb: out, meanLuma: luma / (w * h * 255) };
}

// PNG writer --------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data.buffer, data.byteOffset, data.length).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// 8-bit RGB (bpp 3) or RGBA (bpp 4), adaptive per-row filter (minimum sum of absolute differences).
export function encodePNG(w, h, rgb, bpp = 3) {
  const stride = w * bpp;
  const raw = new Uint8Array((stride + 1) * h);
  const cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  const zero = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const cur = rgb.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? rgb.subarray((y - 1) * stride, y * stride) : zero;
    const sums = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const x = cur[i], a = i >= bpp ? cur[i - bpp] : 0, b = up[i], c = i >= bpp ? up[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const v = [x, (x - a) & 255, (x - b) & 255, (x - ((a + b) >> 1)) & 255, (x - paeth) & 255];
      for (let f = 0; f < 5; f++) {
        cand[f][i] = v[f];
        sums[f] += v[f] < 128 ? v[f] : 256 - v[f];
      }
    }
    let best = 0;
    for (let f = 1; f < 5; f++) if (sums[f] < sums[best]) best = f;
    raw[y * (stride + 1)] = best;
    raw.set(cand[best], y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = bpp === 4 ? 6 : 2; // colour type: RGB or RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shared scene parts ---------------------------------------------------------

// Dark sumiInk backdrop with a faint lift around the subject plus nebulosity.
export function paintBackdrop(img, noise, cx, cy, tintA, tintB, nebulaStrength) {
  const { w, h, d } = img;
  const P = PALETTE;
  const f = 1 / (0.42 * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / h, dy = (y - cy) / h;
      const fall = Math.exp(-(dx * dx + dy * dy) / 0.55);
      const n = noise.fbm2(x * f * 0.7 + 3.1, y * f * 0.7 + 8.7, 4);
      const g = clamp(0.05 + 0.3 * fall + 0.45 * (n - 0.45), 0, 0.55);
      let r = mix(P.ink0[0], P.ink1[0], g), gg = mix(P.ink0[1], P.ink1[1], g), b = mix(P.ink0[2], P.ink1[2], g);
      const m = noise.fbm2(x * f + 31.7, y * f - 12.4, 5);
      const neb = Math.pow(smoothstep(0.42, 0.78, m), 1.6) * nebulaStrength * (0.45 + 0.55 * fall);
      const t = smoothstep(0.35, 0.65, noise.fbm2(x * f * 0.6 - 5.5, y * f * 0.6 + 21.9, 3));
      r += mix(tintA[0], tintB[0], t) * neb;
      gg += mix(tintA[1], tintB[1], t) * neb;
      b += mix(tintA[2], tintB[2], t) * neb;
      const i = (y * w + x) * 3;
      d[i] = r;
      d[i + 1] = gg;
      d[i + 2] = b;
    }
  }
}

// ------------------------------------------------------------- spiral galaxy

// `opt` (all optional) is for scripts/generate-blackhole-sprites.mjs; without it this is the wallpaper.
//   centerX, centerY (fractions), radiusPx: where and how big
//   tilt: minor/major axis ratio
//   backdrop, stars, galaxy: false leaves that part out (the random numbers are still drawn,
//     so what remains is pixel for pixel where the wallpaper has it)
//   warp: { inverse(u, v, out), forward(u, v, out) } moves the galaxy in its own plane
//   tint(color, r): recolours the galaxy's light; gain: its brightness
//   minSigma: smallest star cluster in px (small renders would lose them between pixels)
export function renderGalaxy(w, h, seed, opt = {}) {
  const P = PALETTE, G = { ...GALAXY, ...(opt.tilt ? { tilt: opt.tilt } : {}) };
  const s = opt.radiusPx ? opt.radiusPx / (GALAXY.radius * 1080) : h / 1080;
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const noise = makeNoise(seed ^ 0x51ed270b);
  const bg = newImage(w, h);
  const fg = newImage(w, h); // galaxy + stars (gets the glow pass)
  const cx = (opt.centerX ?? G.centerX) * w, cy = (opt.centerY ?? G.centerY) * h, R = opt.radiusPx ?? G.radius * h;
  const rot = (G.rotation * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
  const B = 1 / Math.tan((G.pitch * Math.PI) / 180);

  if (opt.backdrop !== false) paintBackdrop(bg, noise, cx, cy, P.oniViolet, P.crystalBlue, G.nebulaStrength);
  const gain = opt.gain ?? 1, tw = [0, 0];

  // Galaxy brightness model in normalised disk-plane coordinates (r = 1 is the
  // visible edge). Returns arm/dust terms so the cluster sampler can reuse it.
  const o = { I: 0, bulge: 0, arm: 0, ridge: 0, dust: 0, r: 0 };
  const field = (u, v) => {
    const r = Math.hypot(u, v);
    o.r = r;
    const th = Math.atan2(v, u);
    const warp = (noise.fbm2(u * 2.1 + 11.3, v * 2.1 - 7.9, 3) - 0.5) * 1.7;
    const ph = th - B * Math.log(r + 0.03) + warp;
    const a2 = 0.5 + 0.5 * Math.cos(2 * ph);
    const a4 = 0.5 + 0.5 * Math.cos(4 * ph + 1.3);
    const open = smoothstep(0.03, 0.2, r);
    const arm = (Math.pow(a2, 2.4) * 0.9 + Math.pow(a4, 5) * 0.22 * smoothstep(0.25, 0.6, r)) * open;
    const lane = Math.pow(0.5 + 0.5 * Math.cos(2 * ph + 1.05), 5);
    const rough = noise.fbm2(u * 9.5 + 2.2, v * 9.5 + 5.1, 4);
    const dust = lane * smoothstep(0.3, 0.62, rough) * smoothstep(0.07, 0.2, r) * (1 - smoothstep(0.75, 1.1, r));
    const clump = 0.5 + 1.0 * noise.fbm2(u * 6.5 - 3.3, v * 6.5 + 14.2, 4);
    const radial = Math.exp(-r / 0.42) * (1 - smoothstep(0.8, 1.35, r));
    o.arm = arm;
    o.ridge = Math.pow(a2, 4) * open;
    o.dust = dust;
    o.I = radial * (0.14 + 1.3 * arm * clump) * (1 - 0.82 * dust);
    o.bulge = 0.85 * Math.exp(-(r * r) / (0.07 * 0.07)) + 0.3 * Math.exp(-r / 0.085);
  };

  for (let y = 0; y < h && opt.galaxy !== false; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      let u = (dx * cr + dy * sr) / R, v = (-dx * sr + dy * cr) / (R * G.tilt);
      if (opt.warp) { opt.warp.inverse(u, v, tw); u = tw[0]; v = tw[1]; }
      if (u * u + v * v > 2.0) continue;
      field(u, v);
      const cn = noise.fbm2(u * 2.6 + 40.1, v * 2.6 + 9.3, 3);
      let c = mix3(P.crystalBlue, P.oniViolet, smoothstep(0.34, 0.56, cn));
      c = mix3(c, P.lightBlue, 0.75 * o.ridge * (1 - smoothstep(0.15, 0.75, o.r)));
      c = mix3(c, P.springViolet, 0.55 * smoothstep(0.55, 1.1, o.r));
      if (opt.tint) c = opt.tint(c, o.r);
      const I = o.I * G.brightness * gain, bu = o.bulge * G.coreBrightness * gain;
      const i = (y * w + x) * 3;
      // the bulge shifts from warm white in the middle to a bluer rim
      const warm = Math.exp(-o.r / 0.12);
      fg.d[i] = c[0] * I + mix(P.lightBlue[0], P.fujiWhite[0], warm) * bu;
      fg.d[i + 1] = c[1] * I + mix(P.lightBlue[1], P.fujiWhite[1], warm) * bu;
      fg.d[i + 2] = c[2] * I + mix(P.lightBlue[2], P.fujiWhite[2], warm) * bu;
    }
  }

  // Star clusters, rejection-sampled from the arm density.
  const clusterCols = [
    mix3(P.lightBlue, [1, 1, 1], 0.45),
    mix3(P.crystalBlue, [1, 1, 1], 0.35),
    mix3(P.oniViolet, [1, 1, 1], 0.3),
    P.fujiWhite,
  ];
  let placed = 0, guard = 0;
  while (placed < G.clusterCount && guard++ < G.clusterCount * 60) {
    const r = -Math.log(1 - rng() * 0.97) * 0.3;
    const th = rng() * Math.PI * 2;
    const pick = rng(), m = rng(), cpick = rng(), jx = rng(), jy = rng();
    if (r > 1.15) continue;
    let u = r * Math.cos(th), v = r * Math.sin(th);
    field(u, v);
    if (pick > Math.pow(o.arm, 1.4) * (1 - 0.9 * o.dust) + 0.04) continue;
    if (opt.warp) { opt.warp.forward(u, v, tw); u = tw[0]; v = tw[1]; }
    const px = u * R, py = v * R * G.tilt;
    const sx = cx + px * cr - py * sr + (jx - 0.5) * 2, sy = cy + px * sr + py * cr + (jy - 0.5) * 2;
    const col = clusterCols[cpick < 0.42 ? 0 : cpick < 0.72 ? 1 : cpick < 0.92 ? 2 : 3];
    const b = m * m;
    const halo = b > 0.72 ? [rng(), rng()] : null;
    placed++;
    if (opt.galaxy === false) continue;
    // A cluster narrower than minSigma is drawn that wide and dimmer, keeping its light.
    const sig = (0.55 + 0.7 * b) * s, wide = Math.max(sig, opt.minSigma ?? 0);
    star(fg, sx, sy, wide, opt.tint ? opt.tint(col, r) : col, (0.08 + 0.36 * b) * gain * (sig / wide) * (sig / wide));
    if (halo) star(fg, sx, sy, (3 + 4 * halo[0]) * s, mix3(P.oniViolet, P.crystalBlue, halo[1]), 0.07 * gain);
  }

  // Background stars.
  const starCols = [P.fujiWhite, [0.92, 0.94, 1], mix3(P.crystalBlue, [1, 1, 1], 0.4), mix3(P.oniViolet, [1, 1, 1], 0.35)];
  const nStars = Math.round((G.starCount * (w * h)) / (1920 * 1080));
  for (let k = 0; k < nStars; k++) {
    const x = rng() * w, y = rng() * h, m = Math.pow(rng(), 3.2), cp = rng(), gl = rng();
    const col = starCols[cp < 0.4 ? 0 : cp < 0.65 ? 1 : cp < 0.87 ? 2 : 3];
    if (opt.stars === false) continue;
    star(fg, x, y, (0.5 + 0.85 * m) * s, col, 0.1 + 0.8 * m);
    if (m > 0.8 && gl < 0.6) star(fg, x, y, (3 + 4 * m) * s, col, 0.03 + 0.05 * m);
  }

  // Glow: tight halo plus a wide, faint haze.
  bloom(fg, bg, 4, Math.max(1, Math.round(4 * s)), 0.22);
  bloom(fg, bg, 8, Math.max(1, Math.round(9 * s)), 0.16);
  for (let i = 0; i < bg.d.length; i++) bg.d[i] += fg.d[i];
  return bg;
}

// ---------------------------------------------------------------- black hole
// Photons are traced backwards through the Schwarzschild metric (units of the
// Schwarzschild radius), using d2x/dt2 = -1.5 h^2 x / r^5. Every time a ray
// pierces the equatorial plane inside the disk it picks up emission, so the
// lensed arc over/under the shadow and the photon ring fall out of the physics.

// `opt` (all optional) is for scripts/generate-blackhole-sprites.mjs; without it this is the wallpaper.
//   centerX, centerY, shadowPx, inclination, roll, diskOuter, diskBrightness: as in BLACKHOLE
//   spin: turns the disk's texture (radians); scene: false leaves out backdrop and stars
//   trans: a Float32Array(w * h) that receives how much of what is behind each pixel gets through
export function renderBlackHole(w, h, seed, opt = {}) {
  const P = PALETTE, H = { ...BLACKHOLE, ...opt };
  const s = h / 1080, spin = opt.spin ?? 0;
  const rng = mulberry32(seed ^ 0x3c6ef372);
  const noise = makeNoise(seed ^ 0x1b873593);
  const bg = newImage(w, h);
  const cx = H.centerX * w, cy = H.centerY * h;
  const shadowPx = opt.shadowPx ?? H.shadowRadius * h;
  const BCRIT = 2.598; // critical impact parameter = apparent shadow radius
  const S = shadowPx / BCRIT; // pixels per Schwarzschild radius
  const roll = (H.roll * Math.PI) / 180, cr = Math.cos(roll), sr = Math.sin(roll);
  const inc = (H.inclination * Math.PI) / 180;
  const fy = -Math.sin(inc), fz = Math.cos(inc); // view direction (0, fy, fz)
  const upY = Math.cos(inc), upZ = Math.sin(inc);
  const rout = H.diskOuter, rin = 2.4;
  const R0 = rout + 14; // rays start on this sphere

  if (opt.scene !== false) paintBackdrop(bg, noise, cx, cy, P.boatYellow, P.oniViolet, H.nebulaStrength);

  // Stars: mostly yellow, lensed around the hole (point-lens approximation):
  // pushed outwards and stretched tangentially close to the shadow.
  const starCols = [P.carpYellow, P.boatYellow, mix3(P.carpYellow, [1, 1, 1], 0.55), P.fujiWhite, mix3(P.surimiOrange, P.carpYellow, 0.5)];
  const thetaE = shadowPx * H.lensStrength;
  const nStars = Math.round((H.starCount * (w * h)) / (1920 * 1080));
  for (let k = 0; k < nStars && opt.scene !== false; k++) {
    const x = rng() * w, y = rng() * h, m = Math.pow(rng(), 3.2), cp = rng(), gl = rng();
    const col = starCols[cp < 0.46 ? 0 : cp < 0.74 ? 1 : cp < 0.86 ? 2 : cp < 0.94 ? 3 : 4];
    const bx = x - cx, by = y - cy, beta = Math.hypot(bx, by) + 1e-3;
    const root = Math.sqrt(beta * beta + 4 * thetaE * thetaE);
    const theta = 0.5 * (beta + root);
    const nx = bx / beta, ny = by / beta;
    const sx = cx + nx * theta, sy = cy + ny * theta;
    const stretch = Math.min(theta / beta, 3), squeeze = Math.max(0.5 * (1 + beta / root), 0.7);
    const sig = (0.5 + 0.85 * m) * s, amp = 0.1 + 0.8 * m;
    splat(bg, sx, sy, sig * stretch, sig * squeeze, -ny, nx, col, amp);
    if (m > 0.8 && gl < 0.6) star(bg, sx, sy, (3 + 4 * m) * s, col, 0.03 + 0.05 * m);
  }

  // Disk colour ramp: hot inner edge -> carpYellow -> boatYellow/orange -> ember.
  const hot = [1.0, 0.95, 0.82];
  const mid = mix3(P.boatYellow, P.surimiOrange, 0.4);
  const ember = [P.surimiOrange[0] * 0.75, P.surimiOrange[1] * 0.6, P.surimiOrange[2] * 0.5];
  const ramp = (t, out) => {
    let a, b, k;
    if (t < 0.1) { a = hot; b = P.carpYellow; k = t / 0.1; }
    else if (t < 0.42) { a = P.carpYellow; b = mid; k = (t - 0.1) / 0.32; }
    else { a = mid; b = ember; k = Math.min(1, (t - 0.42) / 0.58); }
    out[0] = mix(a[0], b[0], k);
    out[1] = mix(a[1], b[1], k);
    out[2] = mix(a[2], b[2], k);
  };

  const res = { r: 0, g: 0, b: 0, T: 1 };
  const col = [0, 0, 0];
  const rExit2 = (rout + 0.5) * (rout + 0.5);
  const trace = (a, b) => {
    const h2 = a * a + b * b;
    const t0 = Math.sqrt(R0 * R0 - h2);
    let x = a, y = b * upY - t0 * fy, z = b * upZ - t0 * fz;
    let vx = 0, vy = fy, vz = fz;
    let T = 1, Tin = 1, er = 0, eg = 0, eb = 0;
    for (let i = 0; i < 900; i++) {
      const r2 = x * x + y * y + z * z;
      if (r2 < 1) { T = 0; break; } // fell through the horizon
      const r = Math.sqrt(r2);
      const dt = Math.max(0.03, 0.05 * r);
      const k = (-1.5 * h2 * dt) / (r2 * r2 * r);
      vx += x * k; vy += y * k; vz += z * k;
      const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
      if (y * ny < 0) {
        const f = y / (y - ny);
        const px = x + (nx - x) * f, pz = z + (nz - z) * f;
        const rc = Math.hypot(px, pz);
        if (rc > rin && rc < rout) {
          const phi = Math.atan2(pz, px) + spin;
          const prof = smoothstep(rin, 3.4, rc) * Math.pow(3.4 / Math.max(rc, 3.4), 1.55) * (1 - smoothstep(0.5 * rout, rout, rc));
          const sw = phi + 0.5 * rc; // slight spiral shear
          const tex = 0.3 + 1.15 * noise.fbm3(rc * 1.9, 1.2 * Math.cos(sw), 1.2 * Math.sin(sw), 4);
          const streak = 0.72 + 0.56 * noise.n3(rc * 6.5, 0.7 * Math.cos(phi) + 9.1, 0.7 * Math.sin(phi) + 3.3);
          const doppler = 1 - 0.38 * (px / rc); // approaching side (left) is brighter
          const val = prof * tex * streak * doppler;
          const alpha = Math.min(0.94, val * 1.35);
          ramp((rc - rin) / (rout - rin), col);
          const e = val * 1.3 * H.diskBrightness * T;
          er += col[0] * e; eg += col[1] * e; eb += col[2] * e;
          T *= 1 - alpha;
          if (x * vx + y * vy + z * vz < 0) Tin = T; // crossed on the way in: disk is in front
        }
      }
      x = nx; y = ny; z = nz;
      if (r2 > rExit2 && x * vx + y * vy + z * vz > 0) break;
    }
    // Thin photon ring at the critical impact parameter, hidden where the
    // near side of the disk passes in front of it.
    const bi = Math.sqrt(h2);
    const dr = (bi - (BCRIT + 0.035)) / 0.04;
    if (dr > -4 && dr < 4) {
      const ring = Math.exp(-dr * dr) * H.ringBrightness * Tin * (1 - 0.25 * (a / (bi + 1e-6)));
      er += 1.0 * ring; eg += 0.9 * ring; eb += 0.7 * ring;
    }
    res.r = er; res.g = eg; res.b = eb; res.T = T;
  };

  // 2x2 supersampled trace over the region the disk can reach.
  const em = newImage(w, h);
  const ax = rout + 1.5, ay = 0.74 * rout;
  const reach = Math.ceil(ax * S) + 2;
  const sub = [[0.375, 0.125], [0.875, 0.375], [0.125, 0.625], [0.625, 0.875]];
  for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(h - 1, Math.ceil(cy + reach)); y++) {
    for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(w - 1, Math.ceil(cx + reach)); x++) {
      let er = 0, eg = 0, eb = 0, T = 0, hit = false;
      for (let q = 0; q < 4; q++) {
        const dx = x + sub[q][0] - cx, dy = y + sub[q][1] - cy;
        const a = (dx * cr + dy * sr) / S, b = -(-dx * sr + dy * cr) / S;
        if ((a * a) / (ax * ax) + (b * b) / (ay * ay) >= 1) { T += 1; continue; }
        hit = true;
        trace(a, b);
        er += res.r; eg += res.g; eb += res.b; T += res.T;
      }
      if (!hit) continue;
      const i = (y * w + x) * 3;
      T *= 0.25;
      bg.d[i] *= T; bg.d[i + 1] *= T; bg.d[i + 2] *= T;
      if (opt.trans) opt.trans[y * w + x] = T;
      em.d[i] = er * 0.25; em.d[i + 1] = eg * 0.25; em.d[i + 2] = eb * 0.25;
    }
  }

  bloom(em, bg, 4, Math.max(1, Math.round(3 * s)), 0.28);
  bloom(em, bg, 8, Math.max(1, Math.round(8 * s)), 0.14);
  for (let i = 0; i < bg.d.length; i++) bg.d[i] += em.d[i];
  return bg;
}

// ---------------------------------------------------------------------- main

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`Unknown argument: ${argv[i]}`);
    out[m[1]] = m[2] !== undefined ? m[2] : argv[++i];
  }
  return out;
}

// Runs only as a script: scripts/generate-blackhole-sprites.mjs imports the helpers above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  const width = parseInt(args.width ?? '1920', 10);
  const height = parseInt(args.height ?? '1080', 10);
  const seed = parseInt(args.seed ?? '20261127', 10);
  if (!(width >= 320 && height >= 200) || Number.isNaN(seed)) {
    throw new Error('Usage: generate-backgrounds.mjs [--width N] [--height N] [--seed N] [--out DIR] [--only galaxy|blackhole]');
  }
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const outDir = args.out ? resolve(args.out) : join(repoRoot, 'backgrounds', 'nebula');
  mkdirSync(outDir, { recursive: true });

  const jobs = [
    ['galaxy', '1-spiral-galaxy.png', renderGalaxy],
    ['blackhole', '2-black-hole.png', renderBlackHole],
  ];
  for (const [key, file, render] of jobs) {
    if (args.only && args.only !== key) continue;
    const t0 = performance.now();
    const { rgb, meanLuma } = quantize(render(width, height, seed));
    const png = encodePNG(width, height, rgb);
    const target = join(outDir, file);
    writeFileSync(target, png);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(`${target}  ${width}x${height}  ${(png.length / 1048576).toFixed(2)} MB  mean luminance ${(meanLuma * 100).toFixed(1)}%  ${secs}s`);
  }
}
