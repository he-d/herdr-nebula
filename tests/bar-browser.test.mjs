import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { BROWSER_FIND, browserTab, panelTab, HOME_PAGE } from '../mods/nebula-bar/browser.js';

const execute = promisify(execFile);

test('the Browser button finds terminal-browser through the login shell', { skip: process.platform === 'win32' && 'needs a POSIX sh' }, async () => {
  const root = await mkdtemp(`${tmpdir()}/herdr-bar-browser-`);
  try {
    await writeFile(`${root}/terminal-browser`, '#!/bin/sh\n');
    await chmod(`${root}/terminal-browser`, 0o755);
    const [cmd, ...args] = BROWSER_FIND;
    const found = await execute(cmd, args, { env: { HOME: root, SHELL: 'sh', PATH: `${root}:/usr/bin:/bin` } });
    assert.equal(found.stdout, `${root}/terminal-browser`);
    await rm(`${root}/terminal-browser`);
    await assert.rejects(execute(cmd, args, { env: { HOME: root, SHELL: 'sh', PATH: '/usr/bin:/bin' } }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('terminal-browser opens in a new tab, no other terminal needed', () => {
  assert.deepEqual(browserTab('/home/ann/.local/bin/terminal-browser'), { argv: ['/home/ann/.local/bin/terminal-browser', 'open', 'https://duckduckgo.com'], name: 'Browser' });
});

test('on Windows the button opens nebula-browser in a new tab, each with its own page', () => {
  assert.deepEqual(panelTab('k1'), { mod: 'nebula-browser', props: { id: 'k1', url: HOME_PAGE }, name: 'Browser' });
  // In the space it is opened from, which its page's sign-ins belong to.
  assert.deepEqual(panelTab('k1', 'sp1'), { mod: 'nebula-browser', props: { id: 'k1', url: HOME_PAGE, space: 'sp1' }, name: 'Browser', space: 'sp1' });
});
