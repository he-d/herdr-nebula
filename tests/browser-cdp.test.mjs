import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, openSync, closeSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { toUrl, keyEvents, altGr, clipboardKey, pasteText, SELECTED_TEXT, parsePort, edgeRun, edgeScript, scriptCommand, SCRIPT, edgeArgs, wipeRun, commandLine, encodeCommand, edgePaths, manifestOf, modifiers, EDGE_NAME, WIPE_NAME, BINDINGS, KEY_CONTEXT } from '../mods/nebula-browser/cdp.js';

test('the address bar: URLs as typed, hosts over https, localhost over http, anything else a search', () => {
  assert.equal(toUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(toUrl('example.com'), 'https://example.com');
  assert.equal(toUrl('docs.rs/serde'), 'https://docs.rs/serde');
  assert.equal(toUrl('localhost:5173'), 'http://localhost:5173');
  assert.equal(toUrl('127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x');
  assert.equal(toUrl('about:blank'), 'about:blank');
  assert.equal(toUrl('rust borrow checker'), 'https://duckduckgo.com/?q=rust%20borrow%20checker');
  assert.equal(toUrl('herdr'), 'https://duckduckgo.com/?q=herdr');
  assert.equal(toUrl('   '), null);
});

test('typed characters, special keys and editing shortcuts become DevTools key events', () => {
  const m = (o = {}) => ({ shift: false, control: false, alt: false, platform: false, function: false, ...o });
  assert.deepEqual(keyEvents({ key: 'a', keystroke: 'a', key_char: 'a', modifiers: m() })[0],
    { type: 'keyDown', key: 'a', text: 'a', unmodifiedText: 'a', windowsVirtualKeyCode: 65, modifiers: 0 });
  assert.equal(keyEvents({ key: 'a', keystroke: 'shift-a', key_char: 'A', modifiers: m({ shift: true }) })[0].text, 'A');
  assert.equal(keyEvents({ key: 'ä', keystroke: 'ä', key_char: 'ä', modifiers: m() })[0].text, 'ä');
  const enter = keyEvents({ key: 'enter', keystroke: 'enter', modifiers: m() });
  assert.deepEqual(enter.map((e) => [e.type, e.key, e.windowsVirtualKeyCode, e.text]), [['keyDown', 'Enter', 13, '\r'], ['keyUp', 'Enter', 13, undefined]]);
  assert.equal(keyEvents({ key: 'backspace', keystroke: 'backspace', modifiers: m() })[0].type, 'rawKeyDown');
  assert.deepEqual(keyEvents({ key: 'a', keystroke: 'ctrl-a', modifiers: m({ control: true }) })[0].commands, ['selectAll']);
  assert.deepEqual(keyEvents({ key: 'z', keystroke: 'ctrl-shift-z', modifiers: m({ control: true, shift: true }) })[0].commands, ['redo']);
  assert.equal(keyEvents({ key: 'k', keystroke: 'ctrl-k', modifiers: m({ control: true }) }), null);
  assert.equal(modifiers({ alt: true, control: true, shift: true }), 11);
});

test('AltGr (Ctrl+Alt on Windows) types its character; Ctrl+Alt with the key itself stays a shortcut', () => {
  const m = (o = {}) => ({ shift: false, control: false, alt: false, platform: false, function: false, ...o });
  const at = keyEvents({ key: 'q', keystroke: 'ctrl-alt-q', key_char: '@', modifiers: m({ control: true, alt: true }) });
  assert.deepEqual(at[0], { type: 'keyDown', key: '@', text: '@', unmodifiedText: '@', windowsVirtualKeyCode: 0, modifiers: 0 });
  assert.equal(at[1].type, 'keyUp');
  assert.equal(keyEvents({ key: '7', keystroke: 'ctrl-alt-7', key_char: '{', modifiers: m({ control: true, alt: true }) })[0].text, '{');
  assert.equal(keyEvents({ key: 'e', keystroke: 'ctrl-alt-e', key_char: '€', modifiers: m({ control: true, alt: true }) })[0].text, '€');
  // AltGr letters on other keyboards are not editing shortcuts (Polish AltGr+A is ą, AltGr+C is ć).
  assert.equal(keyEvents({ key: 'a', keystroke: 'ctrl-alt-a', key_char: 'ą', modifiers: m({ control: true, alt: true }) })[0].text, 'ą');
  assert.equal(keyEvents({ key: 'c', keystroke: 'ctrl-alt-c', key_char: 'ć', modifiers: m({ control: true, alt: true }) })[0].commands, undefined);
  // Shift stays with the character (Shift+AltGr), Ctrl and Alt don't.
  assert.equal(keyEvents({ key: 'a', keystroke: 'ctrl-alt-shift-a', key_char: 'Ą', modifiers: m({ control: true, alt: true, shift: true }) })[0].modifiers, 8);
  assert.equal(altGr({ key: 'q', key_char: 'q', modifiers: m({ control: true, alt: true }) }), false);
  assert.equal(altGr({ key: 'q', modifiers: m({ control: true, alt: true }) }), false);
  assert.equal(altGr({ key: 'q', key_char: '@', modifiers: m({ alt: true }) }), false);
  assert.equal(keyEvents({ key: 'q', keystroke: 'ctrl-alt-q', modifiers: m({ control: true, alt: true }) }), null);
  assert.equal(keyEvents({ key: 'q', keystroke: 'ctrl-alt-q', key_char: '\u0011', modifiers: m({ control: true, alt: true }) }), null);
});

test('the person\'s Ctrl+C, Ctrl+X and Ctrl+V go through the system clipboard', () => {
  const m = (o = {}) => ({ shift: false, control: false, alt: false, platform: false, function: false, ...o });
  assert.equal(clipboardKey({ key: 'v', modifiers: m({ control: true }) }), 'paste');
  assert.equal(clipboardKey({ key: 'v', modifiers: m({ control: true, shift: true }) }), 'paste');
  assert.equal(clipboardKey({ key: 'c', modifiers: m({ control: true }) }), 'copy');
  assert.equal(clipboardKey({ key: 'x', modifiers: m({ platform: true }) }), 'cut');
  assert.equal(clipboardKey({ key: 'c', modifiers: m({ control: true, shift: true }) }), null);
  assert.equal(clipboardKey({ key: 'v', modifiers: m({ control: true, alt: true }) }), null);
  assert.equal(clipboardKey({ key: 'v', modifiers: m() }), null);
  assert.equal(clipboardKey({ key: 'a', modifiers: m({ control: true }) }), null);
  assert.equal(pasteText('a\r\nb\rc\n'), 'a\nb\nc\n');
  assert.equal(pasteText(''), null);
  assert.equal(pasteText(undefined), null);
});

test('the selection Copy takes: a text field\'s selected part, never a password, else the page\'s', () => {
  const run = (document) => vm.runInNewContext(SELECTED_TEXT, { document, String });
  const page = (active, selection = '') => ({ activeElement: active, getSelection: () => selection });
  assert.equal(run(page({ value: 'ann@example.com', selectionStart: 4, selectionEnd: 11, type: 'text' })), 'example');
  assert.equal(run(page({ value: 'backwards', selectionStart: 4, selectionEnd: 0, type: 'search' })), 'back');
  assert.equal(run(page({ value: 'secret', selectionStart: 0, selectionEnd: 6, type: 'password' })), '');
  // An email field has no selection API (selectionStart is null): the page's selection, which in
  // Edge holds the field's selected text.
  assert.equal(run(page({ value: 'ann@example.com', selectionStart: null, type: 'email' }, 'example')), 'example');
  assert.equal(run(page({ tagName: 'BODY' }, 'some words')), 'some words');
  const frame = page({ value: 'inside', selectionStart: 0, selectionEnd: 2, type: 'text' });
  assert.equal(run(page({ contentDocument: frame })), 'in');
  const host = { shadowRoot: { activeElement: { value: 'shadow', selectionStart: 2, selectionEnd: 6, type: 'text' } } };
  assert.equal(run(page(host)), 'adow');
  // A cross-origin frame: its document can't be read, the outer page's selection counts.
  const foreign = { get contentDocument() { throw new Error('blocked'); } };
  assert.equal(run(page(foreign, 'outer')), 'outer');
});

test('Edge: where it is looked for, how it starts, where its port is written', () => {
  assert.equal(edgePaths('C:\\Users\\ann')[0], 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
  assert.equal(manifestOf('C:\\x\\msedge.exe'), 'C:\\x\\msedge.VisualElementsManifest.xml');
  // Edge runs in a script that is a file under ~/.config/herdr-app; `hc run` starts PowerShell on it.
  const args = edgeRun("C:/Users/o'neil/.config/herdr-app");
  assert.deepEqual(args.slice(0, 9), ['run', '--bg', '--json', '--no-parent', '--rm', '--name', EDGE_NAME, '--', 'powershell.exe']);
  assert.equal(args.at(-2), '-Command');
  assert.equal(args.at(-1), "& ([scriptblock]::Create([IO.File]::ReadAllText('C:\\Users\\o''neil\\.config\\herdr-app\\data\\nebula-browser\\edge.ps1'))) 'edge' ''");
  assert.equal(SCRIPT, 'data/nebula-browser/edge.ps1');
  const script = edgeScript('C:\\edge\\msedge.exe', 'C:\\Users\\ann lee\\.cache\\nebula-browser\\profile', 'C:/Users/ann lee/.config/herdr-app').join('\n');
  assert.ok(script.includes("-FilePath 'C:\\edge\\msedge.exe'"));
  assert.ok(script.includes('--headless=new --remote-debugging-port=0 "--user-data-dir=C:\\Users\\ann lee\\.cache\\nebula-browser\\profile"'));
  assert.ok(script.includes("Get-Process -Name 'herdr-app'"), 'Edge ends when Herdr is gone');
  assert.ok(script.includes('--disk-cache-size=104857600'), "Edge's disk cache: 100 MB at most");
  assert.ok(edgeArgs('p').includes('--user-data-dir=p'));
  // Both off, or Edge crashes when a page in a DevTools-made context leaves a Microsoft sign-in page.
  assert.ok(edgeArgs('p').includes('--disable-features=Translate,msEdgeSidebarV2,msGuidedSwitchAllowed,msWebAuthNavigationListener'));
  assert.ok(script.includes('--disable-features=Translate,msEdgeSidebarV2,msGuidedSwitchAllowed,msWebAuthNavigationListener'), 'the script starts Edge with them');
  assert.deepEqual(parsePort('54914\r\n/devtools/browser/abc\r\n'), { port: 54914, path: '/devtools/browser/abc' });
  assert.equal(parsePort(''), null);
});

test("Edge's command line and PowerShell's encoded script survive spaces, quotes and other scripts", () => {
  assert.equal(commandLine(['--a=1', 'b c', 'say "hi"', 'C:\\x y\\', '']), '--a=1 "b c" "say \\"hi\\"" "C:\\x y\\\\" ""');
  for (const s of ['ab', 'abc', "Grüße 'x' \"y\" ✓ 𝄞", '']) assert.equal(encodeCommand(s), Buffer.from(s, 'utf16le').toString('base64'));
  const wipe = wipeRun("C:\\Users\\o'neil\\.cache\\nebula-browser\\profile");
  assert.deepEqual(wipe.slice(0, 9), ['run', '--bg', '--json', '--no-parent', '--rm', '--name', WIPE_NAME, '--', 'powershell.exe']);
  assert.ok(Buffer.from(wipe.at(-1), 'base64').toString('utf16le').includes("$p = 'C:\\Users\\o''neil\\.cache\\nebula-browser\\profile'"));
});

// The scripts themselves, on Windows: a profile with a file still open and paths past 260
// characters goes completely; folders beside it stay.
const windows = process.platform === 'win32' ? test : test.skip;
const command = (hcArgs) => hcArgs.slice(hcArgs.indexOf('--') + 1);

windows('the wipe deletes the whole profile once Edge lets go of it, and only the profile', async () => {
  const base = mkdtempSync(join(tmpdir(), 'nebula-wipe-'));
  try {
    const profile = join(base, 'pro file');
    const deep = join(profile, 'Default', 'Storage', 'ext', 'x'.repeat(60), 'def', 'Shared Dictionary', 'cache', 'index-dir', 'y'.repeat(80));
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(deep, 'the-real-index'), 'x');
    writeFileSync(join(profile, 'Cookies'), 'c');
    mkdirSync(join(base, 'pro file.old-stale', 'a'), { recursive: true });
    mkdirSync(join(base, 'other'));
    const held = openSync(join(profile, 'History'), 'w');
    setTimeout(() => closeSync(held), 700);
    const [program, ...args] = command(wipeRun(profile));
    await new Promise((resolve, reject) => spawn(program, args, { stdio: 'ignore' }).on('exit', resolve).on('error', reject));
    assert.deepEqual(readdirSync(base), ['other']);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

windows("Edge's script empties the profile before Edge and again after it", () => {
  const base = mkdtempSync(join(tmpdir(), 'nebula-edge-'));
  try {
    const profile = join(base, 'profile');
    mkdirSync(join(profile, 'Default'), { recursive: true });
    writeFileSync(join(profile, 'Default', 'Cookies'), 'left from a crash');
    // A stand-in that exits at once, where Edge would run. The script's own folder is elsewhere.
    const app = mkdtempSync(join(tmpdir(), 'nebula-app-'));
    mkdirSync(join(app, 'data', 'nebula-browser', 'spaces'), { recursive: true });
    writeFileSync(join(app, 'data', 'nebula-browser', 'spaces', 'sp1.json'), '{"context":"0123456789ABCDEF0123456789ABCDEF"}');
    writeFileSync(join(app, SCRIPT), edgeScript(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'), profile, app).join('\n'));
    const [program, ...args] = scriptCommand(app, 'edge');
    execFileSync(program, args, { stdio: 'ignore' });
    assert.equal(existsSync(base), false, 'the emptied folder goes too');
    assert.deepEqual(readdirSync(join(app, 'data', 'nebula-browser', 'spaces')), [], "a context's file doesn't outlive its Edge");
    rmSync(app, { recursive: true, force: true });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("the browser's keys reload and reach the address bar, and take none of the layout's", () => {
  const keys = JSON.parse(readFileSync(new URL('../keys.json', import.meta.url), 'utf8'));
  const taken = new Set(Object.values(keys).flatMap((section) => Object.keys(section)));
  const action = (k) => BINDINGS.find((b) => b.keystroke === k)?.action;
  assert.equal(action('f5'), 'nebula-browser-reload');
  assert.equal(action('ctrl-l'), 'nebula-browser-address');
  assert.ok(BINDINGS.every((b) => b.context === KEY_CONTEXT));
  assert.deepEqual(BINDINGS.filter((b) => taken.has(b.keystroke)).map((b) => b.keystroke), []);
});

// A field set on the view (`this.key = …`) hides a method of the same name: every key on the page
// called a string and failed without a word. The view can't load in Node (it imports Herdr's
// modules), so its source is read.
test("the browser view's methods aren't hidden by its fields", () => {
  const source = readFileSync(new URL('../mods/nebula-browser/main.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export default class Browser'));
  const methods = new Set([...body.matchAll(/^  (?:async )?([A-Za-z_]\w*)\(/gm)].map((m) => m[1]));
  const fields = new Set([...body.matchAll(/this\.([A-Za-z_]\w*)\s*=(?!=)/g)].map((m) => m[1]));
  assert.ok(methods.has('keyDown') && methods.has('render') && fields.has('key'));
  assert.deepEqual([...methods].filter((m) => fields.has(m)), []);
});
