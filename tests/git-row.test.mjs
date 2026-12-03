import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { diffRows, splitRows, SPLIT_MIN } from '../mods/nebula-changes/diff.js';

const source = await readFile(new URL('../mods/nebula-changes/main.js', import.meta.url), 'utf8');
const calls = [];
let failOn = null;
const refs = 'refs/heads/main\nrefs/heads/feat\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/remotes/origin/fix/x\n';
const element = new Proxy({}, { get: () => () => element });
const dependencies = {
  diffRows, splitRows, SPLIT_MIN,
  View: class {}, div: () => element, image: () => element, svg: () => element, v_flex: () => element, h_flex: () => element,
  InputState: { new: () => ({ on() {}, value: () => '', set_value() {} }) }, Input: { new: () => element }, Scrollbar: { vertical: () => element },
  v_virtual_list: () => element, spaces: () => [{ active: true, folder: '/repo' }], focused: () => ({}), panes: () => [],
  exec: async (cmd, args) => { calls.push(args.join(' ')); return { code: args[0] === failOn ? 1 : 0, stdout: args.includes('for-each-ref') ? refs : '', stderr: `${args[0]} broke` }; },
  readTextFile: async () => null, watchFolder: async () => {}, theme: () => ({}), settings: () => ({}),
  fileAppearance: () => ({ icon: '_file' }), gitStatus: () => 'M', statusColor: () => '#ffffff',
};
const body = source.replace(/^import .*;\n/gm, '').replace('export default class', 'return class');
const Changes = Function(...Object.keys(dependencies), body)(...Object.values(dependencies));

async function press(setup, action) {
  calls.length = 0;
  const panel = new Changes();
  let spawned;
  const cx = { spawn: (fn) => { spawned = fn(cx); }, notify() {} };
  Object.assign(panel, { root: '/repo', on: null, context: JSON.stringify({ cwd: '/repo', on: null }), files: [], message: '', input: { set_value() {} }, refresh() {} }, setup);
  action(panel, cx);
  await spawned;
  return panel;
}

failOn = 'add';
let panel = await press({ message: 'msg' }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['add -A'], 'commit must not run after add fails');
assert.match(panel.note, /^Commit failed: add broke/);
assert.equal(panel.busy, false);

failOn = null;
await press({ sync: { upstream: false } }, (p, cx) => p.push(cx));
assert.deepEqual(calls, ['push -u origin HEAD'], 'push without upstream sets it');
await press({ sync: { upstream: true } }, (p, cx) => p.push(cx));
assert.deepEqual(calls, ['push'], 'push with upstream is plain');

panel = await press({}, (p, cx) => p.toggleBranches(cx));
assert.deepEqual(panel.branches, ['main', 'feat', 'fix/x'], 'local first, remote short names, no HEAD or duplicates');
await press({}, (p, cx) => p.switchTo('fix/x', cx));
assert.deepEqual(calls, ['switch fix/x']);

// Staging: a file's box stages what is left of it, or unstages a fully staged file.
const file = (staged, unstaged, path = ':odd name.js') => ({ path, staged, unstaged, conflict: false });
await press({ hasHead: true }, (p, cx) => p.toggleStage(file(false, true), cx));
assert.deepEqual(calls, ['--literal-pathspecs add -A -- :odd name.js'], 'stage one file, its path taken literally');
await press({ hasHead: true }, (p, cx) => p.toggleStage(file(true, true), cx));
assert.deepEqual(calls, ['--literal-pathspecs add -A -- :odd name.js'], 'a partly staged file stages the rest');
await press({ hasHead: true }, (p, cx) => p.toggleStage(file(true, false), cx));
assert.deepEqual(calls, ['--literal-pathspecs restore --staged -- :odd name.js'], 'unstage from HEAD');
await press({ hasHead: false }, (p, cx) => p.toggleStage(file(true, false), cx));
assert.deepEqual(calls, ['--literal-pathspecs rm --cached -q -- :odd name.js'], 'before the first commit: out of the index');
await press({}, (p, cx) => p.stageAll(cx));
assert.deepEqual(calls, ['add -A']);
await press({ hasHead: true }, (p, cx) => p.unstageAll(cx));
assert.deepEqual(calls, ['restore --staged -- .']);
await press({ hasHead: false }, (p, cx) => p.unstageAll(cx));
assert.deepEqual(calls, ['rm --cached -r -q -- .']);

// Commit: the staged files when there are any, else everything.
await press({ message: 'msg', files: [file(true, false, 'a.js'), file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['commit -m msg'], 'only what is staged');
await press({ message: 'msg', files: [file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['add -A', 'commit -m msg'], 'nothing staged: all of it');

console.log('Git runner stops at the first failure; Push picks -u origin HEAD only without an upstream; staging, and committing what is staged');
