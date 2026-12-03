import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffRows, splitRows } from '../mods/nebula-changes/diff.js';

const lines = [
  '@@ -10,6 +10,6 @@ function f() {',
  ' keep',
  '-old a',
  '-old b',
  '+new a',
  ' between',
  '+only added',
  '-only removed',
  '\\ No newline at end of file',
];

test('rows carry the old number on context lines too', () => {
  const rows = diffRows(lines);
  assert.deepEqual(rows[1], { kind: ' ', old: 10, number: 10, text: 'keep' });
  assert.deepEqual(rows[2], { kind: '-', number: 11, text: 'old a' });
  assert.deepEqual(rows[4], { kind: '+', number: 11, text: 'new a' });
  assert.deepEqual(rows[5], { kind: ' ', old: 13, number: 12, text: 'between' });
});

test('removed and added lines pair up, the shorter side blank', () => {
  const pairs = splitRows(diffRows(lines));
  const show = (c) => c ? `${c.kind}${c.number} ${c.text}` : '·';
  assert.deepEqual(pairs.map((p) => 'left' in p ? `${show(p.left)} | ${show(p.right)}` : `[${p.kind}] ${p.text}`), [
    '[@] @@ -10,6 +10,6 @@ function f() {',
    ' 10 keep |  10 keep',
    '-11 old a | +11 new a',
    '-12 old b | ·',
    ' 13 between |  12 between',
    '· | +13 only added',
    '-14 only removed | ·',
    '[] \\ No newline at end of file',
  ]);
});

test('a new file is all right side', () => {
  const pairs = splitRows(diffRows(['@@ -0,0 +1,2 @@', '+a', '+b']));
  assert.deepEqual(pairs.slice(1).map((p) => [p.left, p.right.number]), [[null, 1], [null, 2]]);
});
