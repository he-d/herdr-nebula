import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMarkdown, frontMatterAsCode, linkTarget } from '../mods/nebula-files/markdown.js';

test('Markdown files by their extension, in any case', () => {
  for (const path of ['README.md', 'docs/guide.markdown', 'notes.mdown', 'a/b/c.mkd', 'CHANGELOG.MD', 'Guide.Markdown', 'my notes/ü.md'])
    assert.equal(isMarkdown(path), true, path);
  for (const path of ['README', 'LICENSE', 'app.ts', 'notes.md.bak', 'md', '.md', 'docs/.md', 'x.mdx', 'x.rmd', 'docs.md/readme', null, undefined, ''])
    assert.equal(isMarkdown(path), false, String(path));
});

test('front matter shows as a yaml code block', () => {
  assert.equal(frontMatterAsCode('---\ntitle: Guide\ntags: [a, b]\n---\n# Guide\n\nText\n'),
    '```yaml\ntitle: Guide\ntags: [a, b]\n```\n\n# Guide\n\nText\n');
  assert.equal(frontMatterAsCode('---\r\ntitle: Guide\r\n...\r\n# Guide\r\n'), '```yaml\ntitle: Guide\n```\n\n# Guide\r\n', 'CRLF, and ... closes it too');
  assert.equal(frontMatterAsCode('\uFEFF---  \ntitle: x\n---\nBody'), '```yaml\ntitle: x\n```\n\nBody', 'a byte order mark and trailing spaces');
  assert.equal(frontMatterAsCode('---\n---\nBody'), 'Body', 'empty front matter shows nothing');
  assert.equal(frontMatterAsCode('---\nnote: use ```code``` here\n---\n'), '````yaml\nnote: use ```code``` here\n````\n\n', 'a longer fence than the backticks inside');
  assert.equal(frontMatterAsCode('---\ntitle: x\n---'), '```yaml\ntitle: x\n```\n\n', 'nothing after it');
});

test('text without front matter stays as it is', () => {
  for (const text of ['# Title\n\n---\n\nmore\n---\n', 'Intro\n---\n', '----\ntitle: x\n----\n', ' ---\ntitle: x\n---\n', '---\ntitle: x\n', '', '---'])
    assert.equal(frontMatterAsCode(text), text, JSON.stringify(text));
  assert.equal(frontMatterAsCode(null), '');
});

test('web links open in the browser', () => {
  assert.deepEqual(linkTarget('https://github.com/he-d/herdr-nebula#readme', 'README.md'), { url: 'https://github.com/he-d/herdr-nebula#readme' });
  assert.deepEqual(linkTarget(' HTTP://example.com/a b ', 'docs/a.md'), { url: 'HTTP://example.com/a b' });
  assert.equal(linkTarget('https://', 'README.md'), null, 'no host');
});

test('links to files in the tree resolve against the file\'s folder', () => {
  assert.deepEqual(linkTarget('docs/setup.md', 'README.md'), { path: 'docs/setup.md', folder: false });
  assert.deepEqual(linkTarget('./setup.md#linux', 'docs/guide.md'), { path: 'docs/setup.md', folder: false });
  assert.deepEqual(linkTarget('../README.md', 'docs/guide.md'), { path: 'README.md', folder: false });
  assert.deepEqual(linkTarget('../../src/./app.ts?plain=1#L5', 'docs/a/b.md'), { path: 'src/app.ts', folder: false });
  assert.deepEqual(linkTarget('my%20notes/%C3%BC.md', 'README.md'), { path: 'my notes/ü.md', folder: false });
  assert.deepEqual(linkTarget('a%23b.md', 'README.md'), { path: 'a#b.md', folder: false }, 'a # in the name is encoded');
  assert.deepEqual(linkTarget('docs//setup.md', 'README.md'), { path: 'docs/setup.md', folder: false });
});

test('backslashes separate folders, as in links written on Windows', () => {
  assert.deepEqual(linkTarget('docs\\setup.md', 'README.md'), { path: 'docs/setup.md', folder: false });
  assert.deepEqual(linkTarget('..\\README.md', 'docs/guide.md'), { path: 'README.md', folder: false });
  assert.deepEqual(linkTarget('.\\images\\', 'docs/guide.md'), { path: 'docs/images', folder: true });
});

test('folders: a trailing slash, . and .., and the folder shown itself', () => {
  assert.deepEqual(linkTarget('docs/', 'README.md'), { path: 'docs', folder: true });
  assert.deepEqual(linkTarget('.', 'docs/guide.md'), { path: 'docs', folder: true });
  assert.deepEqual(linkTarget('..', 'docs/guide.md'), { path: '', folder: true });
  assert.deepEqual(linkTarget('./', 'README.md'), { path: '', folder: true });
  assert.deepEqual(linkTarget('docs', 'README.md'), { path: 'docs', folder: false }, 'without the slash the tree has to say');
});

test('anchors, other schemes, absolute paths and paths out of the tree go nowhere', () => {
  for (const href of ['#usage', '#', '', '   ', null, undefined, '?raw=1',
    'mailto:me@example.com', 'ftp://example.com/x', 'file:///C:/Users/me/repo/README.md', 'file:///home/me/repo/README.md', 'javascript:alert(1)', 'vscode://file/x',
    'C:\\Users\\me\\repo\\README.md', 'C:/Users/me/repo/README.md', 'c:README.md', '\\\\server\\share\\README.md', '//example.com/x.md',
    '/home/me/repo/README.md', '/docs/setup.md', '\\docs\\setup.md',
    '../README.md', '../../etc/passwd', 'docs/../../x.md', '..\\..\\x.md', '%2e%2e/x.md', 'bad%E0%A4%A.md'])
    assert.equal(linkTarget(href, 'README.md'), null, String(href));
  assert.equal(linkTarget('../../x.md', 'docs/guide.md'), null, 'one folder up is the root, two is out');
  assert.equal(linkTarget('anything.md', undefined)?.path, 'anything.md');
});
