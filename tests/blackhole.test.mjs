import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  APP_MS, TAB_MS, SHEET, STARS, FLASH, MAX_CHUNKS, frameParams, frameAt, cellOf, stageAt, coverRect, share, layoutRects, paneRects,
  guessPaneRects, tabTree, textGrid, pieces, chunkScreens, screenLines, schedule, fall, blend, heatColor,
} from '../mods/nebula-blackhole/effect.js';
import { playsEffect } from '../mods/nebula-close/safe-close.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const root = new URL('../', import.meta.url);

test('the tab effect is the shorter one', () => {
  assert.equal(APP_MS, 1500);
  assert.equal(TAB_MS, 1000);
});

test('the art the mod draws is in the repo, in the size effect.js says', () => {
  const size = (file) => {
    const png = readFileSync(new URL(file, root));
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };
  assert.deepEqual(size(SHEET.file), [SHEET.cols * SHEET.cell, SHEET.rows * SHEET.cell]);
  assert.deepEqual(size(STARS.file), [STARS.width, STARS.height]);
  assert.deepEqual(size(FLASH.file), [FLASH.size, FLASH.size]);
  assert.ok(SHEET.frames <= SHEET.cols * SHEET.rows);
  assert.ok(existsSync(new URL('mods/nebula-blackhole/doc-get.json', root)));
  assert.equal(JSON.parse(readFileSync(new URL('mods/nebula-blackhole/doc-get.json', root), 'utf8')).method, 'doc.get');
});

test('the galaxy only ever turns one way, faster and faster, and ends as a black hole', () => {
  let last = frameParams(0);
  assert.equal(last.phi, 0);
  assert.equal(last.morph, 0);
  assert.equal(last.shadow, 0);
  assert.equal(last.scale, 1);
  let step = 0;
  for (let k = 1; k < SHEET.frames; k++) {
    const f = frameParams(k / (SHEET.frames - 1));
    assert.ok(f.phi > last.phi, 'turns on');
    assert.ok(f.phi - last.phi >= step - 1e-9, 'never slows');
    assert.ok(f.shadow >= last.shadow && f.scale <= last.scale && f.morph >= last.morph);
    step = f.phi - last.phi;
    last = f;
  }
  assert.equal(last.morph, 1);
  assert.ok(last.shadow > 0.05);
  // While the galaxy is still large, neighbouring frames are close enough to blend.
  const early = frameParams(16 / 35).phi - frameParams(15 / 35).phi;
  assert.ok(early < (15 * Math.PI) / 180, `${early} rad between early frames`);
});

test('frames blend into their neighbour and stop at the last one', () => {
  assert.deepEqual(frameAt(0, 36), { index: 0, next: 1, blend: 0 });
  const mid = frameAt(0.5, 36);
  assert.equal(mid.index, 17);
  assert.equal(mid.next, 18);
  near(mid.blend, 0.5);
  assert.deepEqual(frameAt(1, 36), { index: 35, next: 35, blend: 0 });
  assert.deepEqual(frameAt(7, 36), { index: 35, next: 35, blend: 0 });
  assert.deepEqual(cellOf(0), { col: 0, row: 0 });
  assert.deepEqual(cellOf(SHEET.cols + 2), { col: 2, row: 1 });
});

test('quitting: the sprite starts on the wallpaper galaxy, ends as a point in the middle, in the dark', () => {
  const stage = { width: 1600, height: 900 };
  const from = { x: 1008, y: 450, size: 1125 };
  const start = stageAt(0, stage, from, 'app');
  assert.deepEqual([start.x, start.y, start.size], [1008, 450, 1125]);
  assert.equal(start.wallpaper, 1);
  assert.equal(start.dark, 0);
  assert.equal(start.hole, 0);
  const mid = stageAt(0.7, stage, from, 'app');
  near(mid.x, 800);
  near(mid.y, 450);
  assert.ok(mid.hole > 20, 'a hole to fall into');
  assert.equal(mid.wallpaper, 0);
  const end = stageAt(1, stage, from, 'app');
  assert.equal(end.size, 0);
  assert.equal(end.dark, 1);
  assert.equal(end.flash, 0);
  assert.ok(stageAt(0.92, stage, from, 'app').flash > 0.9, 'the flash peaks before the dark');
});

test('a tab: the hole fades in at the middle of the tab, smaller, and nothing goes dark', () => {
  const stage = { width: 1000, height: 600 };
  const start = stageAt(0, stage, null, 'tab');
  assert.deepEqual([start.x, start.y], [500, 300]);
  assert.equal(start.opacity, 0);
  assert.ok(start.u > 0, 'the galaxy is already turning');
  const mid = stageAt(0.6, stage, null, 'tab');
  assert.equal(mid.opacity, 1);
  assert.ok(mid.size < 600);
  for (const p of [0, 0.5, 0.9, 1]) assert.equal(stageAt(p, stage, null, 'tab').dark, 0);
  assert.equal(stageAt(1, stage, null, 'tab').size, 0);
});

test('cover: the picture fills the window and overflows the longer side evenly', () => {
  assert.deepEqual(coverRect(1920, 1080, 1920, 1080), { x: 0, y: 0, w: 1920, h: 1080, scale: 1 });
  const wide = coverRect(1920, 1080, 1920, 540);
  assert.deepEqual([wide.x, wide.y, wide.w, wide.h], [0, -270, 1920, 1080]);
  const tall = coverRect(1920, 1080, 960, 1080);
  assert.deepEqual([tall.x, tall.y, tall.w, tall.h], [-480, 0, 1920, 1080]);
});

test('share: px first, weights split the rest, gaps between', () => {
  assert.deepEqual(share([{ px: 100 }, { weight: 1 }, { weight: 3 }], 520, 10), [100, 100, 300]);
  assert.deepEqual(share([undefined, undefined], 210, 10), [100, 100]);
  assert.deepEqual(share([{ px: 300 }], 100), [300]);
});

const layout = {
  id: 'root', type: 'column', children: [
    { id: 'ctl', type: 'block', size: { px: 0 }, content: { mod: 'x' } },
    { id: 'topbar', type: 'row', size: { px: 30 }, children: [{ id: 'bar-left', type: 'block', size: { weight: 3 } }, { id: 'bar-right', type: 'block', size: { px: 90 } }] },
    { id: 'desk', type: 'row', padding: 10, gap: 10, children: [
      { id: 'sidebar', type: 'column', size: { px: 240 }, gap: 10, children: [{ id: 'spaces', type: 'block' }, { id: 'footer', type: 'block', size: { px: 80 } }] },
      { id: 'work', type: 'column', gap: 10, children: [
        { id: 'tabs', type: 'block', size: { px: 36 } },
        { id: 'body', type: 'row', gap: 10, children: [
          { id: 'main', type: 'block', content: { tab: 'active', pane: { gap: 10 } } },
          { id: 'panel', type: 'stack', size: { px: 400 }, hidden: true, active: 'b', children: [{ id: 'a', type: 'block' }, { id: 'b', type: 'block' }] },
        ] },
      ] },
    ] },
  ],
};

test('layoutRects: the tab block of a Nebula-like layout', () => {
  const { rects, tab } = layoutRects(layout, 1280, 800);
  assert.deepEqual(rects.topbar, { x: 0, y: 0, w: 1280, h: 30 });
  assert.deepEqual(rects['bar-right'], { x: 1190, y: 0, w: 90, h: 30 });
  assert.deepEqual(rects.sidebar, { x: 10, y: 40, w: 240, h: 750 });
  assert.deepEqual(rects.footer, { x: 10, y: 710, w: 240, h: 80 });
  assert.deepEqual(rects.tabs, { x: 260, y: 40, w: 1010, h: 36 });
  assert.equal(tab.node.id, 'main');
  assert.deepEqual(tab.rect, { x: 260, y: 86, w: 1010, h: 704 });
  assert.equal(rects.panel, undefined, 'a hidden node takes no room');
});

test('layoutRects: an open side panel and a hidden sidebar move the tab block; a stack shows its active child', () => {
  const open = structuredClone(layout);
  const desk = open.children[2];
  desk.children[0].hidden = true;
  desk.children[1].children[1].children[1].hidden = false;
  const { rects, tab } = layoutRects(open, 1280, 800);
  assert.deepEqual(tab.rect, { x: 10, y: 86, w: 850, h: 704 });
  assert.deepEqual(rects.panel, { x: 870, y: 86, w: 400, h: 704 });
  assert.deepEqual(rects.b, rects.panel);
  assert.equal(rects.a, undefined);
});

const tree = {
  type: 'row', id: 'tab1', children: [
    { type: 'block', id: 'p1', size: { weight: 0.25 }, content: { terminal: 't1' } },
    { type: 'column', id: 's1', size: { weight: 0.25 }, children: [{ type: 'block', id: 'p2', content: { terminal: 't2' } }, { type: 'block', id: 'p3', content: { mod: 'viewer' } }] },
    { type: 'block', id: 'p4', size: { weight: 0.5 }, content: { terminal: 't4' } },
  ],
};

test('paneRects: weights and gaps of a split tree, a zoomed pane alone, a mod pane without terminal', () => {
  const rect = { x: 100, y: 50, w: 820, h: 410 };
  const list = paneRects(tree, rect, 10);
  assert.deepEqual(list.map((p) => p.pane), ['p1', 'p2', 'p3', 'p4']);
  assert.deepEqual(list[0], { pane: 'p1', terminal: 't1', x: 100, y: 50, w: 200, h: 410 });
  assert.deepEqual(list[1], { pane: 'p2', terminal: 't2', x: 310, y: 50, w: 200, h: 200 });
  assert.deepEqual(list[2], { pane: 'p3', terminal: null, x: 310, y: 260, w: 200, h: 200 });
  assert.deepEqual(list[3], { pane: 'p4', terminal: 't4', x: 520, y: 50, w: 400, h: 410 });
  assert.deepEqual(paneRects(tree, rect, 10, 'p2'), [{ pane: 'p2', terminal: 't2', ...rect }]);
  assert.equal(paneRects(tree, rect, 10, 'gone').length, 4);
});

test('without a split tree the panes are guessed side by side', () => {
  const list = guessPaneRects([{ pane: 'a', terminal: 't1' }, { pane: 'b', terminal: 't2' }], { x: 0, y: 0, w: 210, h: 100 }, 10);
  assert.deepEqual(list, [{ pane: 'a', terminal: 't1', x: 0, y: 0, w: 100, h: 100 }, { pane: 'b', terminal: 't2', x: 110, y: 0, w: 100, h: 100 }]);
});

test('tabTree finds a tab in the core document, also by a remote id', () => {
  const doc = { spaces: [{ id: 's', tabs: [{ id: 'other', root: {} }, { id: 'tab1', root: tree }] }] };
  assert.equal(tabTree(doc, 'tab1'), tree);
  assert.equal(tabTree(doc, 'vps/tab1'), tree);
  assert.equal(tabTree(doc, 'nope'), null);
  assert.equal(tabTree(null, 'tab1'), null);
});

test('textGrid: cells from the room the frame leaves, the grid centred in it', () => {
  // As measured in the app: a 1454 x 754 pane, 2px border, 30px header, 12px padding, 174 x 42 cells.
  const grid = textGrid({ x: 263, y: 86, w: 1454.3, h: 754 }, 174, 42, { border: 2, header: 30, headerBottom: false, padX: 12, padY: 12 });
  near(grid.cellW, (1454.3 - 28) / 174.5);
  near(grid.cellH, (754 - 58) / 42.5);
  near(grid.x, 263 + 14 + grid.cellW / 4);
  near(grid.y, 86 + 2 + 30 + 12 + grid.cellH / 4);
  const bottom = textGrid({ x: 0, y: 0, w: 100, h: 100 }, 10, 5, { border: 0, header: 20, headerBottom: true, padX: 0, padY: 0 });
  near(bottom.y, bottom.cellH / 4);
  assert.deepEqual(textGrid({ x: 0, y: 0, w: 100, h: 100 }, 0, 0, { border: 0, header: 0, padX: 0, padY: 0 }).cellW, 0);
});

test('screenLines: the last rows, long lines wrapped, icons blanked, trailing blanks gone', () => {
  assert.deepEqual(screenLines('a\r\nb  \n\n  \n', 10), ['a', 'b']);
  assert.deepEqual(screenLines('1\n2\n3\n4', 2), ['3', '4']);
  assert.deepEqual(screenLines('abcdefgh\nxy', 5, 3), ['abc', 'def', 'gh', 'xy']);
  assert.deepEqual(screenLines(' ~\\repo 󰀀x', 5, 80), ['  ~\\repo  x']);
  assert.deepEqual(screenLines(null, 5), []);
});

test('pieces: cut at spaces, columns kept, blank stretches skipped', () => {
  assert.deepEqual(pieces(['  hello world   far'], 40), [{ row: 0, col: 2, text: 'hello world' }, { row: 0, col: 16, text: 'far' }]);
  const cut = pieces(['the quick brown fox'], 10);
  assert.deepEqual(cut, [{ row: 0, col: 0, text: 'the quick' }, { row: 0, col: 10, text: 'brown fox' }]);
  assert.deepEqual(pieces(['', 'abcdefghij'], 4), [{ row: 1, col: 0, text: 'abcd' }, { row: 1, col: 4, text: 'efgh' }, { row: 1, col: 8, text: 'ij' }]);
  for (const piece of pieces(['a bb  ccc dddd eeeee ffffff'], 6)) {
    assert.equal('a bb  ccc dddd eeeee ffffff'.slice(piece.col, piece.col + piece.text.length), piece.text);
  }
});

test('chunkScreens: never more pieces than the budget, however much text', () => {
  const line = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
  const screens = [{ lines: Array(50).fill(line) }, { lines: Array(50).fill(line) }];
  const lists = chunkScreens(screens);
  const count = lists[0].length + lists[1].length;
  assert.ok(count <= MAX_CHUNKS, `${count} pieces`);
  assert.ok(count > MAX_CHUNKS / 3, 'and not needlessly few');
  assert.equal(lists[0].length, lists[1].length);
  // Far-apart single letters can't be joined: an even sample stays.
  const sparse = [{ lines: Array(60).fill('a  b  c  d  e  f  g  h') }];
  assert.ok(chunkScreens(sparse, 100)[0].length <= 100);
  assert.deepEqual(chunkScreens([{ lines: ['hi'] }]), [[{ row: 0, col: 0, text: 'hi' }]]);
});

test('schedule: what is near the hole goes first, everything is gone before the collapse', () => {
  const nearPiece = schedule(10, 1000, 1), farPiece = schedule(1000, 1000, 2);
  assert.ok(nearPiece.start < farPiece.start && nearPiece.end < farPiece.end);
  for (let i = 0; i < 50; i++) {
    const s = schedule(i * 20, 1000, i);
    assert.ok(s.start >= 0 && s.start < s.end && s.end <= 0.9);
  }
});

test('fall: at rest until its turn, then counterclockwise inwards, ever closer, gone at the hole', () => {
  const centre = { x: 500, y: 400, hole: 40 };
  const piece = { x: 900, y: 400, start: 0.2, end: 0.8 }; // right of the hole
  assert.deepEqual(fall(0.1, piece, centre), { x: 900, y: 400, scale: 1, alpha: 1, heat: 0, q: 0 });
  let last = 400, lastAngle = 0;
  for (let p = 0.25; p < 0.8; p += 0.05) {
    const at = fall(p, piece, centre);
    const r = Math.hypot(at.x - centre.x, at.y - centre.y);
    assert.ok(r < last, 'closer');
    // Counterclockwise on a screen whose y points down: the angle (x to up) only grows.
    let angle = Math.atan2(-(at.y - centre.y), at.x - centre.x);
    while (angle < lastAngle - 1e-9) angle += 2 * Math.PI;
    assert.ok(angle > lastAngle, 'turns left');
    last = r;
    lastAngle = angle;
  }
  const first = fall(0.25, piece, centre);
  assert.ok(first.y < 400, 'from the right it first moves up');
  const end = fall(0.8, piece, centre);
  assert.equal(end.alpha, 0);
  assert.ok(fall(0.75, piece, centre).heat > 0.5, 'hot near the hole');
  assert.ok(fall(0.75, piece, centre).scale < 1, 'and smaller');
  assert.ok(lastAngle > Math.PI / 2, 'well over a quarter turn before it is gone');
});

test('fall follows a hole that moves', () => {
  const piece = { x: 100, y: 100, start: 0, end: 1 };
  const a = fall(0.999, piece, { x: 300, y: 300, hole: 10 }), b = fall(0.999, piece, { x: 700, y: 200, hole: 10 });
  assert.ok(Math.hypot(a.x - 300, a.y - 300) < 5);
  assert.ok(Math.hypot(b.x - 700, b.y - 200) < 10);
});

test('heat goes from the text colour through yellow and orange to red', () => {
  assert.equal(blend('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(heatColor('#dcd7ba', 0), '#dcd7ba');
  assert.equal(heatColor('#dcd7ba', 0.45), '#e6c384');
  assert.equal(heatColor('#dcd7ba', 0.8), '#ffa066');
  assert.equal(heatColor('#dcd7ba', 1), '#e82424');
});

test('only closing the tab on screen plays the effect, and only once', () => {
  const spaces = [
    { id: 'a', active: false, tabs: [{ id: 't1', active: true }] },
    { id: 'b', active: true, tabs: [{ id: 't2', active: false }, { id: 't3', active: true }] },
  ];
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't3' } }, spaces), true);
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't3' }, played: true }, spaces), false);
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't2' } }, spaces), false, 'not the shown tab of the shown space');
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't1' } }, spaces), false, 'the shown tab of another space');
  assert.equal(playsEffect({ command: 'pane.close', args: { pane: 'p' } }, spaces), false);
  assert.equal(playsEffect({ command: 'tab.close', args: {} }, spaces), false);
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't3' } }, []), false);
});

test('closing the shown tab starts the effect instead of closing; handed back as played, it closes', async () => {
  const { closeSafely } = await import('../mods/nebula-close/safe-close.js');
  const calls = [], plays = [];
  const spaces = [{ id: 's', active: true, folder: '/repo', tabs: [{ id: 't1', active: true }, { id: 't2', active: false }] }];
  const api = {
    spaces: () => spaces, panes: () => [{ pane: 'p1', tab: 't1', terminal: 'a' }, { pane: 'p2', tab: 't2', terminal: 'b' }],
    focused: () => ({ space: 's', tab: 't1', pane: 'p1' }), notify() {}, sleep: async () => {},
    command: async (command, args) => { calls.push([command, args]); return {}; },
    play: (request) => plays.push(request),
  };
  await closeSafely('tab.close', {}, api);
  assert.deepEqual(plays, [{ command: 'tab.close', args: { id: 't1' }, played: false }]);
  assert.deepEqual(calls, [], 'nothing closed yet');
  await closeSafely('tab.close', { id: 't1' }, api, true);
  assert.deepEqual(calls, [['tab.close', { id: 't1' }]]);
  await closeSafely('tab.close', { id: 't2' }, api);
  assert.deepEqual(calls[1], ['tab.close', { id: 't2' }], 'a tab that is not shown closes at once');
  await closeSafely('pane.close', { pane: 'p1' }, api);
  assert.equal(plays.length, 1, 'panes never play it');
});
