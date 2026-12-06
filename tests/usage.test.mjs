import assert from 'node:assert/strict';
import { test } from 'node:test';
import { providerOf, planName, windowName, claudeWindows, codexUsage, codexSnapshot, resetText, barColor, mix } from '../mods/nebula-usage/usage.js';

test('an agent names its provider', () => {
  assert.equal(providerOf('claude-code'), 'claude');
  assert.equal(providerOf('codex'), 'codex');
  assert.equal(providerOf('pi'), null);
  assert.equal(providerOf(null), null);
  assert.equal(planName('pro'), 'Pro');
  assert.equal(planName('max_20x'), 'Max 20x');
  assert.equal(planName(''), '');
});

test("Claude's answer: the session, then the week over all models", () => {
  const w = claudeWindows({
    five_hour: { utilization: 4.6, resets_at: '2026-12-05T00:50:00.078810+00:00' },
    seven_day: { utilization: 4, resets_at: '2026-12-05T09:00:00+00:00' },
    seven_day_opus: null,
  });
  assert.deepEqual(w.map(x => [x.label, x.percent]), [['Session', 5], ['All models', 4]]);
  assert.equal(w[0].resets, Date.parse('2026-12-05T00:50:00.078Z'));
});

test("Claude's newer list says the same when the older fields are gone", () => {
  const w = claudeWindows({ limits: [
    { kind: 'weekly_all', percent: 61, resets_at: '2026-12-05T09:00:00Z' },
    { kind: 'session', percent: 100, resets_at: '2026-12-05T00:50:00Z' },
  ] });
  assert.deepEqual(w.map(x => [x.label, x.percent]), [['Session', 100], ['All models', 61]]);
  assert.deepEqual(claudeWindows({}), []);
});

test("Codex's answer: the plan and each window named by its length", () => {
  const u = codexUsage({ plan_type: 'plus', rate_limit: {
    primary_window: { used_percent: 20, limit_window_seconds: 18000, reset_at: 1795893235 },
    secondary_window: { used_percent: 4, limit_window_seconds: 604800, reset_at: 1796069541 },
  } });
  assert.equal(u.plan, 'Plus');
  assert.deepEqual(u.windows.map(x => [x.label, x.percent, x.resets]), [['Session', 20, 1795893235000], ['Week', 4, 1796069541000]]);
  const free = codexUsage({ plan_type: 'free', rate_limit: { primary_window: { used_percent: 0, limit_window_seconds: 2592000, reset_at: 1799007320 }, secondary_window: null } });
  assert.deepEqual(free.windows.map(x => x.label), ['Month']);
  assert.equal(windowName(36 * 3600), '36 hours');
});

test("without an answer, Codex's last numbers from its session file", () => {
  const line = (rl, ts) => JSON.stringify({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: {}, rate_limits: rl } });
  const text = [
    line({ primary: { used_percent: 10, window_minutes: 300, resets_at: 1795893235 }, plan_type: 'plus' }, '2026-11-28T15:00:00Z'),
    '{"type":"response_item","payload":{}}',
    line({ primary: { used_percent: 20, window_minutes: 300, resets_at: 1795893235 }, secondary: { used_percent: 4, window_minutes: 10080, resets_at: 1796069541 }, plan_type: 'plus' }, '2026-11-28T15:10:00Z'),
    '{"broken',
  ].join('\n');
  const snap = codexSnapshot(text);
  assert.equal(snap.plan, 'Plus');
  assert.deepEqual(snap.windows.map(x => [x.label, x.percent]), [['Session', 20], ['Week', 4]]);
  assert.equal(snap.at, Date.parse('2026-11-28T15:10:00Z'));
  assert.equal(codexSnapshot('{"type":"x"}\n'), null);
});

test('reset times', () => {
  const now = new Date(2026, 11, 4, 21, 0).getTime();
  assert.equal(resetText(new Date(2026, 11, 4, 23, 50).getTime(), now), '23:50');
  assert.equal(resetText(new Date(2026, 11, 5, 9, 5).getTime(), now), 'Sat 09:05');
  assert.equal(resetText(new Date(2026, 11, 30, 9, 0).getTime(), now), 'Dec 30');
  assert.equal(resetText(NaN, now), '');
});

test('the bar goes from green through yellow to red, in the theme\'s colors', () => {
  const k = { green: '#98bb6c', yellow: '#e6c384', red: '#c34043' };
  assert.equal(barColor(16, k), '#98bb6c');
  assert.equal(barColor(40, k), '#98bb6c');
  assert.equal(barColor(55, k), mix('#98bb6c', '#e6c384', 0.5));
  assert.equal(barColor(70, k), '#e6c384');
  assert.equal(barColor(95, k), '#c34043');
  assert.equal(barColor(100, k), '#c34043');
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#000000ff', '#ffffff', 1), '#ffffff');
  assert.equal(mix('red', '#ffffff', 0.2), 'red');
});
