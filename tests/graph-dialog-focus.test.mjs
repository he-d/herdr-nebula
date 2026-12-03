// The graph's confirm dialog without fields (Discard): it takes the keyboard, Enter confirms,
// and closing it hands the keyboard back to the section that opened it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dialogFor, initialValues, validate } from '../mods/nebula-changes/graph/git.js';

const source = await readFile(new URL('../mods/nebula-changes/graph/dialog.js', import.meta.url), 'utf8');
const log = [];
let current = {};
const element = new Proxy({}, { get: () => () => element });
const dependencies = {
  surface: () => element, uiButton: () => element, UI: { padding: 16 }, div: () => element, svg: () => element,
  v_flex: () => element, h_flex: () => element, InputState: { new: () => ({ on() {}, focus() {}, value: () => '' }) }, Input: { new: () => element },
  props: () => current, closeOverlay: (id) => log.push(`close ${id}`), theme: () => ({}),
  dialogFor, initialValues, validate, icon: (name) => name,
  perform: async (action) => { log.push(`perform ${action.type}`); return { ok: true }; },
  requestFocus: (target) => log.push(`focus ${target}`),
};
const body = source.replace(/^import .*;\n/gm, '').replace('export class Dialog', 'return class Dialog');
const Dialog = Function(...Object.keys(dependencies), body)(...Object.values(dependencies));

function open(ctx = { returnTo: 'changes' }) {
  current = { action: { type: 'discard', path: 'a.js', xy: ' M', hasHead: true }, ctx, overlay: 'o1' };
  log.length = 0;
  let focused = 0;
  const timers = [];
  const handle = { focus() { focused++; }, is_focused: () => false };
  const tasks = [];
  const cx = { focus_handle: () => handle, timer: { after: (ms, fn) => timers.push([ms, fn]) }, spawn: (fn) => tasks.push(fn(cx)), notify() {} };
  const dialog = new Dialog();
  dialog.init(cx);
  return { dialog, cx, timers, tasks, focused: () => focused };
}

test('takes the keyboard now, once drawn, and once more', () => {
  const d = open();
  assert.equal(d.focused(), 1);
  assert.deepEqual(d.timers.map(([ms]) => ms), [30, 600]);
  for (const [, fn] of d.timers) fn();
  assert.equal(d.focused(), 3);
  assert.equal(d.dialog.focusedInput, -1, 'no field: Enter confirms');
});

test('confirm runs the action, closes, and the keyboard goes back', async () => {
  const d = open();
  d.dialog.confirm(d.cx);
  await Promise.all(d.tasks);
  assert.deepEqual(log, ['perform discard', 'close o1', 'focus changes']);
  d.dialog.close();
  assert.deepEqual(log, ['perform discard', 'close o1', 'focus changes'], 'only once');
});

test('cancel or Herdr closing it: the keyboard goes back; without returnTo nothing moves', () => {
  let d = open();
  d.dialog.finish();
  assert.deepEqual(log, ['close o1', 'focus changes']);
  d = open();
  d.dialog.close();
  assert.deepEqual(log, ['focus changes']);
  d = open({});
  d.dialog.finish();
  assert.deepEqual(log, ['close o1']);
});
