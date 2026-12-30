// The agents as a universe: the Agents section's second view (universe-view.js draws it), after
// Agent Universe (github.com/he-d/agent-universe). Each agent is a star in its program's colour,
// its sub-agents planets around it; each machine's stars form a cluster, the clusters sit on a
// golden-angle spiral, and the whole universe turns slowly counterclockwise. What an agent does
// shows as there: idle, a calm star that breathes; working, a black hole with a turning disk; a
// question, a star that swells and flickers; done, a supernova, then a green ring until you look.
//
// This file is the geometry and the timing: where the stars are, how fast it turns, what happened
// since the last look. No imports, so the tests load it in Node.

export const TAU = Math.PI * 2;
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// Once round in four minutes. The view moves the stars every STEP and they glide in between.
export const PERIOD = 240000;
export const STEP = 1000;

// Sizes in px at scale 1. A star's glow and core; a working star's disk; planets on orbits
// ORBIT.first + i * ORBIT.gap out, at most MAX_PLANETS of them (the rest only counted).
export const STAR = { glow: 34, core: 11, disk: 40, hole: 12 };
export const ORBIT = { first: 23, gap: 4.5, dot: 2.6 };
export const MAX_PLANETS = 6;
export const orbitRadius = (i) => ORBIT.first + ORBIT.gap * i;

// How much room a star with `planets` planets takes (a radius, px at scale 1). At least room for
// its name below it (LABEL wide), so two names side by side don't run into each other.
export const LABEL = 64;
export function extentOf(planets) {
  const shown = Math.min(planets, MAX_PLANETS);
  return Math.max(LABEL / 2 - 6, shown ? orbitRadius(shown - 1) + ORBIT.dot + 4 : 0);
}

// The supernova, ms from its start: the planets fall in, the star goes dark, a ray of light goes
// up and down from it and fades, then the star forms again.
export const NOVA = { implode: 850, eclipse: 500, burst: 500, fade: 750, rebirth: 1600 };
const NOVA_PHASES = ["implode", "eclipse", "burst", "fade", "rebirth"];
export const NOVA_MS = NOVA_PHASES.reduce((sum, p) => sum + NOVA[p], 0);

// Where a supernova is `ms` after it began: { phase, next } (ms until the next phase), or null
// once it is over.
export function novaAt(ms) {
  let start = 0;
  for (const phase of NOVA_PHASES) {
    const end = start + NOVA[phase];
    if (ms < end) return { phase: ms < 0 ? NOVA_PHASES[0] : phase, next: end - Math.max(ms, 0) };
    start = end;
  }
  return null;
}

// A question, as Agent Universe's attention rings: rings go out from the star one after another,
// each for RIPPLE.ms, a new one every RIPPLE.every ms (three out at once), all on one clock.
export const RIPPLE = { ms: 1800, every: 600 };
// When the rings out at `now` started, oldest first.
export function ripplesAt(now) {
  const last = Math.floor(now / RIPPLE.every) * RIPPLE.every;
  const out = [];
  for (let start = last - RIPPLE.ms + RIPPLE.every; start <= last; start += RIPPLE.every) out.push(start);
  return out;
}

// Claude's own sub-agents (its Agent tool's), which Herdr can't see: hooks/claude-subagents.mjs
// labels Claude's terminal `nebula.sub.<id>=<start ms>:<type>` while each runs. As planets, oldest
// first: [{ address, status, kind }].
export const SUB_LABEL = "nebula.sub.";
export function labelKids(address, labels) {
  return Object.entries(labels ?? {})
    .filter(([k]) => k.startsWith(SUB_LABEL) && k.length > SUB_LABEL.length)
    .map(([k, v]) => {
      const [at, kind] = String(v ?? "").split(":");
      return { address: `${address}#${k.slice(SUB_LABEL.length)}`, status: "working", kind: kind || "agent", at: Number(at) || 0 };
    })
    .sort((a, b) => a.at - b.at || (a.address < b.address ? -1 : 1))
    .map(({ at, ...kid }) => kid);
}

// A new star brightens for IGNITE ms; one that went fades for FADE ms.
export const IGNITE = 1500;
export const FADE = 1400;

// FNV-1a: a steady number for a name.
export function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
// A steady number in [0, 1) for a name and a purpose.
export const unit = (name, k = 0) => hash(`${name}\u0000${k}`) / 4294967296;

// Smallest radius r ≥ rMin along (ux, uy) where a circle of `radius` keeps `gap` from every circle
// in `placed` ({x, y, r}). Agent Universe's packRadius.
function packRadius(ux, uy, radius, rMin, placed, gap) {
  const spans = [];
  for (const p of placed) {
    const need = radius + p.r + gap;
    const b = ux * p.x + uy * p.y;
    const disc = b * b - (p.x * p.x + p.y * p.y - need * need);
    if (disc <= 0) continue;
    const s = Math.sqrt(disc);
    if (b + s > rMin) spans.push([b - s, b + s]);
  }
  let r = rMin, moved = true;
  while (moved) {
    moved = false;
    for (const [lo, hi] of spans) {
      if (r > lo && r < hi) {
        r = hi + 1e-6;
        moved = true;
      }
    }
  }
  return r;
}

// Where every star sits, relative to the universe's centre, at scale 1 and before it turns.
// `stars`: [{ id, host, extent }] in a steady order (the hosts in order of their first star). Each
// host's stars are packed on a golden-angle spiral around the host's anchor, the first a little
// off it; the hosts likewise around the centre. Then all of it moves so that the middle of what
// it covers is the centre: the universe turns about its middle and fills the view.
// Returns { at: Map(id → {x, y}), hosts: [{ host, x, y, r }], radius } (radius: what it all needs).
export function layoutUniverse(stars, { starGap = 8, hostGap = 12 } = {}) {
  const groups = new Map();
  for (const s of stars) {
    if (!groups.has(s.host)) groups.set(s.host, []);
    groups.get(s.host).push(s);
  }
  const clusters = [...groups].map(([host, list]) => {
    const base = unit(host ?? "", 1) * TAU;
    const placed = [];
    let r = 0;
    list.forEach((s, j) => {
      const a = base + j * GOLDEN_ANGLE;
      const ux = Math.cos(a), uy = Math.sin(a);
      const d = packRadius(ux, uy, s.extent, j === 0 ? s.extent * 0.38 + 0.4 : 0, placed, starGap);
      placed.push({ id: s.id, x: d * ux, y: d * uy, r: s.extent });
      r = Math.max(r, d + s.extent);
    });
    return { host, placed, r };
  });
  const anchors = [];
  clusters.forEach((c, i) => {
    if (clusters.length === 1) return anchors.push({ x: 0, y: 0, r: c.r });
    const a = 0.6 + i * GOLDEN_ANGLE + (unit(c.host ?? "", 2) - 0.5) * 0.5;
    const ux = Math.cos(a), uy = Math.sin(a);
    const d = packRadius(ux, uy, c.r, i === 0 ? c.r * 0.5 : 0, anchors, hostGap);
    anchors.push({ x: d * ux, y: d * uy, r: c.r });
  });
  const all = clusters.flatMap((c, i) => c.placed.map((p) => ({ ...p, x: anchors[i].x + p.x, y: anchors[i].y + p.y })));
  // The middle of the box around every star (with its room).
  const box = all.reduce((b, p) => ({ x0: Math.min(b.x0, p.x - p.r), y0: Math.min(b.y0, p.y - p.r), x1: Math.max(b.x1, p.x + p.r), y1: Math.max(b.y1, p.y + p.r) }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const mx = all.length ? (box.x0 + box.x1) / 2 : 0, my = all.length ? (box.y0 + box.y1) / 2 : 0;
  const at = new Map();
  let radius = 0;
  for (const p of all) {
    at.set(p.id, { x: p.x - mx, y: p.y - my });
    radius = Math.max(radius, Math.hypot(p.x - mx, p.y - my) + p.r);
  }
  return { at, hosts: clusters.map((c, i) => ({ host: c.host, x: anchors[i].x - mx, y: anchors[i].y - my, r: c.r })), radius };
}

// The scale at which a universe of `radius` fits a w x h area, `margin` px from its edges: never
// bigger than `max` (a lone star stays a star), never smaller than `min` (crowded, the outermost
// stars are cut off rather than shrunk to dots).
export function fitScale(radius, w, h, { margin = 8, min = 0.5, max = 1.7 } = {}) {
  if (!(radius > 0) || !(w > 0) || !(h > 0)) return 1;
  const room = Math.min(w, h) / 2 - margin;
  return Math.min(max, Math.max(min, room / radius));
}

// The universe's turn at `now` (ms): counterclockwise on screen, where y points down.
export const angleAt = (now) => -TAU * ((now % PERIOD) / PERIOD);
export function turn(p, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

// What happened between two looks at the agents (Map(address → status), the first look null):
// stars born and gone, and supernovas: an agent that was working and is done now, or idle (it
// finished while you watched it). The first look finds nothing: Herdr starting isn't news.
export function happenings(before, now) {
  const born = [], gone = [], novas = [];
  if (!before) return { born, gone, novas };
  for (const [address, status] of now) {
    const was = before.get(address);
    if (was === undefined) born.push(address);
    else if (was === "working" && (status === "done" || status === "idle")) novas.push(address);
  }
  for (const address of before.keys()) if (!now.has(address)) gone.push(address);
  return { born, gone, novas };
}

// `color` (#rrggbb) moved `k` of the way to `other`; anything else comes back as it was.
export function mix(color, other, k) {
  const parse = (c) => (/^#[0-9a-f]{6}/i.test(c ?? "") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null);
  const a = parse(color), b = parse(other);
  if (!a || !b) return color;
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

// A universe to look at without agents (`herdr-app do nebula-agents.universe-demo`, again to
// stop): five stars on two machines going through every state on a 24 s loop, planets coming and
// going. `colors`: the programs' (PLANET_COLORS). Stars as the view takes them, without panes.
export const DEMO_MS = 24000;
export function demoStars(now, colors) {
  const s = (now % DEMO_MS) / 1000;
  const during = (from, to) => s >= from && s < to;
  const kid = (name, status = "working") => ({ address: `demo-${name}`, status });
  const star = (address, label, color, host, status, kids = []) => ({
    address: `demo-${address}`, status, host, hostName: host ?? "this computer", color, label, kids,
    focused: false, cursor: false, showLabel: true, tip: `${label} \u00b7 ${status} (demo)`, pane: null, agent: null,
  });
  return [
    star("a", "reviewer", colors.claude, null, during(0, 8) ? "working" : during(8, 14) ? "done" : "idle",
      during(0, 7) ? [kid("a1"), ...(during(2, 6) ? [kid("a2", "idle")] : [])] : []),
    star("b", "api tests", colors.codex, null, during(4, 12) ? "blocked" : during(12, 20) ? "working" : "idle"),
    star("c", "docs", colors.pi, null, "working",
      [kid("c1"), ...(during(3, 15) ? [kid("c2")] : []), ...(during(6, 10) ? [kid("c3", "blocked")] : [])]),
    star("d", "deploy", colors.other, "build-server", during(16, 20) ? "blocked" : "idle", [kid("d1", "idle"), kid("d2", "idle")]),
    star("e", "migration", colors.claude, "build-server", during(0, 16) ? "working" : during(16, 22) ? "done" : "idle"),
  ];
}
