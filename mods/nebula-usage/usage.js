// Subscription usage without Herdr: which provider an agent belongs to, the providers' answers
// as rows, and how a reset time reads. No imports, so the tests can load it in Node.

export const PROVIDERS = {
  claude: { name: "Claude", agent: "Claude Code" },
  codex: { name: "ChatGPT", agent: "Codex" },
};
export const PROVIDER_IDS = Object.keys(PROVIDERS);

// What Claude Code's /usage and the Claude app's Usage page show: the current session (5 hours)
// and the weekly limit over all models. Signed in with Claude Code's own login.
export const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
export const CLAUDE_BETA = "oauth-2025-04-20";
// What Codex's /status shows for a ChatGPT plan: its usage windows (5 hours and a week on paid
// plans; other lengths on others). Signed in with Codex's own login.
export const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

// An agent's reported app ("claude-code", "codex") -> its provider, else null.
export function providerOf(app) {
  const a = String(app ?? "").toLowerCase();
  if (a.includes("claude")) return "claude";
  if (a.includes("codex")) return "codex";
  return null;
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
