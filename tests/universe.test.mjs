import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, access } from 'node:fs/promises';
import {
  TAU, PERIOD, STEP, ORBIT, STAR, MAX_PLANETS, LABEL, NOVA, NOVA_MS, DEMO_MS, RIPPLE, SUB_LABEL,
  orbitRadius, extentOf, novaAt, ripplesAt, labelKids, happenings, layoutUniverse, fitScale, angleAt, turn, mix, hash, unit, demoStars,
} from '../mods/nebula-agents/universe.js';
import { PLANET_COLORS } from '../mods/nebula-agents/planet-kind.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a star takes room for its name, and more for its planets, up to the last shown one', () => {
  assert.equal(extentOf(0), LABEL / 2 - 6);
  assert.ok(extentOf(1) >= extentOf(0));
  assert.ok(orbitRadius(0) - ORBIT.dot > STAR.disk / 2, 'planets go round outside a black hole\'s disk');
  for (let n = 1; n < MAX_PLANETS; n++) assert.ok(extentOf(n + 1) >= extentOf(n));
  assert.equal(extentOf(MAX_PLANETS + 5), extentOf(MAX_PLANETS), 'planets past the last orbit are only counted');
  assert.equal(extentOf(MAX_PLANETS), orbitRadius(MAX_PLANETS - 1) + ORBIT.dot + 4);
});

test('a supernova goes implode, eclipse, burst, fade, rebirth, then is over', () => {
  assert.deepEqual(novaAt(0), { phase: 'implode', next: NOVA.implode });
  assert.deepEqual(novaAt(-50), { phase: 'implode', next: NOVA.implode }, 'a clock a little behind still starts it');
  assert.equal(novaAt(NOVA.implode).phase, 'eclipse');
  assert.equal(novaAt(NOVA.implode + NOVA.eclipse + 1).phase, 'burst');
  assert.equal(novaAt(NOVA_MS - NOVA.rebirth - 1).phase, 'fade');
  assert.deepEqual(novaAt(NOVA_MS - 100), { phase: 'rebirth', next: 100 });
  assert.equal(novaAt(NOVA_MS), null);
});

test('what happened between two looks: births, departures, and a supernova when working ends', () => {
  const look = (o) => new Map(Object.entries(o));
  assert.deepEqual(happenings(null, look({ a: 'working' })), { born: [], gone: [], novas: [] }, 'Herdr starting is no news');
  const before = look({ a: 'working', b: 'working', c: 'blocked', d: 'idle' });
  const now = look({ a: 'done', b: 'idle', c: 'idle', e: 'idle' });
  assert.deepEqual(happenings(before, now), { born: ['e'], gone: ['d'], novas: ['a', 'b'] });
  assert.deepEqual(happenings(look({ a: 'blocked' }), look({ a: 'done' })).novas, [], 'only work that ends is a supernova');
});

// Every pair of stars keeps its gap; the box around it all has its middle on the centre.
function checkLayout(stars, gap = 8) {
  const { at, hosts, radius } = layoutUniverse(stars);
  assert.equal(at.size, stars.length);
  for (let i = 0; i < stars.length; i++) {
    for (let j = i + 1; j < stars.length; j++) {
      const p = at.get(stars[i].id), q = at.get(stars[j].id);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= stars[i].extent + stars[j].extent + gap - 1e-6, `${stars[i].id} and ${stars[j].id} overlap`);
    }
  }
  const xs = stars.flatMap((s) => [at.get(s.id).x - s.extent, at.get(s.id).x + s.extent]);
  const ys = stars.flatMap((s) => [at.get(s.id).y - s.extent, at.get(s.id).y + s.extent]);
  assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 1e-6 && Math.abs(Math.min(...ys) + Math.max(...ys)) < 1e-6, 'centred');
  for (const s of stars) assert.ok(Math.hypot(at.get(s.id).x, at.get(s.id).y) + s.extent <= radius + 1e-6);
  return { at, hosts, radius };
}

test('the stars are packed without touching, the universe centred on its middle', () => {
  const one = checkLayout([{ id: 'a', host: null, extent: 26 }]);
  const a = one.at.get('a');
  assert.ok(Math.abs(a.x) < 1e-9 && Math.abs(a.y) < 1e-9, 'a lone star sits in the middle');
  assert.ok(Math.abs(one.radius - 26) < 1e-9);
  const many = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, host: i % 3 === 0 ? 'build' : i % 5 === 0 ? 'pi' : null, extent: extentOf(i % 4) }));
  const { hosts } = checkLayout(many);
  assert.deepEqual(hosts.map((h) => h.host), ['build', null, 'pi'], 'machines in order of their first star (s0 is on build)');
  // Clusters don't overlap either.
  for (let i = 0; i < hosts.length; i++) for (let j = i + 1; j < hosts.length; j++) {
    assert.ok(Math.hypot(hosts[i].x - hosts[j].x, hosts[i].y - hosts[j].y) >= hosts[i].r + hosts[j].r - 1e-6);
  }
  // Steady: the same agents land in the same places.
  assert.deepEqual([...layoutUniverse(many).at], [...layoutUniverse(many).at]);
  assert.deepEqual(layoutUniverse([]), { at: new Map(), hosts: [], radius: 0 });
});

test('the scale fits the universe into its area, within limits', () => {
  assert.equal(fitScale(50, 228, 350), Math.min(1.7, (114 - 8) / 50));
  assert.equal(fitScale(20, 228, 350), 1.7, 'a lone star stays a star');
  assert.equal(fitScale(1000, 228, 350), 0.5, 'crowded, the outermost are cut off rather than shrunk to dots');
  assert.equal(fitScale(0, 228, 350), 1);
  assert.equal(fitScale(50, 0, 350), 1);
});

test('the universe turns counterclockwise on screen, once per period', () => {
  assert.equal(angleAt(0), -0);
  assert.ok(angleAt(PERIOD / 4) < 0);
  assert.ok(Math.abs(angleAt(PERIOD / 4) + TAU / 4) < 1e-9);
  assert.equal(angleAt(PERIOD), angleAt(0));
  // y points down: a quarter turn counterclockwise takes the right to the top.
  const p = turn({ x: 10, y: 0 }, angleAt(PERIOD / 4));
  assert.ok(Math.abs(p.x) < 1e-9 && Math.abs(p.y + 10) < 1e-9);
  assert.ok(STEP < PERIOD / 100, 'a step is a small move');
});

test('colours mix; names give steady numbers', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#ffa066', '#ffffff', 0), '#ffa066');
  assert.equal(mix('#ffa066', '#ffffff', 1), '#ffffff');
  assert.equal(mix('accent', '#ffffff', 0.5), 'accent', 'a theme name stays as it is');
  assert.equal(hash('a'), hash('a'));
  assert.notEqual(hash('a'), hash('b'));
  for (const k of [0, 1, 2, 3]) { const u = unit('t1', k); assert.ok(u >= 0 && u < 1); }
});

test('the demo goes through every state on two machines, planets coming and going', () => {
  const seen = new Set(), kids = new Set();
  for (let t = 0; t < DEMO_MS; t += 500) {
    const stars = demoStars(t, PLANET_COLORS);
    assert.equal(stars.length, 5);
    for (const s of stars) { seen.add(s.status); kids.add(s.kids.length); assert.equal(s.pane, null); }
    assert.deepEqual([...new Set(stars.map((s) => s.host))], [null, 'build-server']);
  }
  assert.deepEqual([...seen].sort(), ['blocked', 'done', 'idle', 'working']);
  assert.ok(kids.size >= 3);
  // working → done comes round, so the demo shows supernovas.
  const at = (t) => new Map(demoStars(t, PLANET_COLORS).map((s) => [s.address, s.status]));
  assert.ok(happenings(at(7900), at(8100)).novas.includes('demo-a'));
});

test('every picture the view draws is there, and the sprites follow the orbits', async () => {
  const view = await read('mods/nebula-agents/universe-view.js');
  const names = new Set([...view.matchAll(/\$\{DIR\}\/([a-z-]+)\.svg|layer\("([a-z-]+)"/g)].map((m) => m[1] ?? m[2]));
  for (const name of [...names, ...Array.from({ length: MAX_PLANETS }, (_, i) => `orbit-${i}`)]) {
    await access(new URL(`../mods/nebula-agents/universe/${name}.svg`, import.meta.url));
  }
  assert.ok(names.has('glow') && names.has('disk') && names.has('beam'));
  // An orbit's picture is as wide as its orbit (and the planet) at scale 1.
  const orbit = await read('mods/nebula-agents/universe/orbit-2.svg');
  const box = 2 * (orbitRadius(2) + ORBIT.dot + 0.6);
  assert.match(orbit, new RegExp(`viewBox="0 0 ${Number(box.toFixed(2))} ${Number(box.toFixed(2))}"`));
  assert.match(orbit, new RegExp(`r="${ORBIT.dot}"`));
});

test('the view is switched from the header, the v key, the palette, and the demo by command', async () => {
  const main = await read('mods/nebula-agents/main.js');
  assert.match(main, /id\("ag-view"\)/);
  assert.match(main, /e\.keystroke === "v"\) toggleView\(\)/);
  assert.match(main, /command === "toggle-view"/);
  assert.match(main, /command === "universe-demo"/);
  assert.match(main, /shared\("agents\.view"\) === "universe"/);
  const palette = await read('mods/nebula-palette/main.js');
  assert.match(palette, /\["nebula-agents\.toggle-view", \{\}, "Agents as a universe or a list"/);
  for (const icon of ['orbit', 'list']) await access(new URL(`../mods/nebula-chrome/${icon}.svg`, import.meta.url));
});

test('a question sends a ring out every RIPPLE.every ms, three at once, on one clock', () => {
  assert.equal(RIPPLE.ms / RIPPLE.every, 3);
  assert.deepEqual(ripplesAt(6000), [4800, 5400, 6000]);
  assert.deepEqual(ripplesAt(6599), [4800, 5400, 6000]);
  assert.deepEqual(ripplesAt(6600), [5400, 6000, 6600]);
  for (const now of [0, 123, 59999]) {
    const r = ripplesAt(now);
    assert.equal(r.length, 3);
    assert.ok(r.every((start) => start <= now && now - start < RIPPLE.ms), 'every ring is out now');
  }
});

test('Claude\'s own sub-agents come from the labels on its terminal, oldest first', () => {
  const labels = { [`${SUB_LABEL}b2`]: '200:Plan', [`${SUB_LABEL}a1`]: '100:Explore', [`${SUB_LABEL}c3`]: 'junk', [SUB_LABEL]: '1:x', 'herdr.space': 'sp1' };
  assert.deepEqual(labelKids('t5', labels), [
    { address: 't5#c3', status: 'working', kind: 'agent' },
    { address: 't5#a1', status: 'working', kind: 'Explore' },
    { address: 't5#b2', status: 'working', kind: 'Plan' },
  ]);
  assert.deepEqual(labelKids('t5', undefined), []);
  assert.deepEqual(labelKids('build/t2', { [`${SUB_LABEL}x`]: '5:Explore' })[0].address, 'build/t2#x');
});

test('the hook and the view agree on the label', async () => {
  const { PREFIX } = await import('../hooks/claude-subagents.mjs');
  assert.equal(PREFIX, SUB_LABEL);
});
