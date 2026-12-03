// nebula-dialog's confirm with keys (Discard from Changes): d or Enter confirms, c or Esc
// cancels, the letters are underlined, and the keyboard goes back to the opener's section.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../mods/nebula-dialog/main.js', import.meta.url), 'utf8');
const log = [];
let current = {}, onKey = null;
const underlined = [];
// Elements record what matters here: the key handler, underlined letters, the button labels.
const element = new Proxy({}, { get: (_t, name) => {
  if (name === 'on_key_down') return (fn) => { onKey = fn; return element; };
  if (name === 'underline') return () => ({ child: (c) => { underlined.push(c); return element; } });
  return () => element;
} });
const dependencies = {
  View: class {}, div: () => element, v_flex: () => element, h_flex: () => element, InputState: { new: () => element }, Input: { new: () => element },
  props: () => current, theme: () => ({}), closeOverlay: (id) => log.push(`close ${id}`), run: (name) => log.push(`run ${name}`), nextCommand: () => new Promise(() => {}),
  surface: (_t, el) => el, button: () => element, inputFrame: () => element, dialogHeader: () => element, UI: { padding: 12, gap: 8, text: 13 },
  runNebula: (name) => log.push(`run ${name}`), requestFocus: (target) => log.push(`focus ${target}`),
};
const body = source.replace(/^import .*;\n/gm, '').replace(/^export function/gm, 'function').replace('export default class', 'return class');
const Dialog = Function(...Object.keys(dependencies), body)(...Object.values(dependencies));

function open(extra = {}) {
  current = { overlay: 'o1', mode: 'confirm', title: 'Discard changes', confirm: 'Discard', danger: true, keys: { confirm: 'd', cancel: 'c' },
    returnTo: 'changes', command: { name: 'nebula-changes.discard', args: {} }, ...extra };
  log.length = 0; underlined.length = 0;
  const dialog = new Dialog();
  dialog.init({}, { focus_handle: () => ({ focus() {} }), timer: { after() {} }, spawn() {} });
  dialog.render();
  const cx = { stop_propagation() {} };
  return { dialog, press: (key) => onKey({ key, keystroke: key }, cx) };
}

test('d and Enter confirm; the keyboard goes back', () => {
  for (const key of ['d', 'enter']) {
    const d = open();
    d.press(key);
    assert.deepEqual(log, ['close o1', 'run nebula-changes.discard', 'focus changes'], key);
  }
});

test('c and Esc cancel; nothing runs', () => {
  for (const key of ['c', 'escape']) {
    const d = open();
    d.press(key);
    assert.deepEqual(log, ['close o1', 'focus changes'], key);
  }
});

test('other letters do nothing; Herdr closing it still hands the keyboard back once', () => {
  const d = open();
  d.press('x');
  assert.deepEqual(log, []);
  d.dialog.close();
  d.dialog.close();
  assert.deepEqual(log, ['focus changes']);
});

test('D and C are underlined; without keys nothing is', () => {
  open();
  assert.deepEqual(underlined.sort(), ['C', 'D']);
  open({ keys: undefined });
  assert.deepEqual(underlined, []);
});

test('a confirm without keys: d is not a key, Enter still confirms', () => {
  const d = open({ keys: undefined });
  d.press('d');
  assert.deepEqual(log, []);
  d.press('enter');
  assert.deepEqual(log, ['close o1', 'run nebula-changes.discard', 'focus changes']);
});
