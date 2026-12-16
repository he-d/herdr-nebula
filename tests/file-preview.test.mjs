import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isMarkdown, frontMatterAsCode, linkTarget } from '../mods/nebula-files/markdown.js';

const source = await readFile(new URL('../mods/nebula-files/main.js', import.meta.url), 'utf8');
let content = 'export const message = "hello";', editor;
const colors = { ansi5: '#ff00ff', ansi2: '#00ff00', dim: '#555555', ansi4: '#0000ff', ansi3: '#ffff00', ansi1: '#ff0000', ansi6: '#00ffff' };
const stored = new Map(), opened = [], read = [];
const dependencies = {
  View: class {}, spaces: () => [], focused: () => ({}), panes: () => [],
  theme: () => colors, settings: () => ({ font_family: 'JetBrains Mono' }),
  readTextFile: async path => { read.push(path); return content; },
  EditorState: { new: options => { editor = options; return { release() {}, on() {}, focus() {}, value: () => options.value }; } },
  isMarkdown, frontMatterAsCode, linkTarget, openUrl: url => opened.push(url),
  localStorage: { getItem: name => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, String(value)) },
};
const Files = Function(...Object.keys(dependencies), source.replace(/^import .*;\n/gm, '').replace('export default class', 'return class'))(...Object.values(dependencies));
const panel = new Files();
Object.assign(panel, { context: JSON.stringify({ on: null }), root: '/sample', on: null });
let pending;
const cx = { spawn: work => { pending = work(cx); }, notify() {}, stop_propagation() {} };
panel.show('app.ts', cx);
await pending;
assert.equal(editor.readonly, true);
assert.equal(editor.language, 'js');
assert.equal(editor.syntax.keyword, colors.ansi5);
assert.equal(editor.syntax.string, colors.ansi2);
assert.equal(editor.value, content);
assert.equal(panel.markdown, null, 'not Markdown: no rendered view');
assert.equal(panel.fileError, null);
content = 'binary\0data';
panel.show('image.png', cx);
await pending;
assert.equal(panel.code, null);
assert.match(panel.fileError, /Binary file/);
content = null;
panel.show('missing.ts', cx);
await pending;
assert.match(panel.fileError, /no longer available/);
content = 'x'.repeat(400001);
panel.show('large.txt', cx);
await pending;
assert.match(editor.value, /file truncated/);
assert.equal(editor.value.indexOf('\n'), 400000);
panel.show(null);
assert.equal(panel.code, null);
console.log('Readonly syntax preview, binary/unavailable handling, truncation and back action pass');

// Markdown: rendered by default, front matter as a yaml block, the source in Code.
let focusedFiles = 0;
panel.handle = { focus() { focusedFiles++; }, is_focused: () => true };
const press = keystroke => panel.key({ keystroke }, cx);
content = '---\ntitle: Guide\n---\n# Guide\n\nSee [setup](setup/install.md#linux).\n';
panel.show('docs/guide.md', cx);
await pending;
assert.equal(panel.rendered, true, 'Preview by default');
assert.match(panel.markdown, /^```yaml\ntitle: Guide\n```\n\n# Guide/);
assert.equal(editor.value, content, 'Code shows the file as it is');
assert.equal(editor.language, 'md');
assert.equal(panel.markdownShown(), true);
press('v');
assert.equal(panel.rendered, false);
assert.equal(stored.get('markdown-view'), 'code');
assert.ok(focusedFiles > 0, 'Files keeps the keyboard when the view changes');
panel.show('NOTES.MKD', cx);
await pending;
assert.equal(panel.rendered, false, 'the choice holds for the next Markdown file');
assert.equal(editor.language, 'md');
press('v');
assert.equal(stored.get('markdown-view'), 'preview');
content = 'README without an extension';
panel.show('README', cx);
await pending;
assert.equal(panel.markdown, null, 'README without an extension is plain text');
press('v');
assert.equal(stored.get('markdown-view'), 'preview', 'v does nothing outside Markdown');

// Editing shows the source; leaving it returns to the remembered view.
content = '# Title\n';
panel.show('README.md', cx);
await pending;
panel.edit(cx);
assert.equal(panel.editing, true);
assert.equal(panel.markdownShown(), false, 'no Preview while editing');
press('v');
assert.equal(stored.get('markdown-view'), 'preview', 'while editing, v is a letter for the editor');
panel.stopEditing(cx);
await pending;
assert.equal(panel.editing, false);
assert.equal(panel.rendered, true);
assert.equal(panel.markdown, '# Title\n');

// Truncation applies to the rendered view too.
content = '# Big\n' + 'x'.repeat(400000);
panel.show('big.md', cx);
await pending;
assert.equal(panel.truncated, true);
assert.equal(panel.markdown.length, 400000);

// Links: the browser for the web, the tree for files and folders, nothing for the rest.
panel.root = 'C:\\Users\\me\\repo';
panel.entries = new Map([
  ['', [{ name: 'docs', dir: true }, { name: 'README.md', dir: false }]],
  ['docs', [{ name: 'guide.md', dir: false }, { name: 'images', dir: true }, { name: 'setup', dir: true }]],
  ['docs/images', []], ['docs/setup', [{ name: 'install.md', dir: false }]],
]);
panel.folders = new Set(); panel.pending = new Set();
content = '# Guide\n';
panel.show('docs/guide.md', cx);
await pending;
panel.follow('https://example.com/docs', cx);
assert.deepEqual(opened, ['https://example.com/docs']);
for (const href of ['#usage', 'guide.md#usage', '../../outside.md', 'mailto:me@example.com', 'C:\\Users\\me\\repo\\README.md', 'missing/'])
  panel.follow(href, cx);
assert.equal(panel.file, 'docs/guide.md', 'anchors, other schemes and paths out of the tree stay put');
assert.deepEqual(opened, ['https://example.com/docs']);
read.length = 0;
content = '# Install\n';
panel.follow('setup\\install.md#linux', cx);
assert.equal(panel.file, 'docs/setup/install.md');
await pending;
assert.deepEqual(read, ['C:\\Users\\me\\repo/docs/setup/install.md'], 'read under the folder shown');
assert.deepEqual([...panel.folders], ['docs', 'docs/setup'], 'its folders open in the tree');
assert.equal(panel.cursor, 'docs/setup/install.md');
panel.follow('../images/', cx);
assert.equal(panel.file, null, 'a folder opens in the tree');
assert.equal(panel.cursor, 'docs/images');
assert.ok(panel.folders.has('docs/images'));
panel.root = '/home/me/repo';
content = '# Guide\n';
panel.show('docs/guide.md', cx);
await pending;
read.length = 0;
panel.follow('../README.md', cx);
await pending;
assert.deepEqual(read, ['/home/me/repo/README.md']);
assert.equal(panel.file, 'README.md');
panel.follow('./', cx);
assert.equal(panel.file, null, 'the folder shown: back to the tree');
console.log('Markdown preview, the Preview/Code choice, editing, truncation and links pass');
