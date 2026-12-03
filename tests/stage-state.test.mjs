import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageState } from '../mods/nebula-changes/appearance.js';

test('index and work tree sides of git status XY', () => {
  const s = (xy) => { const { staged, unstaged } = stageState(xy); return [staged, unstaged]; };
  assert.deepEqual(s('??'), [false, true], 'untracked: nothing staged');
  assert.deepEqual(s(' M'), [false, true]);
  assert.deepEqual(s('M '), [true, false]);
  assert.deepEqual(s('MM'), [true, true], 'partly staged');
  assert.deepEqual(s('A '), [true, false]);
  assert.deepEqual(s('AM'), [true, true]);
  assert.deepEqual(s('D '), [true, false]);
  assert.deepEqual(s(' D'), [false, true]);
});

test('conflicts are unstaged until marked resolved', () => {
  for (const xy of ['UU', 'AA', 'DD', 'AU', 'UD', 'UA', 'DU']) {
    assert.deepEqual(stageState(xy), { staged: false, unstaged: true, conflict: true }, xy);
  }
});
