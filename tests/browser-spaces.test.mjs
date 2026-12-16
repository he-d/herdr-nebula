import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  edgeScript, scriptCommand, edgeArgs, SCRIPT, SPACES, SIGNINS, KEEP, HISTORY, HISTORY_MAX, GRACE, CACHE_BYTES, SEARCH,
  spaceFile, signinsFile, contextId, parseHistory, addVisit, suggest,
} from '../mods/nebula-browser/cdp.js';
import { clearFiles } from '../mods/nebula-bar/browser.js';

// Spaces --------------------------------------------------------------------------------------

test("a space's files are named by its id, and only a context id as Edge writes it is taken", () => {
  assert.equal(spaceFile('sp64ca0e81'), 'data/nebula-browser/spaces/sp64ca0e81.json');
  assert.equal(signinsFile('sp64ca0e81'), 'data/nebula-browser/signins/sp64ca0e81.bin');
  assert.equal(spaceFile('..\\..\\x/y'), 'data/nebula-browser/spaces/xy.json');
  assert.equal(contextId('{"context":"9A886C40E9FBEEF7FA6578942D9312A1"}'), '9A886C40E9FBEEF7FA6578942D9312A1');
  for (const bad of [null, '', 'x', '{}', '{"context":"abc"}', '{"context":"9A88\\"}); calc"}', '{"context":123}']) assert.equal(contextId(bad), null, String(bad));
});

test("the top bar and the settings name the same files as the browser", () => {
  assert.deepEqual(clearFiles('sp1'), { context: spaceFile('sp1'), ask: `${SPACES}/sp1.clear`, signins: signinsFile('sp1') });
  assert.equal(clearFiles('../sp1').ask, `${SPACES}/sp1.clear`);
  // ui/section.js can't load here (it imports Herdr's modules), so its source is read.
  const section = readFileSync(new URL('../ui/section.js', import.meta.url), 'utf8');
  const value = (name) => new Function('BROWSER_DATA', `return ${new RegExp(`export const ${name} = (.+);`).exec(section)[1]}`)(/const BROWSER_DATA = "(.+)";/.exec(section)[1]);
  assert.equal(value('BROWSER_KEEP'), KEEP);
  assert.equal(value('BROWSER_SIGNINS'), SIGNINS);
  assert.equal(value('BROWSER_HISTORY'), HISTORY);
});

test("Edge's script: the cache's limit, the wait for Herdr, the spaces' contexts and their sign-ins", () => {
  assert.equal(CACHE_BYTES, 100 * 1024 * 1024);
  assert.ok(edgeArgs('p').includes('--disk-cache-size=104857600'));
  const script = edgeScript('C:\\edge\\msedge.exe', "C:\\Users\\o'neil\\.cache\\nebula-browser\\profile", "C:/Users/o'neil/.config/herdr-app").join('\n');
  assert.ok(script.startsWith("param([string]$do = 'edge', [string]$space = '')"));
  assert.ok(script.includes("$spaces = 'C:\\Users\\o''neil\\.config\\herdr-app\\data\\nebula-browser\\spaces'"));
  assert.ok(script.includes("$keep = 'C:\\Users\\o''neil\\.config\\herdr-app\\data\\nebula-browser\\keep-signins'"));
  assert.equal(GRACE, 15);
  assert.ok(script.includes('if ($gone -ge 15) { break }'), 'Edge outlives Herdr by 15 s: a restart keeps the pages');
  assert.ok(script.includes("(Get-Process -Name 'herdr-app' | Select-Object -First 1).Path ls"), "the spaces are Herdr's own list");
  assert.ok(script.includes("if ($ids.Count) { return $ids }"), 'an empty or failed list closes no space');
  assert.ok(script.includes('$missing[$id] -ge 2'), 'a space is taken for closed when it was missing twice');
  assert.ok(script.includes("[Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser')"));
  assert.ok(script.includes("if (-not (Test-Path -LiteralPath $keep)) { return }"), 'nothing is saved unless sign-ins are kept');
  assert.ok(script.includes("'^\\{\"id\":\\d+,\"result\":\\{\"cookies\":(\\[.*\\])\\}\\}$'"), "the cookies are cut out of Edge's answer as they are");
  assert.ok(script.includes("$space = $space -replace '[^\\w-]', ''"));
  assert.ok(!/[^\x00-\x7f]/.test(script), 'plain ASCII: PowerShell 5 reads the file the same whatever its code page');
  assert.deepEqual(scriptCommand('C:/app', 'restore', 'sp 1;x').slice(-2), ['-Command', "& ([scriptblock]::Create([IO.File]::ReadAllText('C:\\app\\data\\nebula-browser\\edge.ps1'))) 'restore' 'sp1x'"]);
});

// The script itself, on Windows, with no Edge there: every one-off run ends, says what it did, and
// deletes what it should.
const windows = process.platform === 'win32' ? test : test.skip;
windows("without Edge the script's one-off runs fail quietly, and Clear still forgets the space", () => {
  // The long path: PowerShell 5 doesn't find a folder under a short (8.3) one.
  const app = realpathSync.native(mkdtempSync(join(tmpdir(), 'nebula-app-')));
  try {
    mkdirSync(join(app, SPACES), { recursive: true });
    mkdirSync(join(app, SIGNINS), { recursive: true });
    writeFileSync(join(app, SCRIPT), edgeScript('C:\\nowhere\\msedge.exe', join(app, 'profile'), app).join('\n'));
    writeFileSync(join(app, spaceFile('sp1')), '{"context":"0123456789ABCDEF0123456789ABCDEF"}');
    writeFileSync(join(app, signinsFile('sp1')), 'x');
    writeFileSync(join(app, signinsFile('sp2')), 'y');
    writeFileSync(join(app, KEEP), '1');
    const run = (action, space) => { const [program, ...args] = scriptCommand(app, action, space); return execFileSync(program, args, { encoding: 'utf8' }).trim(); };
    assert.equal(run('restore', 'sp1'), 'failed');
    assert.equal(run('save', 'sp1'), '');
    assert.equal(run('clear', 'sp1'), 'cleared');
    assert.ok(!existsSync(join(app, spaceFile('sp1'))) && !existsSync(join(app, signinsFile('sp1'))));
    assert.ok(existsSync(join(app, signinsFile('sp2'))), "another space's sign-ins stay");
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
});

// History -------------------------------------------------------------------------------------

test('history: newest first, each address once, web pages only, never what was searched for', () => {
  let list = [];
  list = addVisit(list, { url: 'https://a.example/', title: 'A', at: 1 });
  list = addVisit(list, { url: 'https://b.example/docs', title: '  B\n docs ', at: 2 });
  list = addVisit(list, { url: 'https://a.example/', title: 'A again', at: 3 });
  assert.deepEqual(list, [{ url: 'https://a.example/', title: 'A again', at: 3 }, { url: 'https://b.example/docs', title: 'B docs', at: 2 }]);
  for (const url of ['about:blank', 'edge://settings', 'file:///C:/x.html', `${SEARCH}my%20secret`, '', undefined]) assert.equal(addVisit(list, { url, title: 'x' }), list, String(url));
  let many = [];
  for (let i = 0; i < HISTORY_MAX + 20; i++) many = addVisit(many, { url: `https://x.example/${i}`, at: i });
  assert.equal(many.length, HISTORY_MAX);
  assert.equal(many[0].url, `https://x.example/${HISTORY_MAX + 19}`);
  assert.deepEqual(parseHistory(JSON.stringify(list)), list);
  for (const bad of [null, '', 'x', '{}', '[1, null, {"url": 5}, {"url": "https://a.example/"}]']) assert.deepEqual(parseHistory(bad), [], String(bad));
});

test('the address bar offers what fits every word typed, in the address or the title', () => {
  const list = [
    { url: 'https://github.com/he-d/herdr-nebula', title: 'herdr-nebula: a layout', at: 5 },
    { url: 'https://docs.rs/serde', title: 'serde - Rust', at: 4 },
    { url: 'https://github.com/serde-rs/serde', title: 'serde-rs/serde', at: 3 },
    { url: 'https://example.com/', title: 'Example Domain', at: 2 },
  ];
  assert.deepEqual(suggest(list, 'serde').map((v) => v.at), [4, 3]);
  assert.deepEqual(suggest(list, 'GitHub SERDE').map((v) => v.at), [3]);
  assert.deepEqual(suggest(list, 'rust').map((v) => v.at), [4], 'the title counts');
  assert.deepEqual(suggest(list, 'e', 2).map((v) => v.at), [5, 4], 'no more than asked for, newest first');
  assert.deepEqual(suggest(list, 'https://example.com/'), [], 'not the address as it stands');
  assert.deepEqual(suggest(list, '   '), []);
  assert.deepEqual(suggest(list, 'nothing-like-it'), []);
});
