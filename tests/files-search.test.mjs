import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { match, rank, normal, entries, parseListing, runs, windowsWalk, shWalk, SKIPPED } from '../mods/nebula-files/search.js';
import { PANEL, panelWidth, PANEL_COMMANDS } from '../mods/nebula-bar/panel.js';
import { describe } from '../mods/nebula-keys/describe.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const list = entries([
  'README.md', 'mods/nebula-bar/main.js', 'mods/nebula-files/main.js', 'mods/nebula-files/search.js',
  'domain/xmain.js', 'tests/files-search.test.mjs', 'docs/a b/Ünïcode notes.md',
]);
const paths = (query, n = 3) => rank(query, list, n).map((r) => r.path);

test('the query goes to the name first, the rest to the folders before it', () => {
  assert.equal(paths('barmain')[0], 'mods/nebula-bar/main.js');
  assert.equal(paths('filesmain')[0], 'mods/nebula-files/main.js');
  assert.equal(paths('search')[0], 'mods/nebula-files/search.js');
  assert.equal(paths('readme')[0], 'README.md', 'case does not matter');
  assert.ok(paths('main', 9).indexOf('domain/xmain.js') > paths('main', 9).indexOf('mods/nebula-bar/main.js'), 'a name that starts with it wins');
  assert.equal(paths('mods/files')[0], 'mods/nebula-files', 'a slash in the query matches one in the path; folders are results too');
  assert.equal(paths('ÜNÏ notes')[0], 'docs/a b/Ünïcode notes.md', 'umlauts, spaces in names');
  assert.deepEqual(rank('zzz', list), []);
  assert.deepEqual(rank('   ', list), [], 'nothing typed: no results, the tree shows');
});

test('spaces are left out, letters need not touch, order counts', () => {
  assert.equal(normal(' Tests  Search '), 'testssearch');
  assert.ok(match('tfs', 'tests/files-search.test.mjs'));
  assert.equal(match('ba', 'ab.txt'), null);
  const hits = match('barmain', 'mods/nebula-bar/main.js').hits;
  assert.deepEqual(runs('main.js', hits, 'mods/nebula-bar/'.length), [['main', true], ['.js', false]]);
  assert.deepEqual(runs('nebula-bar', hits, 'mods/'.length), [['nebula-', false], ['bar', true]]);
});

test('the list: Git paths with deleted files left out, walks with Windows separators', () => {
  assert.deepEqual(parseListing('a.txt\0src/b.js\0gone.txt\0', '\0', 10, new Set(['gone.txt'])), ['a.txt', 'src/b.js']);
  assert.deepEqual(parseListing('src\\b.js\r\n./c.txt\n\n', '\n'), ['src/b.js', 'c.txt']);
  assert.equal(parseListing('a\nb\nc\n', '\n', 2).length, 2, 'stops at the limit');
  assert.deepEqual(entries(['a/b/c.txt', 'a/d.txt']).map((e) => `${e.dir ? 'd' : 'f'}:${e.path}`), ['d:a', 'd:a/b', 'f:a/b/c.txt', 'f:a/d.txt']);
});

test('the walk without Git: the folder as one literal, skipped folders left out', () => {
  const args = windowsWalk("C:\\Work\\it's AG");
  assert.equal(args.length, 4, 'no separate path argument: -Command would join it with spaces');
  assert.ok(args[3].includes("$root = 'C:\\Work\\it''s AG'"));
  for (const name of SKIPPED) assert.ok(args[3].includes(`'${name}'`));
  assert.equal(shWalk(5)[0], '-c');
  assert.ok(shWalk(5)[1].includes('head -n 5'));
});

test('walks a folder on Windows, nearest first, without node_modules and hidden folders', { skip: process.platform !== 'win32' }, () => {
  const base = mkdtempSync(join(tmpdir(), 'nebula-search-'));
  try {
    mkdirSync(join(base, "it's (1)", 'deep'), { recursive: true });
    mkdirSync(join(base, 'node_modules', 'x'), { recursive: true });
    mkdirSync(join(base, 'secret'), { recursive: true });
    writeFileSync(join(base, 'top.txt'), '');
    writeFileSync(join(base, "it's (1)", 'deep', 'ünï 文件.txt'), '');
    writeFileSync(join(base, 'node_modules', 'x', 'index.js'), '');
    writeFileSync(join(base, 'secret', 'hidden.txt'), '');
    execFileSync('attrib', ['+h', join(base, 'secret')]);
    const files = parseListing(execFileSync('powershell', windowsWalk(base), { encoding: 'utf8' }), '\n');
    assert.deepEqual(files, ['top.txt', "it's (1)/deep/ünï 文件.txt"]);
    assert.equal(parseListing(execFileSync('powershell', windowsWalk(base, 1), { encoding: 'utf8' }), '\n').length, 1);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('walks a folder with find, without node_modules and hidden folders', { skip: process.platform === 'win32' && 'needs a POSIX sh' }, () => {
  const base = mkdtempSync(join(tmpdir(), 'nebula-search-'));
  try {
    mkdirSync(join(base, "it's (1)", 'deep'), { recursive: true });
    mkdirSync(join(base, 'node_modules', 'x'), { recursive: true });
    mkdirSync(join(base, '.secret'), { recursive: true });
    writeFileSync(join(base, 'top.txt'), '');
    writeFileSync(join(base, '.env'), '');
    writeFileSync(join(base, "it's (1)", 'deep', 'ünï 文件.txt'), '');
    writeFileSync(join(base, 'node_modules', 'x', 'index.js'), '');
    writeFileSync(join(base, '.secret', 'hidden.txt'), '');
    const files = parseListing(execFileSync('sh', [...shWalk(), base], { encoding: 'utf8' }), '\n').sort();
    assert.deepEqual(files, ['.env', "it's (1)/deep/ünï 文件.txt", 'top.txt']);
    assert.equal(parseListing(execFileSync('sh', [...shWalk(1), base], { encoding: 'utf8' }), '\n').length, 1);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('the side panel: wider and narrower by a step within the layout\'s limits, alt-0 back', () => {
  const find = (node, id) => node.id === id ? node : (node.children ?? []).map((c) => find(c, id)).find(Boolean);
  const panel = find(JSON.parse(read('layouts/nebula.json')), 'panel');
  assert.deepEqual({ px: panel.size.px, min: panel.min, max: panel.max }, { px: PANEL.px, min: PANEL.min, max: PANEL.max });
  assert.equal(panelWidth(475, 'wider'), 555);
  assert.equal(panelWidth(880, 'wider'), 900);
  assert.equal(panelWidth(300, 'narrower'), 280);
  assert.equal(panelWidth(700, 'reset'), 475);
  assert.equal(panelWidth(undefined, 'wider'), 555, 'no width known: from the layout\'s');
});

test('the keys work only in Files, reach the bar, and have names in the palette and the keys list', () => {
  const keys = JSON.parse(read('keys.json'));
  const files = keys['mod:nebula-files'];
  assert.equal(files['alt-+'], 'nebula-bar.files-wider');
  assert.equal(files['alt-='], 'nebula-bar.files-wider');
  assert.equal(files['alt--'], 'nebula-bar.files-narrower');
  assert.equal(files['alt-0'], 'nebula-bar.files-width-reset');
  for (const k of ['alt-+', 'alt-=', 'alt--', 'alt-0']) assert.equal(keys['layout:nebula'][k], undefined, `${k} is not a layout key`);
  const palette = read('mods/nebula-palette/main.js');
  for (const command of Object.keys(PANEL_COMMANDS)) {
    assert.ok(palette.includes(`["nebula-bar.${command}"`), `${command} is in the palette`);
    assert.notEqual(describe(`nebula-bar.${command}`).label, `nebula-bar.${command}`, `${command} has a name in the keys list`);
  }
});
