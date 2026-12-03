import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { diffRows, splitRows, SPLIT_MIN } from '../mods/nebula-changes/diff.js';
import { parseStatus } from '../mods/nebula-changes/status.js';
import { discardDetail } from '../mods/nebula-changes/graph/git.js';
import { prUrl } from '../mods/nebula-changes/pr.js';
// step() from the shared section helpers, without their herdr imports.
const sectionSource = await readFile(new URL('../ui/section.js', import.meta.url), 'utf8');
const { step } = Function('shared', 'setShared', 'focused', 'panes', 'run', sectionSource.replace(/^import .*;\n/gm, '').replace(/^export /gm, '') + '\nreturn { step };')(() => null, () => {}, () => null, () => [], () => {});

const source = await readFile(new URL('../mods/nebula-changes/main.js', import.meta.url), 'utf8');
const calls = [];
// The discard confirm: overlays opened, shared state, actions performed.
const dialogs = [], store = new Map(), performed = [];
let failOn = null;
const refs = 'refs/heads/main\nrefs/heads/feat\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/remotes/origin/fix/x\n';
const element = new Proxy({}, { get: () => () => element });
const dependencies = {
  diffRows, splitRows, SPLIT_MIN, parseStatus, step, discardDetail, prUrl, window: () => ({ platform: 'windows' }),
  openOverlay: (spec) => dialogs.push(spec), shared: (k) => store.get(k), setShared: (k, v) => store.set(k, v),
  perform: async (action, values, ctx) => { performed.push({ action, ctx }); return { ok: true }; }, nextCommand: () => new Promise(() => {}),
  View: class {}, div: () => element, image: () => element, svg: () => element, v_flex: () => element, h_flex: () => element,
  InputState: { new: () => ({ on() {}, value: () => '', set_value() {} }) }, Input: { new: () => element }, Scrollbar: { vertical: () => element },
  v_virtual_list: () => element, spaces: () => [{ active: true, folder: '/repo' }], focused: () => ({}), panes: () => [],
  exec: async (cmd, args, options) => {
    if (gitImpl) return gitImpl(args, options);
    calls.push(args.join(' ')); return { code: args[0] === failOn ? 1 : 0, stdout: args.includes('for-each-ref') ? refs : '', stderr: `${args[0]} broke` };
  },
  readTextFile: async () => null, watchFolder: () => new Promise(() => {}), theme: () => ({}), settings: () => ({}),
  fileAppearance: () => ({ icon: '_file' }), gitStatus: () => 'M', statusColor: () => '#ffffff',
  stageState: (xy) => ({ staged: xy[0] !== ' ' && xy[0] !== '?', unstaged: xy[1] !== ' ', conflict: false }),
};
// A test can stand in for git (args, options) => result; null: the recording stub above.
let gitImpl = null;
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
  Object.assign(panel, { root: '/repo', context: JSON.stringify({ cwd: '/repo', on: null }), files: three.map((f) => ({ ...f })), open, rows: [], hasHead: true,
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
await nav('b.js', ['r'], { files: [{ path: 'b.js', xy: ' M', staged: false, unstaged: true }], head: 'abc', current: 'main', on: null });
assert.deepEqual(dialogs.map((d) => [d.mod, d.kind, d.props.mode, d.props.confirm, d.props.danger, d.props.keys, d.props.returnTo, d.props.command.name]),
  [['nebula-dialog', 'dialog', 'confirm', 'Discard', true, { confirm: 'd', cancel: 'c' }, 'changes', 'nebula-changes.discard']], 'r opens the confirm in nebula-dialog, its own mod');
assert.match(dialogs[0].props.detail, /^Discard every change to b\.js/);
assert.deepEqual(store.get('nebula-changes.discard'), { action: { type: 'discard', path: 'b.js', xy: ' M', hasHead: true }, ctx: { root: '/repo', on: null, head: 'abc', current: 'main' } });
// The confirm's answer: the waiting discard runs once, and is gone.
await new Changes().discardConfirmed();
assert.deepEqual(performed.map((p) => [p.action.path, p.ctx.head]), [['b.js', 'abc']]);
assert.equal(store.get('nebula-changes.discard'), null);
await new Changes().discardConfirmed();
assert.equal(performed.length, 1, 'answered twice: discarded once');
assert.equal((await nav('b.js', ['c'])).messageFocused, true);
await nav(null, ['space', 'r']);
assert.deepEqual([calls, dialogs], [[], []], 'nothing shown: space and r do nothing');
const typed = await nav('b.js', ['space', 'r', 'c'], { typing: true });
assert.deepEqual([calls, dialogs, typed.messageFocused], [[], [], undefined], 'typing: the keys are text');

// Staging shows at once and queues: space, space on one file stages it, then unstages it again,
// both in order, instead of dropping the second key while the first runs.
{
  const panel = await nav('b.js', ['space', 'space']);
  assert.deepEqual(calls, ['--literal-pathspecs add -A -- b.js', '--literal-pathspecs restore --staged -- b.js']);
  assert.deepEqual([panel.files[1].staged, panel.files[1].unstaged, panel.busy], [false, true, false]);
  const quick = new Changes(), cx = { spawn() {}, notify() {} };
  Object.assign(quick, { root: '/repo', context: JSON.stringify({ cwd: '/repo', on: null }), files: three.map((f) => ({ ...f })), hasHead: true });
  quick.toggleStage(quick.files[0], cx);
  assert.deepEqual([quick.files[0].staged, quick.files[0].unstaged], [true, false], 'the box is checked before git answers');
}

// A refresh that read the repository before a stage finished doesn't undo the box: its result
// is thrown away and a fresh refresh follows.
{
  // git status --porcelain=v2 --branch -z: unstaged before the add, staged after it.
  const v2 = (xy) => ['# branch.oid abc', '# branch.head main', `1 ${xy} N... 100644 100644 100644 abc abc a.js`, ''].join('\x00');
  let status = v2('.M'), statusCalls = 0, openGate;
  const gate = new Promise((resolve) => { openGate = resolve; });
  gitImpl = async (args) => {
    if (args.includes('status')) { statusCalls++; const now = status; if (statusCalls === 1) await gate; return { code: 0, stdout: now, stderr: '' }; }
    if (args.includes('add')) { status = v2('M.'); return { code: 0, stdout: '', stderr: '' }; }
    return { code: 0, stdout: '', stderr: '' };
  };
  const panel = new Changes(), tasks = [], seen = [];
  let toggled = false;
  // Every redraw after the click: what the box showed then.
  const cx = { spawn: (fn) => tasks.push(fn(cx)), sleep: async () => {}, notify() { if (toggled) seen.push(panel.files[0]?.staged); } };
  const context = JSON.stringify({ cwd: '/repo', on: null });
  // watched: the folder watch counts as running, so no task waits on it forever.
  Object.assign(panel, { context, root: '/repo', on: null, watched: '/repo', hasHead: true, open: 'a.js', rows: [], message: '', input: { set_value() {} },
    files: [{ path: 'a.js', xy: ' M', staged: false, unstaged: true }] });
  panel.refresh(cx);                      // reads ' M a.js' and waits at the gate
  toggled = true;
  panel.toggleStage(panel.files[0], cx);  // git add runs meanwhile
  await new Promise((r) => setTimeout(r, 0));
  openGate();                             // the first refresh finishes with the old status
  for (let n = 0; n < tasks.length; n++) await tasks[n];
  gitImpl = null;
  assert.equal(statusCalls, 2, 'a second refresh read the repository after the stage');
  assert.deepEqual([panel.files[0].staged, panel.files[0].unstaged], [true, false]);
  assert.ok(seen.length > 0 && !seen.includes(false), `the box never went back to unstaged (${seen})`);
  assert.equal(panel.loading, false);
}

// Create PR: pushes what isn't pushed (with -u without an upstream), then opens origin's page.
{
  const pr = async (sync, { remote = 'https://contoso@dev.azure.com/contoso/Acme%20AG/_git/App', main = 'main', current = 'feat/x' } = {}) => {
    const ran = [];
    gitImpl = async (args) => {
      ran.push(args.join(' '));
      if (args.includes('get-url')) return remote ? { code: 0, stdout: `${remote}\n`, stderr: '' } : { code: 2, stdout: '', stderr: 'no origin' };
      if (args.includes('refs/remotes/origin/HEAD')) return { code: 0, stdout: `origin/${main}\n`, stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    };
    const panel = new Changes(), tasks = [];
    const cx = { spawn: (fn) => tasks.push(fn(cx)), notify() {} };
    Object.assign(panel, { root: '/repo', on: null, context: JSON.stringify({ cwd: '/repo', on: null }), files: [], current, sync, refresh() {} });
    panel.createPr(cx);
    for (let n = 0; n < tasks.length; n++) await tasks[n];
    gitImpl = null;
    return { ran: ran.filter((r) => !r.startsWith('remote') && !r.startsWith('symbolic-ref')), note: panel.note };
  };
  const page = 'url.dll,FileProtocolHandler https://dev.azure.com/contoso/Acme%20AG/_git/App/pullrequestcreate?sourceRef=feat%2Fx';
  assert.deepEqual((await pr({ upstream: true, ahead: 0 })).ran, [page], 'pushed already: the page opens');
  assert.deepEqual((await pr({ upstream: true, ahead: 2 })).ran, ['push', page], 'commits ahead: pushed first');
  assert.deepEqual((await pr({ upstream: false, ahead: 0 })).ran, ['push -u origin HEAD', page], 'no upstream: pushed with -u');
  let r = await pr({ upstream: true, ahead: 0 }, { current: 'main' });
  assert.deepEqual(r.ran, []); assert.match(r.note, /default branch/);
  r = await pr({ upstream: true, ahead: 0 }, { remote: 'https://gitlab.com/acme/orbit.git' });
  assert.deepEqual(r.ran, []); assert.match(r.note, /GitHub or Azure DevOps/);
}

// Commit: the staged files when there are any, else everything.
await press({ message: 'msg', files: [file(true, false, 'a.js'), file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['commit -m msg'], 'only what is staged');
await press({ message: 'msg', files: [file(false, true, 'b.js')] }, (p, cx) => p.commit(cx));
assert.deepEqual(calls, ['add -A', 'commit -m msg'], 'nothing staged: all of it');

console.log('Git runner stops at the first failure; Push picks -u origin HEAD only without an upstream; staging, and committing what is staged');
