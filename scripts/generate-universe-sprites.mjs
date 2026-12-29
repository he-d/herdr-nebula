#!/usr/bin/env node
// Draws the pictures of the agents' universe view (mods/nebula-agents/universe/).
//
//   node scripts/generate-universe-sprites.mjs        (npm run universe)
//
// Each is a one-colour SVG: white, its gradients opacity only, so Herdr tints it with
// `text_color` (the star's colour, or a lighter one) and keeps the falloff. The dust and the
// field come from a seeded PRNG, so reruns write the same files.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORBIT, MAX_PLANETS, orbitRadius } from '../mods/nebula-agents/universe.js';

const out = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'mods', 'nebula-agents', 'universe');
const n = (x) => Number(x.toFixed(2));
const svg = (box, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${body}</svg>\n`;
const radial = (id, stops) => `<radialGradient id="${id}" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">${stops.map(([at, o]) => `<stop offset="${at}" stop-color="#fff" stop-opacity="${o}"/>`).join('')}</radialGradient>`;

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A star's light: bright in the middle, gone at the edge.
const glow = svg(100, `<defs>${radial('g', [[0, 1], [0.12, 0.8], [0.3, 0.42], [0.55, 0.14], [0.8, 0.04], [1, 0]])}</defs><circle cx="50" cy="50" r="50" fill="url(#g)"/>`);

// The star itself: a disc with a sharp edge, a little darker at the rim.
const core = svg(100, `<defs>${radial('c', [[0, 1], [0.85, 1], [0.96, 0.8], [1, 0.55]])}</defs><circle cx="50" cy="50" r="50" fill="url(#c)"/>`);

// A thin bright ring just outside the edge.
const corona = svg(100, `<defs>${radial('r', [[0.72, 0], [0.8, 0.55], [0.86, 0.18], [1, 0]])}</defs><circle cx="50" cy="50" r="50" fill="url(#r)"/>`);

// The accretion disk: a faint ring with three spiral arms wound inwards, brightest at their
// inner ends. It turns (`spin`), which winds the arms in.
function disk(arms, inner, outer, turns, width, seed) {
  const rnd = random(seed);
  let body = `<defs>${radial('d', [[inner / 50 - 0.06, 0], [inner / 50 + 0.04, 0.5], [(inner + outer) / 100, 0.22], [outer / 50, 0]])}</defs><circle cx="50" cy="50" r="50" fill="url(#d)"/>`;
  for (let a = 0; a < arms; a++) {
    const start = (a / arms) * Math.PI * 2 + rnd() * 0.4;
    const steps = 28;
    for (let i = 0; i < steps; i++) {
      // r shrinks along the arm: a logarithmic spiral from outer to inner.
      const p0 = i / steps, p1 = (i + 1) / steps;
      const r0 = outer * Math.pow(inner / outer, p0), r1 = outer * Math.pow(inner / outer, p1);
      const t0 = start + p0 * turns * Math.PI * 2, t1 = start + p1 * turns * Math.PI * 2;
      const o = 0.12 + 0.75 * p0 * p0;
      body += `<path d="M${n(50 + r0 * Math.cos(t0))} ${n(50 + r0 * Math.sin(t0))}L${n(50 + r1 * Math.cos(t1))} ${n(50 + r1 * Math.sin(t1))}" stroke="#fff" stroke-opacity="${n(o)}" stroke-width="${n(width * (0.6 + 0.8 * p0))}" stroke-linecap="round" fill="none"/>`;
    }
  }
  return svg(100, body);
}

// Dust on its way in: dots on a loose spiral, fainter further out.
function dust(count, seed) {
  const rnd = random(seed);
  let body = '';
  for (let i = 0; i < count; i++) {
    const r = 16 + 33 * Math.sqrt(rnd());
    const t = rnd() * Math.PI * 2 + r * 0.09;
    body += `<circle cx="${n(50 + r * Math.cos(t))}" cy="${n(50 + r * Math.sin(t))}" r="${n(0.5 + rnd() * 0.9)}" fill="#fff" fill-opacity="${n(0.85 - (r - 16) / 50)}"/>`;
  }
  return svg(100, body);
}

// The photon ring around the shadow.
const photon = svg(100, '<circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-width="5"/>');

// The gamma-ray burst: a vertical ray (twelve wide, a hundred and twenty high), brightest in the
// middle and fading to both ends; its core sharp, its sides soft.
const beam = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 120"><defs>`
  + `<linearGradient id="v" x1="0" y1="0" x2="0" y2="1">${[[0, 0], [0.3, 0.45], [0.5, 1], [0.7, 0.45], [1, 0]].map(([at, o]) => `<stop offset="${at}" stop-color="#fff" stop-opacity="${o}"/>`).join('')}</linearGradient>`
  + `</defs><rect x="0" y="0" width="12" height="120" rx="6" fill="url(#v)" opacity=".35"/><rect x="3.5" y="6" width="5" height="108" rx="2.5" fill="url(#v)" opacity=".6"/><rect x="5.2" y="14" width="1.6" height="92" rx=".8" fill="url(#v)"/></svg>\n`;

// A planet's path and the planet on it, at the top: one picture per orbit (ORBIT), so the planet
// is the same size on every orbit. It turns (`spin`) about the star.
function orbit(i) {
  const r = orbitRadius(i), half = r + ORBIT.dot + 0.6, c = n(half);
  return svg(n(2 * half), `<circle cx="${c}" cy="${c}" r="${n(r)}" fill="none" stroke="#fff" stroke-opacity=".13" stroke-width=".6"/><circle cx="${c}" cy="${n(half - r)}" r="${ORBIT.dot}" fill="#fff"/>`);
}

// Faint background stars for the view, drawn once and still.
function field(count, seed) {
  const rnd = random(seed);
  let body = '';
  for (let i = 0; i < count; i++) {
    body += `<circle cx="${n(rnd() * 200)}" cy="${n(rnd() * 200)}" r="${n(0.25 + rnd() * rnd() * 0.75)}" fill="#fff" fill-opacity="${n(0.2 + rnd() * 0.7)}"/>`;
  }
  return svg(200, body);
}

mkdirSync(out, { recursive: true });
const files = {
  'glow.svg': glow,
  'core.svg': core,
  'corona.svg': corona,
  'disk.svg': disk(3, 17, 49, 0.85, 2.2, 7),
  'disk-inner.svg': disk(2, 17, 33, 0.6, 2.6, 11),
  'dust.svg': dust(46, 13),
  'photon.svg': photon,
  'beam.svg': beam,
  'field.svg': field(120, 17),
};
for (let i = 0; i < MAX_PLANETS; i++) files[`orbit-${i}.svg`] = orbit(i);
for (const [name, text] of Object.entries(files)) {
  writeFileSync(join(out, name), text);
  console.log(`${join(out, name)}  ${text.length} bytes`);
}
