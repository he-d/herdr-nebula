import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRemote, recentUrl, itemUrl, orgUrl, orgNames, toItems, typeInfo, toDetail, mentionIds, nameMentions, STATES, WIQL, WIQL_ALL, HIDDEN_TYPES } from '../mods/nebula-devops/ado.js';
import { ago, cleanHtml, cleanMarkdown, isBlank } from '../ui/text.js';

test('Azure Repos remotes name their organization and project', () => {
  assert.deepEqual(parseRemote('https://user@dev.azure.com/contoso/Acme%20AG/_git/App'), { org: 'contoso', project: 'Acme AG' });
  assert.deepEqual(parseRemote('https://dev.azure.com/contoso/_git/Tools'), { org: 'contoso', project: 'Tools' });
  assert.deepEqual(parseRemote('https://contoso.visualstudio.com/DefaultCollection/Acme/_git/App'), { org: 'contoso', project: 'Acme' });
  assert.deepEqual(parseRemote('git@ssh.dev.azure.com:v3/contoso/Acme%20AG/App'), { org: 'contoso', project: 'Acme AG' });
  assert.equal(parseRemote('https://github.com/contoso/app.git'), null);
  assert.equal(parseRemote('https://dev.azure.com/contoso/Acme'), null);
});

test('the query keeps only open work items of the signed-in person', () => {
  assert.match(WIQL, /\[System\.AssignedTo\] = @me/);
  assert.deepEqual(STATES, ['New', 'Active', 'Waiting', 'Reopen', 'Specify / Estimate']);
  assert.match(WIQL, /\[System\.State\] IN \('New', 'Active', 'Waiting', 'Reopen', 'Specify \/ Estimate'\)/);
});

test('All asks every project of an organization, with the same filters and no hidden types', () => {
  assert.doesNotMatch(WIQL_ALL, /@project|TeamProject/);
  assert.match(WIQL_ALL, /\[System\.AssignedTo\] = @me/);
  assert.match(WIQL_ALL, /\[System\.State\] IN \('New', 'Active', 'Waiting', 'Reopen', 'Specify \/ Estimate'\)/);
  assert.match(WIQL_ALL, /\[System\.ChangedDate\] >= @today - 30 ORDER BY \[System\.ChangedDate\] DESC$/);
  assert.ok(HIDDEN_TYPES.every((name) => WIQL_ALL.includes(`'${name}'`)));
});

test("the account's organizations by name, each once", () => {
  assert.deepEqual(orgNames({ value: [{ accountName: 'fabrikam' }, { accountName: 'contoso' }, { accountName: 'fabrikam' }, {}] }), ['contoso', 'fabrikam']);
  assert.deepEqual(orgNames(null), []);
  assert.equal(orgUrl('Acme AG'), 'https://dev.azure.com/Acme%20AG');
});

test('links to the project and to one work item', () => {
  assert.equal(recentUrl('contoso', 'Acme AG'), 'https://dev.azure.com/contoso/Acme%20AG/_workitems/recentlyupdated/');
  assert.equal(itemUrl('contoso', 'Acme AG', 42), 'https://dev.azure.com/contoso/Acme%20AG/_workitems/edit/42');
});

test('rows newest change first, deleted items left out', () => {
  const f = (id, changed) => ({ id, fields: { 'System.TeamProject': 'Acme', 'System.WorkItemType': 'Task', 'System.Title': `T${id}`, 'System.State': 'New', 'System.ChangedDate': changed } });
  const rows = toItems([f(1, '2026-01-01T10:00:00Z'), null, f(2, '2026-01-02T10:00:00Z'), f(3, '2026-01-01T12:00:00Z')], 'contoso');
  assert.deepEqual(rows.map(r => r.id), [2, 3, 1]);
  assert.deepEqual(rows[0], { id: 2, key: 'contoso/2', org: 'contoso', project: 'Acme', type: 'Task', title: 'T2', state: 'New', changed: '2026-01-02T10:00:00Z' });
});

test('type and state colors', () => {
  const info = typeInfo({ value: [{ name: 'Bug', color: 'CC293D', states: [{ name: 'New', color: 'b2b2b2', category: 'Proposed' }, { name: 'Odd', color: 'nope' }] }] });
  assert.equal(info.Bug.color, '#CC293D');
  assert.deepEqual(info.Bug.states.New, { color: '#b2b2b2', category: 'Proposed' });
  assert.equal(info.Bug.states.Odd.color, null);
});

test('how long ago', () => {
  const now = Date.parse('2026-01-10T12:00:00Z');
  assert.equal(ago('2026-01-10T11:59:30Z', now), 'now');
  assert.equal(ago('2026-01-10T11:48:00Z', now), '12m');
  assert.equal(ago('2026-01-10T09:00:00Z', now), '3h');
  assert.equal(ago('2026-01-05T12:00:00Z', now), '5d');
  assert.equal(ago('', now), '');
});

test('the detail keeps the rich text fields with their format, and the comments', () => {
  const item = {
    id: 7,
    fields: {
      'System.Description': '<div>Plain</div>',
      'Microsoft.VSTS.TCM.ReproSteps': '1. open\n2. crash',
      'Custom.ConceptDetails': '<div>Concept</div>',
      'Custom.Code': 'ABC',
      'System.IterationPath': 'Acme\\Sprint 12',
      'System.Tags': 'Backend; Urgent',
    },
    multilineFieldsFormat: { 'Microsoft.VSTS.TCM.ReproSteps': 'markdown' },
  };
  const comments = { comments: [
    { text: 'newest', format: 'markdown', createdBy: { displayName: 'A' }, createdDate: '2026-01-02T00:00:00Z' },
    { text: 'gone', isDeleted: true },
    { text: '<div>older</div>', format: 'html', createdBy: { displayName: 'B' }, createdDate: '2026-01-01T00:00:00Z' },
  ] };
  const d = toDetail(item, comments);
  assert.deepEqual(d.sections.map(s => [s.title, s.format]), [['Description', 'html'], ['Repro steps', 'markdown'], ['Concept Details', 'html']]);
  assert.equal(d.iteration, 'Sprint 12');
  assert.deepEqual(d.tags, ['Backend', 'Urgent']);
  assert.deepEqual(d.comments.map(c => [c.by, c.text, c.format]), [['A', 'newest', 'markdown'], ['B', '<div>older</div>', 'html']]);
});

test('markdown mentions get names, unknown ones a placeholder', () => {
  const id = 'DD2F98BC-DC1F-4A2B-A3C4-D5E6F7A8B9C0';
  const d = { sections: [{ text: `ask @<${id}>`, format: 'markdown' }], comments: [{ text: `@<${id}> and @<11111111-2222-3333-4444-555555555555>`, format: 'markdown' }, { text: `@<${id}>`, format: 'html' }] };
  assert.deepEqual(mentionIds(d), [id.toLowerCase(), '11111111-2222-3333-4444-555555555555']);
  const named = nameMentions(d, { [id.toLowerCase()]: 'Ann' });
  assert.equal(named.sections[0].text, 'ask **@Ann**');
  assert.equal(named.comments[0].text, '**@Ann** and **@someone**');
  assert.equal(named.comments[1].text, `@<${id}>`);
});

test('pictures become links, scripts go, empty text counts as empty', () => {
  assert.equal(cleanHtml('<p>a<img src="https://x/y.png" alt="shot"></p><script>bad()</script>'), '<p>a<a href="https://x/y.png">[image: shot]</a></p>');
  assert.equal(cleanMarkdown('see ![](https://x/y.png "t")'), 'see [image](https://x/y.png)');
  assert.equal(isBlank('<div>&nbsp;</div>'), true);
  assert.equal(isBlank('<div>x</div>'), false);
});
