import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64, utf8, systemCommand, postToSystem, deliveryOf, COPIED, WINDOWS_SCRIPT, NOTIFY_SCRIPT, NOTIFY_APP, NOTIFY_DATA } from '../ui/system-notify.js';

const tricky = "It's \"done\" <b>&amp; $(rm -rf ~) `n ümlaut 🚀";

test('base64 and utf8 agree with Node', () => {
  for (const s of ['', 'a', 'ab', 'abc', 'abcd', tricky, '\u{1F680}\u00fc\u4e2d']) {
    assert.equal(base64(utf8(s)), Buffer.from(s, 'utf8').toString('base64'));
  }
});

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

test('Windows: the script is a file, the note goes in only as base64 arguments', () => {
  const home = "C:/Users/o'neil/.config/herdr-app";
  const { cmd, args } = systemCommand('windows', { title: tricky, body: 'second line', level: 'info' }, home);
  assert.equal(cmd, 'powershell.exe');
  assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command']);
  assert.equal(args.length, 6);
  assert.equal(args[5], "& ([scriptblock]::Create([IO.File]::ReadAllText('C:\\Users\\o''neil\\.config\\herdr-app\\data\\nebula-toast\\notify.ps1'))) "
    + `'${b64(tricky)}' '${b64('second line')}' 'C:\\Users\\o''neil\\.config\\herdr-app\\data\\nebula-toast\\windows-app.txt'`);
  assert.doesNotMatch(args[5], /rm -rf|ümlaut|<b>/);
  // No body: an empty second argument.
  assert.match(systemCommand('windows', { title: 'Hi' }, home).args[5], new RegExp(`'${b64('Hi')}' '' `));
  // The script is the same for every note: no words, no -EncodedCommand.
  assert.doesNotMatch(WINDOWS_SCRIPT, /EncodedCommand|Herdr\.App/);
  assert.match(WINDOWS_SCRIPT, /^param\(\[string\]\$title = '', \[string\]\$body = '', \[string\]\$known = ''\)\n/);
  assert.match(WINDOWS_SCRIPT, /Get-StartApps/);
  assert.match(WINDOWS_SCRIPT, /CreateTextNode/);
  assert.equal(NOTIFY_SCRIPT, `${NOTIFY_DATA}/notify.ps1`);
  assert.equal(NOTIFY_APP, `${NOTIFY_DATA}/windows-app.txt`);
});

// The script for real, in a folder with an apostrophe: the Start menu stands in as TEST_START_APP
// and the note is printed (as base64 of its XML, past the console's code page) instead of shown.
test('Windows: the script posts the note and keeps the app it found', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  const home = mkdtempSync(join(tmpdir(), "nebula o'neil "));
  try {
    mkdirSync(join(home, NOTIFY_DATA), { recursive: true });
    const script = WINDOWS_SCRIPT
      .replace('Get-StartApps', "@([pscustomobject]@{ Name = 'Herdr'; AppID = $env:TEST_START_APP })")
      .replace(/^\[Windows\.UI\.Notifications\.ToastNotificationManager\]::CreateToastNotifier.*$/m,
        "$app + ' ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($x.GetXml()))");
    assert.notEqual(script, WINDOWS_SCRIPT);
    writeFileSync(join(home, NOTIFY_SCRIPT), script);
    const post = (start, note = { title: tricky, body: 'second line' }) => {
      const { cmd, args } = systemCommand('windows', note, home);
      const r = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, TEST_START_APP: start } });
      assert.equal(r.status, 0, r.stderr);
      const [app, xml] = r.stdout.trim().split(/\r?\n/).pop().split(' ');
      return { app, xml: Buffer.from(xml, 'base64').toString('utf8') };
    };
    const known = join(home, NOTIFY_APP);
    // First note: looked up, kept; the words are text, never markup.
    const first = post('Test.Herdr');
    assert.equal(first.app, 'Test.Herdr');
    assert.equal(readFileSync(known, 'utf8'), 'Test.Herdr');
    assert.match(first.xml, /<text>It's "done" &lt;b&gt;&amp;amp; \$\(rm -rf ~\) `n ümlaut 🚀<\/text><text>second line<\/text>/);
    // Later notes, a restart of Herdr too: the kept app, no lookup.
    const next = post('Other.App', { title: 'Hi' });
    assert.equal(next.app, 'Test.Herdr');
    assert.match(next.xml, /<binding template="ToastGeneric"><text>Hi<\/text><\/binding>/);
    // A kept path that's gone (Herdr moved): looked up again.
    writeFileSync(known, 'C:\\nowhere\\herdr-app.exe');
    assert.equal(post('Moved.Herdr').app, 'Moved.Herdr');
    // No Herdr in the Start menu: Windows PowerShell, kept for a day, then looked up again.
    writeFileSync(known, '');
    const ps = post('').app;
    assert.match(ps, /WindowsPowerShell\\v1\.0\\powershell\.exe$/);
    assert.equal(post('Later.Herdr').app, ps);
    const dayAgo = new Date(Date.now() - 25 * 3600 * 1000);
    utimesSync(known, dayAgo, dayAgo);
    assert.equal(post('Later.Herdr').app, 'Later.Herdr');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('macOS and Linux get the words as arguments', () => {
  const mac = systemCommand('macos', { title: '-x title', body: tricky });
  assert.equal(mac.cmd, 'osascript');
  assert.deepEqual(mac.args.slice(-3), ['herdr', '-x title', tricky]);
  assert.ok(mac.args.slice(0, -3).every(a => !a.includes('title') || a.includes('item 2 of argv')));
  const linux = systemCommand('linux', { title: 'Build', body: '', level: 'error' });
  assert.deepEqual(linux, { cmd: 'notify-send', args: ['--app-name=Herdr', '--urgency=critical', '--', 'Build'] });
  assert.equal(systemCommand('linux', { title: 'x', level: 'success' }).args[1], '--urgency=normal');
  assert.equal(systemCommand('plan9', { title: 'x' }), null);
});

test('long text is cut, an empty title still says something', () => {
  const { args } = systemCommand('linux', { title: '', body: 'b'.repeat(1000) });
  assert.equal(args[3], 'Herdr');
  assert.equal(args[4].length, 400);
  assert.ok(args[4].endsWith('…'));
});

test('posting reports what the system answered', async () => {
  const ok = async () => ({ code: 0, stdout: '', stderr: '' });
  assert.equal(await postToSystem(ok, 'linux', { title: 'x' }), undefined);
  const missing = async () => { throw new Error('program not found'); };
  await assert.rejects(postToSystem(missing, 'linux', { title: 'x' }), /notify-send isn't installed/);
  const slow = async () => { throw new Error('timed out after 20000 ms'); };
  await assert.rejects(postToSystem(slow, 'linux', { title: 'x' }), /didn't answer in time/);
  const refused = async () => ({ code: 1, stdout: '', stderr: 'GDBus.Error: no notification server\n' });
  await assert.rejects(postToSystem(refused, 'linux', { title: 'x' }), /refused the notification: GDBus\.Error/);
  await assert.rejects(postToSystem(ok, 'plan9', { title: 'x' }), /no notifications/);
});

// Herdr's "fs/promises", in memory.
function memoryFs(files = new Map()) {
  const log = [];
  return {
    files, log,
    readFile: async (path) => { if (!files.has(path)) throw new Error('ENOENT'); return files.get(path); },
    mkdir: async (path, options) => { log.push(['mkdir', path, options]); },
    writeFile: async (path, text) => { log.push(['write', path]); await new Promise((r) => setTimeout(r, 5)); files.set(path, text); },
  };
}

test('Windows: the script is written before the note, only when it isn\'t this version\'s', async () => {
  const fs = memoryFs();
  const runs = [];
  const exec = async (cmd, args) => { runs.push(fs.files.get('H:/app/data/nebula-toast/notify.ps1')); return { code: 0, stdout: '', stderr: '' }; };
  // Two notes at once: one write, and neither runs before it is done.
  await Promise.all([postToSystem(exec, 'windows', { title: 'a' }, { appHome: 'H:/app', fs }), postToSystem(exec, 'windows', { title: 'b' }, { appHome: 'H:/app', fs })]);
  assert.deepEqual(fs.log, [['mkdir', 'H:/app/data/nebula-toast', { recursive: true }], ['write', 'H:/app/data/nebula-toast/notify.ps1']]);
  assert.deepEqual(runs, [WINDOWS_SCRIPT, WINDOWS_SCRIPT]);
  // An earlier version's script is replaced.
  fs.files.set('H:/app/data/nebula-toast/notify.ps1', 'old');
  await postToSystem(exec, 'windows', { title: 'c' }, { appHome: 'H:/app', fs });
  assert.equal(fs.log.filter(([what]) => what === 'write').length, 2);
  assert.equal(runs.at(-1), WINDOWS_SCRIPT);
  // No script, no PowerShell: the note shows in Herdr with the reason.
  const broken = { ...memoryFs(), writeFile: async () => { throw new Error('EACCES: permission denied'); } };
  await assert.rejects(postToSystem(exec, 'windows', { title: 'd' }, { appHome: 'H:/app', fs: broken }), /couldn't write its notification script: EACCES/);
  await assert.rejects(postToSystem(exec, 'windows', { title: 'e' }), /doesn't know where to keep its notification script/);
  assert.equal(runs.length, 3);
  // Elsewhere nothing is written.
  const elsewhere = memoryFs();
  await postToSystem(exec, 'linux', { title: 'f' }, { appHome: 'H:/app', fs: elsewhere });
  await postToSystem(exec, 'macos', { title: 'g' }, { appHome: 'H:/app', fs: elsewhere });
  assert.deepEqual(elsewhere.log, []);
});

test('anything but "system" means Herdr\'s own corner', () => {
  assert.equal(deliveryOf('system'), 'system');
  for (const v of [undefined, null, 'app', 'System', 1]) assert.equal(deliveryOf(v), 'app');
});

test('"Copied to clipboard" stays in Herdr\'s corner, other notes go to the system', () => {
  assert.equal(deliveryOf('system', { title: COPIED, level: 'success' }), 'app');
  assert.equal(deliveryOf('system', { title: 'Claude finished' }), 'system');
  assert.equal(deliveryOf('app', { title: COPIED }), 'app');
});
