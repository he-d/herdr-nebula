// The black hole effect's logic, without imports: timing, geometry, text chunks and paths.
// main.js draws what this file computes; scripts/generate-blackhole-sprites.mjs renders the
// sprite sheet from frameParams(), so the art and the motion share one schedule.
// Tested in tests/blackhole.test.mjs.

// How long each effect runs, in ms. Quitting plays the long one, closing a tab the short one.
export const APP_MS = 1500;
export const TAB_MS = 1000;

// The sprite sheet: SHEET.frames square cells, left to right, top to bottom.
export const SHEET = { file: "mods/nebula-blackhole/collapse.png", cols: 6, rows: 6, cell: 384, frames: 36 };
// The wallpaper's star field without its galaxy, same size and stars as 1-spiral-galaxy.png.
export const STARS = { file: "mods/nebula-blackhole/stars.png", width: 1920, height: 1080 };
// A soft round glow (square): the flash of the last collapse.
export const FLASH = { file: "mods/nebula-blackhole/flash.png", size: 192 };
// Where the galaxy sits in the wallpaper (fractions of its size), and how much of it a cell shows:
// a cell's side is SPAN times the wallpaper's height.
export const GALAXY = { file: "1-spiral-galaxy.png", x: 0.63, y: 0.5, span: 1.25 };
export const HOLE = { file: "2-black-hole.png", x: 0.66, y: 0.5 };

// At most this many text pieces move at once.
export const MAX_CHUNKS = 240;

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const mix = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export const easeIn = (t, power = 2.2) => Math.pow(clamp(t, 0, 1), power);
export const easeOut = (t, power = 2.2) => 1 - Math.pow(1 - clamp(t, 0, 1), power);

// ---------------------------------------------------------------- the art's schedule

// What sprite frame u (0..1) shows. Angles in radians, counterclockwise on screen.
//   phi     how far the galaxy has turned in its own plane
//   wind    extra turn of the inner arms (they wind up as it collapses)
//   scale   the galaxy's size in its plane (1 = as in the wallpaper)
//   morph   0 = galaxy, 1 = black hole
//   shadow  the hole's shadow radius, as a fraction of the cell
//   tilt    minor/major axis of the galaxy's ellipse
//   incline the camera's elevation above the accretion disk, degrees
//   spin    how far the disk's texture has turned
//   glow    brightness of the disk
export function frameParams(u) {
  u = clamp(u, 0, 1);
  const early = 0.33 * Math.pow(Math.min(u, 0.45) / 0.45, 1.7);
  const late = u > 0.45 ? 1.25 * (u - 0.45) + 3 * (u - 0.45) * (u - 0.45) : 0;
  const phi = 2 * Math.PI * (early + late);
  const morph = smoothstep(0.42, 0.78, u);
  return {
    phi,
    wind: 1.3 * Math.pow(u, 1.5),
    scale: mix(1, 0.36, smoothstep(0.3, 0.8, u)),
    morph,
    shadow: 0.085 * smoothstep(0.4, 0.8, u),
    tilt: mix(0.6, 0.45, morph),
    incline: mix(30, 17, morph),
    spin: phi * 1.5,
    glow: morph * (1 + 0.5 * smoothstep(0.8, 1, u)),
  };
}

// Which two cells to draw at sprite progress u, and how much of the second.
export function frameAt(u, frames = SHEET.frames) {
  const f = clamp(u, 0, 1) * (frames - 1);
  const index = Math.min(frames - 1, Math.floor(f));
  const next = Math.min(frames - 1, index + 1);
  return { index, next, blend: next === index ? 0 : f - index };
}

// A cell's top-left corner in the sheet, in cells.
export const cellOf = (index, sheet = SHEET) => ({ col: index % sheet.cols, row: Math.floor(index / sheet.cols) });

// ---------------------------------------------------------------- the stage's schedule

// Everything but the text, at effect progress p (0..1).
//   stage: { width, height } of the covered area; from: where the sprite starts ({x, y, size},
//   null: it fades in at the centre), mode "app" | "tab".
// Returns the sprite's centre, size, opacity and frame progress, the hole's radius (where text
// vanishes), how far the wallpaper has faded, the final flash and the darkness after it.
export function stageAt(p, stage, from, mode) {
  p = clamp(p, 0, 1);
  const cx = stage.width / 2, cy = stage.height / 2;
  const small = Math.min(stage.width, stage.height);
  const rest = small * (mode === "tab" ? 0.75 : 0.85);
  const travel = easeOut(p / 0.5, 2.4);
  const start = from ?? { x: cx, y: cy, size: rest };
  const collapse = smoothstep(0.84, 0.94, p);
  const size = mix(start.size, rest, travel) * (1 - collapse);
  // A tab's hole has less time: its sprite starts with the galaxy already turning.
  const u0 = mode === "tab" ? 0.22 : 0;
  const u = mix(u0, 1, clamp(p / 0.88, 0, 1));
  const frame = frameParams(u);
  return {
    x: mix(start.x, cx, travel),
    y: mix(start.y, cy, travel),
    size,
    u,
    opacity: smoothstep(0, from ? 0.06 : 0.2, p),
    hole: frame.shadow * size,
    // The wallpaper's own galaxy goes while the turning one takes over.
    wallpaper: 1 - smoothstep(0.02, from ? 0.16 : 0.3, p),
    flash: smoothstep(0.84, 0.92, p) * (1 - smoothstep(0.92, 1, p)),
    flashSize: small * mix(0.05, 0.9, smoothstep(0.84, 1, p)),
    dark: mode === "tab" ? 0 : smoothstep(0.88, 0.99, p),
  };
}

// ---------------------------------------------------------------- geometry

// Where a picture drawn with fit "cover" lands in a width x height area.
export function coverRect(imageWidth, imageHeight, width, height) {
  const scale = Math.max(width / imageWidth, height / imageHeight);
  const w = imageWidth * scale, h = imageHeight * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h, scale };
}

const pad = (p) => (Array.isArray(p) ? { y: p[0] ?? 0, x: p[1] ?? p[0] ?? 0 } : { y: p ?? 0, x: p ?? 0 });

// Splits `length` among sizes ({px} | {weight}, missing: weight 1) with `gap` between them.
export function share(sizes, length, gap = 0) {
  const room = length - gap * Math.max(0, sizes.length - 1);
  const fixed = sizes.reduce((sum, s) => sum + (s?.px ?? 0), 0);
  const weights = sizes.reduce((sum, s) => sum + (s?.px === undefined ? s?.weight ?? 1 : 0), 0);
  const left = Math.max(0, room - fixed);
  return sizes.map((s) => (s?.px !== undefined ? s.px : weights > 0 ? (left * (s?.weight ?? 1)) / weights : 0));
}

// The rectangle of every node of a layout tree (layouts/<name>.json as layout() gives it) in a
// width x height window: rows and columns share their room by px and weight, minus padding and
// gaps; hidden nodes take none; a stack shows its active child. Returns { rects: {id: rect},
// tab: {node, rect} | null } where tab is the block that shows the active tab.
export function layoutRects(root, width, height) {
  const rects = {};
  let tab = null;
  const walk = (node, rect) => {
    if (!node || node.hidden) return;
    if (node.id) rects[node.id] = rect;
    if (node.content?.tab) tab = { node, rect };
    const kids = (node.children ?? []).filter((c) => !c.hidden);
    if (!kids.length) return;
    const p = pad(node.padding);
    const inner = { x: rect.x + p.x, y: rect.y + p.y, w: Math.max(0, rect.w - 2 * p.x), h: Math.max(0, rect.h - 2 * p.y) };
    if (node.type === "stack") {
      const shown = kids.find((c) => c.id === node.active) ?? kids[0];
      return walk(shown, inner);
    }
    const row = node.type === "row";
    const gap = (node.gap ?? 0) + (node.divider?.width ?? 0);
    const lengths = share(kids.map((c) => c.size), row ? inner.w : inner.h, gap);
    let at = row ? inner.x : inner.y;
    kids.forEach((kid, i) => {
      walk(kid, row ? { x: at, y: inner.y, w: lengths[i], h: inner.h } : { x: inner.x, y: at, w: inner.w, h: lengths[i] });
      at += lengths[i] + gap;
    });
  };
  walk(root, { x: 0, y: 0, w: width, h: height });
  return { rects, tab };
}

// The panes of a tab's split tree (the core's herdr-app document: rows, columns and blocks with
// {weight} sizes) inside `rect`, `gap` px apart. `zoomed`: that pane alone fills the rect.
// Returns [{ pane, terminal, x, y, w, h }].
export function paneRects(tree, rect, gap = 0, zoomed = null) {
  const out = [];
  const walk = (node, r) => {
    if (!node) return;
    if (node.type === "block" || !node.children) {
      out.push({ pane: node.id, terminal: node.content?.terminal ?? null, ...r });
      return;
    }
    const row = node.type === "row";
    const lengths = share(node.children.map((c) => c.size), row ? r.w : r.h, gap);
    let at = row ? r.x : r.y;
    node.children.forEach((kid, i) => {
      walk(kid, row ? { x: at, y: r.y, w: lengths[i], h: r.h } : { x: r.x, y: at, w: r.w, h: lengths[i] });
      at += lengths[i] + gap;
    });
  };
  walk(tree, rect);
  if (zoomed) {
    const one = out.find((p) => p.pane === zoomed);
    if (one) return [{ ...one, ...rect }];
  }
  return out;
}

// Without the split tree: the panes side by side, equally wide. A guess.
export function guessPaneRects(panes, rect, gap = 0) {
  const tree = { type: "row", children: panes.map((p) => ({ type: "block", id: p.pane, content: { terminal: p.terminal } })) };
  return paneRects(tree, rect, gap);
}

// Finds a tab's split tree in the core's herdr-app document, or null.
export function tabTree(doc, tabId) {
  // Remote ids carry a "machine/" prefix the document on that machine doesn't have.
  const bare = String(tabId ?? "").split("/").pop();
  for (const space of doc?.spaces ?? []) {
    for (const tab of space.tabs ?? []) if (tab.id === bare && tab.root) return tab.root;
  }
  return null;
}

// Where a pane's text starts and how big a cell is. The terminal's grid sits in the middle of
// what the frame (border, header, padding) leaves; what doesn't fit a whole cell (less than
// one) is split around it. The cell's size isn't told, so it is taken as the room over
// (count + half a cell): at most a quarter of a cell off at the far edge.
// `frame`: { border, header, headerBottom, padX, padY }.
export function textGrid(rect, cols, rows, frame) {
  const w = rect.w - 2 * (frame.border + frame.padX);
  const h = rect.h - 2 * frame.border - frame.header - 2 * frame.padY;
  const cellW = cols > 0 ? w / (cols + 0.5) : 0, cellH = rows > 0 ? h / (rows + 0.5) : 0;
  return {
    x: rect.x + frame.border + frame.padX + (w - cols * cellW) / 2,
    y: rect.y + frame.border + (frame.headerBottom ? 0 : frame.header) + frame.padY + (h - rows * cellH) / 2,
    cellW, cellH,
  };
}

// ---------------------------------------------------------------- text

// Cuts lines into pieces of at most `size` characters at spaces, skipping blank stretches.
// Returns [{ row, col, text }].
export function pieces(lines, size) {
  const out = [];
  lines.forEach((line, row) => {
    const re = /\S+(?: \S+)*/g; // words joined by single spaces
    for (let m; (m = re.exec(line)); ) {
      let col = m.index, run = m[0];
      while (run.length > size) {
        let cut = run.lastIndexOf(" ", size);
        if (cut <= 0) cut = size;
        out.push({ row, col, text: run.slice(0, cut) });
        const rest = run.slice(cut).replace(/^ +/, "");
        col += run.length - rest.length;
        run = rest;
      }
      if (run) out.push({ row, col, text: run });
    }
  });
  return out;
}

// Splits several screens ([{ lines }]) into at most `budget` pieces in all: the piece size
// grows until they fit. Returns one piece list per screen.
export function chunkScreens(screens, budget = MAX_CHUNKS) {
  let size = 10;
  for (;;) {
    const lists = screens.map((s) => pieces(s.lines, size));
    const count = lists.reduce((sum, l) => sum + l.length, 0);
    if (count <= budget || size >= 400) {
      // Still too many (very many short words on far-apart columns): keep an even sample.
      if (count > budget) {
        const keep = budget / count;
        let acc = 0;
        return lists.map((l) => l.filter(() => (acc += keep) >= 1 && ((acc -= 1), true)));
      }
      return lists;
    }
    size = Math.ceil(size * 1.4);
  }
}

// A screen's text (`hc read`) as the rows of a cols x rows grid: lines longer than the grid
// wrap, trailing blanks go, and at most `rows` rows stay (the last ones). Private-use
// characters (prompt icons from a Nerd Font) become spaces: the terminal draws them itself,
// a plain text element would show empty boxes.
export function screenLines(text, rows, cols = 0) {
  const lines = [];
  for (const raw of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/[-]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g, " ").replace(/\s+$/, "");
    if (cols > 0 && line.length > cols) for (let i = 0; i < line.length; i += cols) lines.push(line.slice(i, i + cols));
    else lines.push(line);
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return rows > 0 && lines.length > rows ? lines.slice(lines.length - rows) : lines;
}

// ---------------------------------------------------------------- paths

// A deterministic 0..1 number per piece, for small differences between neighbours.
export function jitter(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// When a piece starts and ends its fall (in effect progress), from how far out it starts:
// what is near the hole goes first, the far corners last.
export function schedule(distance, reach, seed = 0) {
  const far = clamp(distance / Math.max(1, reach), 0, 1);
  const start = 0.04 + 0.26 * far + 0.05 * jitter(seed);
  const end = Math.min(0.9, 0.58 + 0.28 * far + 0.04 * jitter(seed + 0.5));
  return { start, end };
}

// A piece at effect progress p: it spirals counterclockwise into `centre` on a logarithmic
// spiral, slowly at first, then faster; near the hole it shrinks, heats up and fades.
//   piece: { x, y } its centre at rest, { start, end } from schedule()
//   centre: { x, y, hole } now (the hole's radius: where text is gone)
// Returns { x, y, scale, alpha, heat, q } (q: 0 at rest, 1 swallowed).
export function fall(p, piece, centre) {
  const q = clamp((p - piece.start) / (piece.end - piece.start), 0, 1);
  const dx = piece.x - centre.x, dy = piece.y - centre.y;
  const r0 = Math.hypot(dx, dy);
  if (q <= 0) return { x: piece.x, y: piece.y, scale: 1, alpha: 1, heat: 0, q };
  const shrink = 1 - easeIn(q, 2.2);
  const r = r0 * shrink;
  // Logarithmic spiral: the turn grows with the logarithm of how far it has come in.
  const turn = 1.6 * Math.log(1 / Math.max(shrink, 0.004)) + 0.3 * q;
  // Screen y points down, so counterclockwise is a negative rotation of (dx, dy).
  const cos = Math.cos(-turn), sin = Math.sin(-turn);
  const edge = Math.max(centre.hole, 6);
  const near = clamp((r - edge) / (edge * 3.5), 0, 1);
  return {
    x: centre.x + (dx * cos - dy * sin) * shrink,
    y: centre.y + (dx * sin + dy * cos) * shrink,
    scale: mix(0.3, 1, Math.pow(clamp(r / Math.max(1, Math.min(r0, edge * 7)), 0, 1), 0.7)),
    alpha: q >= 1 ? 0 : clamp((r - edge * 0.8) / (edge * 1.4), 0, 1),
    heat: 1 - near,
    q,
  };
}

// "#rrggbb" between two colours.
export function blend(a, b, t) {
  const pa = parseInt(a.slice(1, 7), 16), pb = parseInt(b.slice(1, 7), 16);
  const ch = (shift) => Math.round(mix((pa >> shift) & 255, (pb >> shift) & 255, clamp(t, 0, 1)));
  return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

// Text colour by heat: its own colour, then yellow, orange and red at the horizon.
export function heatColor(base, heat) {
  if (heat <= 0) return base;
  if (heat < 0.45) return blend(base, "#e6c384", heat / 0.45);
  if (heat < 0.8) return blend("#e6c384", "#ffa066", (heat - 0.45) / 0.35);
  return blend("#ffa066", "#e82424", (heat - 0.8) / 0.2);
}
