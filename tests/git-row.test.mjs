import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { diffRows, splitRows, SPLIT_MIN } from '../mods/nebula-changes/diff.js';
// step() from the shared section helpers, without their herdr imports.
const sectionSource = await readFile(new URL('../ui/section.js', import.meta.url), 'utf8');
const { step } = Function('shared', 'setShared', 'focused', 'panes', 'run', sectionSource.replace(/^import .*;\n/gm, '').replace(/^export /gm, '') + '\nreturn { step };')(() => null, () => {}, () => null, () => [], () => {});

const source = await readFile(new URL('../mods/nebula-changes/main.js', import.meta.url), 'utf8');
const calls = [];
const dialogs = [];
let failOn = null;
const refs = 'refs/heads/main\nrefs/heads/feat\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/remotes/origin/fix/x\n';
const element = new Proxy({}, { get: () => () => element });
const dependencies = {
  diffRows, splitRows, SPLIT_MIN, step, openDialog: (action, ctx) => dialogs.push({ action, ctx }),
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

// Keys: j/k, arrows and g/G move through the files and show the diff; not while typing.
const three = ['a.js', 'b.js', 'c.js'].map((path) => ({ path, staged: false, unstaged: true }));
const key = (k) => ({ key: k, keystroke: k });
const nav = async (open, keys, setup = {}) => {
  const panel = new Changes(), tasks = [];
  const cx = { spawn: (fn) => tasks.push(fn(cx)), sleep: async () => {}, notify() {}, stop_propagation() { this.stopped = true; } };
  Object.assign(panel, { root: '/repo', context: JSON.stringify({ cwd: '/repo', on: null }), files: three, open, rows: [], hasHead: true,
    refresh() {}, input: { focus() { panel.messageFocused = true; } } }, setup);
  calls.length = 0; dialogs.length = 0;
  for (const k of keys) panel.onKey(key(k), cx);
  await Promise.all(tasks);
  return panel;
};
assert.equal((await nav(null, ['j'])).open, 'a.js', 'j with nothing open: the first file');
assert.equal((await nav('a.js', ['j', 'j'])).open, 'c.js');
assert.equal((await nav('c.js', ['j'])).open, 'c.js', 'stays on the last');
assert.equal((await nav('c.js', ['k', 'up'])).open, 'a.js');
assert.equal((await nav('b.js', ['shift-g'])).open, 'c.js');
assert.equal((await nav('b.js', ['g'])).open, 'a.js');
assert.equal((await nav('a.js', ['j'], { typing: true })).open, 'a.js', 'j types into the commit message');
assert.equal((await nav('a.js', ['j'], { branchTyping: true })).open, 'a.js', 'and into the new branch name');

// space stages the shown file (or unstages it), r asks to discard it, c goes to the commit message.
await nav('b.js', ['space']);
assert.deepEqual(calls, ['--literal-pathspecs add -A -- b.js']);
await nav('b.js', ['space'], { files: [{ path: 'b.js', staged: true, unstaged: false }] });
assert.deepEqual(calls, ['--literal-pathspecs restore --staged -- b.js']);
await nav('b.js', ['r'], { files: [{ path: 'b.js', xy: ' M', staged: false, unstaged: true }], head: 'abc', current: 'main' });
assert.deepEqual(dialogs.map((d) => [d.action.type, d.action.path, d.action.xy, d.ctx.head, d.ctx.current]), [['discard', 'b.js', ' M', 'abc', 'main']]);
assert.equal((await nav('b.js', ['c'])).messageFocused, true);
await nav(null, ['space', 'r']);
assert.deepEqual([calls, dialogs], [[], []], 'nothing shown: space and r do nothing');
const typed = await nav('b.js', ['space', 'r', 'c'], { typing: true });
assert.deepEqual([calls, dialogs, typed.messageFocused], [[], [], undefined], 'typing: the keys are text');

// Commit: the staged files when there are any, else everything.
await press({ message: 'msg', files: [file(true, false, 'a.js'), file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['commit -m msg'], 'only what is staged');
await press({ message: 'msg', files: [file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['add -A', 'commit -m msg'], 'nothing staged: all of it');

console.log('Git runner stops at the first failure; Push picks -u origin HEAD only without an upstream; staging, and committing what is staged');
