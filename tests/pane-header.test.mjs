import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, access } from 'node:fs/promises';

const source = await readFile(new URL('../mods/nebula-pane/main.js', import.meta.url), 'utf8');

test('the pane header shows split, split, zoom, then close at the right end', () => {
  const hovered = source.slice(source.indexOf('.when(this.hovered && !p.zoomed'));
  const order = ['ph-r-', 'ph-d-', 'ph-z-', 'ph-x-'].map((id) => hovered.indexOf(id));
  assert.ok(order.every((at) => at > 0), 'every button is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'close comes last');
});

test('every header button says on hover what it does, with its key', async () => {
  assert.match(source, /\.tooltip\(tipOf\(icon\)\)/);
  for (const icon of ['split-right', 'split-down', 'zoom', 'unzoom', 'close']) {
    assert.match(source, new RegExp(`"?${icon}"?: \\["[A-Z][^"]+", "pane\\.(split:(right|down)|zoom|close)"\\]`), icon);
    await access(new URL(`../mods/nebula-pane/${icon}.svg`, import.meta.url));
  }
  // The key comes as the palette finds it (ui/key-hint.js), with this system's platform.
  assert.match(source, /keyHint\(keys\(\), action, \{ layout: shared\("layout"\) \?\? "", platform: window\(\)\?\.platform \}\)/);
  const palette = await readFile(new URL('../mods/nebula-palette/main.js', import.meta.url), 'utf8');
  assert.match(palette, /keyHint\(bound, want, \{ layout: shared\("layout"\) \?\? "", platform: win\(\)\?\.platform \}\)/);
});
