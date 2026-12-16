import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// ui/program-icon.js imports gpui-kit, which only Herdr has: run its code with stand-ins that
// record what was drawn.
function load() {
  const source = readFileSync(new URL('../ui/program-icon.js', import.meta.url), 'utf8')
    .replace(/^import .*$/m, '').replace(/^export /gm, '');
  const drawn = [];
  const el = (kind, path) => {
    const rec = { kind, path, calls: [] };
    drawn.push(rec);
    return new Proxy(rec, { get: (target, key) => (key in target ? target[key] : (...args) => { target.calls.push([key, ...args]); return el.proxy; }) });
  };
  const context = { svg: (p) => (el.proxy = el('svg', p)), image: (p) => (el.proxy = el('image', p)) };
  vm.runInNewContext(`${source}\nthis.programIcon = programIcon;`, context);
  return { programIcon: context.programIcon, drawn };
}

test("Neovim's glyph is drawn as its coloured logo; other icons as Herdr gives them", () => {
  const { programIcon, drawn } = load();
  programIcon({ name: 'Neovim', icon: 'icons/nvim.svg', tint: true }, 14, '#888');
  programIcon({ name: 'Vim', icon: 'icons/vim.svg', tint: true }, 14, '#888');
  programIcon({ name: 'Claude', icon: 'icons/claude.svg', tint: false }, 14, '#888');
  assert.equal(programIcon({ name: 'shell' }, 14, '#888'), null);
  assert.deepEqual(drawn.map(d => [d.kind, d.path]), [
    ['image', 'mods/nebula-chrome/neovim.svg'], ['svg', 'icons/vim.svg'], ['image', 'icons/claude.svg'],
  ]);
  assert.ok(drawn[1].calls.some(([key, color]) => key === 'text_color' && color === '#888'));
  assert.ok(existsSync(new URL('../mods/nebula-chrome/neovim.svg', import.meta.url)));
});
