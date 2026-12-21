import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64, utf8, systemCommand, postToSystem, deliveryOf, COPIED } from '../ui/system-notify.js';

const tricky = "It's \"done\" <b>&amp; $(rm -rf ~) `n ümlaut 🚀";

test('base64 and utf8 agree with Node', () => {
  for (const s of ['', 'a', 'ab', 'abc', 'abcd', tricky, '\u{1F680}\u00fc\u4e2d']) {
    assert.equal(base64(utf8(s)), Buffer.from(s, 'utf8').toString('base64'));
  }
});

test('Windows: the note goes into PowerShell only as base64, never as script or markup', () => {
  const { cmd, args } = systemCommand('windows', { title: tricky, body: 'second line', level: 'info' });
  assert.equal(cmd, 'powershell.exe');
  assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  const script = Buffer.from(args[5], 'base64').toString('utf16le');
  assert.doesNotMatch(script, /rm -rf|ümlaut|<b>/);
  assert.match(script, new RegExp(Buffer.from(tricky, 'utf8').toString('base64').replace(/[+/]/g, '\\$&')));
  assert.match(script, /CreateTextNode/);
  assert.match(script, /Get-StartApps/);
  // A known app skips the two-second lookup's result, and no body means one line.
  const known = Buffer.from(systemCommand('windows', { title: 'Hi' }, 'C:\\Herdr\\herdr-app.exe').args[5], 'base64').toString('utf16le');
  assert.match(known, new RegExp(Buffer.from('C:\\Herdr\\herdr-app.exe').toString('base64').replace(/[+/]/g, '\\$&')));
  assert.match(known, /<text\/><\/binding>/);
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
  const ok = async () => ({ code: 0, stdout: 'Herdr.App\r\n', stderr: '' });
  assert.equal(await postToSystem(ok, 'windows', { title: 'x' }), 'Herdr.App');
  assert.equal(await postToSystem(ok, 'linux', { title: 'x' }), '');
  const missing = async () => { throw new Error('program not found'); };
  await assert.rejects(postToSystem(missing, 'linux', { title: 'x' }), /notify-send isn't installed/);
  const slow = async () => { throw new Error('timed out after 20000 ms'); };
  await assert.rejects(postToSystem(slow, 'linux', { title: 'x' }), /didn't answer in time/);
  const refused = async () => ({ code: 1, stdout: '', stderr: 'GDBus.Error: no notification server\n' });
  await assert.rejects(postToSystem(refused, 'linux', { title: 'x' }), /refused the notification: GDBus\.Error/);
  await assert.rejects(postToSystem(ok, 'plan9', { title: 'x' }), /no notifications/);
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
