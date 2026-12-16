import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execute = promisify(execFile);
const source = await readFile(new URL('../mods/nebula-bar/update.js', import.meta.url), 'utf8');

async function put(root, files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(`${root}/${path}`), { recursive: true });
    await writeFile(`${root}/${path}`, typeof text === 'string' ? text : JSON.stringify(text));
  }
}

const commit = async (repo, files) => {
  await put(repo, files);
  await execute('git', ['-C', repo, 'add', '-A']);
  await execute('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'c']);
  return (await execute('git', ['-C', repo, 'rev-parse', 'HEAD'])).stdout.trim();
};

// The whole update on one platform: Linux copies with sh, Windows with PowerShell (there in a folder
// with a space, an apostrophe and an umlaut in its path, as real home folders have).
async function scenario(platform, prefix) {
  const root = await mkdtemp(`${tmpdir()}/${prefix}`);
  const repo = `${root}/repo`, app = `${root}/app`;
  const store = {}, notes = [];
  // What mods/nebula-a held each time the layout was written: the mods come first.
  const layoutWrites = [];
  globalThis.updateTest = {
    home: () => root, appHome: () => app, window: () => ({ platform }),
    shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, notify: (n) => notes.push(n),
    readTextFile: (p) => readFile(p, 'utf8').catch(() => null),
    writeTextFile: async (p, text) => {
      if (p.endsWith('layouts/nebula.json')) layoutWrites.push(await readFile(`${app}/mods/nebula-a/main.js`, 'utf8').catch(() => null));
      return writeFile(p, text);
    },
    exec: async (cmd, args) => {
      try { return { code: 0, ...(await execute(cmd, args)) }; }
      catch (error) { return { code: error.code || 1, stdout: '' }; }
    },
  };
  try {
    await mkdir(repo, { recursive: true });
    await execute('git', ['-C', repo, 'init', '-q', '-b', 'main']);
    const first = await commit(repo, {
      'mods/nebula-a/main.js': 'a1', 'mods/nebula-bar/main.js': 'bar1', 'themes/x.json': '{}', 'backgrounds/nebula/t/1.webp': 'img', 'layouts/nebula.svg': '<svg/>',
      'layouts/nebula.json': { background: { image: 'theirs.webp', fit: 'cover' }, theme: 't', v: 1 },
      'keys.json': { 'layout:nebula': { k1: 'theirs', k2: 'new' } },
    });
    await put(app, {
      'keys.json': { 'layout:nebula': { k1: 'mine' }, global: { g: 'x' } },
      'layouts/nebula.json': { background: { image: 'mine.webp' }, theme: { dark: 'x', light: 'y' }, titlebar: 'system', v: 0 },
    });
    const mod = await import(`data:text/javascript;base64,${Buffer.from(source
      .replace(/import .* from "herdr";/, 'const { exec, home, appHome, readTextFile, writeTextFile, shared, setShared, notify, window } = globalThis.updateTest;')
      .replace(/export const REPO = "[^"]*";/, `export const REPO = ${JSON.stringify(repo)};`)).toString('base64')}`);
    const json = async (p) => JSON.parse(await readFile(`${app}/${p}`, 'utf8'));

    await mod.checkUpdate();
    assert.deepEqual(store[mod.AVAILABLE], { sha: first, mods: ['nebula-a', 'nebula-bar'] });
    const checks = store[mod.CHECKED];
    assert.ok(checks.checked > 0, 'Settings learns when main was last reached');
    assert.deepEqual([checks.checking, checks.failed], [null, null]);

    await mod.applyUpdate();
    assert.equal(await readFile(`${app}/mods/nebula-a/main.js`, 'utf8'), 'a1');
    assert.equal(await readFile(`${app}/mods/nebula-bar/main.js`, 'utf8'), 'bar1');
    assert.equal(await readFile(`${app}/backgrounds/nebula/t/1.webp`, 'utf8'), 'img');
    assert.deepEqual(await json('keys.json'), { 'layout:nebula': { k1: 'mine', k2: 'new' }, global: { g: 'x' } });
    assert.equal((await json('layouts/nebula.json')).v, 0, 'no record yet: the layout stays');
    assert.equal(store[mod.RECORD].sha, first);
    assert.equal(store[mod.AVAILABLE], null);
    assert.equal(notes.at(-1).level, 'success');
    assert.deepEqual([store[mod.PROGRESS].state, store[mod.PROGRESS].sha], ['done', first], 'Mod Manager learns how it ended');

    await mod.checkUpdate();
    assert.equal(store[mod.AVAILABLE], null);

    const themeTime = (await stat(`${app}/themes/x.json`)).mtimeMs;
    const second = await commit(repo, { 'mods/nebula-a/main.js': 'a2', 'layouts/nebula.json': { background: { image: 'theirs.webp', fit: 'cover' }, theme: 't', v: 2 } });
    await mod.checkUpdate();
    assert.equal(store[mod.AVAILABLE].sha, second);

    await mod.applyUpdate();
    assert.equal(await readFile(`${app}/mods/nebula-a/main.js`, 'utf8'), 'a2');
    assert.deepEqual(await json('layouts/nebula.json'), { background: { image: 'mine.webp', fit: 'cover' }, theme: { dark: 'x', light: 'y' }, titlebar: 'system', v: 2 });
    assert.equal((await stat(`${app}/themes/x.json`)).mtimeMs, themeTime, 'unchanged files are not rewritten');
    assert.equal(store[mod.RECORD].sha, second);
    assert.deepEqual(layoutWrites, ['a2'], 'the layout is written once, after the mods it names');

    // Main changed only what the person chose (their wallpaper wins): the layout file would come out
    // the same, so it is not written again (a write reloads it).
    await commit(repo, { 'layouts/nebula.json': { background: { image: 'theirs2.webp', fit: 'cover' }, theme: 't', v: 2 }, 'mods/nebula-a/main.js': 'a2b' });
    await mod.applyUpdate();
    assert.equal(await readFile(`${app}/mods/nebula-a/main.js`, 'utf8'), 'a2b');
    assert.equal(layoutWrites.length, 1);

    await writeFile(`${app}/layouts/nebula.json`, JSON.stringify({ background: { image: 'mine2.webp' }, v: 2 }));
    await commit(repo, { 'mods/nebula-a/main.js': 'a3' });
    await mod.applyUpdate();
    assert.equal((await json('layouts/nebula.json')).background.image, 'mine2.webp', 'layout unchanged on main: left alone');
  } finally {
    delete globalThis.updateTest;
    await rm(root, { recursive: true, force: true });
  }
}

test('update: main ahead is flagged, applied without losing the person\'s keys, wallpaper or theme', () => scenario('linux', 'herdr-update-'));

test('update on Windows: the same with PowerShell, no sh', { skip: process.platform !== 'win32' }, () => scenario('windows', "herdr update it's \u00fc-"));

test('a check that cannot reach main says so and keeps the last good time', async () => {
  const root = await mkdtemp(`${tmpdir()}/herdr-check-`);
  const store = { 'nebula-bar.update-checked': { checking: null, checked: 5, failed: null } };
  globalThis.updateTest = {
    home: () => root, appHome: () => `${root}/app`, window: () => ({ platform: process.platform === 'win32' ? 'windows' : 'linux' }),
    shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, notify: () => {},
    readTextFile: async () => null, writeTextFile: async () => {},
    exec: async (cmd, args) => {
      try { return { code: 0, ...(await execute(cmd, args)) }; }
      catch (error) { return { code: error.code || 1, stdout: '' }; }
    },
  };
  try {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(source
      .replace(/import .* from "herdr";/, 'const { exec, home, appHome, readTextFile, writeTextFile, shared, setShared, notify, window } = globalThis.updateTest;')
      .replace(/export const REPO = "[^"]*";/, `export const REPO = ${JSON.stringify(`${root}/missing`)};`)).toString('base64')}`);
    await mod.checkUpdate();
    const checks = store[mod.CHECKED];
    assert.deepEqual([checks.checking, checks.checked], [null, 5]);
    assert.ok(checks.failed > 0);
    assert.equal(store[mod.AVAILABLE], undefined, 'a failed check marks nothing');
  } finally {
    delete globalThis.updateTest;
    await rm(root, { recursive: true, force: true });
  }
});

test('PowerShell scripts take every path as one literal', async () => {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(source.replace(/import .* from "herdr";/, 'const { exec, home, appHome, readTextFile, writeTextFile, shared, setShared, notify, window } = {};')).toString('base64')}`);
  const bs = String.fromCharCode(92); // one backslash, spelled out
  assert.equal(mod.psQuote(`C:${bs}Users${bs}it's \u2018x\u2019`), `'C:${bs}Users${bs}it''s \u2018\u2018x\u2019\u2019'`);
  const script = mod.windowsCopyScript('C:/a b/clone', 'C:/app', ['mods/nebula-x', 'layouts/nebula.svg']);
  assert.ok(script.includes(`$from = 'C:${bs}a b${bs}clone'; $to = 'C:${bs}app'`), 'paths with Windows separators, quoted');
  assert.ok(script.includes(`@('mods${bs}nebula-x', 'layouts${bs}nebula.svg')`));
  assert.deepEqual(mod.powershell(script).slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command'], 'the script is one argument after -Command');
  assert.ok(mod.windowsRemoveScript("C:/x/it's").startsWith(`$d = 'C:${bs}x${bs}it''s'`));
});

test('PowerShell removes a broken clone, read-only files too', { skip: process.platform !== 'win32' }, async () => {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(source.replace(/import .* from "herdr";/, 'const { exec, home, appHome, readTextFile, writeTextFile, shared, setShared, notify, window } = {};')).toString('base64')}`);
  const root = await mkdtemp(`${tmpdir()}/herdr clone it's \u00fc-`);
  await put(root, { 'clone/.git/objects/ab/cd': 'x', 'clone/a b.txt': 'y' });
  await execute('attrib', ['+R', `${root}\\clone\\.git\\objects\\ab\\cd`]);
  try {
    await execute('powershell', mod.powershell(mod.windowsRemoveScript(`${root}/clone`)));
    await assert.rejects(stat(`${root}/clone`), 'gone');
    await execute('powershell', mod.powershell(mod.windowsRemoveScript(`${root}/clone`)));
  } finally { await rm(root, { recursive: true, force: true }); }
});
