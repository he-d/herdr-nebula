import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, fold, matches, parseKeyQuery } from '../mods/nebula-keys/describe.js';

test('names actions by type in plain English', () => {
  assert.deepEqual(describe('tab.select:3'), { group: 'Tabs', label: 'Go to tab 3' });
  assert.deepEqual(describe('pane.go:left'), { group: 'Panes', label: 'Focus pane left' });
  assert.deepEqual(describe('mod.open:nebula-mod-manager'), { group: 'Dialogs', label: 'Open mod manager' });
  assert.deepEqual(describe('agent.next'), { group: 'Agents', label: 'Next agent' });
  assert.deepEqual(describe('send:\u0017'), { group: 'Terminal', label: 'Send keys' });
  assert.deepEqual(describe('something.new'), { group: 'Other', label: 'something.new' });
});

test('folds numbered runs into one row and leaves the rest', () => {
  const list = [1, 2, 3].map(n => ({ section: 's', keys: `alt-${n}`, action: `tab.select:${n}` }));
  list.push({ section: 's', keys: 'alt-left', action: 'tab.prev' }, { section: 's', keys: 'alt-5', action: 'tab.select:5' });
  const out = fold(list);
  assert.deepEqual(out.map(k => [k.keys, k.action]), [
    ['alt-1…3', 'tab.select:1…3'], ['alt-left', 'tab.prev'], ['alt-5', 'tab.select:5'],
  ]);
  assert.equal(describe(out[0].action).label, 'Go to tab 1…3');
});

test('does not fold keys whose number differs from the action', () => {
  const out = fold([{ keys: 'ctrl-1', action: 'tab.select:2' }, { keys: 'ctrl-2', action: 'tab.select:3' }]);
  assert.equal(out.length, 2);
});

test('finds a key however it is typed: alt+d, Alt + D, strg+shift+p, ⌘K, shift-f2', () => {
  const rows = ['alt-d', 'alt-down', 'ctrl-alt-d', 'ctrl-shift-p', 'super-k', 'cmd-s', 'shift-f2', 'f2', 'super-return', 'alt-enter', 'ctrl--', 'ctrl-+', 'ctrl-k ctrl-s']
    .map(keys => ({ keys, action: 'x.y', label: 'Something', group: 'Other' }));
  const found = (q) => rows.filter(k => matches(k, q)).map(k => k.keys);
  assert.deepEqual(found('alt+d'), ['alt-d']);
  assert.deepEqual(found('Alt + D'), ['alt-d']);
  assert.deepEqual(found('alt d'), ['alt-d']);
  assert.deepEqual(found('alt-d'), ['alt-d']);
  assert.deepEqual(found('alt+do'), ['alt-down']);
  assert.deepEqual(found('Strg+Shift+P'), ['ctrl-shift-p']);
  assert.deepEqual(found('shift+ctrl+p'), ['ctrl-shift-p']);
  assert.deepEqual(found('⌘K'), ['super-k']);
  assert.deepEqual(found('cmd+k'), ['super-k']);
  assert.deepEqual(found('win+s'), ['cmd-s']);
  assert.deepEqual(found('shift+f2'), ['shift-f2']);
  assert.deepEqual(found('f2'), ['shift-f2', 'f2']);
  assert.deepEqual(found('cmd+enter'), ['super-return']);
  assert.deepEqual(found('alt+return'), ['alt-enter']);
  assert.deepEqual(found('ctrl+-'), ['ctrl--']);
  assert.deepEqual(found('ctrl++'), ['ctrl-+']);
  assert.deepEqual(found('ctrl+s'), ['ctrl-k ctrl-s']);
  // Only modifiers so far: every key with at least those.
  assert.deepEqual(found('ctrl+alt+'), ['ctrl-alt-d']);
  assert.deepEqual(found('alt'), ['alt-d', 'alt-down', 'ctrl-alt-d', 'alt-enter']);
});

test('words still search labels, actions and groups', () => {
  const k = { keys: 'alt-d', action: 'nebula-bar.focus-devops', label: 'DevOps panel (again: close)', group: 'Other' };
  assert.equal(matches(k, 'devops'), true);
  assert.equal(matches(k, 'DevOps Panel'), true);
  assert.equal(matches(k, 'focus-dev'), true);
  assert.equal(matches(k, 'github'), false);
  assert.equal(matches(k, ''), true);
  assert.equal(parseKeyQuery('go to tab'), null);
  assert.equal(parseKeyQuery('zoom'), null);
  assert.equal(parseKeyQuery('c++'), null);
  assert.equal(matches({ keys: 'ctrl-shift-p', action: 'app.palette', label: 'Command palette', group: 'Dialogs' }, 'command palette'), true);
});
