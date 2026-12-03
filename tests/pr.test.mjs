import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prTarget, prUrl } from '../mods/nebula-changes/pr.js';

test('GitHub remotes: https and ssh, with or without .git', () => {
  for (const remote of ['https://github.com/acme/orbit.git', 'https://user@github.com/acme/orbit', 'git@github.com:acme/orbit.git', 'ssh://git@github.com/acme/orbit']) {
    assert.deepEqual(prTarget(remote), { host: 'github', owner: 'acme', repo: 'orbit' }, remote);
  }
  assert.equal(prUrl('git@github.com:acme/orbit.git', 'feat/rate limit'), 'https://github.com/acme/orbit/pull/new/feat/rate%20limit');
});

test('Azure DevOps remotes: dev.azure.com, visualstudio.com and ssh', () => {
  const t = { host: 'azure', org: 'contoso', project: 'Acme AG', repo: 'App' };
  for (const remote of [
    'https://contoso@dev.azure.com/contoso/Acme%20AG/_git/App',
    'https://contoso.visualstudio.com/DefaultCollection/Acme%20AG/_git/App',
    'https://contoso.visualstudio.com/Acme%20AG/_git/App',
    'git@ssh.dev.azure.com:v3/contoso/Acme%20AG/App',
    'contoso@vs-ssh.visualstudio.com:v3/contoso/Acme%20AG/App',
  ]) assert.deepEqual(prTarget(remote), t, remote);
  assert.deepEqual(prTarget('https://dev.azure.com/contoso/_git/Tools'), { host: 'azure', org: 'contoso', project: 'Tools', repo: 'Tools' }, 'no project: named like the repository');
  assert.equal(prUrl('https://contoso@dev.azure.com/contoso/Acme%20AG/_git/App', 'fix/24365-print'),
    'https://dev.azure.com/contoso/Acme%20AG/_git/App/pullrequestcreate?sourceRef=fix%2F24365-print');
});

test('other hosts and missing pieces: no page', () => {
  assert.equal(prTarget('https://gitlab.com/acme/orbit.git'), null);
  assert.equal(prTarget('/srv/git/orbit.git'), null);
  assert.equal(prTarget('https://dev.azure.com/contoso/Acme'), null);
  assert.equal(prUrl('https://github.com/acme/orbit', ''), null);
  assert.equal(prUrl('', 'main'), null);
});
