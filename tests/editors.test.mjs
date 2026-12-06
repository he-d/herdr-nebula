import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EDITORS, probes, unixSearch, windowsSearch, parseFound, native, wouldRun, defaultOpen, menuEditors, launch } from '../ui/editors.js';

const execute = promisify(execFile);
const win = { root: 'C:\\Users\\ann\\app', file: null, on: null };
const winFile = { ...win, file: 'src/main.js' };
const unix = { root: '/home/ann/app', file: 'README.md', on: null };

test('each platform looks for its own editors', () => {
  const ids = (list) => list.map((p) => p.id);
  const w = probes('windows', 'C:\\Users\\ann');
  assert.deepEqual(w.find((p) => p.id === 'vscode').names, ['code']);
  assert.ok(ids(w).includes('notepadpp') && ids(w).includes('notepad') && ids(w).includes('nvim'));
  assert.ok(!ids(w).includes('textedit') && !ids(w).includes('gedit'));
  const m = probes('macos', '/Users/ann');
  assert.ok(m.find((p) => p.id === 'vscode').paths.includes('app:Visual Studio Code'));
  assert.ok(m.find((p) => p.id === 'idea').paths.includes('/Users/ann/Library/Application Support/JetBrains/Toolbox/scripts/idea'));
  assert.ok(ids(m).includes('textedit') && !ids(m).includes('notepad'));
  const l = probes('linux', '/home/ann');
  assert.ok(l.find((p) => p.id === 'idea').paths.includes('/home/ann/.local/share/JetBrains/Toolbox/scripts/idea'));
  assert.ok(!ids(l).includes('notepad') && !ids(l).includes('textedit') && ids(l).includes('mousepad'));
  assert.deepEqual(ids(probes('linux', '/home/ann', true)), ['nvim', 'vim', 'helix']);
  assert.equal(new Set(EDITORS.map((e) => e.id)).size, EDITORS.length);
});

test('one PowerShell run, names before paths, nothing to split on spaces', () => {
  const [cmd, args] = windowsSearch(probes('windows', 'C:\\Users\\ann'));
  assert.equal(cmd, 'powershell.exe');
  assert.equal(args.length, 4);
  assert.match(args[3], /F 'vscode' @\('code'\) @\('%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\bin\\code\.cmd'/);
  assert.match(args[3], /ConvertTo-Json -Compress$/);
});

test('the sh search finds a program on PATH and skips missing ones', { skip: process.platform === 'win32' && 'needs a POSIX sh' }, async () => {
  const dir = await mkdtemp(`${tmpdir()}/herdr-editors-`);
  try {
    await writeFile(`${dir}/nvim`, '#!/bin/sh\n');
    await chmod(`${dir}/nvim`, 0o755);
    const [cmd, args] = unixSearch([{ id: 'nvim', names: ['nvim'], paths: [] }, { id: 'helix', names: ['hx-missing'], paths: [`${dir}/nope`] }]);
    const r = await execute(cmd, args, { env: { PATH: `${dir}:/usr/bin:/bin`, SHELL: '/bin/sh', HOME: dir } });
    assert.deepEqual(parseFound(r.stdout, 'linux'), { nvim: `${dir}/nvim` });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('answers become { id: path }, unknown ids dropped', () => {
  assert.deepEqual(parseFound('{"vscode":"C:\\\\x\\\\code.cmd","bogus":"y"}', 'windows'), { vscode: 'C:\\x\\code.cmd' });
  assert.deepEqual(parseFound('nope', 'windows'), {});
  assert.deepEqual(parseFound('nvim\t/usr/bin/nvim\r\nzed\tapp:Zed\n\n', 'macos'), { nvim: '/usr/bin/nvim', zed: 'app:Zed' });
});

test('paths in the platform\'s own form', () => {
  assert.deepEqual(native(winFile), { root: 'C:\\Users\\ann\\app', file: 'C:\\Users\\ann\\app\\src\\main.js' });
  assert.deepEqual(native({ ...winFile, root: 'C:/Users/ann/app/' }), { root: 'C:\\Users\\ann\\app\\', file: 'C:\\Users\\ann\\app\\src\\main.js' });
  assert.deepEqual(native(unix), { root: '/home/ann/app', file: '/home/ann/app/README.md' });
});

test('the Open button never runs a file', () => {
  assert.equal(wouldRun('a/b/setup.js'), true);
  assert.equal(wouldRun('x.BAT'), true);
  assert.equal(wouldRun('README.md'), false);
  assert.equal(wouldRun('Makefile'), false);
  assert.deepEqual(defaultOpen(win, 'windows').args, ['C:\\Users\\ann\\app']);
  assert.equal(defaultOpen(win, 'windows').cmd, 'explorer.exe');
  assert.deepEqual(defaultOpen(winFile, 'windows').args, ['/select,C:\\Users\\ann\\app\\src\\main.js']);
  assert.deepEqual(defaultOpen({ ...winFile, file: 'notes.txt' }, 'windows').args, ['C:\\Users\\ann\\app\\notes.txt']);
  assert.deepEqual(defaultOpen({ ...unix, file: 'run.sh' }, 'macos').args, ['-R', '/home/ann/app/run.sh']);
  assert.deepEqual(defaultOpen({ ...unix, file: 'run.sh' }, 'linux').args, ['/home/ann/app']);
  assert.equal(defaultOpen({ ...unix, on: 'box' }, 'linux'), null);
});

test('the menu: found, not switched off, files-only editors only for a file, another machine only terminal editors', () => {
  const found = { vscode: 'c', notepad: 'n', nvim: 'v', vim: 'm' };
  const ids = (list) => list.map((e) => e.id);
  assert.deepEqual(ids(menuEditors(found, [], win)), ['vscode', 'nvim', 'vim']);
  assert.deepEqual(ids(menuEditors(found, ['vim'], winFile)), ['vscode', 'notepad', 'nvim']);
  assert.deepEqual(ids(menuEditors(found, [], { ...unix, on: 'box' })), ['nvim', 'vim']);
});

test('how each editor starts', () => {
  assert.deepEqual(launch('vscode', 'C:\\VS Code\\bin\\code.cmd', winFile, 'windows'),
    { exec: ['cmd.exe', ['/d', '/c', '.\\code.cmd', 'C:\\Users\\ann\\app', '-g', 'C:\\Users\\ann\\app\\src\\main.js'], { cwd: 'C:\\VS Code\\bin' }] });
  assert.deepEqual(launch('sublime', 'C:\\Sublime Text\\subl.exe', win, 'windows'),
    { exec: ['cmd.exe', ['/d', '/c', 'start', '', 'C:\\Sublime Text\\subl.exe', 'C:\\Users\\ann\\app']] });
  assert.deepEqual(launch('notepadpp', 'C:\\npp\\notepad++.exe', win, 'windows').exec[1].slice(-2), ['-openFoldersAsWorkspace', 'C:\\Users\\ann\\app']);
  assert.deepEqual(launch('nvim', 'C:\\Program Files\\Neovim\\bin\\nvim.exe', winFile, 'windows'),
    { tab: { argv: ['C:\\Program Files\\Neovim\\bin\\nvim.exe', 'src/main.js'], folder: 'C:\\Users\\ann\\app', name: 'nvim main.js' } });
  assert.deepEqual(launch('helix', '/usr/bin/hx', { ...unix, file: null }, 'linux').tab.argv, ['/usr/bin/hx', '.']);
  assert.deepEqual(launch('vscode', 'app:Visual Studio Code', unix, 'macos'), { exec: ['open', ['-a', 'Visual Studio Code', '/home/ann/app', '/home/ann/app/README.md']] });
  assert.deepEqual(launch('zed', '/usr/bin/zed', unix, 'linux'), { exec: ['sh', ['-c', 'nohup "$0" "$@" >/dev/null 2>&1 &', '/usr/bin/zed', '/home/ann/app', '/home/ann/app/README.md']] });
  assert.equal(launch('vscode', null, unix, 'linux'), null);
});
