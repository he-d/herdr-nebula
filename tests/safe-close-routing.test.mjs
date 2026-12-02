import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
test('Nebula owns the close coordinator and overrides pane/tab close keys', () => {
  const layout = JSON.parse(read('layouts/nebula.json'));
  assert.ok(layout.children.some(block => block.content?.mod === 'nebula-close'));
  const keys = JSON.parse(read('keys.json'))['layout:nebula'];
  assert.equal(keys['super-w'], 'nebula-close.pane');
  assert.equal(keys['ctrl-shift-w'], 'nebula-close.tab');
  assert.equal(keys['ctrl-shift-x'], 'nebula-close.pane');
});
test('every Nebula close surface uses the coordinator', () => {
  for (const name of ['tabs', 'pane', 'agents', 'menu', 'palette']) {
    assert.match(read(`mods/nebula-${name}/main.js`), /requestClose\(/, name);
    assert.match(read(`mods/nebula-${name}/close.js`), /nebula-close.process/, name);
  }
  assert.match(read('mods/nebula-tabs/pane.js'), /requestClose\(command, args\)/);
});
