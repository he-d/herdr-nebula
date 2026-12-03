import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { psQuote, windowsListing } from '../mods/nebula-files/listing.js';

test('a folder goes into the script as one literal', () => {
  assert.equal(psQuote('C:\Work\Acme AG\App'), "'C:\Work\Acme AG\App'");
  assert.equal(psQuote("it's"), "'it''s'");
  assert.equal(psQuote('a\u2018b\u2019c'), "'a\u2018\u2018b\u2019\u2019c'", 'typographic quotes are quotes to PowerShell');
  assert.equal(psQuote('$x `y` (1); & z'), "'$x `y` (1); & z'", 'nothing else needs escaping');
  const args = windowsListing('C:\Work\Acme AG\App');
  assert.equal(args.length, 4, 'no separate path argument: -Command would join it with spaces');
  assert.equal(args[2], '-Command');
  assert.ok(args[3].includes("-LiteralPath 'C:\Work\Acme AG\App'"));
});

test('lists a folder with spaces, quotes and other scripts in its name', { skip: process.platform !== 'win32' }, () => {
  const base = mkdtempSync(join(tmpdir(), 'nebula-files-'));
  try {
    const dir = join(base, "Acme AG", "it's \u2018q\u2019 (1) $x");
    mkdirSync(join(dir, 'sub dir'), { recursive: true });
    writeFileSync(join(dir, 'a b.txt'), '');
    writeFileSync(join(dir, 'ünï 文件.txt'), '');
    const out = JSON.parse(execFileSync('powershell', windowsListing(dir), { encoding: 'utf8' }));
    const names = (Array.isArray(out) ? out : [out]).map((e) => `${e.dir ? 'd' : 'f'}:${e.name}`).sort();
    assert.deepEqual(names, ['d:sub dir', 'f:a b.txt', 'f:ünï 文件.txt']);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
