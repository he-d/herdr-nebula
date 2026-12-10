import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange } from '../mods/nebula-spaces/order.js';

const space = (id, status = null, changed = null) => ({ w: { id, status, tabs: [{ changed_at: changed }] }, g: null });
const ids = (rows) => rows.map((r) => r.w.id);

test('spaces keep their order whatever their agents do', () => {
  const list = [space('a'), space('b', 'working', 10), space('c', 'idle', 99), space('d', 'done', 30), space('e', 'blocked', 20)];
  assert.deepEqual(ids(arrange(list)), ['a', 'b', 'c', 'd', 'e']);
});

test('a worktree goes under its checkout, which stays where it is', () => {
  const main = { ...space('main'), g: { repo: 'r', linked: false } };
  const tree = { ...space('tree', 'working', 5), g: { repo: 'r', linked: true } };
  const out = arrange([space('x', 'done', 1), main, space('y'), tree]);
  assert.deepEqual(ids(out), ['x', 'main', 'tree', 'y']);
  assert.equal(out[2].tree, '└─');
});

test('a worktree whose checkout has no space of its own stays where it is', () => {
  const tree = { ...space('tree', 'working', 5), g: { repo: 'r', linked: true } };
  assert.deepEqual(ids(arrange([space('a'), tree, space('b')])), ['a', 'tree', 'b']);
});

test('machine blocks keep their order', () => {
  const remote = { ...space('r', 'working', 50), w: { id: 'r', machine: 'box', status: 'working', tabs: [{ changed_at: 50 }] } };
  assert.deepEqual(ids(arrange([space('a'), space('b', 'done', 1), remote])), ['a', 'b', 'r']);
});
