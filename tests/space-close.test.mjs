// Closing a whole space through nebula-close: the black hole first when it is the space on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSafely, playsEffect } from '../mods/nebula-close/safe-close.js';

const spaces = [
  { id: 'shown', active: true, tabs: [{ id: 't1', active: true }] },
  { id: 'other', active: false, tabs: [{ id: 't2', active: true }] },
];

function api({ play = true, fail = false } = {}) {
  const log = [];
  return {
    log,
    spaces: () => spaces, panes: () => [], focused: () => ({ space: 'shown', tab: 't1' }),
    notify: (n) => log.push(['notify', n.title]),
    run: async (command, args) => { if (fail) throw new Error('refused'); log.push(['run', command, args]); },
    command: async (command, args) => log.push(['command', command, args]),
    ...(play ? { play: async (request) => log.push(['play', request]) } : {}),
  };
}

test('the effect plays for the space on screen only, and once', () => {
  assert.equal(playsEffect({ command: 'space.close', args: { id: 'shown' } }, spaces), true);
  assert.equal(playsEffect({ command: 'space.close', args: { id: 'other' } }, spaces), false);
  assert.equal(playsEffect({ command: 'space.close', args: { id: 'shown' }, played: true }, spaces), false);
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't1' } }, spaces), true, 'tabs as before');
  assert.equal(playsEffect({ command: 'tab.close', args: { id: 't2' } }, spaces), false);
});

test('the shown space: the black hole first, with what to close afterwards', async () => {
  const a = api();
  await closeSafely('space.close', { id: 'shown' }, a);
  assert.deepEqual(a.log, [['play', { command: 'space.close', args: { id: 'shown' }, played: false }]]);
});

test('after the effect, or for another space, it closes at once, confirmed', async () => {
  let a = api();
  await closeSafely('space.close', { id: 'shown' }, a, true);
  assert.deepEqual(a.log, [['run', 'space.close', { id: 'shown', confirmed: true }]]);
  a = api();
  await closeSafely('space.close', { id: 'other' }, a);
  assert.deepEqual(a.log, [['run', 'space.close', { id: 'other', confirmed: true }]]);
  a = api({ play: false });
  await closeSafely('space.close', { id: 'shown' }, a);
  assert.deepEqual(a.log, [['run', 'space.close', { id: 'shown', confirmed: true }]], 'no effect to play: closes');
});

test('a space that is gone is left alone; a refused close says so', async () => {
  let a = api();
  await closeSafely('space.close', { id: 'gone' }, a);
  assert.deepEqual(a.log, []);
  a = api({ fail: true });
  await closeSafely('space.close', { id: 'other' }, a);
  assert.deepEqual(a.log, [['notify', 'Could not close space']]);
});
