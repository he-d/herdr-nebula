// How much of your subscription is used: the current session and the week (Claude: all models),
// as Claude Code's /usage and Codex's /status say, and likewise for Antigravity, Z.ai, Kimi,
// Moonshot, Meta's Muse Code and Grok. Only providers this computer has are shown: the agent's CLI
// installed and signed in, or its API key set. It shows the focused agent's provider; the ‹ ›
// beside the reset time switch to another one (in the rail, which has no room for them, a click).
// Reads the agents' own logins and keys (nothing to set up); they stay in memory and go only to
// their provider.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, home, exec, window, layout, agents, panes, focused, checking, readTextFile, setShared, shared, nextCommand } from "herdr";
import * as fs from "fs/promises";
import { PROVIDERS, PROVIDER_IDS, KEY_VARS, CLAUDE_USAGE_URL, CLAUDE_BETA, CODEX_USAGE_URL, providerOf, planName, claudeWindows, codexUsage, codexSnapshot,
  jsonFrom, antigravityUsage, zaiUsage, kimiUsage, moonshotBalance, grokUsage, museUsage, resetText, barColor } from "./usage.js";

// Fetched again when older than this, while the window is visible.
const STALE = 5 * 60 * 1000;
// A provider this computer doesn't have is looked for again this often (an install, a login).
const ABSENT = 30 * 60 * 1000;
// The agents' usage commands: their CLI signs in, nothing is read here. Windows runs them through
// cmd.exe so an npm `.cmd` shim works as well as an `.exe`. `env` is set for that run only.
const CLI = {
  // agy starts its updater every 15 minutes from any run. On Windows the updater's own `agy
  // --version` opens a terminal window; updating stays with the agy you run yourself.
  antigravity: { name: "agy", args: ["usage", "--json"], env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" }, parse: antigravityUsage },
  muse: { name: "muse", args: ["usage", "--json"], parse: museUsage },
  grok: { name: "grok", args: ["usage", "--json"], parse: grokUsage },
};
// The closing effect (nebula-blackhole) draws these lines where the block is.
const LINES = "nebula-usage.lines";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
const macos = () => window()?.platform === "macos";
const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 60 ? `${Math.max(1, m)}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

export default class Usage extends View {
  init(_props, cx) {
    // provider -> undefined (not read yet), null (not signed in), or { plan, windows, at, error, stale }
    this.data = {};
    this.busy = {};
    this.followed = undefined;
    try { this.provider = localStorage.getItem("provider") || null; } catch { this.provider = null; }
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(60000, (cx) => { if (window()?.visible !== false) this.refresh(cx); });
    // `herdr-app do nebula-usage.next` (what › does), `nebula-usage.prev` (‹) and
    // `nebula-usage.refresh` (every provider, now).
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "next") this.next(cx);
        if (command === "prev") this.next(cx, -1);
        if (command === "refresh") for (const id of PROVIDER_IDS) this.refresh(cx, id);
        cx.notify();
      }
    });
  }

  // Every provider whose numbers are older than STALE (or `only`, now); one this computer doesn't
  // have, every ABSENT.
  refresh(cx, only = null) {
    this.looked ??= {};
    for (const id of only ? [only] : PROVIDER_IDS) {
      const d = this.data[id];
      if (this.busy[id]) continue;
      if (!only && d && Date.now() - d.at < STALE) continue;
      if (!only && d === null && Date.now() - (this.looked[id] ?? 0) < ABSENT) continue;
      this.busy[id] = true;
      this.looked[id] = Date.now();
      cx.spawn(async (cx) => {
        try {
          const next = await this.fetch(id);
          // Gone after it was there (offline, a CLI error): keep it, with why, rather than let it vanish.
          this.data[id] = next === null && this.data[id] ? { ...this.data[id], error: `${PROVIDERS[id].name} didn't answer`, at: Date.now() } : next;
        }
        catch (e) { this.data[id] = { ...(this.data[id] ?? {}), error: e?.message ?? String(e), at: Date.now() }; }
        finally { this.busy[id] = false; cx.notify(); }
      });
    }
  }

  // One provider's numbers: { plan, windows, balance?, error?, at }, or null when this computer
  // doesn't have it.
  async fetch(id) {
    if (id === "claude") return this.claude();
    if (id === "codex") return this.codex();
    if (CLI[id]) return this.cli(CLI[id]);
    if (id === "zai") return this.zai();
    if (id === "kimi") return this.kimi();
    if (id === "moonshot") return this.moonshot();
    return null;
  }

  // Whether `name` is a command here: `where` on Windows, `command -v` elsewhere.
  async has(name) {
    const r = window()?.platform === "windows" ? await exec("where.exe", [name]).catch(() => null)
      : await exec("sh", ["-c", 'command -v "$1"', "sh", name]).catch(() => null);
    return r?.code === 0;
  }

  // An agent CLI's own usage report. Not installed, or no answer it can give (not signed in): null.
  async cli({ name, args, env = {}, parse }) {
    if (!(await this.has(name))) return null;
    const vars = Object.entries(env);
    // cmd: `set NAME=value&& agy …` (no space before && or it joins the value); elsewhere `env`.
    const r = window()?.platform === "windows"
      ? await exec("cmd.exe", ["/d", "/c", ...vars.flatMap(([k, v]) => ["set", `${k}=${v}&&`]), name, ...args], { timeout: 30000 })
      : await exec(vars.length ? "env" : name, [...vars.map(([k, v]) => `${k}=${v}`), ...(vars.length ? [name] : []), ...args], { timeout: 30000 });
    const json = jsonFrom(r.stdout);
    if (!json) return null;
    const result = parse(json);
    if (!result.windows.length && !result.balance && !result.error) return null;
    return { ...result, at: Date.now() };
  }

  // The keys in Herdr's environment (KEY_VARS only), read once a start: Herdr's environment doesn't
  // change while it runs. `cmd /c set` and `env` print NAME=value lines.
  environment() {
    this.env ??= (async () => {
      const r = window()?.platform === "windows" ? await exec("cmd.exe", ["/d", "/c", "set"]) : await exec("env", []);
      const out = {};
      for (const line of String(r?.stdout ?? "").split(/\r?\n/)) {
        const at = line.indexOf("="), name = line.slice(0, at).toUpperCase();
        if (at > 0 && KEY_VARS.includes(name)) out[name] = line.slice(at + 1).trim();
      }
      return out;
    })().catch(() => ({}));
    return this.env;
  }

  async json(path) {
    try { return JSON.parse((await readTextFile(path)) ?? "null"); } catch { return null; }
  }

  // An API answer as JSON, with why when it is refused.
  async getJSON(url, key, who) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } });
    if (res.status === 401 || res.status === 403) throw new Error(`${who} refused the key`);
    if (!res.ok) throw new Error(`${who} answered ${res.status}`);
    return res.json();
  }

  // Z.ai's GLM Coding Plan: Z_AI_API_KEY (or ZAI_API_KEY), else the key Claude Code uses when its
  // settings point it at Z.ai (ANTHROPIC_BASE_URL on api.z.ai or open.bigmodel.cn).
  async zai() {
    const env = await this.environment();
    let key = env.Z_AI_API_KEY || env.ZAI_API_KEY, base = "https://api.z.ai";
    if (!key) {
      const claude = (await this.json(`${home()}/.claude/settings.json`))?.env ?? {};
      const url = String(claude.ANTHROPIC_BASE_URL ?? "");
      if (/(^|\/\/|\.)(api\.z\.ai|open\.bigmodel\.cn)(\/|$)/.test(url)) {
        key = claude.ANTHROPIC_AUTH_TOKEN || claude.ANTHROPIC_API_KEY;
        if (url.includes("bigmodel.cn")) base = "https://open.bigmodel.cn";
      }
    }
    if (!key) return null;
    return { ...zaiUsage(await this.getJSON(`${base}/api/monitor/usage/quota/limit`, key, "Z.ai")), at: Date.now() };
  }

  // Kimi CLI's providers (`~/.kimi/config.json`): the key for one whose address matches.
  async kimiConfigKey(match) {
    const providers = (await this.json(`${home()}/.kimi/config.json`))?.providers ?? {};
    const p = Object.values(providers).find((v) => match.test(String(v?.base_url ?? "")) && v?.api_key);
    return p ? { key: p.api_key, base: String(p.base_url).replace(/\/+$/, "") } : null;
  }

  // Kimi Code (Kimi For Coding): KIMI_CODE_API_KEY, else Kimi CLI's key for api.kimi.com/coding.
  async kimi() {
    const env = await this.environment();
    const own = env.KIMI_CODE_API_KEY ? { key: env.KIMI_CODE_API_KEY, base: "https://api.kimi.com/coding/v1" }
      : await this.kimiConfigKey(/api\.kimi\.(com|ai)\/coding/);
    if (!own) return null;
    const result = kimiUsage(await this.getJSON(`${own.base}/usages`, own.key, "Kimi"));
    return { ...result, ...(result.windows.length ? {} : { error: "Kimi sent no limits" }), at: Date.now() };
  }

  // Moonshot's API account (Kimi Open Platform): MOONSHOT_API_KEY, else Kimi CLI's key for
  // api.moonshot.ai/.cn. Its balance, in USD (or CNY from China, MOONSHOT_REGION=china).
  async moonshot() {
    const env = await this.environment();
    const key = env.MOONSHOT_API_KEY || env.MOONSHOT_KEY;
    const own = key ? { key, base: `https://api.moonshot.${env.MOONSHOT_REGION?.toLowerCase() === "china" ? "cn" : "ai"}/v1` }
      : await this.kimiConfigKey(/api\.moonshot\.(ai|cn)/);
    if (!own) return null;
    const china = own.base.includes("moonshot.cn");
    return { ...moonshotBalance(await this.getJSON(`${own.base}/users/me/balance`, own.key, "Moonshot"), china ? "CNY" : "USD"), at: Date.now() };
  }

  // Claude Code's login: the macOS keychain, else ~/.claude/.credentials.json.
  async claudeLogin() {
    let text = null;
    if (macos()) {
      const r = await exec("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"]).catch(() => null);
      if (r?.code === 0) text = r.stdout;
    }
    text ??= await readTextFile(`${home()}/.claude/.credentials.json`).catch(() => null);
    try { return JSON.parse(text ?? "null")?.claudeAiOauth ?? null; } catch { return null; }
  }

  async claude() {
    const login = await this.claudeLogin();
    if (!login?.accessToken) return null;
    const plan = planName(login.subscriptionType), at = Date.now();
    // Claude Code renews its own login; renewing it here would sign Claude Code out.
    if (login.expiresAt && login.expiresAt < at) return { plan, windows: [], at, error: "Sign-in expired: start Claude Code to renew it." };
    const res = await fetch(CLAUDE_USAGE_URL, { headers: { Authorization: `Bearer ${login.accessToken}`, "anthropic-beta": CLAUDE_BETA, Accept: "application/json" } });
    if (res.status === 401 || res.status === 403) return { plan, windows: [], at, error: "Claude refused the sign-in: start Claude Code to renew it." };
    if (!res.ok) throw new Error(`Claude answered ${res.status}`);
    return { plan, windows: claudeWindows(await res.json()), at };
  }

  async codex() {
    let tokens = null;
    try { tokens = JSON.parse((await readTextFile(`${home()}/.codex/auth.json`)) ?? "null")?.tokens ?? null; } catch {}
    if (!tokens?.access_token) return null;
    const at = Date.now();
    let why = "";
    try {
      const headers = { Authorization: `Bearer ${tokens.access_token}`, Accept: "application/json" };
      if (tokens.account_id) headers["ChatGPT-Account-Id"] = tokens.account_id;
      const res = await fetch(CODEX_USAGE_URL, { headers });
      if (res.ok) return { ...codexUsage(await res.json()), at };
      why = res.status === 401 || res.status === 403 ? "ChatGPT refused the sign-in: start Codex to renew it." : `ChatGPT answered ${res.status}`;
    } catch (e) { why = e?.message ?? String(e); }
    // No answer: the last numbers Codex itself wrote down.
    const snap = await this.codexSnapshot();
    if (snap) return { plan: snap.plan, windows: snap.windows, at, stale: snap.at ?? true };
    return { plan: "", windows: [], at, error: why };
  }

  // The newest session file under ~/.codex/sessions/YYYY/MM/DD that holds usage numbers.
  async codexSnapshot() {
    const list = async (dir, re) => (await fs.readdir(dir).catch(() => [])).filter((n) => re.test(n)).sort().reverse();
    const root = `${home()}/.codex/sessions`;
    let read = 0;
    for (const y of await list(root, /^\d{4}$/))
      for (const m of await list(`${root}/${y}`, /^\d{2}$/))
        for (const d of await list(`${root}/${y}/${m}`, /^\d{2}$/))
          for (const f of await list(`${root}/${y}/${m}/${d}`, /^rollout-.*\.jsonl$/)) {
            const snap = codexSnapshot(await fs.readFile(`${root}/${y}/${m}/${d}/${f}`, "utf8").catch(() => ""));
            if (snap) return snap;
            if (++read >= 5) return null;
          }
    return null;
  }

  // The focused agent's provider takes over when focus moves to another kind of agent; a click
  // in between picks another one and stays.
  follow(cx) {
    const f = focused();
    const pane = panes().find((p) => p.pane === f?.pane), agent = agents().find((a) => a.focused && a.tab === f?.tab);
    // What the agent reports (OSC 7501 `app`), else the program Herdr recognised (agy, grok, muse, kimi).
    const id = providerOf(pane?.app) ?? providerOf(agent?.app) ?? (pane?.program?.agent ? providerOf(pane.program.key) : null);
    if (id === this.followed) return;
    this.followed = id;
    if (id && id !== this.provider) this.choose(id, cx);
  }

  choose(id, cx) {
    this.provider = id;
    try { localStorage.setItem("provider", id); } catch {}
    const d = this.data[id];
    if (d && Date.now() - d.at > 60000) this.refresh(cx, id);
  }

  // The provider to show: the chosen one unless it isn't signed in, else the first signed in,
  // else one still being read.
  shown() {
    const p = this.provider;
    if (PROVIDERS[p] && this.data[p] !== null) return p;
    return PROVIDER_IDS.find((id) => this.data[id]) ?? PROVIDER_IDS.find((id) => this.data[id] === undefined) ?? null;
  }

  // The next signed-in provider (`by` 1), or the one before (-1).
  next(cx, by = 1) {
    const signed = PROVIDER_IDS.filter((id) => this.data[id]);
    if (!signed.length) return this.refresh(cx);
    const at = signed.indexOf(this.shown()), n = signed.length;
    this.choose(signed[at < 0 ? (by > 0 ? 0 : n - 1) : (((at + by) % n) + n) % n], cx);
    this.refresh(cx, this.provider);
    cx.notify();
  }

  // A click on the block: the shown subscription's numbers now (with none shown, look for any).
  reread(cx) {
    this.refresh(cx, this.shown());
    cx.notify();
  }

  // Kanagawa's spring green, carp yellow and autumn red (any theme's ansi 10, 11 and 1).
  color(t, percent) {
    return barColor(percent, { green: t.ansi10, yellow: t.ansi11, red: t.ansi1 });
  }

  // The effect's copy of what the block says, written only when it changes, after the render.
  publish(lines, cx) {
    const text = JSON.stringify(lines);
    if (text === this.published || checking()) return;
    this.published = text;
    cx.spawn(async () => { if (JSON.stringify(shared(LINES) ?? null) !== text) setShared(LINES, lines); });
  }

  render(cx) {
    const t = theme();
    if (!checking()) this.follow(cx);
    const id = this.shown(), d = id ? this.data[id] : null, p = id ? PROVIDERS[id] : null;
    const windows = d?.windows ?? [];
    const signedIn = PROVIDER_IDS.filter((x) => this.data[x]);
    const reading = !d && id && this.data[id] === undefined;
    const rail = narrow();
    const tip = [
      p ? `${p.name}${d?.plan ? ` ${d.plan}` : ""} (${p.from})` : "Subscription usage",
      ...windows.map((w) => `${w.about}: ${w.percent} % used${w.resets ? `, resets ${resetText(w.resets)}` : ""}`),
      d?.balance ? `Balance: ${d.balance}` : null,
      d?.stale ? `As of ${typeof d.stale === "number" ? `${ago(d.stale)} ago` : "Codex's last session"}: no answer from ChatGPT` : null,
      d?.error ?? null,
      !id ? "Nothing found to show: sign in to Claude Code, Codex, Antigravity (agy), Muse Code or Grok, or set a Z.ai, Kimi Code or Moonshot API key." : null,
      signedIn.length > 1 ? `${rail ? "Click" : "‹ ›"}: show another (${signedIn.map((x) => PROVIDERS[x].name).join(", ")})` : null,
      signedIn.length > 1 && rail ? null : "Click: refresh",
    ].filter(Boolean).join("\n");
    this.publish(id && p ? [`${p.name.toUpperCase()} ${(d?.plan ?? "").toUpperCase()}`.trim(), ...windows.slice(0, 2).map((w) => `${w.label}  ${w.percent}%`),
      ...(d?.balance && !windows.length ? [`Balance  ${d.balance}`] : [])] : [], cx);
    const base = v_flex().id("nebula-usage").size_full().justify_center().bg(t.chrome).rounded(8).cursor_pointer().tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      // Only ‹ › switch to another subscription: a click elsewhere on the block reads this one again.
      // The rail has no room for them, so there a click still goes to the next one.
      .on_click((_e, cx) => (rail ? this.next(cx) : this.reread(cx)));

    // The rail: each window's percent, stacked.
    if (rail) {
      return base.items_center().gap(4).text_size(10)
        .when(!windows.length, (e) => e.child(div().text_color(t.dim).child(reading ? "…" : "–")))
        .children(windows.map((w) => div().text_color(this.color(t, w.percent)).child(`${w.percent}%`)));
    }

    // ‹ and › after the reset time: the subscription before or after this one (with two signed in).
    const arrow = (by) => div().id(by < 0 ? "usage-prev" : "usage-next").flex_none().size(14).flex().items_center().justify_center()
      .rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
      .tooltip(by < 0 ? "Previous subscription" : "Next subscription")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.next(cx, by); })
      .child(svg(`mods/nebula-chrome/chevron-${by < 0 ? "left" : "right"}.svg`).size(10));
    const head = h_flex().h(14).flex_none().gap(6).items_center().text_size(10.5)
      .child(div().flex_none().text_color(t.muted).child(p ? p.name.toUpperCase() : "USAGE"))
      .when(Boolean(d?.plan), (e) => e.child(div().flex_none().text_color(t.dim).child(d.plan.toUpperCase())))
      .child(div().flex_1())
      .when(Boolean(this.busy[id]), (e) => e.child(svg("mods/nebula-usage/spinner.svg").size(10).text_color(t.dim).spin(900)))
      .when(Boolean(d?.stale), (e) => e.child(div().flex_none().text_color(t.dim).child(typeof d.stale === "number" ? `${ago(d.stale)} ago` : "last seen")))
      .when(!d?.stale && Boolean(windows[0]?.resets), (e) => e.child(div().flex_none().text_color(t.dim).child(`resets ${resetText(windows[0].resets)}`)))
      .when(signedIn.length > 1, (e) => e.child(h_flex().flex_none().gap(1).mr(-4).child(arrow(-1)).child(arrow(1))));
    const note = (text, color) => div().h(14).flex_none().min_w(0).truncate().text_size(11).text_color(color).child(text);
    return base.px(12).py(8).gap(5)
      .child(head)
      .when(!id, (e) => e.child(note("No subscription found", t.dim)))
      .when(Boolean(reading), (e) => e.child(note("Reading usage…", t.dim)))
      .when(Boolean(d?.error) && !windows.length && !d?.balance, (e) => e.child(note(d.error, t.ansi1)))
      // An API account (Moonshot) has money left, not windows.
      .when(Boolean(d?.balance) && !windows.length, (e) => e.child(h_flex().h(14).flex_none().gap(8).items_center().text_size(11)
        .child(div().w(62).flex_none().text_color(t.muted).child("Balance"))
        .child(div().flex_1().text_color(t.foreground).child(d.balance))))
      .children(windows.slice(0, 2).map((w) => h_flex().h(14).flex_none().gap(8).items_center().text_size(11)
        .child(div().w(62).flex_none().truncate().text_color(t.muted).child(w.label))
        .child(div().flex_1().h(4).rounded(2).bg(t.foreground + "1a").overflow_hidden()
          .child(div().h_full().w(`${w.percent}%`).rounded(2).bg(this.color(t, w.percent))))
        .child(div().w(32).flex_none().text_right().text_color(t.foreground).child(`${w.percent}%`))));
  }
}
