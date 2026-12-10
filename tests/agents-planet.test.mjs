import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync } from 'node:fs';
import { PLANET_COLORS, planetKind, stateColor } from '../mods/nebula-agents/planet-kind.js';

test('the planet says which program an agent is', () => {
  assert.equal(planetKind({ program: { key: 'claude', name: 'Claude Code' }, app: 'claude-code' }), 'claude');
  assert.equal(planetKind({ program: { key: 'codex', name: 'Codex' } }), 'codex');
  assert.equal(planetKind({ app: 'codex' }), 'codex');
  assert.equal(planetKind({ program: { key: 'pi', name: 'Pi' } }), 'pi');
  assert.equal(planetKind({ program: { key: 'gemini', name: 'Gemini' } }), 'other');
  assert.equal(planetKind({ program: { key: 'pipenv' } }), 'other', 'a word starting with pi is not Pi');
  assert.equal(planetKind(null), 'other');
});

test('program colours stay clear of the states: violet is a question, green is done', () => {
  const t = { ansi5: '#957fb8', ansi10: '#98bb6c', working: '#c0a36e', dim: '#727169', blocked: '#e82424', done: '#7e9cd8' };
  assert.equal(stateColor(t, 'blocked'), '#957fb8');
  assert.equal(stateColor(t, 'done'), '#98bb6c');
  assert.equal(stateColor(t, 'working'), '#c0a36e');
  assert.equal(stateColor(t, 'idle'), '#727169');
  for (const c of Object.values(PLANET_COLORS)) assert.ok(![t.ansi5, t.ansi10].includes(c), c);
  assert.equal(stateColor({ blocked: '#e82424', done: '#7e9cd8' }, 'blocked'), '#e82424', 'a theme without ANSI colours keeps its own');
});

test('every layer and mark the planet draws is in the mod', () => {
  const files = new Set(readdirSync(new URL('../mods/nebula-agents/planet/', import.meta.url)));
  for (const name of ['atmosphere', 'disc', 'bands-dark', 'bands-light', 'shade', 'highlight', 'moon', 'mark-codex', 'mark-other']) {
    assert.ok(files.has(`${name}.svg`), name);
  }
});
