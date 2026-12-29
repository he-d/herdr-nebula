// Generated from ui/layout-rects.js. Edit that source, then run npm run sync-ui.
// Where the layout's nodes are: the rectangle of every node of a layout tree in a window of a
// given size. The black hole (nebula-blackhole) places its copy of the text with it, the agents'
// universe view (nebula-agents) sizes itself with it. No imports, so the tests load it in Node.

export const pad = (p) => (Array.isArray(p) ? { y: p[0] ?? 0, x: p[1] ?? p[0] ?? 0 } : { y: p ?? 0, x: p ?? 0 });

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
