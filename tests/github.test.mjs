import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRemote, searchQuery, allQuery, mineUrl, ALL_URL, toItems, kindName, toComments } from '../mods/nebula-github/gh.js';

test('github.com remotes name their owner and repository', () => {
  assert.deepEqual(parseRemote('https://github.com/contoso/app.git'), { owner: 'contoso', repo: 'app' });
  assert.deepEqual(parseRemote('https://user@github.com/contoso/app'), { owner: 'contoso', repo: 'app' });
  assert.deepEqual(parseRemote('git@github.com:contoso/my.app.git'), { owner: 'contoso', repo: 'my.app' });
  assert.deepEqual(parseRemote('ssh://git@github.com/contoso/app.git'), { owner: 'contoso', repo: 'app' });
  assert.equal(parseRemote('https://dev.azure.com/contoso/Acme/_git/App'), null);
  assert.equal(parseRemote('https://github.com/contoso'), null);
});

test('the search keeps open items of the signed-in person, updated in the last 30 days', () => {
  assert.equal(searchQuery('contoso', 'app', Date.parse('2026-03-31T10:00:00Z')), 'repo:contoso/app is:open assignee:@me updated:>=2026-03-01');
  assert.equal(mineUrl('contoso', 'app'), 'https://github.com/contoso/app/issues?q=is%3Aopen%20assignee%3A%40me');
});

test('All searches every repository with the same filters', () => {
  assert.equal(allQuery(Date.parse('2026-03-31T10:00:00Z')), 'is:open assignee:@me updated:>=2026-03-01');
  assert.equal(ALL_URL, 'https://github.com/issues/assigned');
});

test('rows know their repository, so equal numbers of two repositories stay apart', () => {
  const rows = toItems({ items: [
    { number: 5, title: 'A', updated_at: '2026-01-02T00:00:00Z', repository_url: 'https://api.github.com/repos/contoso/app' },
    { number: 5, title: 'B', updated_at: '2026-01-01T00:00:00Z', repository_url: 'https://api.github.com/repos/fabrikam/site' },
  ] });
  assert.deepEqual(rows.map(r => [r.repo, r.key]), [['contoso/app', 'contoso/app#5'], ['fabrikam/site', 'fabrikam/site#5']]);
});

test('rows newest change first, pull requests and drafts told apart', () => {
  const rows = toItems({ items: [
    { number: 1, title: 'Bug', updated_at: '2026-01-01T00:00:00Z', labels: [{ name: 'bug', color: 'd73a4a' }], user: { login: 'ann' }, body: 'text' },
    { number: 2, title: 'Fix', updated_at: '2026-01-03T00:00:00Z', pull_request: {}, draft: true },
    { number: 3, title: 'Feature', updated_at: '2026-01-02T00:00:00Z', pull_request: {} },
    null,
  ] });
  assert.deepEqual(rows.map(r => r.id), [2, 3, 1]);
  assert.deepEqual(rows.map(kindName), ['Draft pull request', 'Pull request', 'Issue']);
  assert.deepEqual(rows[2].labels, [{ name: 'bug', color: '#d73a4a' }]);
  assert.equal(rows[2].author, 'ann');
});

test('comments newest first, at most 50', () => {
  const list = Array.from({ length: 60 }, (_, i) => ({ user: { login: `u${i}` }, created_at: `t${i}`, body: `b${i}` }));
  const c = toComments(list);
  assert.equal(c.length, 50);
  assert.deepEqual(c[0], { by: 'u59', at: 't59', text: 'b59', format: 'markdown' });
  assert.equal(c[49].by, 'u10');
});
