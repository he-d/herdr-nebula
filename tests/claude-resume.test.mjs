import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sequence, resumeArgv, absolute, claudeOf, printMode, validToken, withHook, withoutHook, windowsScript, report, INSTALLED_NAME } from '../hooks/claude-resume.mjs';

const TOKEN = 'dummy-token-replace-me';

// The protocol's own examples (OSC 7577, Program Resume Protocol): Neovim reports a session, then clears it.
test('a report and a clear are signed as the protocol says', () => {
  assert.equal(sequence({ pid: 74877, time: 1795543200, clear: true }, TOKEN),
    '\x1b]7577;pid=74877:time=1795543200:clear=1:mac=c30603369f98fef581a4098be889175b0c74f0641e49f8b25f4326cb38f97c93\x1b\\');
  assert.equal(sequence({ pid: 74877, time: 1795543200, argv: ['nvim', '-S', '/home/user/.local/state/nvim/sessions/8f2c1d.vim'] }, TOKEN),
    '\x1b]7577;pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt:mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\x1b\\');
  const withCwd = sequence({ pid: 7, time: 9, argv: ['claude', '--resume', 'abc'], cwd: 'C:\\Users\\Grüße' }, TOKEN);
  assert.ok(withCwd.includes(`:cwd=${Buffer.from('C:\\Users\\Grüße').toString('base64')}:mac=`));
});

test('what is reported: claude --resume <id> in an absolute folder', () => {
  assert.deepEqual(resumeArgv('3f2a9c1e-8b7d-4e6f-a1b2-c3d4e5f60718'), ['claude', '--resume', '3f2a9c1e-8b7d-4e6f-a1b2-c3d4e5f60718']);
  for (const bad of [undefined, '', '-x', 'a b', "a'b", 'a\nb']) assert.equal(resumeArgv(bad), null);
  for (const ok of ['/home/ann/code', 'C:\\Users\\ann', 'C:/Users/ann', '\\\\server\\share\\x']) assert.ok(absolute(ok), ok);
  for (const bad of ['code', 'C:code', '\\code', '/x\ny', undefined]) assert.ok(!absolute(bad), String(bad));
  assert.ok(validToken('A'.repeat(32)) && !validToken('short') && !validToken('x'.repeat(22) + '!'));
});

test('the program named is Claude, the first ancestor that is not the shell running the hook', () => {
  assert.equal(claudeOf([{ pid: 5, name: 'bash.exe' }, { pid: 4, name: 'bash.exe' }, { pid: 3, name: 'claude.exe' }, { pid: 2, name: 'pwsh.exe' }]).pid, 3);
  assert.equal(claudeOf([{ pid: 9, name: 'sh' }, { pid: 8, name: 'node', args: ['node', '/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js'] }]).pid, 8);
  assert.equal(claudeOf([{ pid: 3, name: 'claude' }]).pid, 3);
  assert.equal(claudeOf([{ pid: 9, name: '/bin/zsh' }]), null);
  assert.ok(printMode(['claude', '-p', 'hi']) && printMode(['claude', '--print']) && !printMode(['claude', '--resume', 'x']));
});

test('outside a terminal that speaks the protocol, or without a session, nothing happens', async () => {
  assert.equal(await report({ session_id: 'abc', cwd: '/x' }, {}), 'no-token');
  assert.equal(await report({ cwd: '/x' }, { OSC7577_TOKEN: 'A'.repeat(32) }), 'no-session');
});

test("installing adds the hook once and keeps the person's settings; uninstalling takes only it out", () => {
  const command = `node "/home/ann/.claude/hooks/${INSTALLED_NAME}"`;
  const theirs = { model: 'opus', hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo hi' }] }], Stop: [{ hooks: [{ type: 'command', command: 'x' }] }] } };
  const once = withHook(theirs, command);
  assert.deepEqual(withHook(once, command), once, 'installing twice changes nothing');
  assert.equal(once.model, 'opus');
  assert.equal(once.hooks.SessionStart.length, 2);
  assert.equal(once.hooks.SessionStart[1].hooks[0].command, command);
  assert.deepEqual(withoutHook(once), theirs);
  assert.deepEqual(withoutHook(withHook({}, command)), {});
  assert.deepEqual(theirs.hooks.SessionStart.length, 1, 'the settings passed in stay as they were');
});

test("Windows: one PowerShell script lists the hook's ancestors, then attaches to the console it is told", () => {
  const script = windowsScript(1234);
  assert.ok(script.includes('$id = 1234'));
  assert.ok(script.includes("[Console]::Out.WriteLine('--')"));
  assert.ok(script.includes('AttachConsole') && script.includes('CONOUT$'));
  assert.ok(/\n'@\n/.test(script), "the here-string's end is at the start of its line");
});
