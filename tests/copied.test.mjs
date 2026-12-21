import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { SelectionWatch, selectionKey, QUICK, AFTER_DRAG, AFTER_CLICK } from '../mods/nebula-bar/copied.js';

// What focused() gives: the focused terminal and its selection (inclusive cells).
const at = (terminal, start, end) => ({ terminal, selection: start ? { start: { row: start[0], col: start[1] }, end: { row: end[0], col: end[1] } } : null });

test('selectionKey: the terminal and both ends, or null without one', () => {
  assert.equal(selectionKey(at('t1', [3, 0], [4, 7])), 't1 3:0 4:7');
  assert.equal(selectionKey(at('t1')), null);
  assert.equal(selectionKey({ terminal: null, selection: { start: { row: 0, col: 0 }, end: { row: 0, col: 1 } } }), null);
  assert.equal(selectionKey(null), null);
});

test('a drag that selects: the release finishes it, soon after', () => {
  const w = new SelectionWatch();
  w.see(at('t1'), 0);
  w.move(true, 100);
  w.see(at('t1', [2, 0], [2, 4]), 120);
  w.move(true, 200);
  w.see(at('t1', [2, 0], [5, 9]), 220);
  // Held still for a while before letting go: still the drag's selection.
  const done = w.release(at('t1', [2, 0], [5, 9]), 2000);
  assert.deepEqual(done, { terminal: 't1', key: 't1 2:0 5:9', wait: AFTER_DRAG });
});

test('a double click selects a word without a drag: it counts, with time for a third click', () => {
  const w = new SelectionWatch();
  w.see(at('t1'), 0);
  w.see(at('t1', [7, 4], [7, 11]), 1000);
  assert.deepEqual(w.release(at('t1', [7, 4], [7, 11]), 1080), { terminal: 't1', key: 't1 7:4 7:11', wait: AFTER_CLICK });
  // The bar didn't redraw before the release: the release sees the change itself.
  const quiet = new SelectionWatch();
  quiet.see(at('t1'), 0);
  assert.equal(quiet.release(at('t1', [1, 0], [1, 5]), 5000)?.wait, AFTER_CLICK);
});

test('a selection made before the press stays: select all, then a click on a tab or a drag of a splitter', () => {
  const w = new SelectionWatch();
  w.see(at('t1', [0, 0], [40, 79]), 1000);
  assert.equal(w.release(at('t1', [0, 0], [40, 79]), 1000 + QUICK + 1), null);
  w.move(true, 3000);
  w.move(true, 3100);
  assert.equal(w.release(at('t1', [0, 0], [40, 79]), 3200), null);
});

test('no selection, or one cell, is nothing to copy', () => {
  const w = new SelectionWatch();
  w.move(true, 10);
  assert.equal(w.release(at('t1'), 20), null);
  w.see(at('t1', [3, 3], [3, 3]), 30);
  assert.equal(w.release(at('t1', [3, 3], [3, 3]), 40), null);
});

test('a drag that ended outside the window is forgotten at the next move without the button', () => {
  const w = new SelectionWatch();
  w.see(at('t1', [0, 0], [9, 9]), 0);
  w.move(true, 5000);
  w.move(false, 6000);
  // A plain click later, long after the selection was made: not a fresh one.
  assert.equal(w.release(at('t1', [0, 0], [9, 9]), 7000), null);
});

test('another terminal\'s selection is a change too', () => {
  const w = new SelectionWatch();
  w.see(at('t1', [0, 0], [0, 5]), 0);
  w.move(true, 5000);
  w.see(at('t2', [0, 0], [0, 5]), 5050);
  assert.equal(w.release(at('t2', [0, 0], [0, 5]), 5100)?.terminal, 't2');
});

test('the bar wires it: the whole window\'s drags and releases, the selection cleared, the note', async () => {
  const source = await readFile(new URL('../mods/nebula-bar/main.js', import.meta.url), 'utf8');
  assert.match(source, /on_window_mouse_move\(/);
  assert.match(source, /on_window_mouse_up\("left"/);
  assert.match(source, /run\("terminal\.clear_selection", \{ terminal: done\.terminal \}\)/);
  assert.match(source, /copy_on_select === false/);
  assert.match(source, /notify\(\{ title: COPIED/);
});
