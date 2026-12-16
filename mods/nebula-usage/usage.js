// Subscription usage without Herdr: which provider an agent belongs to, the providers' answers
// as rows, and how a reset time reads. No imports, so the tests can load it in Node.

// Every provider the block knows, in the order ‹ › go through them. Only those this computer has
// (the agent's CLI installed and signed in, or its API key set) are shown. `from`: what it reads.
export const PROVIDERS = {
  claude: { name: "Claude", from: "Claude Code's login" },
  codex: { name: "ChatGPT", from: "Codex's login" },
  antigravity: { name: "Antigravity", from: "agy usage" },
  zai: { name: "Z.ai", from: "the GLM Coding Plan key" },
  kimi: { name: "Kimi", from: "the Kimi Code key" },
  moonshot: { name: "Moonshot", from: "the Moonshot API key" },
  muse: { name: "Meta", from: "muse usage (Muse Code)" },
  grok: { name: "Grok", from: "grok usage" },
};
export const PROVIDER_IDS = Object.keys(PROVIDERS);

// The environment variables the API-key providers read (Herdr's environment, read once a start).
export const KEY_VARS = ["Z_AI_API_KEY", "ZAI_API_KEY", "KIMI_CODE_API_KEY", "MOONSHOT_API_KEY", "MOONSHOT_KEY", "MOONSHOT_REGION"];

// What Claude Code's /usage and the Claude app's Usage page show: the current session (5 hours)
// and the weekly limit over all models. Signed in with Claude Code's own login.
export const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
export const CLAUDE_BETA = "oauth-2025-04-20";
// What Codex's /status shows for a ChatGPT plan: its usage windows (5 hours and a week on paid
// plans; other lengths on others). Signed in with Codex's own login.
export const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

// An agent's reported app or program ("claude-code", "codex", "antigravity", "grok", ...) -> its
// provider, else null. Z.ai and Moonshot are API keys other agents use, so no agent names them.
export function providerOf(app) {
  const a = String(app ?? "").toLowerCase();
  if (a.includes("claude")) return "claude";
  if (a.includes("codex")) return "codex";
  if (a.includes("antigravity") || a === "agy") return "antigravity";
  if (a.includes("kimi")) return "kimi";
  if (a.includes("muse")) return "muse";
  if (a.includes("grok")) return "grok";
  return null;
}

// A CLI's output -> its JSON, also when a line of warnings comes first; null when there is none.
export function jsonFrom(text) {
  const s = String(text ?? "").trim();
  try { return JSON.parse(s); } catch {}
  const at = s.indexOf("{"), end = s.lastIndexOf("}");
  if (at < 0 || end <= at) return null;
  try { return JSON.parse(s.slice(at, end + 1)); } catch { return null; }
}

// "weekly", "5h", "monthly" ... -> the row's name.
function spanName(word) {
  const w = String(word ?? "").toLowerCase();
  if (/^(5h|5_?hours?|five_?hours?|session|window|rolling)/.test(w)) return "Session";
  if (/^(daily|day|1d)/.test(w)) return "Day";
  if (/^(weekly|week|7d)/.test(w)) return "Week";
  if (/^(monthly|month|30d)/.test(w)) return "Month";
  return null;
}
const numberOf = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// `agy usage --json` (Antigravity CLI) -> { windows }. Each model group has its buckets (a weekly
// limit and so on) with the fraction left; with more than one group a row is named by its group.
export function antigravityUsage(json) {
  if (json?.status && json.status !== "SUCCESS") return { plan: "", windows: [], error: String(json.error ?? json.response ?? json.status).trim() };
  const groups = json?.command?.data?.groups ?? json?.data?.groups ?? json?.groups ?? [];
  const many = groups.length > 1;
  const windows = [];
  for (const g of groups) {
    for (const b of g?.buckets ?? []) {
      const left = numberOf(b?.remaining_fraction);
      if (left === null) continue;
      const span = spanName(b.window) ?? spanName(b.id?.split("-").pop()) ?? "Limit";
      const group = String(g?.name ?? "").split(/\s+/)[0] || span;
      windows.push({ label: many ? group : span, about: [g?.name, b?.name].filter(Boolean).join(": "), percent: percentOf((1 - left) * 100), resets: timeOf(b.reset_time) });
    }
  }
  return { plan: "", windows };
}

// Z.ai's GLM Coding Plan quota (`/api/monitor/usage/quota/limit`) -> { plan, windows }. Token or
// credit limits are the plan's windows (shortest first); a TIME_LIMIT counts MCP tool calls.
const ZAI_MINUTES = { 1: 1440, 3: 60, 5: 1, 6: 10080 };
export function zaiUsage(json, now = Date.now()) {
  if (json?.success !== true || json?.code !== 200) return { plan: "", windows: [], error: json?.msg ? `Z.ai: ${json.msg}` : "Z.ai sent no quota" };
  const data = json.data ?? {};
  const rows = [];
  for (const l of Array.isArray(data.limits) ? data.limits : []) {
    if (!["TOKENS_LIMIT", "CREDIT_LIMIT", "TIME_LIMIT"].includes(l?.type) || numberOf(l.percentage) === null) continue;
    const usage = numberOf(l.usage), left = numberOf(l.remaining), current = numberOf(l.currentValue);
    const used = usage > 0 ? (left !== null ? usage - left : current) : null;
    const minutes = (ZAI_MINUTES[l.unit] ?? 0) * (numberOf(l.number) ?? 0) || null;
    let resets = timeOf(l.nextResetTime);
    // A five-hour reset further away than five hours is a wrong clock, not a time to show.
    if (minutes === 300 && resets && resets > now + (5 * 3600 + 60) * 1000) resets = null;
    const mcp = l.type === "TIME_LIMIT";
    const label = mcp ? "MCP" : minutes === null ? "Limit" : windowName(minutes * 60);
    rows.push({ label, about: mcp ? "MCP tool calls" : `${label} limit`, percent: percentOf(used !== null ? (used / usage) * 100 : l.percentage), resets, minutes: mcp ? Infinity : minutes ?? 1e9 });
  }
  rows.sort((a, b) => a.minutes - b.minutes);
  return { plan: planName(data.planName ?? data.plan ?? data.plan_type ?? data.packageName ?? data.level), windows: rows.map(({ minutes, ...w }) => w) };
}

// Kimi Code's `/coding/v1/usages` -> { plan, windows }: the newer used ratios (5 hours, week, month)
// where it sends them, else the older counts (limits[0] for the rate limit, usage for the week).
const KIMI_LEVELS = { LEVEL_FREE: "Adagio", LEVEL_TRIAL: "Andante", LEVEL_BASIC: "Moderato", LEVEL_INTERMEDIATE: "Allegretto", LEVEL_ADVANCED: "Allegro" };
export function kimiUsage(json) {
  const pools = json?.usages && !Array.isArray(json.usages) ? json.usages : {};
  const reset = (o) => timeOf(o?.reset_time ?? o?.resetTime ?? o?.reset_at ?? o?.resetAt);
  const ratio = (p) => (numberOf(p?.used_ratio) === null ? null : { percent: percentOf(numberOf(p.used_ratio) * 100), resets: reset(p) });
  const counts = (d) => {
    const limit = numberOf(d?.limit), used = numberOf(d?.used) ?? (limit !== null && numberOf(d?.remaining) !== null ? limit - numberOf(d.remaining) : null);
    return limit > 0 && used !== null ? { percent: percentOf((used / limit) * 100), resets: reset(d) } : null;
  };
  const windows = [
    { label: "Session", about: "5-hour limit", ...(ratio(pools.limit_5h) ?? counts(json?.limits?.[0]?.detail)) },
    { label: "Week", about: "Weekly limit", ...(ratio(pools.limit_7d) ?? counts(json?.usage)) },
    { label: "Month", about: "Monthly total", ...ratio(pools.limit_month_total) },
  ].filter((w) => w.percent !== null && w.percent !== undefined);
  const level = json?.user?.membership?.level;
  return { plan: KIMI_LEVELS[level] ?? "", windows };
}

// Moonshot's `/v1/users/me/balance` -> { balance }: an API account has money left, not windows.
export function moonshotBalance(json, currency = "USD") {
  const d = json?.data ?? json;
  const left = numberOf(d?.available_balance);
  if (left === null) return { plan: "", windows: [], error: json?.error?.message ?? "Moonshot sent no balance" };
  return { plan: "", windows: [], balance: `${left.toFixed(2)} ${currency}` };
}

// `grok usage --json` (Grok Build): { status: "ok", usedPercent, period, resetsAt }.
export function grokUsage(json) {
  if (json?.status && json.status !== "ok") return { plan: "", windows: [], error: String(json.message ?? json.error ?? `Grok: ${json.status}`) };
  const used = numberOf(json?.usedPercent ?? json?.used_percent);
  const windows = used === null ? [] : [{ label: spanName(json.period) ?? "Credits", about: `${spanName(json.period) ?? "Credit"} limit`, percent: percentOf(used), resets: timeOf(json.resetsAt ?? json.resets_at) }];
  return { plan: planName(json?.plan ?? json?.tier ?? json?.subscriptionTier), windows };
}

// `muse usage --json` (Muse Code, Meta). Its form isn't published: the login answer's form is
// read (a 5-hour `window` and a `weekly` one with `used_percent` and `resets_at`), else any
// object below it that has a used percent, named by its key.
export function museUsage(json) {
  const root = json?.subs_usage ?? json?.usage ?? json;
  const pick = (w) => (numberOf(w?.used_percent ?? w?.usedPercent) === null ? null
    : { percent: percentOf(w.used_percent ?? w.usedPercent), resets: timeOf(w.resets_at ?? w.resetsAt ?? w.reset_at) });
  let windows = [
    { label: "Session", about: "5-hour limit", ...pick(root?.window ?? root?.five_hour ?? root?.session) },
    { label: "Week", about: "Weekly limit", ...pick(root?.weekly ?? root?.week) },
  ].filter((w) => w.percent !== null && w.percent !== undefined);
  if (!windows.length) {
    const found = [];
    const walk = (o, key, depth) => {
      if (!o || typeof o !== "object" || depth > 4) return;
      const w = pick(o);
      if (w) found.push({ label: spanName(key) ?? (key ? key[0].toUpperCase() + key.slice(1) : "Limit"), about: key ?? "Limit", ...w });
      else for (const [k, v] of Object.entries(o)) walk(v, k, depth + 1);
    };
    walk(root, null, 0);
    windows = found.slice(0, 3);
  }
  return { plan: planName(json?.subs_tier_name ?? json?.plan ?? json?.tier), windows };
}

// "pro" -> "Pro", "max" -> "Max", "plus" -> "Plus"; nothing for a free or unknown plan name.
export function planName(type) {
  const s = String(type ?? "").trim();
  if (!s) return "";
  return s.split(/[_\s-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

const percentOf = (n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(100, Math.round(Number(n)))) : null);
const timeOf = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  return Number.isFinite(n) ? n : null;
};

// The window's length -> its name: a session (up to a few hours), a week, a month.
export function windowName(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return "Limit";
  if (s <= 12 * 3600) return "Session";
  if (Math.abs(s - 7 * 86400) <= 86400) return "Week";
  if (Math.abs(s - 30 * 86400) <= 3 * 86400) return "Month";
  return s < 2 * 86400 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`;
}

// Claude's answer -> [{ label, about, percent, resets }]: the session first, then all models.
// The older fields (five_hour, seven_day) and the newer list (limits) say the same.
export function claudeWindows(json) {
  const kind = (k) => (json?.limits ?? []).find((l) => l?.kind === k);
  const pick = (old, k) => old ? { percent: percentOf(old.utilization), resets: timeOf(old.resets_at) }
    : kind(k) ? { percent: percentOf(kind(k).percent), resets: timeOf(kind(k).resets_at) } : null;
  return [
    { label: "Session", about: "Current session (5 hours)", ...pick(json?.five_hour, "session") },
    { label: "All models", about: "Weekly limit, all models", ...pick(json?.seven_day, "weekly_all") },
  ].filter((w) => w.percent !== null && w.percent !== undefined);
}

const codexWindow = (w, seconds) => w ? { label: windowName(seconds), about: `${windowName(seconds)} limit`, percent: percentOf(w.used_percent), resets: timeOf(w.reset_at ?? w.resets_at) } : null;

// Codex's usage answer -> { plan, windows }.
export function codexUsage(json) {
  const r = json?.rate_limit ?? {};
  const windows = [
    codexWindow(r.primary_window, r.primary_window?.limit_window_seconds),
    codexWindow(r.secondary_window, r.secondary_window?.limit_window_seconds),
  ].filter((w) => w && w.percent !== null);
  return { plan: planName(json?.plan_type), windows };
}

// The last numbers Codex wrote into a session file (one JSON event per line) -> { plan, windows, at },
// or null. Used when the usage call doesn't answer.
export function codexSnapshot(text) {
  const lines = String(text ?? "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    let event;
    try { event = JSON.parse(lines[i]); } catch { continue; }
    const r = event?.payload?.rate_limits ?? event?.payload?.info?.rate_limits ?? event?.rate_limits;
    if (!r) continue;
    const windows = [
      codexWindow(r.primary, (r.primary?.window_minutes ?? 0) * 60),
      codexWindow(r.secondary, (r.secondary?.window_minutes ?? 0) * 60),
    ].filter((w) => w && w.percent !== null);
    if (!windows.length) continue;
    return { plan: planName(r.plan_type), windows, at: timeOf(event.timestamp) };
  }
  return null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

// When a window resets, in local time: "14:30" today, "Fri 10:00" within a week, else "Dec 12".
export function resetText(at, now = Date.now()) {
  if (!Number.isFinite(at)) return "";
  const d = new Date(at), today = new Date(now);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (d.toDateString() === today.toDateString()) return clock;
  if (at - now < 6.5 * 86400000) return `${DAYS[d.getDay()]} ${clock}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// "#rrggbb" (or "#rrggbbaa") a toward b by f, 0..1. A color that isn't hex switches at the middle.
export function mix(a, b, f) {
  const rgb = (c) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c ?? "") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null);
  const x = rgb(a), y = rgb(b), k = Math.max(0, Math.min(1, f));
  if (!x || !y) return k < 0.5 ? a : b;
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

// The bar's color from the theme's own: green up to 40 %, then toward yellow at 70 % and red at 95 %.
export function barColor(percent, { green, yellow, red }) {
  const p = Number(percent) || 0;
  if (p <= 40) return green;
  if (p <= 70) return mix(green, yellow, (p - 40) / 30);
  return mix(yellow, red, (p - 70) / 25);
}
