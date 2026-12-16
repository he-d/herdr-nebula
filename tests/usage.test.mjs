import assert from 'node:assert/strict';
import { test } from 'node:test';
import { providerOf, planName, windowName, claudeWindows, codexUsage, codexSnapshot, resetText, barColor, mix, PROVIDER_IDS, jsonFrom, antigravityUsage, zaiUsage, kimiUsage, moonshotBalance, grokUsage, museUsage } from '../mods/nebula-usage/usage.js';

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

test('every agent with its own usage names its provider', () => {
  assert.deepEqual(['antigravity', 'agy', 'grok', 'muse', 'kimi', 'kimi-cli', 'gemini'].map(providerOf), ['antigravity', 'antigravity', 'grok', 'muse', 'kimi', 'kimi', null]);
  assert.deepEqual(PROVIDER_IDS, ['claude', 'codex', 'antigravity', 'zai', 'kimi', 'moonshot', 'muse', 'grok']);
});

test('a CLI answer is read even with a line before its JSON', () => {
  assert.deepEqual(jsonFrom('{"a":1}'), { a: 1 });
  assert.deepEqual(jsonFrom('update available\n{"a":2}\n'), { a: 2 });
  assert.equal(jsonFrom('not signed in'), null);
});

test("Antigravity: agy usage --json, the fraction left of each bucket", () => {
  // What agy 1.5.30 answered on 2026-12-13.
  const answer = {"conversation_id":"","status":"SUCCESS","response":"Gemini Models\tWeekly Limit Remaining\t100%\t2026-12-20T13:10:49Z\n","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":1,"reset_time":"2026-12-20T13:10:49Z"}]}]}}};
  const { windows } = antigravityUsage(answer);
  assert.deepEqual(windows.map((w) => [w.label, w.percent]), [['Week', 0]]);
  assert.equal(windows[0].resets, Date.parse('2026-12-20T13:10:49Z'));
  const two = antigravityUsage({ status: 'SUCCESS', command: { data: { groups: [
    { name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.25 }] },
    { name: 'Claude Models', buckets: [{ window: 'weekly', remaining_fraction: 0.9 }] },
  ] } } });
  assert.deepEqual(two.windows.map((w) => [w.label, w.percent]), [['Gemini', 75], ['Claude', 10]]);
  assert.ok(antigravityUsage({ status: 'ERROR', error: 'not signed in' }).error);
});

test('Z.ai: the Coding Plan windows shortest first, counts before the rounded percentage, MCP last', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const answer = { success: true, code: 200, data: { level: 'pro', limits: [
    { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 3, nextResetTime: now + 20 * 86400000 },
    { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 40, nextResetTime: now + 3 * 86400000 },
    { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 10, usage: 1000, remaining: 750, nextResetTime: now + 3600000 },
    { type: 'SOMETHING_NEW', unit: 1, number: 1, percentage: 99 },
  ] } };
  const { plan, windows } = zaiUsage(answer, now);
  assert.equal(plan, 'Pro');
  assert.deepEqual(windows.map((w) => [w.label, w.percent]), [['Session', 25], ['Week', 40], ['MCP', 3]]);
  // A five-hour reset ten hours away is a wrong clock: no reset shown, the percent stays.
  const late = zaiUsage({ success: true, code: 200, data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 5, nextResetTime: now + 10 * 3600000 }] } }, now);
  assert.equal(late.windows[0].resets, null);
  assert.match(zaiUsage({ success: false, code: 401, msg: 'token expired' }).error, /token expired/);
});

test('Kimi Code: the used ratios, else the older counts', () => {
  const ratios = kimiUsage({ usages: { limit_5h: { used_ratio: 0.2, reset_time: '2026-12-13T15:00:00Z' }, limit_7d: { used_ratio: 0.55 }, limit_month_total: { used_ratio: 0.1 } }, user: { membership: { level: 'LEVEL_BASIC' } } });
  assert.equal(ratios.plan, 'Moderato');
  assert.deepEqual(ratios.windows.map((w) => [w.label, w.percent]), [['Session', 20], ['Week', 55], ['Month', 10]]);
  const counts = kimiUsage({ usage: { limit: '100', used: '30', resetTime: '2026-12-18T00:00:00Z' }, limits: [{ detail: { limit: 50, remaining: 40 }, window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' } }] });
  assert.deepEqual(counts.windows.map((w) => [w.label, w.percent]), [['Session', 20], ['Week', 30]]);
});

test('Moonshot: an API account shows its balance, in its currency', () => {
  assert.equal(moonshotBalance({ code: 0, data: { available_balance: 12.345, cash_balance: 10 }, status: true }).balance, '12.35 USD');
  assert.equal(moonshotBalance({ data: { available_balance: 3 } }, 'CNY').balance, '3.00 CNY');
  assert.ok(moonshotBalance({ error: { message: 'Invalid Authentication' } }).error);
});

test('Grok: grok usage --json', () => {
  const { windows } = grokUsage({ status: 'ok', usedPercent: 42, period: 'weekly', resetsAt: '2026-12-19T00:00:00Z', partialFailure: null });
  assert.deepEqual(windows.map((w) => [w.label, w.percent]), [['Week', 42]]);
  assert.ok(grokUsage({ status: 'error', message: 'not logged in' }).error);
});

test("Meta's Muse Code: the 5-hour window and the week, in the login answer's form or any form below it", () => {
  const login = museUsage({ subs_tier_name: 'Muse Code Power Usage', subs_usage: { window: { used_percent: 12, resets_at: 1797163675 }, weekly: { used_percent: 61, resets_at: 1797500000 } } });
  assert.equal(login.plan, 'Muse Code Power Usage');
  assert.deepEqual(login.windows.map((w) => [w.label, w.percent]), [['Session', 12], ['Week', 61]]);
  assert.equal(login.windows[0].resets, 1797163675000);
  const other = museUsage({ allowance: { five_hour: { usedPercent: 7 }, monthly: { usedPercent: 2 } } });
  assert.deepEqual(other.windows.map((w) => [w.label, w.percent]), [['Session', 7], ['Month', 2]]);
});
