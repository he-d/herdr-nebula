import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyHint, windowsKey } from '../ui/key-hint.js';

// As keys() gives them: the layout's own section and Herdr's global one.
const bound = [
  { section: 'global', keys: 'ctrl-shift-z', action: 'pane.zoom' },
  { section: 'global', keys: 'ctrl-shift-x', action: 'pane.close' },
  { section: 'global', keys: 'ctrl-shift-w', action: 'tab.close' },
  { section: 'layout:nebula', keys: 'super-f', action: 'pane.zoom' },
  { section: 'layout:nebula', keys: 'ctrl-shift-w', action: 'nebula-close.tab' },
  { section: 'layout:nebula', keys: 'super-return', action: 'terminal.open' },
  { section: 'layout:nebula', keys: 'alt-enter', action: 'pane.split:right' },
  { section: 'layout:other', keys: 'alt-z', action: 'pane.zoom' },
];
const nebula = (platform) => ({ layout: 'nebula', platform });

test("the layout's own key comes before Herdr's global one", () => {
  assert.equal(keyHint(bound, 'pane.zoom', nebula('linux')), 'super-f');
  assert.equal(keyHint(bound, 'pane.zoom', nebula('macos')), 'super-f');
  assert.equal(keyHint(bound, 'pane.split:right', nebula('linux')), 'alt-enter');
  assert.equal(keyHint(bound, 'pane.close', nebula('linux')), 'ctrl-shift-x');
});

test('on Windows a key without the Windows key comes first: Win+F opens the Feedback Hub', () => {
  assert.equal(keyHint(bound, 'pane.zoom', nebula('windows')), 'ctrl-shift-z');
  // With nothing else bound the Windows key is still the answer.
  assert.equal(keyHint(bound, 'terminal.open', nebula('windows')), 'super-return');
  assert.equal(keyHint(bound, 'pane.split:right', nebula('windows')), 'alt-enter');
  // Else another section's: Herdr copies with ctrl-shift-c in a terminal.
  const copy = [{ section: 'terminal', keys: 'ctrl-shift-c', action: 'terminal.copy' }, { section: 'layout:nebula', keys: 'super-c', action: 'terminal.copy' }];
  assert.equal(keyHint(copy, 'terminal.copy', nebula('windows')), 'ctrl-shift-c');
  assert.equal(keyHint(copy, 'terminal.copy', nebula('linux')), 'super-c');
});

test('a global key the layout binds to something else does not count, nor another layout', () => {
  assert.equal(keyHint(bound, 'tab.close', nebula('linux')), null);
  assert.equal(keyHint(bound, 'pane.zoom', { layout: 'bare', platform: 'linux' }), 'ctrl-shift-z');
  assert.equal(keyHint(bound, 'nothing.bound', nebula('windows')), null);
  assert.equal(keyHint(null, 'pane.zoom', nebula('windows')), null);
});

test('the Windows key, however keys.json writes it', () => {
  for (const k of ['super-f', 'win-f', 'cmd-shift-k', 'ctrl-super-x']) assert.ok(windowsKey(k), k);
  for (const k of ['ctrl-shift-z', 'alt-enter', 'f2', 'ctrl-shift-/']) assert.ok(!windowsKey(k), k);
});

test('which keys Windows keeps: the Windows key with a letter, digit, space, tab or arrow', async () => {
  const { windowsTakes } = await import('../ui/key-hint.js');
  for (const k of ['super-f', 'super-w', 'super-k', 'super-c', 'super-v', 'super-shift-space', 'win-1', 'cmd-s', 'super-left']) assert.ok(windowsTakes(k), k);
  for (const k of ['super-return', 'super-enter', 'ctrl-shift-z', 'alt-f', 'f2', 'super-k super-s']) assert.ok(!windowsTakes(k), k);
});

test('the keys list on Windows: a kept key says so and names the one that does the same', async () => {
  const { windowKeyNote } = await import('../ui/key-hint.js');
  const zoom = bound.find((b) => b.keys === 'super-f');
  assert.deepEqual(windowKeyNote(bound, zoom, 'nebula'), {
    note: 'Windows takes it · ctrl-shift-z',
    tip: 'Windows keeps Win+F for itself, so it never reaches Herdr. ctrl-shift-z does the same.',
  });
  // Its own section first: cmd-s saves Files, ctrl-s too.
  const files = [{ section: 'mod:nebula-files', keys: 'ctrl-s', action: 'nebula-files.save' }, { section: 'mod:nebula-files', keys: 'cmd-s', action: 'nebula-files.save' }];
  assert.equal(windowKeyNote(files, files[1], 'nebula').note, 'Windows takes it · ctrl-s');
  const topbar = { section: 'layout:nebula', keys: 'super-shift-space', action: 'layout.toggle:topbar' };
  assert.deepEqual(windowKeyNote([topbar], topbar, 'nebula'), {
    note: 'Windows takes it',
    tip: 'Windows keeps Win+Shift+Space for itself, so it never reaches Herdr. The palette runs it.',
  });
  assert.equal(windowKeyNote(bound, bound.find((b) => b.keys === 'super-return'), 'nebula'), null);
  assert.equal(windowKeyNote(bound, bound.find((b) => b.keys === 'ctrl-shift-z'), 'nebula'), null);
});
