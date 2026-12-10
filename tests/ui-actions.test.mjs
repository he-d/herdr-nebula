import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function harness() {
  const state = { focused: { space: 'one', tab: 'tab-one' }, calls: [], dialogs: [], props: null, shared: {} };
  const context = {
    focused: () => state.focused,
    shared: (key) => state.shared[key], setShared: (key, value) => { state.shared[key] = value; },
    spaces: () => [
      { id: 'one', name: 'First', tabs: [{ id: 'tab-one', name: 'Original tab' }] },
      { id: 'two', name: 'Second', tabs: [{ id: 'tab-two', name: 'Other tab' }] },
    ],
    run: (...args) => state.calls.push(args),
    openOverlay: spec => { state.dialogs.push(spec); return 'dialog-id'; },
    layout: () => state.layout,
    exec: (...args) => state.calls.push(['exec', ...args]),
    panes: () => [
      { pane: 'p1', name: null, status: 'working' },
      { pane: 'p2', name: 'logs', status: null },
    ],
    settings: () => state.settings ?? {},
  };
  vm.createContext(context);
  const source = readFileSync(new URL('../ui/actions.js', import.meta.url), 'utf8').replace(/^import .*\n/gm, '').replaceAll('export ', '');
  vm.runInContext(source + '\nglobalThis.action = runNebula; globalThis.copy = copySelection;', context);
  return { state, context, action: context.action, copy: context.copy };
}

test('renaming an agent asks for the name of its pane, nothing else', () => {
  const { state, action } = harness();
  action('pane.rename', { pane: 'p1' });
  action('pane.rename', { pane: 'p2' });
  action('pane.rename', { pane: 'gone' });
  assert.equal(state.dialogs.length, 2);
  assert.equal(state.dialogs[0].props.title, 'Rename agent');
  assert.equal(state.dialogs[0].props.value, '');
  assert.deepEqual(JSON.parse(JSON.stringify(state.dialogs[0].props.command)), { name: 'pane.rename', args: { pane: 'p1' } });
  assert.equal(state.dialogs[1].props.title, 'Rename pane');
  assert.equal(state.dialogs[1].props.value, 'logs');
  action('pane.rename', { pane: 'p1', name: 'reviewer' });
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls)), [['pane.rename', { pane: 'p1', name: 'reviewer' }]]);
});

test('a selection is copied unless Herdr copy_on_select is off', () => {
  const { state, copy } = harness();
  const written = [];
  const cx = { write_to_clipboard: (text) => written.push(text) };
  assert.equal(copy('some text', cx), true);
  assert.equal(copy('', cx), false);
  state.settings = { copy_on_select: false };
  assert.equal(copy('more', cx), false);
  assert.deepEqual(written, ['some text']);
});

test('space close asks first and captures its target before focus changes', () => {
  const { state, action } = harness();
  action('space.close');
  assert.equal(state.calls.length, 0);
  const dialog = state.dialogs[0];
  assert.equal(dialog.mod, 'nebula-dialog');
  assert.equal(dialog.frame, 'none');
  assert.equal(dialog.props.mode, 'confirm');
  assert.equal(dialog.props.command.args.id, 'one');
  assert.equal(dialog.props.command.args.confirmed, true);
  state.focused = { space: 'two', tab: 'tab-two' };
  assert.equal(dialog.props.command.args.id, 'one');
});

test('explicit close confirmation and completed rename execute directly', () => {
  const { state, action } = harness();
  action('space.close', { id: 'one', confirmed: true });
  action('tab.rename', { id: 'tab-one', name: '' });
  assert.equal(state.dialogs.length, 0);
  // The confirmed space close goes to nebula-close (closing effect); the rename runs as it is.
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls)), [
    ['nebula-close.process'],
    ['tab.rename', { id: 'tab-one', name: '' }],
  ]);
});

test('rename prompts preserve the selected tab and space', () => {
  const { state, action } = harness();
  action('tab.rename');
  action('space.rename', { id: 'two' });
  assert.equal(state.dialogs[0].props.value, 'Original tab');
  assert.equal(state.dialogs[0].props.command.args.id, 'tab-one');
  assert.equal(state.dialogs[1].props.value, 'Second');
  assert.equal(state.dialogs[1].props.command.args.id, 'two');
  action('space.close', { id: 'gone' });
  assert.equal(state.dialogs.length, 2);
  assert.equal(state.calls.length, 0);
});

test('settings, keys and palette stay in Nebula; duplicate-mod uses its prompt', () => {
  const { state, action } = harness();
  for (const command of ['app.settings', 'app.help', 'app.palette']) action(command);
  assert.deepEqual(state.calls.map(call => call[1].name), ['nebula-settings', 'nebula-keys', 'nebula-palette']);
  action('mod.clone');
  assert.equal(state.dialogs[0].props.mode, 'prompt');
  assert.equal(state.dialogs[0].props.command.name, 'mod.clone');
});

test('confirmation cancel has no command side effects; Enter executes its captured command', () => {
  const { state, context, action } = harness();
  action('space.close', { id: 'one' });
  state.props = { ...state.dialogs[0].props, overlay: 'dialog-id' };
  const callbacks = new Map();
  const element = () => new Proxy({}, { get: (_target, key) => {
    if (key === 'when') return (on, fn) => on ? fn(element()) : element();
    if (key === 'on_key_down') return fn => { callbacks.set('key', fn); return element(); };
    return () => element();
  } });
  Object.assign(context, {
    View: class {}, props: () => state.props, theme: () => ({}),
    div: element, v_flex: element, h_flex: element,
    surface: (_t, el) => el, dialogHeader: element, UI: {},
    button: (_t, id, _label, callback) => { callbacks.set(id, callback); return element(); },
    closeOverlay: id => state.calls.push(['close-overlay', id]),
  });
  const source = readFileSync(new URL('../mods/nebula-dialog/main.js', import.meta.url), 'utf8')
    .replace(/^import .*\n/gm, '').replace('export default class Dialog', 'class Dialog');
  vm.runInContext(source + '\nglobalThis.DialogView = Dialog;', context);
  const dialog = new context.DialogView();
  dialog.render();
  callbacks.get('dialog-cancel')();
  assert.deepEqual(state.calls, [['close-overlay', 'dialog-id']]);
  state.calls.length = 0;
  state.focused = { space: 'two', tab: 'tab-two' };
  callbacks.get('key')({ key: 'enter' }, { stop_propagation() {} });
  assert.equal(state.calls[0][0], 'close-overlay');
  // Confirmed, the close goes to nebula-close (the closing effect first when the space is shown),
  // still for the space the dialog was about, not the one focused now.
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls[1])), ['nebula-close.process']);
  assert.deepEqual(JSON.parse(JSON.stringify(state.shared['nebula-close.requests'])), [{ command: 'space.close', args: { id: 'one' } }]);
});

test('a confirmed space close queues for nebula-close, after what is queued already', () => {
  const { state, action } = harness();
  state.shared['nebula-close.requests'] = [{ command: 'tab.close', args: { id: 'tab-two' } }];
  action('space.close', { id: 'two', confirmed: true });
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls)), [['nebula-close.process']]);
  assert.deepEqual(JSON.parse(JSON.stringify(state.shared['nebula-close.requests'].map((r) => [r.command, r.args.id]))), [['tab.close', 'tab-two'], ['space.close', 'two']]);
  assert.equal(state.dialogs.length, 0, 'no second question');
});

test('title bar toggle flips the layout between the system bar and none', () => {
  const { state, action } = harness();
  state.layout = { id: 'root', titlebar: 'none', children: [] };
  action('window.titlebar');
  state.layout = { id: 'root', children: [] };
  action('window.titlebar');
  const sent = state.calls.map(([, cmd, args]) => { assert.equal(cmd, 'herdr-app'); assert.equal(args.slice(0, 2).join(' '), 'do layout.set'); return JSON.parse(args[2]).layout.titlebar; });
  assert.deepEqual(sent, ['system', 'none']);
});
