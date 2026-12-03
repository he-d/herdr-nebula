import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseStatus } from '../mods/nebula-changes/status.js';

const STATUS = ['status', '--porcelain=v2', '--branch', '--show-stash', '-z', '--no-renames', '--untracked-files=all'];

test('headers and every kind of entry', () => {
  const text = [
    '# branch.oid 0123abc', '# branch.head feat/x', '# branch.upstream origin/feat/x', '# branch.ab +2 -1', '# stash 3',
    '1 .M N... 100644 100644 100644 aaa aaa src/a file.js',
    '1 M. N... 100644 100644 100644 aaa bbb staged.js',
    '1 MM N... 100644 100644 100644 aaa bbb both.js',
    '1 A. N... 000000 100644 100644 000 bbb new.js',
    '1 .D N... 100644 100644 000000 aaa aaa gone.js',
    'u UU N... 100644 100644 100644 100644 a b c conflict.js',
    '2 R. N... 100644 100644 100644 aaa aaa R100 moved.js', 'old.js',
    '? untracked dir/x.txt',
    '',
  ].join('\0');
  assert.deepEqual(parseStatus(text), {
    head: '0123abc', branch: 'feat/x', upstream: true, ahead: 2, behind: 1, stashes: 3,
    entries: [
      { xy: ' M', path: 'src/a file.js' }, { xy: 'M ', path: 'staged.js' }, { xy: 'MM', path: 'both.js' },
      { xy: 'A ', path: 'new.js' }, { xy: ' D', path: 'gone.js' }, { xy: 'UU', path: 'conflict.js' },
      { xy: 'R ', path: 'moved.js' }, { xy: '??', path: 'untracked dir/x.txt' },
    ],
  });
});

test('before the first commit, detached, no upstream', () => {
  assert.deepEqual(parseStatus('# branch.oid (initial)\0# branch.head main\0'), { head: null, branch: 'main', upstream: false, ahead: 0, behind: 0, stashes: 0, entries: [] });
  assert.equal(parseStatus('# branch.oid abc\0# branch.head (detached)\0').branch, null);
  assert.equal(parseStatus('# branch.oid abc\0# branch.head main\0# branch.upstream origin/gone\0').upstream, false, 'an upstream it cannot compare with (gone) counts as none, as before');
});

test('what real git prints', () => {
  const root = mkdtempSync(join(tmpdir(), 'nebula-status-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    assert.equal(parseStatus(git(...STATUS)).head, null);
    writeFileSync(join(root, 'a b.txt'), '1\n'); writeFileSync(join(root, 'c.txt'), '1\n');
    git('add', '-A'); git('commit', '-qm', 'one');
    writeFileSync(join(root, 'a b.txt'), '2\n'); git('add', 'a b.txt'); writeFileSync(join(root, 'a b.txt'), '3\n');
    writeFileSync(join(root, 'new.txt'), 'n\n');
    writeFileSync(join(root, 'c.txt'), '2\n'); git('stash', 'push', '-q', '--', 'c.txt');
    const st = parseStatus(git(...STATUS));
    assert.match(st.head, /^[0-9a-f]{40}$/);
    assert.deepEqual([st.branch, st.upstream, st.stashes], ['main', false, 1]);
    assert.deepEqual(st.entries, [{ xy: 'MM', path: 'a b.txt' }, { xy: '??', path: 'new.txt' }]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
