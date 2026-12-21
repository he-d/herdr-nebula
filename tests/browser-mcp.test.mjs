import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NAME, PROTOCOLS, UNAVAILABLE, TOOLS, INSTRUCTIONS, frames, handle, reply, text, agentName, parseKey, keyEventsFor, snapshotText, parseRef,
  paneOf, handleOf, ownerOf, tabsText, findTab, edgesOwn, usedPages, addArgs, removeArgs, shellLine, INSTALLED_NAME, Session, refind,
} from '../mcp/nebula-browser.mjs';
import { AGENTS, agentFile, holdFile, parseAgent, agentNote, AGENT_BUSY, AGENT_SEEN, SPACES, spaceFile } from '../mods/nebula-browser/cdp.js';

// JSON-RPC ------------------------------------------------------------------------------------

test('stdio framing: one JSON message per line, the unfinished line kept for the next chunk', () => {
  const a = frames('{"id":1,"method":"ping"}\n{"id":2,');
  assert.deepEqual(a.messages, [{ id: 1, method: 'ping' }]);
  assert.equal(a.rest, '{"id":2,');
  const b = frames(`${a.rest}"method":"x"}\r\n\n  \nnot json\n`);
  assert.deepEqual(b.messages, [{ id: 2, method: 'x' }, { invalid: true }]);
  assert.equal(b.rest, '');
});

const ctx = (over = {}) => ({ platform: 'win32', calls: [], init(c) { this.client = c; }, async call(name, args) { this.calls.push([name, args]); return `did ${name}`; }, ...over });

test('initialize answers with the version asked for when it is known, else the newest; a notification gets no answer', async () => {
  const c = ctx();
  const r = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'claude-code' } } }, c);
  assert.equal(r.result.protocolVersion, '2025-03-26');
  assert.deepEqual(r.result.capabilities, { tools: {} });
  assert.equal(r.result.serverInfo.name, NAME);
  assert.equal(r.result.instructions, INSTRUCTIONS);
  assert.equal(c.client.name, 'claude-code');
  assert.equal((await handle({ id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }, ctx())).result.protocolVersion, PROTOCOLS[0]);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, c), null);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }, c), null);
});

test('ping, tools/list, a tool call, and what is not there', async () => {
  const c = ctx();
  assert.deepEqual(await handle({ id: 1, method: 'ping' }, c), reply(1, {}));
  assert.deepEqual((await handle({ id: 2, method: 'tools/list' }, c)).result.tools, TOOLS);
  assert.deepEqual(await handle({ id: 3, method: 'tools/call', params: { name: 'click', arguments: { ref: 'e1' } } }, c), reply(3, text('did click')));
  assert.deepEqual(c.calls, [['click', { ref: 'e1' }]]);
  assert.equal((await handle({ id: 4, method: 'tools/call', params: { name: 'rm' } }, c)).error.code, -32602);
  assert.equal((await handle({ id: 5, method: 'resources/list' }, c)).error.code, -32601);
  assert.equal((await handle({ invalid: true }, c)).error.code, -32700);
  assert.equal(c.calls.length, 1);
});

test('a tool that fails answers with the reason as an error result; pictures pass through', async () => {
  const failing = ctx({ async call() { throw new Error('e12 is gone'); } });
  assert.deepEqual((await handle({ id: 1, method: 'tools/call', params: { name: 'click', arguments: {} } }, failing)).result, { content: [{ type: 'text', text: 'e12 is gone' }], isError: true });
  const picture = { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/jpeg' }] };
  assert.deepEqual((await handle({ id: 2, method: 'tools/call', params: { name: 'screenshot' } }, ctx({ async call() { return picture; } }))).result, picture);
});

test('on Linux and macOS it says so instead of failing, and touches nothing', async () => {
  for (const platform of ['linux', 'darwin']) {
    const c = ctx({ platform });
    assert.equal((await handle({ id: 1, method: 'initialize', params: {} }, c)).result.instructions, UNAVAILABLE);
    assert.equal((await handle({ id: 2, method: 'tools/list' }, c)).result.tools.length, TOOLS.length);
    assert.deepEqual((await handle({ id: 3, method: 'tools/call', params: { name: 'open', arguments: { url: 'example.com' } } }, c)).result, text(UNAVAILABLE, true));
    assert.equal(c.calls.length, 0);
  }
});

test('the tools: one name each, required arguments declared, definitions small', () => {
  const names = TOOLS.map((t) => t.name);
  assert.deepEqual(names, ['tabs', 'open', 'navigate', 'snapshot', 'click', 'fill', 'type', 'press', 'scroll', 'select', 'wait', 'screenshot', 'evaluate', 'console', 'close']);
  for (const t of TOOLS) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    for (const r of t.inputSchema.required) assert.ok(t.inputSchema.properties[r], `${t.name}.${r}`);
    if (!['tabs', 'open'].includes(t.name)) assert.ok(t.inputSchema.properties.tab, `${t.name} takes a tab`);
  }
  // They are in the agent's context for the whole session.
  assert.ok(JSON.stringify(TOOLS).length < 7000, `tool definitions: ${JSON.stringify(TOOLS).length} characters`);
});

test("the agent's name in the pane comes from what the client calls itself", () => {
  assert.equal(agentName({ name: 'claude-code', version: '2' }), 'Claude');
  assert.equal(agentName({ name: 'codex-cli' }), 'Codex Cli');
  assert.equal(agentName({ name: 'x', title: 'Gemini CLI' }), 'Gemini CLI');
  assert.equal(agentName(undefined), 'An agent');
});

// Keys ----------------------------------------------------------------------------------------

test('key names become the key events the pane itself would send', () => {
  assert.deepEqual(parseKey('Enter'), { key: 'enter', modifiers: { shift: false, control: false, alt: false, platform: false } });
  assert.equal(parseKey('ArrowDown').key, 'down');
  assert.deepEqual(parseKey('shift+Tab').modifiers, { shift: true, control: false, alt: false, platform: false });
  assert.deepEqual(parseKey('a'), { key: 'a', key_char: 'a', modifiers: { shift: false, control: false, alt: false, platform: false } });
  assert.equal(parseKey('shift+a').key_char, 'A');
  assert.equal(parseKey('+').key_char, '+');
  assert.deepEqual([parseKey('ctrl++').key_char, parseKey('ctrl++').modifiers.control], ['+', true]);
  for (const bad of ['', 'hyper+a', 'Entr', 'ctrl+']) assert.equal(parseKey(bad), null, bad);

  assert.deepEqual(keyEventsFor('Enter').map((e) => [e.type, e.key, e.windowsVirtualKeyCode]), [['keyDown', 'Enter', 13], ['keyUp', 'Enter', 13]]);
  assert.deepEqual(keyEventsFor('ctrl+a')[0].commands, ['selectAll']);
  assert.deepEqual([keyEventsFor('shift+Tab')[0].key, keyEventsFor('shift+Tab')[0].modifiers], ['Tab', 8]);
  assert.equal(keyEventsFor('x')[0].text, 'x');
  // What cdp.js leaves out: F keys and other shortcuts.
  assert.deepEqual(keyEventsFor('F5')[0], { type: 'rawKeyDown', key: 'F5', code: 'F5', windowsVirtualKeyCode: 116, modifiers: 0 });
  assert.deepEqual(keyEventsFor('ctrl+k')[0], { type: 'rawKeyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
  assert.equal(keyEventsFor('nope'), null);
});

// Snapshot ------------------------------------------------------------------------------------

// A DevTools accessibility tree from a nested description: [role, name, { props }, children].
function ax(tree) {
  const nodes = [];
  let next = 1;
  const add = ([role, name, extra = {}, kids = []], parentId) => {
    const nodeId = String(next++);
    const { ignored = false, value, dom, frame, ...props } = extra;
    const node = { nodeId, parentId, ignored, role: { value: role }, name: { value: name ?? '' }, childIds: [], properties: Object.entries(props).map(([n, v]) => ({ name: n, value: { value: v } })) };
    if (value !== undefined) node.value = { value };
    if (dom) node.backendDOMNodeId = dom;
    if (frame) node.frame = frame;
    nodes.push(node);
    for (const k of kids) node.childIds.push(add(k, nodeId));
    return nodeId;
  };
  add(tree);
  return nodes;
}

const PAGE = ['RootWebArea', 'Shop', { dom: 1, focusable: true }, [
  ['navigation', 'Main', { dom: 2 }, [
    ['link', 'Home', { dom: 3, focusable: true }, [['StaticText', 'Home', {}, [['InlineTextBox', 'Home']]]]],
    ['link', 'Cart (2)', { dom: 4, focusable: true }],
  ]],
  ['main', '', { dom: 5 }, [
    ['heading', 'Welcome', { dom: 6, level: 2 }, [['StaticText', 'Welcome']]],
    ['paragraph', '', {}, [['StaticText', 'Fresh'], ['generic', '', {}, [['StaticText', 'tea']]], ['StaticText', 'daily.']]],
    ['paragraph', '', {}, [['StaticText', 'Second paragraph.']]],
    ['generic', '', { ignored: true }, [['button', 'Shown inside an ignored node', { dom: 7, focusable: true }]]],
    ['LabelText', '', {}, [['StaticText', 'Email']]],
    ['textbox', 'Email', { dom: 8, focusable: true, value: 'a@b.c', required: true, focused: true }],
    ['checkbox', 'News', { dom: 9, focusable: true, checked: 'true' }],
    ['button', 'Send', { dom: 10, focusable: true, disabled: true }],
    ['combobox', 'Size', { dom: 11, focusable: true, value: 'Small', expanded: false }, [['MenuListPopup', '', {}, [['option', 'Small', { dom: 12, selected: true }], ['option', 'Large', { dom: 13 }]]]]],
    ['image', 'A teapot', { dom: 14 }],
    ['image', '', { dom: 15 }],
    ['table', 'Prices', { dom: 16 }, [
      ['row', '', {}, [['cell', 'Tea', {}, [['StaticText', 'Tea']]], ['cell', '3.50', {}, [['StaticText', '3.50']]]]],
      ['row', '', {}, [['cell', 'Cake', {}, [['StaticText', 'Cake']]], ['cell', '', {}, [['link', 'Buy', { dom: 17, focusable: true }]]]]],
    ]],
    ['group', '', {}, [['StaticText', 'In an unnamed group']]],
  ]],
]];

test('a snapshot is the page as short text: headings, text, and controls with refs', () => {
  const { text: out, refs, cut } = snapshotText(ax(PAGE));
  assert.equal(out, [
    '[e2] navigation "Main":',
    ' [e3] link "Home"',
    ' [e4] link "Cart (2)"',
    '[e5] main:',
    ' ## Welcome',
    ' Fresh tea daily.',
    ' Second paragraph.',
    ' [e7] button "Shown inside an ignored node"',
    ' [e8] textbox "Email" = "a@b.c" (focused, required)',
    ' [e9] checkbox "News" (checked)',
    ' [e10] button "Send" (disabled)',
    ' [e11] combobox "Size" = "Small" (collapsed)',
    '  [e12] option "Small" (selected)',
    '  [e13] option "Large"',
    ' image "A teapot"',
    ' [e16] table "Prices":',
    '  Tea | 3.50',
    '  Cake',
    '  [e17] link "Buy"',
    ' In an unnamed group',
  ].join('\n'));
  assert.equal(refs, 13);
  assert.equal(cut, 0);
});

test('only the controls, one part of the page, and a size limit that says what it cut', () => {
  assert.equal(snapshotText(ax(PAGE), { interactive: true }).text, [
    '[e3] link "Home"', '[e4] link "Cart (2)"', '[e7] button "Shown inside an ignored node"', '[e8] textbox "Email" = "a@b.c" (focused, required)',
    '[e9] checkbox "News" (checked)', '[e10] button "Send" (disabled)', '[e11] combobox "Size" = "Small" (collapsed)', '[e12] option "Small" (selected)', '[e13] option "Large"', '[e17] link "Buy"',
  ].join('\n'));
  assert.equal(snapshotText(ax(PAGE), { root: 2 }).text, '[e2] navigation "Main":\n [e3] link "Home"\n [e4] link "Cart (2)"');
  assert.match(snapshotText(ax(PAGE), { root: 999 }).text, /^\(nothing to read/);
  const small = snapshotText(ax(PAGE), { maxChars: 120 });
  assert.ok(small.cut > 0);
  assert.match(small.text, /^\[e2\] navigation "Main":\n \[e3\] link "Home"\n/);
  assert.match(small.text, /… \d+ more lines cut at 120 characters\. Read a part with ref/);
  assert.ok(small.text.split('\n… ')[0].length <= 120);
  assert.match(snapshotText([]).text, /^\(nothing to read/);
});

test('long texts and long option lists are cut', () => {
  const options = Array.from({ length: 40 }, (_, i) => ['option', `Country ${i}`, { dom: 100 + i }]);
  const out = snapshotText(ax(['RootWebArea', '', {}, [['combobox', 'Country', { dom: 50 }, options], ['paragraph', '', {}, [['StaticText', 'x'.repeat(900)]]]]])).text.split('\n');
  assert.equal(out.filter((l) => /option "Country/.test(l)).length, 15);
  assert.equal(out[16], ' … 25 more');
  assert.equal(out[17].length, 300);
  assert.ok(out[17].endsWith('…'));
});

test("a frame's content sits under its frame line, with refs that name the frame", () => {
  const inner = { prefix: 'f2', nodes: ax(['RootWebArea', 'Pay', { dom: 1 }, [['button', 'Pay now', { dom: 5, focusable: true }], ['StaticText', 'Secure']]]) };
  const same = { prefix: '', nodes: ax(['RootWebArea', 'Ad', { dom: 40 }, [['link', 'More', { dom: 41, focusable: true }]]]) };
  const out = snapshotText(ax(['RootWebArea', 'Shop', { dom: 1 }, [
    ['Iframe', 'Payment', { dom: 20, frame: inner }],
    ['Iframe', '', { dom: 30, frame: same }],
    ['Iframe', '', { dom: 31 }],
  ]])).text;
  assert.equal(out, '[e20] frame "Payment":\n [f2e5] button "Pay now"\n Secure\n[e30] frame:\n [e41] link "More"');
  assert.deepEqual(parseRef('e12'), { frame: 0, node: 12 });
  assert.deepEqual(parseRef('[f2e5]'), { frame: 2, node: 5 });
  for (const bad of ['', '12', 'x12', 'e', 'e1 e2']) assert.equal(parseRef(bad), null, bad);
});

// Herdr and tabs ------------------------------------------------------------------------------

test("the pane to split is the one showing the agent's terminal, also for a sub-agent's terminal", () => {
  const ls = { spaces: [{ tabs: [{ terminals: [{ terminal: 't1', pane: 'p1', sub_agents: [] }] }, { terminals: [{ terminal: 't2', pane: 'p2', sub_agents: [{ terminal: 't9', sub_agents: [{ terminal: 't10' }] }] }] }] }] };
  assert.equal(paneOf(ls, 't2'), 'p2');
  assert.equal(paneOf(ls, 't10'), 'p2');
  assert.equal(paneOf(ls, 't77'), null);
  assert.equal(paneOf(ls, undefined), null);
  assert.equal(paneOf(null, 't1'), null);
});

const WHO = { context: 'CTX', defaultContext: 'DEF', mine: new Set() };
const INFOS = [
  { targetId: 'AAAA1111BBBB', type: 'page', title: 'Boards', url: 'https://dev.example/boards', browserContextId: 'DEF' },
  { targetId: 'CCCC2222DDDD', type: 'page', title: '', url: 'about:blank', browserContextId: 'DEF' },
  { targetId: 'CCCC9999DDDD', type: 'page', title: 'New tab', url: 'edge://newtab/', browserContextId: 'DEF' },
  { targetId: 'EEEE3333FFFF', type: 'page', title: 'Docs', url: 'https://docs.example/', browserContextId: 'CTX' },
  { targetId: 'EEEE4444FFFF', type: 'page', title: 'Other', url: 'https://other.example/', browserContextId: 'ELSE' },
  { targetId: 'ABAB5555', type: 'iframe', title: 'frame', url: 'https://x.example/', browserContextId: 'DEF' },
  { targetId: 'ABAB6666', type: 'service_worker', title: 'sw', url: 'chrome-extension://x/', browserContextId: 'DEF' },
];

test('tabs are listed with their owner; Edge\'s own pages and what is no page are left out', () => {
  assert.deepEqual(INFOS.map((t) => ownerOf(t, WHO)), ['person', 'person', 'person', 'you', 'agent', 'person', 'person']);
  // Without a context of its own, a session's pages are the ones it made.
  assert.equal(ownerOf(INFOS[0], { context: null, defaultContext: 'DEF', mine: new Set(['AAAA1111BBBB']) }), 'you');
  assert.ok(edgesOwn('about:blank') && edgesOwn('') && edgesOwn('edge://newtab/') && edgesOwn('chrome://new-tab-page/') && !edgesOwn('edge://settings/') && !edgesOwn('https://a.example/about:blank'));
  assert.deepEqual(usedPages(INFOS, WHO).map((t) => t.targetId), ['AAAA1111BBBB', 'EEEE3333FFFF', 'EEEE4444FFFF']);
  assert.equal(usedPages(INFOS.slice(1, 3), WHO).length, 0, 'an Edge with only its own pages is in nobody\'s use');
  assert.equal(tabsText(INFOS, WHO, 'EEEE3333FFFF', new Set(['EEEE3333FFFF'])), [
    '*eeee3333 you    Docs — https://docs.example/ [the person took it over]',
    ' aaaa1111 person Boards — https://dev.example/boards',
    ' eeee4444 other agent Other — https://other.example/',
    '* your current page',
  ].join('\n'));
  assert.match(tabsText(INFOS.slice(1, 3), WHO, null), /^No tabs/);
  assert.equal(handleOf('82F09DD9EAAE7A0B'), '82f09dd9');
});

test("a page in a space's context is the person's, not another agent's", () => {
  const info = { targetId: 'FFFF0000', type: 'page', title: 'Mail', url: 'https://mail.example/', browserContextId: 'SPACE1' };
  assert.equal(ownerOf(info, WHO), 'agent');
  assert.equal(ownerOf(info, { ...WHO, spaces: new Set(['SPACE1']) }), 'person');
  // The session reads the spaces' contexts from the files the browser panes write.
  const f = fakeSession([...INFOS, info]);
  mkdirSync(join(f.appHome, SPACES), { recursive: true });
  writeFileSync(join(f.appHome, spaceFile('sp1')), JSON.stringify({ context: 'ABCDEF0123456789ABCDEF0123456789' }));
  writeFileSync(join(f.appHome, SPACES, 'sp2.clear'), '');
  writeFileSync(join(f.appHome, spaceFile('sp3')), 'not json');
  assert.deepEqual([...f.s.who().spaces], ['ABCDEF0123456789ABCDEF0123456789']);
  f.done();
});

test('a tab is named by its id or the start of it', () => {
  assert.equal(findTab(INFOS, 'aaaa1111').info.targetId, 'AAAA1111BBBB');
  assert.equal(findTab(INFOS, 'AAAA').info.targetId, 'AAAA1111BBBB');
  assert.match(findTab(INFOS, 'eeee').error, /fits 2 tabs/);
  assert.match(findTab(INFOS, 'zz').error, /No tab zz/);
  assert.match(findTab(INFOS, 'abab5555').error, /No tab/, 'a frame is no tab');
});

// The session, on a DevTools connection that isn't one ----------------------------------------

function fakeSession(infos = INFOS) {
  const appHome = mkdtempSync(join(tmpdir(), 'nebula-mcp-'));
  const sent = [], ran = [];
  let made = 0;
  class Fake extends Session {
    async herdr(command, args) { ran.push([command, args]); return command === 'pane.split' ? { pane: ran.filter((r) => r[0] === 'pane.split').length > 1 ? 'pNEW2' : 'pNEW' } : { ok: true }; }
    async herdrRead(what) { return what === 'ls' ? { spaces: [{ tabs: [{ terminals: [{ terminal: 't1', pane: 'pTERM' }] }] }] } : { focused_pane: 'pOTHER' }; }
    async exec(cmd, args) { ran.push([cmd, args[0]]); return { ok: true, stdout: '', stderr: '' }; }
  }
  const s = new Fake({ env: { HC_TERMINAL_ID: 't1', HERDR_APP_HOME: appHome }, home: appHome });
  s.agent = 'Claude'; s.context = 'CTX'; s.defaultContext = 'DEF';
  s.wire = {
    open: true, close() {},
    async send(method, params, sessionId) {
      sent.push([method, params, sessionId]);
      if (method === 'Target.getTargets') return { targetInfos: infos };
      if (method === 'Target.attachToTarget') return { sessionId: `S-${params.targetId}` };
      if (method === 'Target.createTarget') { const targetId = made++ ? `NEW0000${made}PAGE` : 'NEW00000PAGE'; infos = [...infos, { targetId, type: 'page', title: '', url: 'about:blank', browserContextId: 'CTX' }]; return { targetId }; }
      if (method === 'Page.navigate') { queueMicrotask(() => s.event({ method: 'Page.loadEventFired', sessionId, params: {} })); return {}; }
      if (method === 'Runtime.evaluate') return { result: { value: ['Docs', 'https://docs.example/'] } };
      if (method === 'DOM.getContentQuads') return { quads: [[10, 10, 30, 10, 30, 20, 10, 20]] };
      return {};
    },
  };
  return { s, sent, ran, appHome, methods: () => sent.map((m) => m[0]), done: () => rmSync(appHome, { recursive: true, force: true }) };
}

test('open makes the page in the session\'s own context and shows it in a pane beside the agent\'s terminal', async () => {
  const f = fakeSession();
  const said = await f.s.call('open', { url: 'docs.example' });
  assert.equal(said, 'Opened tab new00000 in a pane beside your terminal: Docs — https://docs.example/');
  const made = f.sent.find((m) => m[0] === 'Target.createTarget')[1];
  assert.equal(made.browserContextId, 'CTX');
  const split = f.ran.find((r) => r[0] === 'pane.split')[1];
  assert.deepEqual(split, { direction: 'right', pane: 'pTERM', mod: 'nebula-browser', props: { id: 'agent-new00000', url: 'https://docs.example', target: 'NEW00000PAGE', agent: 'Claude' } });
  assert.ok(!f.ran.some((r) => r[0] === 'pane.focus'), "the keyboard wasn't in the split pane: nothing to give back");
  // What the pane reads: who uses the page, and which pane it is.
  const state = parseAgent(readFileSync(join(f.appHome, agentFile('NEW00000PAGE')), 'utf8'));
  assert.deepEqual([state.agent, state.action, state.pane], ['Claude', 'open', 'pNEW']);
  // A second page goes below the first.
  await f.s.call('open', { url: 'https://docs.example/2' });
  assert.deepEqual(f.ran.filter((r) => r[0] === 'pane.split').map((r) => [r[1].direction, r[1].pane]), [['right', 'pTERM'], ['down', 'pNEW']]);
  f.done();
});

test('a page nobody can see is not opened', async () => {
  const f = fakeSession();
  f.s.herdr = async () => { throw new Error('no window'); };
  await assert.rejects(f.s.call('open', { url: 'docs.example' }), /wasn't opened, because Herdr couldn't show it \(no window\)/);
  assert.ok(f.sent.some((m) => m[0] === 'Target.closeTarget' && m[1].targetId === 'NEW00000PAGE'));
  assert.equal(f.s.current, null);
  assert.ok(!existsSync(join(f.appHome, agentFile('NEW00000PAGE'))));
  f.done();
});

test("without a page of its own a tool says so; a tab of the person's only when it is named", async () => {
  const f = fakeSession();
  await assert.rejects(f.s.call('click', { ref: 'e1' }), /You have no page open/);
  await assert.rejects(f.s.call('snapshot', {}), /You have no page open/);
  assert.ok(!f.methods().includes('Target.attachToTarget'), 'nothing attached to');
  assert.equal(await f.s.call('click', { ref: 'e5', tab: 'aaaa1111' }), 'Clicked e5.');
  assert.ok(f.sent.some((m) => m[0] === 'Input.dispatchMouseEvent' && m[2] === 'S-AAAA1111BBBB' && m[1].type === 'mousePressed' && m[1].x === 20 && m[1].y === 15));
  assert.equal(f.s.current, null, "the person's tab doesn't become the session's current page");
  await assert.rejects(f.s.call('click', { ref: 'e5' }), /You have no page open/);
  // The person's pane learns who is on its page.
  assert.equal(parseAgent(readFileSync(join(f.appHome, agentFile('AAAA1111BBBB')), 'utf8')).action, 'click');
  await assert.rejects(f.s.call('click', { ref: 'e5', tab: 'eeee4444' }), /another agent/);
  f.done();
});

test("the person's tabs are theirs to close: refused before anything attaches", async () => {
  const f = fakeSession();
  await assert.rejects(f.s.call('close', { tab: 'aaaa1111' }), /theirs to close/);
  assert.ok(!f.methods().includes('Target.attachToTarget') && !f.methods().includes('Target.closeTarget'));
  assert.equal(f.ran.length, 0);
  f.done();
});

test('a page the person took over can be read, not acted on', async () => {
  const f = fakeSession();
  await f.s.call('open', { url: 'docs.example' });
  mkdirSync(join(f.appHome, AGENTS), { recursive: true });
  writeFileSync(join(f.appHome, holdFile('NEW00000PAGE')), '1');
  const before = f.sent.length;
  for (const [name, args] of [['click', { ref: 'e1' }], ['fill', { ref: 'e1', text: 'x' }], ['type', { text: 'x' }], ['press', { key: 'Enter' }], ['navigate', { to: 'reload' }], ['evaluate', { js: '1' }], ['scroll', { to: 'top' }], ['select', { ref: 'e1', value: 'x' }]]) {
    await assert.rejects(f.s.call(name, args), /took this page over/, name);
  }
  assert.equal(f.sent.length, before, 'nothing was sent to the page');
  assert.match(await f.s.call('tabs', {}), /new00000 you .*\[the person took it over\]/);
  rmSync(join(f.appHome, holdFile('NEW00000PAGE')));
  assert.equal(await f.s.call('click', { ref: 'e1' }), 'Clicked e1.');
  f.done();
});

test('evaluate awaits a promise the script returns, reports its rejection, and reads other objects by value', async () => {
  const f = fakeSession();
  await f.s.call('open', { url: 'docs.example' });
  const wire = f.s.wire.send.bind(f.s.wire);
  // What Edge answers with replMode (measured): the script's value as an object, not awaited.
  const answers = {
    '(async () => 5)()': { result: { type: 'object', subtype: 'promise', objectId: 'P1' } },
    '(async () => { throw new Error("boom"); })()': { result: { type: 'object', subtype: 'promise', objectId: 'P2' } },
    '({ a: 1 })': { result: { type: 'object', objectId: 'O1' } },
    '"hi"': { result: { type: 'string', value: 'hi' } },
    'nope(': { exceptionDetails: { text: 'Uncaught', exception: { description: 'SyntaxError: Unexpected end of input' } } },
  };
  f.s.wire.send = async (method, params, sessionId, timeout) => {
    if (method === 'Runtime.evaluate' && params.expression in answers) { f.sent.push([method, params, sessionId]); return answers[params.expression]; }
    if (method === 'Runtime.awaitPromise') { f.sent.push([method, params, sessionId]); return params.promiseObjectId === 'P1' ? { result: { type: 'number', value: 5 } } : { exceptionDetails: { text: 'Uncaught (in promise)', exception: { description: 'Error: boom' } } }; }
    if (method === 'Runtime.callFunctionOn') { f.sent.push([method, params, sessionId]); return { result: { type: 'object', value: { a: 1 } } }; }
    return wire(method, params, sessionId, timeout);
  };
  assert.equal(await f.s.call('evaluate', { js: '(async () => 5)()' }), '5');
  const asked = f.sent.find((m) => m[0] === 'Runtime.evaluate' && m[1].expression === '(async () => 5)()')[1];
  assert.equal(asked.replMode, true, 'top-level await and let declared again keep working');
  assert.equal(asked.returnByValue, undefined, 'the value comes back as an object first');
  assert.deepEqual(f.sent.find((m) => m[0] === 'Runtime.awaitPromise')[1], { promiseObjectId: 'P1', returnByValue: true });
  await assert.rejects(f.s.call('evaluate', { js: '(async () => { throw new Error("boom"); })()' }), /Error: boom/);
  assert.equal(await f.s.call('evaluate', { js: '({ a: 1 })' }), JSON.stringify({ a: 1 }, null, 1));
  assert.equal(f.sent.find((m) => m[0] === 'Runtime.callFunctionOn')[1].objectId, 'O1');
  assert.equal(await f.s.call('evaluate', { js: '"hi"' }), 'hi');
  await assert.rejects(f.s.call('evaluate', { js: 'nope(' }), /SyntaxError/);
  assert.ok(f.sent.some((m) => m[0] === 'Runtime.releaseObjectGroup' && m[1].objectGroup === 'nebula-evaluate'), 'the objects are let go');
  f.done();
});

// Refs of elements the page made anew ----------------------------------------------------------

test('an element is found again by the role and name its ref had, in frames too', () => {
  const frame = { prefix: 'f1', nodes: ax(['RootWebArea', 'Pay', { dom: 1 }, [['button', 'Pay now', { dom: 5 }]]]) };
  const nodes = ax(['RootWebArea', 'Files', { dom: 1 }, [
    ['link', 'mods, (Directory)', { dom: 70 }], ['link', 'README.md, (File)', { dom: 71 }], ['link', 'README.md, (File)', { dom: 72 }],
    ['button', '  Send  now ', { dom: 73 }], ['button', 'Hidden', { dom: 74, ignored: true }], ['button', '', { dom: 75 }], ['Iframe', 'Payment', { dom: 20, frame }],
  ]]);
  assert.deepEqual(refind(nodes, { role: 'link', name: 'mods, (Directory)' }), ['e70']);
  assert.deepEqual(refind(nodes, { role: 'link', name: 'README.md, (File)' }), ['e71', 'e72'], 'two of them: the caller does not choose');
  assert.deepEqual(refind(nodes, { role: 'button', name: 'Send now' }), ['e73'], 'names compare as the snapshot shows them');
  assert.deepEqual(refind(nodes, { role: 'button', name: 'mods, (Directory)' }), [], 'the role counts too');
  assert.deepEqual(refind(nodes, { role: 'button', name: 'Hidden' }), []);
  assert.deepEqual(refind(nodes, { role: 'button', name: '' }), [], 'an element without a name is not looked for');
  assert.deepEqual(refind(nodes, { role: 'button', name: 'Pay now' }), ['f1e5']);
  assert.equal(snapshotText(nodes).known.get('e70').name, 'mods, (Directory)');
  assert.deepEqual(snapshotText(nodes).known.get('f1e5'), { role: 'button', name: 'Pay now' });
});

// A session whose page answers from `tree`; node `gone` is detached.
function staleSession(tree, gone) {
  const f = fakeSession();
  const send = f.s.wire.send;
  f.s.wire.send = async (method, params, sessionId) => {
    if (method === 'Accessibility.getFullAXTree') { f.sent.push([method, params, sessionId]); return { nodes: ax(tree()) }; }
    if (method === 'DOM.scrollIntoViewIfNeeded' && gone().includes(params.backendNodeId)) { f.sent.push([method, params, sessionId]); throw new Error('Node is detached from document'); }
    if (method === 'DOM.resolveNode') { f.sent.push([method, params, sessionId]); return { object: { objectId: `o${params.backendNodeId}` } }; }
    if (method === 'Runtime.callFunctionOn' && /isConnected/.test(params.functionDeclaration)) return { result: { value: !gone().includes(Number(params.objectId.slice(1))) } };
    return send(method, params, sessionId);
  };
  return f;
}

test('a click on a ref whose element the page made anew goes to the one element with its role and name', async () => {
  let list = [['link', 'mods, (Directory)', { dom: 70 }], ['link', 'tests, (Directory)', { dom: 71 }], ['button', 'Go', { dom: 72 }]], gone = [];
  const f = staleSession(() => ['RootWebArea', 'Files', { dom: 1 }, list], () => gone);
  await f.s.call('open', { url: 'docs.example' });
  assert.match(await f.s.call('snapshot', {}), /\[e70\] link "mods, \(Directory\)"/);
  // The page draws its list again: new elements, the old ones detached.
  list = [['link', 'mods, (Directory)', { dom: 170 }], ['link', 'tests, (Directory)', { dom: 171 }], ['button', 'Go', { dom: 172 }], ['button', 'Go', { dom: 173 }]];
  gone = [70, 71, 72];
  f.sent.length = 0;
  assert.equal(await f.s.call('click', { ref: 'e70' }), 'Clicked e70. (e70 was gone; the page has one link "mods, (Directory)", e170, and that was used.)');
  assert.ok(f.sent.some((m) => m[0] === 'DOM.getContentQuads' && m[1].backendNodeId === 170));
  assert.ok(f.sent.some((m) => m[0] === 'Input.dispatchMouseEvent' && m[1].type === 'mousePressed'));
  // Two buttons called Go now: which one was meant isn't known, so the error is the old one and nothing is clicked.
  f.sent.length = 0;
  await assert.rejects(f.s.call('click', { ref: 'e72' }), /^Error: e72 is gone: the page changed\. Take a new snapshot\.$/);
  assert.ok(!f.sent.some((m) => m[0] === 'Input.dispatchMouseEvent'));
  // A ref no snapshot gave, and one whose element is no longer on the page at all.
  gone = [70, 71, 72, 999];
  await assert.rejects(f.s.call('click', { ref: 'e999' }), /e999 is gone/);
  list = [['link', 'tests, (Directory)', { dom: 171 }]]; gone = [70, 71, 72, 170];
  await assert.rejects(f.s.call('click', { ref: 'e70' }), /e70 is gone/);
  f.done();
});

test('fill finds its field again too, and after a navigation old names are forgotten', async () => {
  let list = [['textbox', 'Search', { dom: 80 }]], gone = [];
  const f = staleSession(() => ['RootWebArea', 'Files', { dom: 1 }, list], () => gone);
  await f.s.call('open', { url: 'docs.example' });
  await f.s.call('snapshot', {});
  list = [['textbox', 'Search', { dom: 180 }]]; gone = [80];
  f.sent.length = 0;
  assert.match(await f.s.call('press', { key: 'Enter', ref: 'e80' }), /^Pressed Enter\. \(e80 was gone; the page has one textbox "Search", e180, and that was used\.\)$/);
  assert.ok(f.sent.some((m) => m[0] === 'DOM.resolveNode' && m[1].backendNodeId === 180));
  f.s.event({ method: 'Page.frameNavigated', sessionId: 'S-NEW00000PAGE', params: { frame: { url: 'https://other.example/' } } });
  await assert.rejects(f.s.call('press', { key: 'Enter', ref: 'e80' }), /e80 is gone/);
  f.done();
});

test('a scroll goes as wheel steps the person can follow, and adds up to what was asked', async () => {
  const f = fakeSession();
  await f.s.call('open', { url: 'docs.example' });
  f.s.value = async (_page, js) => (/innerWidth/.test(js) ? { x: 500, y: 400 } : { y: 0, h: 700, all: 5000 });
  for (const by of [600, -250, 40, 5000]) {
    f.sent.length = 0;
    await f.s.call('scroll', { by });
    const steps = f.sent.filter((m) => m[0] === 'Input.dispatchMouseEvent' && m[1].type === 'mouseWheel').map((m) => m[1].deltaY);
    assert.equal(steps.reduce((a, b) => a + b, 0), by, String(by));
    assert.equal(steps.length, Math.min(12, Math.ceil(Math.abs(by) / 100)), String(by));
    assert.ok(steps.every((d) => Math.sign(d) === Math.sign(by) && (by === 5000 || Math.abs(d) <= 100)), String(steps));
  }
  f.done();
});

test('a page the person closed is said once; closing one ends its pane and its files', async () => {
  const f = fakeSession();
  await f.s.call('open', { url: 'docs.example' });
  f.s.event({ method: 'Target.targetDestroyed', params: { targetId: 'NEW00000PAGE' } });
  await assert.rejects(f.s.call('snapshot', {}), /The person closed your page \(new00000\): they stopped you there/);
  await assert.rejects(f.s.call('snapshot', {}), /You have no page open/);
  assert.ok(!existsSync(join(f.appHome, agentFile('NEW00000PAGE'))));
  f.done();

  const g = fakeSession();
  await g.s.call('open', { url: 'docs.example' });
  let closed = false;
  g.s.wire.close = () => { closed = true; };
  assert.equal(await g.s.call('close', {}), 'Closed tab new00000.');
  assert.deepEqual(g.ran.at(-1), ['pane.close', { pane: 'pNEW' }]);
  assert.ok(!existsSync(join(g.appHome, agentFile('NEW00000PAGE'))));
  // With its last page closed the session lets go of Edge (its context goes with the connection);
  // ending Edge is the business of Edge's own script.
  assert.ok(closed && g.s.wire === null && g.s.context === null);
  assert.ok(!g.ran.some((r) => r[0] === 'hc'), 'nothing here ends Edge');
  g.done();
});

test('when Edge ends, the session says so and starts over with the next open', async () => {
  const f = fakeSession();
  await f.s.call('open', { url: 'docs.example' });
  f.s.address = async () => null;
  f.s.ended(f.s.wire);
  assert.equal(f.s.pages.size, 0);
  assert.ok(f.ran.some((r) => r[0] === 'pane.close'), 'its pane closes');
  await assert.rejects(f.s.call('snapshot', {}), /Edge ended/);
  assert.match(await f.s.call('tabs', {}), /Edge ended/);
  f.done();
});

// The pane's side -----------------------------------------------------------------------------

test('the line over a page says who uses it', () => {
  const now = 1_000_000, state = (ago, action) => ({ agent: 'Claude', at: now - ago, action });
  assert.deepEqual(agentNote(state(100, 'click'), { now }), { text: 'Claude is using this page (click)', held: false, busy: true });
  assert.equal(agentNote(state(AGENT_BUSY + 1), { now, own: true }).text, "Claude's page");
  assert.equal(agentNote(state(AGENT_BUSY + 1), { now }).text, 'Claude used this page');
  assert.equal(agentNote(state(AGENT_SEEN + 1), { now }), null, "on the person's own page the line goes after a minute");
  assert.deepEqual(agentNote(state(100), { now, held: true }), { text: 'You took over. Claude waits.', held: true, busy: false });
  assert.equal(agentNote(null, { now, own: true }), null);
});

test('what the server writes for the pane is read back; anything else is nothing', () => {
  assert.deepEqual(parseAgent('{"agent":"Claude","at":5,"action":"fill","pane":"p1"}'), { agent: 'Claude', at: 5, action: 'fill', pane: 'p1' });
  assert.deepEqual(parseAgent('{"agent":"Claude","at":5}'), { agent: 'Claude', at: 5, action: null, pane: null });
  for (const bad of [null, '', 'x', '{}', '{"agent":"","at":1}', '{"agent":"A"}', '[]']) assert.equal(parseAgent(bad), null, String(bad));
  assert.equal(agentFile('82F09DD9'), `${AGENTS}/82F09DD9.json`);
  assert.equal(holdFile('../../x'), `${AGENTS}/x.hold`, 'a target id is only letters, digits, _ and -');
});

// Install -------------------------------------------------------------------------------------

test('install registers the copy with Claude Code at user scope, uninstall takes it out', () => {
  assert.deepEqual(removeArgs(), ['mcp', 'remove', '--scope', 'user', 'nebula-browser']);
  const target = `C:\\Users\\Ann Lee\\.claude\\mcp\\nebula-browser\\${INSTALLED_NAME}`;
  assert.deepEqual(addArgs(target), ['mcp', 'add', '--scope', 'user', 'nebula-browser', '--', 'node', 'C:/Users/Ann Lee/.claude/mcp/nebula-browser/nebula-browser.mjs']);
  assert.equal(shellLine(addArgs(target)), 'claude mcp add --scope user nebula-browser -- node "C:/Users/Ann Lee/.claude/mcp/nebula-browser/nebula-browser.mjs"');
  assert.equal(shellLine(removeArgs()), 'claude mcp remove --scope user nebula-browser');
});
