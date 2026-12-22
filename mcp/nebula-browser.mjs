#!/usr/bin/env node
// An MCP server (stdio) that lets a coding agent use Herdr's built-in browser, nebula-browser
// (Windows). The agent and the person share the one headless Edge: the agent's pages are pages of
// that Edge, each shown in a nebula-browser pane beside the agent's terminal, so the person sees
// what the agent does and can take a page over or close it. The agent's pages live in a browser
// context of their own (cookies and site storage apart from the person's tabs), which Edge drops
// when this server ends.
//
//   node mcp/nebula-browser.mjs             the server (Claude Code starts it)
//   node mcp/nebula-browser.mjs install     copy it to ~/.claude/mcp/nebula-browser and register it (user scope)
//   node mcp/nebula-browser.mjs uninstall   take it out again
//
// Only Node (22 or newer: global fetch and WebSocket). What it exports is tested in
// tests/browser-mcp.test.mjs. Where Edge is, how it starts and how keys become DevTools key events
// is nebula-browser's own cdp.js: next to this file once installed, in mods/ in the repository.

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, readdirSync } from "node:fs";
import { execFile, spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CDP_FILE = [join(HERE, "cdp.js"), join(HERE, "..", "mods", "nebula-browser", "cdp.js")].find((f) => existsSync(f));
if (!CDP_FILE) throw new Error("nebula-browser's cdp.js is missing: it belongs next to this file, or in ../mods/nebula-browser/.");
const cdp = await import(pathToFileURL(CDP_FILE).href);

export const NAME = "nebula-browser";
export const VERSION = "1.0.0";
export const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const UNAVAILABLE = "nebula-browser isn't available on this platform: it drives the headless Edge of Herdr's Windows browser. On Linux and macOS the layout's browser is terminal-browser, which this server can't drive.";

// JSON-RPC over stdio -------------------------------------------------------------------------

// MCP's stdio framing: one JSON message per line. What is complete in `buffer`, and the rest.
export function frames(buffer) {
  const lines = String(buffer).split("\n");
  const rest = lines.pop();
  const messages = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { messages.push(JSON.parse(line)); } catch { messages.push({ invalid: true }); }
  }
  return { messages, rest };
}
export const reply = (id, result) => ({ jsonrpc: "2.0", id, result });
export const failure = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
export const text = (s, isError = false) => ({ content: [{ type: "text", text: String(s) }], ...(isError ? { isError: true } : {}) });

// The name the pane shows for the agent, from what the client calls itself.
export function agentName(clientInfo) {
  const name = String(clientInfo?.title || clientInfo?.name || "").trim();
  if (!name) return "An agent";
  if (/claude/i.test(name)) return "Claude";
  return name.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()).slice(0, 24);
}

// Tools ---------------------------------------------------------------------------------------

const TAB = { type: "string", description: "Tab id from `tabs`. Default: your current page. A tab of the person's only when named here." };
const REF = { type: "string", description: "Element ref from `snapshot`, like e12." };
const tool = (name, description, properties = {}, required = []) => ({ name, description, inputSchema: { type: "object", properties, required } });
export const TOOLS = [
  tool("tabs", "List the browser's tabs with their owner: you, the person, another agent."),
  tool("open", "Open a page of your own. It shows in a Herdr pane beside your terminal, where the person watches and can take it over. It becomes your current page.", { url: { type: "string", description: "A URL, or a host like example.com." } }, ["url"]),
  tool("navigate", "Go to a URL, or back, forward, reload.", { to: { type: "string", description: "A URL, or `back`, `forward`, `reload`." }, tab: TAB }, ["to"]),
  tool("snapshot", "Read the page as compact text: headings, text, and controls with refs like [e12] for click and fill. Read with this, not with screenshot.", {
    tab: TAB, interactive: { type: "boolean", description: "Only the controls." }, ref: { ...REF, description: "Only this part of the page (a ref from an earlier snapshot)." },
    max_chars: { type: "number", description: "Size limit, default 6000." } }),
  tool("click", "Click an element.", { ref: REF, double: { type: "boolean" }, tab: TAB }, ["ref"]),
  tool("fill", "Replace a field's content with text.", { ref: REF, text: { type: "string" }, submit: { type: "boolean", description: "Press Enter afterwards." }, tab: TAB }, ["ref", "text"]),
  tool("type", "Type text key by key into the focused element, or into ref.", { text: { type: "string" }, ref: REF, tab: TAB }, ["text"]),
  tool("press", "Press a key: Enter, Tab, Escape, ArrowDown, PageDown, ctrl+a, shift+Tab …", { key: { type: "string" }, ref: REF, tab: TAB }, ["key"]),
  tool("scroll", "Scroll an element into view (ref), by pixels (by, down is positive), or to top or bottom (to).", { ref: REF, by: { type: "number" }, to: { type: "string", enum: ["top", "bottom"] }, tab: TAB }),
  tool("select", "Choose an option of a select element, by its label or value.", { ref: REF, value: { type: "string" }, tab: TAB }, ["ref", "value"]),
  tool("wait", "Wait until text shows, a ref is visible, the page has loaded, or the network is idle; or just ms.", {
    text: { type: "string" }, ref: REF, load: { type: "boolean" }, idle: { type: "boolean" }, ms: { type: "number" },
    timeout_ms: { type: "number", description: "Default 10000, at most 60000." }, tab: TAB }),
  tool("screenshot", "A JPEG of the page as the person sees it. Costs far more than snapshot.", { full: { type: "boolean", description: "The whole page, not only what is in view." }, ref: REF, tab: TAB }),
  tool("evaluate", "Run JavaScript in the page and return its value (promises are awaited). Several steps in one call: an async function called at once.", { js: { type: "string" }, tab: TAB }, ["js"]),
  tool("console", "The page's console messages and errors since you first used it.", { clear: { type: "boolean" }, tab: TAB }),
  tool("close", "Close a page of yours and its pane.", { tab: TAB }),
];

export const INSTRUCTIONS = [
  "Herdr's built-in browser, shared with the person. Pages you `open` are yours: they have their own cookies and storage, apart from the person's tabs, and each shows in a pane next to your terminal.",
  "Read pages with `snapshot` and act on the refs it gives. A ref stays valid until the page changes that element; after a navigation take a new snapshot.",
  "A sign-in, a CAPTCHA or a consent you can't pass: ask the person to do it in that pane, then go on; what they sign in to stays in your pages for this session.",
  "When a tool says the person took the page over, wait for them; when it says the page was closed, they stopped you there.",
  "Tabs of the person are listed by `tabs`; touch one only when they ask you to, by naming it in `tab`.",
].join(" ");

// One request -> its answer (null for a notification). `ctx`: { platform, call(name, args), init(clientInfo) }.
export async function handle(msg, ctx) {
  if (!msg || msg.invalid) return failure(null, -32700, "Parse error");
  const { id, method, params } = msg;
  const asked = id !== undefined && id !== null;
  if (method === "initialize") {
    ctx.init?.(params?.clientInfo);
    const windows = ctx.platform === "win32";
    return reply(id, {
      protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: NAME, version: VERSION },
      instructions: windows ? INSTRUCTIONS : UNAVAILABLE,
    });
  }
  if (!asked) return null;
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS });
  if (method === "tools/call") {
    const name = params?.name;
    if (!TOOLS.some((t) => t.name === name)) return failure(id, -32602, `Unknown tool: ${name}`);
    if (ctx.platform !== "win32") return reply(id, text(UNAVAILABLE, true));
    try {
      const out = await ctx.call(name, params?.arguments ?? {});
      return reply(id, typeof out === "string" ? text(out) : out);
    } catch (e) {
      return reply(id, text(e?.message ?? String(e), true));
    }
  }
  return failure(id, -32601, `Method not found: ${method}`);
}

// Keys ----------------------------------------------------------------------------------------

const KEY_NAMES = {
  enter: "enter", return: "enter", tab: "tab", escape: "escape", esc: "escape", backspace: "backspace", delete: "delete", del: "delete",
  arrowleft: "left", arrowright: "right", arrowup: "up", arrowdown: "down", left: "left", right: "right", up: "up", down: "down",
  home: "home", end: "end", pageup: "pageup", pagedown: "pagedown", space: "space", spacebar: "space",
};
const MODIFIERS = { ctrl: "control", control: "control", alt: "alt", option: "alt", shift: "shift", meta: "platform", cmd: "platform", win: "platform", super: "platform" };

// "Enter", "ctrl+a", "shift+Tab", "x" -> the key event Herdr would report for it (what cdp.js's
// keyEvents reads), or null for a key this doesn't know.
export function parseKey(spec) {
  const s = String(spec ?? "");
  if (!s) return null;
  // "+" alone, or after a modifier ("ctrl++"), is the plus key.
  const parts = s === "+" ? ["+"] : s.replace(/\+\+$/, "+plus").split("+").map((p) => (p === "plus" ? "+" : p));
  const last = parts.pop();
  const modifiers = { shift: false, control: false, alt: false, platform: false };
  for (const p of parts) {
    const m = MODIFIERS[p.trim().toLowerCase()];
    if (!m) return null;
    modifiers[m] = true;
  }
  const named = KEY_NAMES[last.trim().toLowerCase()];
  if (named) return { key: named, modifiers };
  if (/^f([1-9]|1[0-2])$/i.test(last.trim())) return { key: last.trim().toLowerCase(), modifiers };
  if ([...last].length !== 1) return null;
  const ch = modifiers.shift ? last.toUpperCase() : last;
  return { key: last.toLowerCase(), key_char: ch, modifiers };
}

// The DevTools key events for a key: cdp.js's (typing, special keys, editing shortcuts), and for
// what it leaves out (F keys, other shortcuts such as ctrl+k) a plain key press.
export function keyEventsFor(spec) {
  const e = parseKey(spec);
  if (!e) return null;
  const known = cdp.keyEvents(e);
  if (known) return known;
  const bits = cdp.modifiers(e.modifiers);
  const f = /^f(\d+)$/.exec(e.key);
  if (f) {
    const key = `F${f[1]}`, vk = 111 + Number(f[1]);
    return [{ type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk, modifiers: bits }, { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk, modifiers: bits }];
  }
  if (!e.key_char) return null;
  const upper = e.key.toUpperCase(), vk = /^[A-Z0-9]$/.test(upper) ? upper.charCodeAt(0) : 0;
  const code = /^[A-Z]$/.test(upper) ? `Key${upper}` : /^[0-9]$/.test(upper) ? `Digit${upper}` : "";
  return [{ type: "rawKeyDown", key: e.key, code, windowsVirtualKeyCode: vk, modifiers: bits }, { type: "keyUp", key: e.key, code, windowsVirtualKeyCode: vk, modifiers: bits }];
}

// Snapshot ------------------------------------------------------------------------------------

// Controls: they get a ref.
const CONTROLS = new Set(["button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton",
  "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "option", "treeitem", "listbox", "DisclosureTriangle", "PopUpButton", "ColorWell",
  "Date", "DateTime", "InputTime", "ToggleButton", "TextField", "TextFieldWithComboBox"]);
// Parts of the page worth a line of their own, with what is in them indented below.
const REGIONS = new Set(["navigation", "main", "banner", "contentinfo", "complementary", "form", "search", "region", "dialog", "alertdialog",
  "alert", "menu", "menubar", "tablist", "toolbar", "table", "grid", "tree", "radiogroup", "group", "article", "figure", "status", "Iframe"]);
// Regions that are a line even without a name.
const LANDMARKS = new Set(["navigation", "main", "banner", "contentinfo", "complementary", "form", "search", "dialog", "alertdialog", "alert", "menu", "menubar", "tablist", "toolbar", "Iframe"]);
const SKIPPED = new Set(["InlineTextBox", "LineBreak", "ListMarker"]);
// Text in one of these doesn't run on into the text after it.
const BLOCKS = new Set(["paragraph", "listitem", "blockquote", "cell", "gridcell", "columnheader", "rowheader", "term", "definition", "LabelText", "Legend", "caption", "Pre", "DescriptionListTerm", "DescriptionListDetail"]);
const FLAGS = [["checked", (v) => (v === "true" || v === true ? "checked" : v === "mixed" ? "mixed" : null)], ["disabled", (v) => (v ? "disabled" : null)],
  ["expanded", (v) => (v === true ? "expanded" : v === false ? "collapsed" : null)], ["selected", (v) => (v ? "selected" : null)],
  ["focused", (v) => (v ? "focused" : null)], ["required", (v) => (v ? "required" : null)], ["invalid", (v) => (v && v !== "false" ? "invalid" : null)]];

// Of a select's options (a list box's, a tree's), this many are listed.
const MAX_OPTIONS = 15;

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// The accessibility tree DevTools gives (Accessibility.getFullAXTree: `nodes`, flat, with childIds)
// as the text an agent reads. Hidden and decorative nodes are already marked `ignored` there.
// Controls and regions carry a ref, `<prefix>e<backendDOMNodeId>`: DevTools' own id for the
// element, the same in every snapshot while the element exists. A frame's tree hangs on its Iframe
// node as `node.frame = { nodes, prefix }`. Returns { text, refs, cut }.
export function snapshotText(nodes, { prefix = "", interactive = false, maxChars = 6000, root = null } = {}) {
  const lines = [], known = new Map();
  walkTree(nodes, prefix, root, interactive, lines, 0, known);
  let out = "", shown = 0, refs = 0;
  for (const line of lines) {
    if (out.length + line.length + 1 > maxChars && shown) break;
    out += (out ? "\n" : "") + line;
    shown++;
  }
  for (const line of lines) if (/^\s*\[/.test(line)) refs++;
  const rest = lines.length - shown;
  if (rest > 0) out += `\n… ${rest} more lines cut at ${maxChars} characters. Read a part with ref (a region's ref), only the controls with interactive, or raise max_chars.`;
  // `known`: each ref's role and name, by which an element the page has made anew is found again.
  return { text: out || "(nothing to read: the page is empty or still loading)", refs, cut: rest, known };
}

function walkTree(nodes, prefix, root, interactive, lines, depth, known) {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const child = new Set(nodes.flatMap((n) => n.childIds ?? []));
  let top = nodes.filter((n) => !child.has(n.nodeId));
  if (root !== null) {
    const at = nodes.find((n) => n.backendDOMNodeId === root);
    if (!at) return;
    top = [at];
  }
  const prop = (n, name) => n.properties?.find((p) => p.name === name)?.value?.value;
  const pad = (d) => (interactive ? "" : " ".repeat(d));
  // `covered`: the name of the line this node sits under, whose text needn't be said twice.
  const visit = (n, d, covered, into) => {
    if (!n) return;
    const kids = (dd, cov, to) => { for (const id of n.childIds ?? []) visit(byId.get(id), dd, cov, to); };
    const role = n.role?.value ?? "";
    if (n.ignored || !role) return kids(d, covered, into);
    if (SKIPPED.has(role)) return;
    const name = clean(n.name?.value);
    if (role === "StaticText") {
      if (interactive || !name || (covered && covered.includes(name))) return;
      const last = into[into.length - 1];
      // Text that follows text is one line.
      if (last?.text && !last.closed && last.depth === d && last.line.length < 400) last.line += ` ${cut(name, 300)}`;
      else into.push({ text: true, depth: d, line: pad(d) + cut(name, 300) });
      return;
    }
    const ref = n.backendDOMNodeId ? `${prefix}e${n.backendDOMNodeId}` : null;
    if (ref && known) known.set(ref, { role, name });
    const control = CONTROLS.has(role) || (prop(n, "focusable") === true && Boolean(name) && !REGIONS.has(role) && role !== "RootWebArea" && role !== "heading");
    if (control) {
      const value = clean(n.value?.value);
      const flags = FLAGS.map(([key, say]) => say(prop(n, key))).filter(Boolean);
      // Its label, said as text just before it, isn't said twice.
      const before = into[into.length - 1];
      if (before?.text && name && before.line.trim() === name) into.pop();
      into.push({ depth: d, line: `${pad(d)}${ref ? `[${ref}] ` : ""}${role}${name ? ` "${cut(name, 100)}"` : ""}${value && value !== name ? ` = "${cut(value, 100)}"` : ""}${flags.length ? ` (${flags.join(", ")})` : ""}` });
      // A select's options, a tab's panel: what is under a control that says more than its name.
      if (role === "combobox" || role === "listbox" || role === "tree" || role === "treeitem") {
        const inner = [];
        kids(d + 1, name, inner);
        into.push(...inner.slice(0, MAX_OPTIONS));
        if (inner.length > MAX_OPTIONS && !interactive) into.push({ depth: d + 1, line: `${pad(d + 1)}… ${inner.length - MAX_OPTIONS} more` });
      }
      return;
    }
    if (role === "heading") {
      if (!interactive && name) into.push({ depth: d, line: `${pad(d)}${"#".repeat(Math.min(6, Math.max(1, Number(prop(n, "level")) || 1)))} ${cut(name, 200)}` });
      return kids(d, name, into);
    }
    if (role === "image" || role === "img") {
      if (!interactive && name && !(covered && covered.includes(name))) into.push({ depth: d, line: `${pad(d)}image "${cut(name, 100)}"` });
      return;
    }
    if (role === "row" && !interactive) {
      // A table row whose cells are plain text is one line.
      const cells = [];
      for (const id of n.childIds ?? []) { const one = []; visit(byId.get(id), 0, covered, one); if (one.length) cells.push(one); }
      if (cells.every((c) => c.length === 1 && c[0].text)) { if (cells.length) into.push({ depth: d, line: pad(d) + cells.map((c) => c[0].line.trim()).join(" | ") }); }
      else for (const c of cells) for (const l of c) into.push({ depth: d, line: pad(d) + l.line });
      return;
    }
    if (REGIONS.has(role) && (name || LANDMARKS.has(role))) {
      const inner = [];
      if (n.frame) collect(n.frame.nodes, n.frame.prefix, interactive, inner, d + 1, known);
      else kids(d + 1, name, inner);
      if (!inner.length && !name) return;
      if (!interactive) into.push({ depth: d, line: `${pad(d)}${ref ? `[${ref}] ` : ""}${role === "Iframe" ? "frame" : role}${name ? ` "${cut(name, 80)}"` : ""}${inner.length ? ":" : ""}` });
      into.push(...inner);
      return;
    }
    if (n.frame) return collect(n.frame.nodes, n.frame.prefix, interactive, into, d, known);
    const shut = () => { if (BLOCKS.has(role) && into.length) into[into.length - 1].closed = true; };
    shut(); kids(d, covered, into); shut();
  };
  const out = [];
  for (const n of top) visit(n, depth, "", out);
  for (const l of out) lines.push(l.line);
}
function collect(nodes, prefix, interactive, into, depth, known) {
  const lines = [];
  walkTree(nodes, prefix, null, interactive, lines, depth, known);
  for (const line of lines) into.push({ depth, line });
}

// A page that draws a list anew (a file list while it scrolls, a table after a filter) makes new
// elements, and the refs of the old ones name nothing. The refs of the elements in `nodes` (an
// accessibility tree, frames hung on as for snapshotText) that have the role and the name a ref
// had: the caller acts only when that is exactly one. An element without a name isn't looked for.
export function refind(nodes, want, prefix = "") {
  if (!want?.role || !want.name) return [];
  const out = [];
  for (const n of nodes) {
    if (n.frame) out.push(...refind(n.frame.nodes, want, n.frame.prefix));
    if (!n.ignored && n.backendDOMNodeId && n.role?.value === want.role && clean(n.name?.value) === want.name) out.push(`${prefix}e${n.backendDOMNodeId}`);
  }
  return out;
}

// "e12" -> { frame: 0, node: 12 }; "f2e7" -> { frame: 2, node: 7 } (a frame in its own process).
export function parseRef(ref) {
  const m = /^\[?(?:f(\d+))?e(\d+)\]?$/.exec(String(ref ?? "").trim());
  return m ? { frame: Number(m[1] ?? 0), node: Number(m[2]) } : null;
}

// Herdr ---------------------------------------------------------------------------------------

// `herdr-app ls` -> the pane showing a terminal (or the terminal one of its sub-agents runs under).
export function paneOf(ls, terminal) {
  if (!terminal) return null;
  const has = (t) => t?.terminal === terminal || (t?.sub_agents ?? []).some(has);
  for (const space of ls?.spaces ?? []) for (const tab of space.tabs ?? []) for (const t of tab.terminals ?? []) if (t.pane && has(t)) return t.pane;
  return null;
}

// Tabs ----------------------------------------------------------------------------------------

export const handleOf = (targetId) => String(targetId ?? "").slice(0, 8).toLowerCase();

// Who a page belongs to: "you" (this session's context, or a page it made), "person" (the context
// of one of Herdr's spaces, which the person's browser tabs there share, or Edge's default
// context), else another agent's session.
export function ownerOf(info, { context, defaultContext, mine, spaces }) {
  if (mine?.has(info.targetId) || (context && info.browserContextId === context)) return "you";
  if (!info.browserContextId || !defaultContext || info.browserContextId === defaultContext || spaces?.has(info.browserContextId)) return "person";
  return "agent";
}

// Pages Edge keeps for itself (cdp.js).
export const edgesOwn = cdp.edgesOwn;
// The pages somebody uses: every page but Edge's own.
export const usedPages = (infos, who) => infos.filter((t) => t.type === "page").map((t) => ({ ...t, owner: ownerOf(t, who) })).filter((t) => !(t.owner === "person" && edgesOwn(t.url)));

// The `tabs` answer.
export function tabsText(infos, who, current, held = new Set()) {
  const rows = usedPages(infos, who);
  if (!rows.length) return "No tabs. Use `open` to open a page.";
  const order = { you: 0, person: 1, agent: 2 };
  rows.sort((a, b) => order[a.owner] - order[b.owner]);
  return rows.map((t) => `${t.targetId === current ? "*" : " "}${handleOf(t.targetId)} ${{ you: "you   ", person: "person", agent: "other agent" }[t.owner]} ${cut(clean(t.title) || "(no title)", 60)} — ${cut(t.url ?? "", 120)}${held.has(t.targetId) ? " [the person took it over]" : ""}`).join("\n")
    + (current ? "\n* your current page" : "");
}

// The tab an agent named: an id or its start, among the pages.
export function findTab(infos, tab) {
  const want = String(tab ?? "").trim().toLowerCase().replace(/^\*/, "");
  if (!want) return { error: "No tab named." };
  const hits = infos.filter((t) => t.type === "page" && t.targetId.toLowerCase().startsWith(want));
  if (hits.length === 1) return { info: hits[0] };
  return { error: hits.length ? `Tab id ${tab} fits ${hits.length} tabs; give more of it.` : `No tab ${tab}. \`tabs\` lists them.` };
}

// Install -------------------------------------------------------------------------------------

export const INSTALLED_DIR = ["mcp", NAME];
export const INSTALLED_NAME = `${NAME}.mjs`;
// `claude mcp` arguments: user scope, so every project's Claude has the browser.
export const removeArgs = () => ["mcp", "remove", "--scope", "user", NAME];
// Forward slashes: the same command line works in cmd, PowerShell and Git Bash.
export const addArgs = (target) => ["mcp", "add", "--scope", "user", NAME, "--", "node", String(target).replace(/\\/g, "/")];
// One command line for the shell (claude is a .cmd shim on Windows, which only a shell starts).
export const shellLine = (args) => ["claude", ...args].map((a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(" ");

const claudeDir = (home) => process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");

function claude(args) {
  const r = spawnSync(shellLine(args), { shell: true, encoding: "utf8", windowsHide: true, timeout: 60000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

function install(home = homedir()) {
  if (process.platform !== "win32") { console.error(UNAVAILABLE); process.exitCode = 1; return; }
  const dir = join(claudeDir(home), ...INSTALLED_DIR), target = join(dir, INSTALLED_NAME);
  mkdirSync(dir, { recursive: true });
  copyFileSync(fileURLToPath(import.meta.url), target);
  copyFileSync(CDP_FILE, join(dir, "cdp.js"));
  claude(removeArgs());
  const added = claude(addArgs(target));
  if (added.ok) console.log(`Copied to ${dir} and registered with Claude Code (user scope) as "${NAME}". New Claude sessions have the browser's tools.`);
  else {
    console.error(`Copied to ${dir}, but registering it failed${added.out ? `: ${added.out}` : ""}\nRun this yourself:\n  ${shellLine(addArgs(target))}`);
    process.exitCode = 1;
  }
}

function uninstall(home = homedir()) {
  const removed = claude(removeArgs());
  rmSync(join(claudeDir(home), ...INSTALLED_DIR), { recursive: true, force: true });
  console.log(removed.ok ? `Removed "${NAME}" from Claude Code and deleted its copy.` : `Deleted its copy. Claude Code had no "${NAME}" server to remove${removed.out ? ` (${removed.out})` : ""}.`);
}

// The browser ---------------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One DevTools connection (the browser's), with a flat session for each page.
class Wire {
  static open(url, timeout = 5000) {
    return new Promise((done, fail) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { try { ws.close(); } catch {} fail(new Error("Edge didn't answer.")); }, timeout);
      ws.onopen = () => { clearTimeout(timer); done(new Wire(ws)); };
      ws.onerror = () => { clearTimeout(timer); fail(new Error("Edge didn't answer.")); };
    });
  }
  constructor(ws) {
    this.ws = ws; this.next = 1; this.waiting = new Map(); this.open = true;
    this.onEvent = () => {}; this.onClose = () => {};
    ws.onmessage = (m) => {
      let msg;
      try { msg = JSON.parse(m.data); } catch { return; }
      const w = msg.id && this.waiting.get(msg.id);
      if (w) {
        this.waiting.delete(msg.id); clearTimeout(w.timer);
        if (msg.error) w.fail(new Error(msg.error.message ?? "DevTools error")); else w.done(msg.result ?? {});
      } else if (msg.method) { try { this.onEvent(msg); } catch {} }
    };
    ws.onclose = () => {
      this.open = false;
      for (const w of this.waiting.values()) { clearTimeout(w.timer); w.fail(new Error("Edge ended.")); }
      this.waiting.clear();
      this.onClose();
    };
    ws.onerror = () => {};
  }
  send(method, params = {}, sessionId, timeout = 30000) {
    if (!this.open) return Promise.reject(new Error("Edge ended."));
    const id = this.next++;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(id); fail(new Error(`${method} took longer than ${timeout / 1000} s.`)); }, timeout);
      this.waiting.set(id, { done, fail, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

const HELD = "The person took this page over in Herdr (Take over) and is using it. Wait until they hand it back, then try again; don't work around it.";
const NO_PAGE = "You have no page open. Use `open` first.";

// A session: this server's connection to Edge, its browser context and its pages.
export class Session {
  constructor({ env = process.env, home = homedir() } = {}) {
    this.env = env; this.home = home;
    this.profile = `${home}\\.cache\\nebula-browser\\profile`;
    this.appHome = env.HERDR_APP_HOME || join(home, ".config", "herdr-app");
    this.agent = "An agent";
    this.wire = null; this.context = null; this.defaultContext = null;
    this.pages = new Map(); this.owners = new Map(); this.current = null;
    this.lost = null; this.terminalPane = undefined; this.said = new Set(); this.notes = [];
  }

  // Programs: herdr-app (the window) and hc (herdr-core).
  exec(cmd, args, timeout = 15000) {
    return new Promise((done) => execFile(cmd, args, { timeout, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) => done({ ok: !error, stdout: stdout ?? "", stderr: stderr ?? "" })));
  }
  async herdr(command, args) {
    const r = await this.exec("herdr-app", ["do", command, JSON.stringify(args)]);
    let out = null;
    try { out = JSON.parse(r.stdout); } catch {}
    if (this.env.NEBULA_BROWSER_DEBUG) process.stderr.write(`nebula-browser: ${command} ${JSON.stringify(args)} -> ${r.stdout.replace(/\s+/g, " ").trim() || r.stderr.trim()}\n`);
    if (!r.ok || out?.error) throw new Error(out?.error ?? (r.stderr.trim() || "Herdr's window didn't answer."));
    return out ?? {};
  }
  async herdrRead(what) {
    const r = await this.exec("herdr-app", [what]);
    try { return r.ok ? JSON.parse(r.stdout) : null; } catch { return null; }
  }

  // Edge ----------------------------------------------------------------------------------

  // The shared Edge's DevTools address, if it runs.
  async address() {
    let at = null;
    try { at = cdp.parsePort(readFileSync(`${this.profile}\\DevToolsActivePort`, "utf8")); } catch {}
    if (!at) return null;
    try {
      const r = await fetch(`http://127.0.0.1:${at.port}/json/version`, { signal: AbortSignal.timeout(1500) });
      const url = r.ok && (await r.json()).webSocketDebuggerUrl;
      return url ? { port: at.port, url } : null;
    } catch { return null; }
  }

  // Started the way a browser pane starts it (the same script, the same name), so the panes' rules
  // for ending Edge and deleting its profile hold for this one too.
  async startEdge() {
    const edge = cdp.edgePaths(this.home).find((p) => existsSync(cdp.manifestOf(p)));
    if (!edge) throw new Error("Microsoft Edge or Google Chrome is needed and wasn't found.");
    mkdirSync(join(this.appHome, cdp.SPACES), { recursive: true });
    writeFileSync(join(this.appHome, cdp.SCRIPT), cdp.edgeScript(edge, this.profile, this.appHome).join("\n"));
    for (let i = 0; i < 200; i++) {
      if (i % 10 === 0) await this.exec("hc", cdp.edgeRun(this.appHome));
      await sleep(100);
      const at = await this.address();
      if (at) return at;
    }
    throw new Error("Edge didn't start.");
  }

  async connect(start) {
    if (this.wire?.open) return true;
    let at = await this.address();
    if (!at) {
      if (!start) return false;
      at = await this.startEdge();
    }
    const wire = await Wire.open(at.url);
    wire.onEvent = (m) => this.event(m);
    wire.onClose = () => this.ended(wire);
    this.wire = wire; this.port = at.port; this.lost = null;
    await wire.send("Target.setDiscoverTargets", { discover: true });
    // The session's own context: its pages share cookies and storage with each other and with
    // nobody else, nothing of it is written to disk, and Edge drops it when this connection ends.
    try {
      this.defaultContext = (await wire.send("Target.getBrowserContexts")).defaultBrowserContextId ?? null;
      this.context = (await wire.send("Target.createBrowserContext", { disposeOnDetach: true })).browserContextId;
    } catch { this.context = null; }
    await this.sweep();
    return true;
  }

  // Edge is gone (Herdr quit, Edge crashed or was ended): so are the pages and what was signed in.
  ended(wire) {
    if (this.wire !== wire) return;
    this.wire = null; this.context = null;
    const pages = [...this.pages.values()];
    this.pages.clear(); this.owners.clear(); this.current = null;
    for (const p of pages) { this.forget(p); if (p.mine) this.closePane(p); }
    if (pages.some((p) => p.mine)) this.lost = "Edge ended (Herdr closed the browser, or it crashed). Your pages and what was signed in there are gone. `open` starts again.";
  }

  // The two files a page shares with its pane (see cdp.js): what the agent does, and the hold.
  file(target, hold = false) { return join(this.appHome, hold ? cdp.holdFile(target) : cdp.agentFile(target)); }
  touch(page, action) {
    try {
      mkdirSync(join(this.appHome, cdp.AGENTS), { recursive: true });
      writeFileSync(this.file(page.id), JSON.stringify({ agent: this.agent, at: Date.now(), action, pane: page.pane ?? undefined }));
      page.touched = true;
    } catch {}
  }
  forget(page) {
    if (page.touched) rmSync(this.file(page.id), { force: true });
    if (page.mine) rmSync(this.file(page.id, true), { force: true });
  }
  held(target) { return existsSync(this.file(target, true)); }

  // Files of pages that no longer exist (a session that was ended hard).
  async sweep() {
    try {
      const alive = new Set((await this.targets()).map((t) => t.targetId));
      const dir = join(this.appHome, cdp.AGENTS);
      for (const name of readdirSync(dir)) if (!alive.has(name.replace(/\.(json|hold)$/, ""))) rmSync(join(dir, name), { force: true });
    } catch {}
  }

  async targets() {
    return (await this.wire.send("Target.getTargets")).targetInfos ?? [];
  }
  who() { return { context: this.context, defaultContext: this.defaultContext, mine: new Set([...this.pages.values()].filter((p) => p.mine).map((p) => p.id)), spaces: this.spaceContexts() }; }
  // The contexts of Herdr's spaces, from the files the browser panes write (see cdp.js).
  spaceContexts() {
    const out = new Set(), dir = join(this.appHome, cdp.SPACES);
    try { for (const name of readdirSync(dir)) if (name.endsWith(".json")) { const c = cdp.contextId(readFileSync(join(dir, name), "utf8")); if (c) out.add(c); } } catch {}
    return out;
  }

  // Events --------------------------------------------------------------------------------

  event(msg) {
    const p = msg.params ?? {};
    if (!msg.sessionId) {
      if (msg.method === "Target.targetDestroyed") {
        const page = this.pages.get(p.targetId);
        if (page) this.gone(page, true);
      }
      // A window a page of this session opened (a link with target=_blank, window.open): there is
      // no pane for it, so it closes and its opener goes to that address instead, as in the pane.
      else if (msg.method === "Target.targetCreated" && p.targetInfo?.type === "page" && this.pages.get(p.targetInfo.openerId)?.mine && !this.pages.has(p.targetInfo.targetId)) {
        this.wire?.send("Target.closeTarget", { targetId: p.targetInfo.targetId }).catch(() => {});
      }
      return;
    }
    const page = this.owners.get(msg.sessionId);
    if (!page) return;
    const main = msg.sessionId === page.sessionId;
    switch (msg.method) {
      case "Target.attachedToTarget":
        if (p.targetInfo?.type === "iframe") {
          page.frames.set(p.targetInfo.targetId, { sessionId: p.sessionId, parent: msg.sessionId, frameId: p.targetInfo.targetId, n: ++page.frameCount });
          this.owners.set(p.sessionId, page);
          this.autoAttach(p.sessionId);
        }
        break;
      case "Target.detachedFromTarget":
        for (const [id, f] of page.frames) if (f.sessionId === p.sessionId) page.frames.delete(id);
        this.owners.delete(p.sessionId);
        break;
      // A new load: what the page before it still waited for no longer counts.
      case "Page.frameStartedLoading": if (main && p.frameId === page.id) { page.loaded = false; page.inflight.clear(); } break;
      // Both: a page that comes back from the back/forward cache fires no load event.
      case "Page.loadEventFired": if (main) page.loaded = true; break;
      case "Page.frameStoppedLoading": if (main && p.frameId === page.id) page.loaded = true; break;
      // A new page: what the old one's refs were called says nothing here.
      case "Page.frameNavigated": if (main && !p.frame?.parentId) { page.navs++; page.url = p.frame.url; page.known.clear(); } break;
      case "Page.windowOpen": if (main && page.mine && p.url) this.wire?.send("Page.navigate", { url: p.url }, page.sessionId).catch(() => {}); break;
      case "Page.javascriptDialogOpening":
        if (main) {
          this.log(page, "dialog", `${p.type}: ${p.message} (answered yes)`);
          this.wire?.send("Page.handleJavaScriptDialog", { accept: true }, page.sessionId).catch(() => {});
        }
        break;
      case "Runtime.consoleAPICalled": this.log(page, p.type, (p.args ?? []).map((a) => (a.value !== undefined ? (typeof a.value === "string" ? a.value : JSON.stringify(a.value)) : a.description ?? a.type)).join(" ")); break;
      case "Runtime.exceptionThrown": this.log(page, "exception", p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? "error"); break;
      case "Log.entryAdded": if (p.entry?.level === "error" || p.entry?.level === "warning") this.log(page, p.entry.level, `${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ""}`); break;
      case "Network.requestWillBeSent": page.inflight.set(p.requestId, Date.now()); page.netAt = Date.now(); break;
      case "Network.loadingFinished": case "Network.loadingFailed": page.inflight.delete(p.requestId); page.netAt = Date.now(); break;
    }
  }
  log(page, type, message) {
    page.console.push(`${type}: ${cut(clean(message), 500)}`);
    if (page.console.length > 200) page.console.shift();
  }

  // A page went away without this server closing it: the person closed its pane (Stop, the tab's ×).
  gone(page, byPerson) {
    this.pages.delete(page.id);
    for (const [s, p] of this.owners) if (p === page) this.owners.delete(s);
    this.forget(page);
    if (this.current === page.id) this.current = [...this.pages.values()].filter((p) => p.mine).pop()?.id ?? null;
    if (byPerson && page.mine) { this.said.add(handleOf(page.id)); this.closePane(page); }
  }

  // Frames in their own process (other sites) come as sessions of their own.
  autoAttach(sessionId) {
    const args = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };
    this.wire?.send("Target.setAutoAttach", { ...args, filter: [{ type: "iframe" }] }, sessionId)
      .catch(() => this.wire?.send("Target.setAutoAttach", args, sessionId)).catch(() => {});
  }

  async attach(targetId, mine) {
    const { sessionId } = await this.wire.send("Target.attachToTarget", { targetId, flatten: true });
    const page = { id: targetId, sessionId, mine, console: [], inflight: new Map(), netAt: 0, loaded: true, navs: 0, frames: new Map(), frameCount: 0, pane: null, tab: null, url: "", known: new Map() };
    this.pages.set(targetId, page); this.owners.set(sessionId, page);
    const on = (domain) => this.wire.send(`${domain}.enable`, {}, sessionId).catch(() => {});
    await Promise.all([on("Page"), on("Runtime"), on("Log"), on("Network")]);
    this.autoAttach(sessionId);
    return page;
  }

  // Pages ---------------------------------------------------------------------------------

  // The page a tool works on: the tab named, else the session's current page. `act`: a tool that
  // changes the page, which a page the person took over refuses.
  async page(args, act = null, own = false) {
    if (!(await this.connect(false))) throw new Error(this.lost ?? "The browser isn't running. Use `open` to open a page.");
    // Said once, before anything else happens: the person closed a page of this session.
    if (this.said.size) {
      const closed = [...this.said];
      this.said.clear();
      throw new Error(`The person closed your page (${closed.join(", ")}): they stopped you there. Don't open it again unless they ask.${this.current ? ` Your current page is now ${handleOf(this.current)}.` : ""}`);
    }
    let page;
    if (args?.tab) {
      const found = findTab(await this.targets(), args.tab);
      if (found.error) throw new Error(found.error);
      const owner = ownerOf(found.info, this.who());
      if (owner === "agent") throw new Error("That tab belongs to another agent's session.");
      if (own && owner !== "you") throw new Error("That tab is the person's: it is theirs to close.");
      page = this.pages.get(found.info.targetId) ?? await this.attach(found.info.targetId, owner === "you");
      if (page.mine) this.current = page.id;
    } else {
      page = this.pages.get(this.current);
      if (!page) throw new Error(this.lost ?? NO_PAGE);
    }
    if (act) {
      if (this.held(page.id)) throw new Error(HELD);
      this.touch(page, act);
    }
    return page;
  }
  send(page, method, params = {}, sessionId = page.sessionId, timeout) {
    return this.wire.send(method, params, sessionId, timeout);
  }
  async value(page, expression, sessionId = page.sessionId) {
    const r = await this.send(page, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  }
  // The agent's script. replMode lets it `await` at the top and declare `let x` again in the next
  // call, but it also hands back a promise the script returns (an async function called at once)
  // unawaited, which came out as {} and swallowed a rejection (measured with Edge). So the value
  // comes back as an object first: a promise is awaited, anything else is then read by value.
  async script(page, js) {
    const group = "nebula-evaluate";
    try {
      const r = await this.send(page, "Runtime.evaluate", { expression: js, objectGroup: group, awaitPromise: true, userGesture: true, replMode: true }, page.sessionId, 60000);
      if (r.exceptionDetails || !r.result?.objectId) return r;
      if (r.result.subtype === "promise") return await this.send(page, "Runtime.awaitPromise", { promiseObjectId: r.result.objectId, returnByValue: true }, page.sessionId, 60000);
      return await this.send(page, "Runtime.callFunctionOn", { objectId: r.result.objectId, functionDeclaration: "function () { return this; }", returnByValue: true }, page.sessionId, 60000);
    } finally {
      this.send(page, "Runtime.releaseObjectGroup", { objectGroup: group }).catch(() => {});
    }
  }
  async where(page) {
    const [title, url] = await this.value(page, "[document.title, location.href]").catch(() => ["", page.url]);
    return `${cut(clean(title) || "(no title)", 80)} — ${cut(url ?? "", 200)}`;
  }
  async until(test, timeout, step = 100) {
    const end = Date.now() + timeout;
    for (;;) {
      if (await test()) return true;
      if (Date.now() >= end || !this.wire?.open) return false;
      await sleep(step);
    }
  }
  // Loaded: Edge said so, or (once the page is another one than at `navs`) the document does.
  async loaded(page, navs) {
    if (page.loaded) return true;
    if (navs === undefined || page.navs === navs) return false;
    if ((await this.value(page, "document.readyState").catch(() => "")) === "complete") page.loaded = true;
    return page.loaded;
  }
  // After something that may load a page: a moment for it to start, then until it has loaded.
  async settle(page, navs, timeout = 10000) {
    await sleep(150);
    if (page.navs === navs && page.loaded) return "";
    const loaded = await this.until(() => this.loaded(page, navs), timeout);
    return this.pages.has(page.id) ? ` Now at ${await this.where(page)}${loaded ? "" : " (still loading)"}.` : "";
  }

  // The pane a page shows in. Beside the agent's terminal (to the right; a further page below the
  // page before it), without taking the keyboard from the terminal the person types in; outside a
  // Herdr terminal, or when that fails, a tab of its own that isn't brought to the front.
  async show(page, url) {
    const props = { id: `agent-${handleOf(page.id)}`, url, target: page.id, agent: this.agent };
    this.touch(page, "open");
    const before = [...this.pages.values()].filter((p) => p.mine && p.pane && p !== page).pop();
    if (this.terminalPane === undefined) this.terminalPane = paneOf(await this.herdrRead("ls"), this.env.HC_TERMINAL_ID);
    let made = null, where = "";
    for (const [pane, direction] of [[before?.pane, "down"], [this.terminalPane, "right"]]) {
      if (!pane || made) continue;
      const focus = (await this.herdrRead("status"))?.focused_pane;
      try { made = await this.herdr("pane.split", { direction, pane, mod: "nebula-browser", props }); } catch { continue; }
      where = "in a pane beside your terminal";
      // The split may take the keyboard: back to where it was, if that was the pane split.
      if (focus === pane && (await this.herdrRead("status"))?.focused_pane !== focus) await this.herdr("pane.focus", { pane }).catch(() => {});
    }
    if (!made?.pane) {
      made = await this.herdr("tab.new", { mod: "nebula-browser", props, name: `${this.agent} · Browser`, focus: false });
      where = "in a new Herdr tab";
    }
    page.pane = made.pane ?? null; page.tab = made.pane ? null : made.tab ?? null;
    this.touch(page, "open");
    return where;
  }
  // Runs without being waited for when Edge or the page went by itself.
  async closePane(page) {
    const { pane, tab } = page;
    page.pane = page.tab = null;
    if (pane) await this.herdr("pane.close", { pane }).catch(() => {});
    else if (tab) await this.herdr("tab.close", { id: tab }).catch(() => {});
  }

  // With its last page closed, the session lets go of Edge: the connection ends, Edge drops the
  // session's context (and what was signed in there), and Edge's own script ends Edge once no
  // space and no other agent uses it. Nothing here ends Edge.
  release() {
    if (!this.wire || [...this.pages.values()].some((p) => p.mine)) return;
    for (const p of [...this.pages.values()]) this.gone(p, false);
    const wire = this.wire;
    this.wire = null; this.context = null;
    wire.onClose = () => {};
    wire.close();
  }

  // The session ends: its pages and panes go; Edge drops the context with the connection.
  async end() {
    const mine = [...this.pages.values()];
    for (const p of mine) this.forget(p);
    if (this.wire?.open) await Promise.all(mine.filter((p) => p.mine).map((p) => this.wire.send("Target.closeTarget", { targetId: p.id }, undefined, 2000).catch(() => {})));
    await Promise.all(mine.filter((p) => p.mine).map((p) => this.closePane(p)));
    this.pages.clear();
    this.wire?.close();
  }

  // Elements ------------------------------------------------------------------------------

  // A ref -> the DevTools session its frame is in, and the element's id there.
  element(page, ref) {
    const r = parseRef(ref);
    if (!r) throw new Error(`"${ref}" isn't a ref. Refs come from \`snapshot\`, like e12.`);
    if (!r.frame) return { sessionId: page.sessionId, backendNodeId: r.node, frame: null };
    const frame = [...page.frames.values()].find((f) => f.n === r.frame);
    if (!frame) throw new Error(`${ref}: its frame is gone. Take a new snapshot.`);
    return { sessionId: frame.sessionId, backendNodeId: r.node, frame };
  }
  stale(ref, e) {
    return /detached|no node|could not find node|does not belong|node with given id/i.test(e?.message ?? "") ? new Error(`${ref} is gone: the page changed. Take a new snapshot.`) : e;
  }
  // The element a ref named is gone: the one element the page has now with the role and name the
  // snapshot gave that ref, or nothing (none, several, or a ref no snapshot of this page gave).
  async again(page, ref, error) {
    if (!/ is gone: /.test(error?.message ?? "")) return null;
    const r = parseRef(ref), key = r && `${r.frame ? `f${r.frame}` : ""}e${r.node}`;
    const want = key && page.known.get(key);
    if (!want?.name) return null;
    let found;
    try { found = refind((await this.tree(page, page.sessionId, undefined, "", { frames: 20 })).nodes, want).filter((x) => x !== key); } catch { return null; }
    if (found.length !== 1) return null;
    page.known.set(found[0], want);
    this.notes.push(` (${key} was gone; the page has one ${want.role} "${cut(want.name, 60)}", ${found[0]}, and that was used.)`);
    return found[0];
  }
  // Where a frame in its own process sits in the page: its element's content box in the frame above.
  async offset(page, frame) {
    if (!frame) return { x: 0, y: 0 };
    const owner = await this.send(page, "DOM.getFrameOwner", { frameId: frame.frameId }, frame.parent);
    const box = (await this.send(page, "DOM.getBoxModel", { backendNodeId: owner.backendNodeId }, frame.parent)).model.content;
    const above = await this.offset(page, [...page.frames.values()].find((f) => f.sessionId === frame.parent) ?? null);
    return { x: box[0] + above.x, y: box[1] + above.y };
  }
  // The middle of an element, in the page's viewport, scrolled into view first.
  async point(page, ref) {
    try { return await this.pointOf(page, ref); } catch (e) {
      const other = await this.again(page, ref, e);
      if (!other) throw e;
      return this.pointOf(page, other);
    }
  }
  async pointOf(page, ref) {
    const el = this.element(page, ref);
    try {
      await this.send(page, "DOM.scrollIntoViewIfNeeded", { backendNodeId: el.backendNodeId }, el.sessionId).catch((e) => { throw this.stale(ref, e); });
      const { quads } = await this.send(page, "DOM.getContentQuads", { backendNodeId: el.backendNodeId }, el.sessionId);
      if (!quads?.length) throw new Error(`${ref} isn't visible (hidden, or without a size).`);
      const q = quads[0], off = await this.offset(page, el.frame);
      return { x: Math.round((q[0] + q[2] + q[4] + q[6]) / 4 + off.x), y: Math.round((q[1] + q[3] + q[5] + q[7]) / 4 + off.y), el };
    } catch (e) { throw this.stale(ref, e); }
  }
  // A function run with the element as `this`.
  async on(page, ref, fn, ...args) {
    try { return await this.onElement(page, ref, fn, args); } catch (e) {
      const other = await this.again(page, ref, e);
      if (!other) throw e;
      return this.onElement(page, other, fn, args);
    }
  }
  async onElement(page, ref, fn, args) {
    const el = this.element(page, ref);
    try {
      const { object } = await this.send(page, "DOM.resolveNode", { backendNodeId: el.backendNodeId }, el.sessionId);
      // An element taken out of the page still answers: nothing done to it would show.
      const there = await this.send(page, "Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: "function () { return this.isConnected !== false; }", returnByValue: true }, el.sessionId);
      if (there.result?.value === false) throw new Error("Node is detached from document");
      const r = await this.send(page, "Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true, awaitPromise: true, userGesture: true }, el.sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return { value: r.result?.value, el };
    } catch (e) { throw this.stale(ref, e); }
  }
  async keys(page, events, sessionId = page.sessionId) {
    for (const ev of events) await this.send(page, "Input.dispatchKeyEvent", ev, sessionId);
  }

  // The accessibility tree of a frame, with the trees of the frames in it hung on their Iframe nodes.
  async tree(page, sessionId, frameId, prefix, budget) {
    const { nodes } = await this.send(page, "Accessibility.getFullAXTree", frameId ? { frameId } : {}, sessionId);
    for (const n of nodes) {
      if (n.ignored || !/^Iframe/.test(n.role?.value ?? "") || !n.backendDOMNodeId || budget.frames <= 0) continue;
      budget.frames--;
      try {
        const inner = (await this.send(page, "DOM.describeNode", { backendNodeId: n.backendDOMNodeId }, sessionId)).node?.frameId;
        if (!inner) continue;
        const own = page.frames.get(inner);
        n.frame = own ? await this.tree(page, own.sessionId, undefined, `f${own.n}`, budget) : await this.tree(page, sessionId, inner, prefix, budget);
      } catch {}
    }
    return { nodes, prefix };
  }

  // Tools ---------------------------------------------------------------------------------

  async call(name, a) {
    this.notes = [];
    const out = await this.run(name, a);
    return typeof out === "string" ? out + this.notes.join("") : out;
  }

  async run(name, a) {
    switch (name) {
      case "tabs": {
        if (!(await this.connect(false))) return this.lost ?? "The browser isn't running. No tabs; `open` opens a page.";
        const infos = await this.targets();
        return tabsText(infos, this.who(), this.current, new Set(infos.filter((t) => this.held(t.targetId)).map((t) => t.targetId)));
      }
      case "open": {
        const url = cdp.toUrl(a.url);
        if (!url) throw new Error("open needs a url.");
        await this.connect(true);
        // A window of its own, so it has a size before its pane has shown once (a pane in a tab that
        // isn't in front hasn't started yet); the pane sets the page to its own size when it does.
        const made = { url: "about:blank", ...(this.context ? { browserContextId: this.context } : {}) };
        const { targetId } = await this.wire.send("Target.createTarget", { ...made, newWindow: true, width: 1200, height: 800 }).catch(() => this.wire.send("Target.createTarget", made));
        const page = await this.attach(targetId, true);
        let where;
        try { where = await this.show(page, url); } catch (e) {
          this.gone(page, false);
          await this.wire?.send("Target.closeTarget", { targetId }).catch(() => {});
          this.release();
          throw new Error(`The page wasn't opened, because Herdr couldn't show it (${e?.message ?? e}). This browser only works from inside Herdr, where the person sees the page.`);
        }
        this.current = page.id; this.said.clear();
        const note = await this.go(page, url);
        return `Opened tab ${handleOf(page.id)} ${where}: ${note}${this.context ? "" : " (Edge gave this session no context of its own: the page shares the person's cookies.)"}`;
      }
      case "navigate": {
        const page = await this.page(a, "navigate");
        const to = String(a.to ?? "").trim();
        if (/^(back|forward)$/i.test(to)) {
          const h = await this.send(page, "Page.getNavigationHistory");
          const entry = h.entries?.[h.currentIndex + (/^back$/i.test(to) ? -1 : 1)];
          if (!entry) throw new Error(`There is nothing to go ${to.toLowerCase()} to.`);
          const navs = page.navs;
          await this.send(page, "Page.navigateToHistoryEntry", { entryId: entry.id });
          await this.until(() => page.navs !== navs, 3000);
          const loaded = await this.until(() => this.loaded(page, navs), 10000);
          return `At ${await this.where(page)}${loaded ? "" : " (still loading)"}`;
        }
        if (/^reload$/i.test(to)) {
          page.loaded = false;
          await this.send(page, "Page.reload");
          const loaded = await this.until(() => page.loaded, 15000);
          return `Reloaded ${await this.where(page)}${loaded ? "" : " (still loading)"}`;
        }
        const url = cdp.toUrl(to);
        if (!url) throw new Error("navigate needs `to`: a URL, or back, forward, reload.");
        return `At ${await this.go(page, url)}`;
      }
      case "snapshot": {
        const page = await this.page(a);
        let root = null, sessionId = page.sessionId, prefix = "";
        if (a.ref) {
          const el = this.element(page, a.ref);
          root = el.backendNodeId; sessionId = el.sessionId; prefix = el.frame ? `f${el.frame.n}` : "";
        }
        const tree = await this.tree(page, sessionId, undefined, prefix, { frames: 20 });
        const snap = snapshotText(tree.nodes, { prefix, interactive: Boolean(a.interactive), maxChars: Math.max(500, Math.min(60000, Number(a.max_chars) || 6000)), root });
        if (page.known.size > 20000) page.known.clear();
        for (const [ref, was] of snap.known) page.known.set(ref, was);
        if (a.ref && !snap.refs && snap.text.startsWith("(nothing")) throw new Error(`${a.ref} is gone: the page changed. Take a new snapshot.`);
        return `${await this.where(page)}${page.loaded ? "" : " (still loading)"}${this.held(page.id) ? "\n(The person has taken this page over: you can read it, not act on it.)" : ""}\n${snap.text}`;
      }
      case "click": {
        const page = await this.page(a, "click");
        const { x, y } = await this.point(page, a.ref);
        const navs = page.navs, count = a.double ? 2 : 1;
        await this.send(page, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        for (let i = 1; i <= count; i++) {
          await this.send(page, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: i });
          await this.send(page, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: i });
        }
        return `Clicked ${a.ref}.${await this.settle(page, navs)}`;
      }
      case "fill": {
        const page = await this.page(a, "fill");
        const value = String(a.text ?? "");
        // Typed in as text where the element takes it (the page sees real input events); set
        // directly where it doesn't (a date, a range, a colour).
        const { value: kind, el } = await this.on(page, a.ref, `function () {
          this.scrollIntoView({ block: "center" }); this.focus();
          if (this.tagName === "SELECT") return "select";
          if (this.isContentEditable) { document.getSelection().selectAllChildren(this); return "text"; }
          if (!("value" in this)) return "none";
          if (this.disabled || this.readOnly) return "locked";
          try { this.select(); return this.tagName === "TEXTAREA" || /^(text|search|url|tel|email|password|number|)$/.test(this.type) ? "text" : "set"; } catch { return "set"; }
        }`);
        if (kind === "none") throw new Error(`${a.ref} isn't a field: it takes no text.`);
        if (kind === "locked") throw new Error(`${a.ref} is disabled or read-only.`);
        if (kind === "select") throw new Error(`${a.ref} is a select: use \`select\`.`);
        const set = `function (v) {
          const proto = this.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(this, v);
          this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true }));
          return this.value;
        }`;
        if (kind === "text") {
          if (value) await this.send(page, "Input.insertText", { text: value }, el.sessionId);
          else await this.keys(page, keyEventsFor("Delete"), el.sessionId);
          const now = (await this.on(page, a.ref, `function () { return "value" in this ? this.value : null; }`)).value;
          if (now !== null && now !== value && now.replace(/\r/g, "") !== value.replace(/\r/g, "")) await this.on(page, a.ref, set, value);
        } else await this.on(page, a.ref, set, value);
        const navs = page.navs;
        if (a.submit) await this.keys(page, keyEventsFor("Enter"), el.sessionId);
        return `Filled ${a.ref}.${a.submit ? await this.settle(page, navs) : ""}`;
      }
      case "type": {
        const page = await this.page(a, "type");
        let sessionId = page.sessionId;
        if (a.ref) sessionId = (await this.on(page, a.ref, `function () { this.scrollIntoView({ block: "center" }); this.focus(); }`)).el.sessionId;
        const navs = page.navs;
        for (const ch of String(a.text ?? "")) {
          const events = ch === "\n" ? keyEventsFor("Enter") : cdp.keyEvents({ key: ch.toLowerCase(), key_char: ch, modifiers: {} });
          if (events) await this.keys(page, events, sessionId);
        }
        return `Typed ${[...String(a.text ?? "")].length} characters.${await this.settle(page, navs, 5000)}`;
      }
      case "press": {
        const page = await this.page(a, "press");
        const events = keyEventsFor(a.key);
        if (!events) throw new Error(`"${a.key}" isn't a key this knows. Keys: Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp/Down/Left/Right, Home, End, PageUp, PageDown, F1–F12, one character, with ctrl+, alt+, shift+ or meta+ before it.`);
        let sessionId = page.sessionId;
        if (a.ref) sessionId = (await this.on(page, a.ref, `function () { this.scrollIntoView({ block: "center" }); this.focus(); }`)).el.sessionId;
        const navs = page.navs;
        await this.keys(page, events, sessionId);
        return `Pressed ${a.key}.${await this.settle(page, navs)}`;
      }
      case "scroll": {
        const page = await this.page(a, "scroll");
        if (a.to) await this.value(page, `window.scrollTo(0, ${a.to === "top" ? "0" : "document.documentElement.scrollHeight"})`);
        else if (Number(a.by)) {
          const at = a.ref ? await this.point(page, a.ref) : await this.value(page, "({ x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 2) })");
          // In steps, as a wheel turns: headless Edge doesn't animate a scroll, and one jump of the
          // whole way is hard to follow for the person watching the pane.
          const by = Number(a.by), steps = Math.min(12, Math.max(1, Math.ceil(Math.abs(by) / 100)));
          for (let i = 0; i < steps; i++) {
            await this.send(page, "Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: Math.round(by * (i + 1) / steps) - Math.round(by * i / steps) });
            await sleep(16);
          }
          await sleep(120);
        } else if (a.ref) await this.point(page, a.ref);
        else throw new Error("scroll needs ref, by or to.");
        const s = await this.value(page, "({ y: Math.round(scrollY), h: innerHeight, all: document.documentElement.scrollHeight })");
        return `Scrolled: showing ${s.y}–${s.y + s.h} of ${s.all} px.`;
      }
      case "select": {
        const page = await this.page(a, "select");
        const { value } = await this.on(page, a.ref, `function (want) {
          if (this.tagName !== "SELECT") return { error: "not a select" };
          const norm = (s) => String(s).replace(/\\s+/g, " ").trim().toLowerCase(), w = norm(want);
          const options = [...this.options];
          const hit = options.find((o) => o.value === want) ?? options.find((o) => norm(o.label) === w) ?? options.find((o) => norm(o.label).includes(w));
          if (!hit) return { error: "no such option", options: options.slice(0, 30).map((o) => o.label) };
          if (hit.disabled) return { error: "that option is disabled" };
          this.focus(); this.value = hit.value;
          this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true }));
          return { label: hit.label };
        }`, String(a.value ?? ""));
        if (value?.error) throw new Error(`${a.ref}: ${value.error}${value.options ? `. Options: ${value.options.join(", ")}` : ""}.`);
        return `Selected "${value.label}".`;
      }
      case "wait": {
        const page = await this.page(a);
        const timeout = Math.max(100, Math.min(60000, Number(a.timeout_ms) || 10000)), started = Date.now();
        const tests = [];
        if (a.text) tests.push(["the text", () => this.value(page, `(document.body?.innerText ?? "").includes(${JSON.stringify(String(a.text))})`).catch(() => false)]);
        if (a.ref) tests.push([a.ref, async () => { const el = this.element(page, a.ref); try { return Boolean((await this.send(page, "DOM.getContentQuads", { backendNodeId: el.backendNodeId }, el.sessionId)).quads?.length); } catch { return false; } }]);
        if (a.load) tests.push(["the page to load", async () => page.loaded && (await this.value(page, "document.readyState").catch(() => "")) === "complete"]);
        // Idle: nothing asked of the network for half a second; a request older than 10 s (a stream) doesn't count.
        if (a.idle) tests.push(["the network to be idle", () => page.loaded && Date.now() - page.netAt > 500 && ![...page.inflight.values()].some((at) => Date.now() - at < 10000)]);
        if (!tests.length) {
          const ms = Math.max(0, Math.min(10000, Number(a.ms) || 1000));
          await sleep(ms);
          return `Waited ${ms} ms.`;
        }
        for (const [what, test] of tests) {
          if (!(await this.until(test, Math.max(0, timeout - (Date.now() - started)), 200))) throw new Error(`Waited ${timeout} ms for ${what}; it didn't come. Take a snapshot to see what the page shows.`);
        }
        return `Done after ${Date.now() - started} ms.`;
      }
      case "screenshot": {
        const page = await this.page(a);
        const params = { format: "jpeg", quality: 60 };
        if (a.ref) {
          const el = this.element(page, a.ref);
          await this.point(page, a.ref);
          const m = (await this.send(page, "DOM.getBoxModel", { backendNodeId: el.backendNodeId }, el.sessionId).catch((e) => { throw this.stale(a.ref, e); })).model;
          const off = await this.offset(page, el.frame), s = await this.value(page, "({ x: scrollX, y: scrollY })");
          params.clip = { x: m.border[0] + off.x + s.x, y: m.border[1] + off.y + s.y, width: Math.max(1, m.width), height: Math.max(1, m.height), scale: 1 };
        } else if (a.full) {
          const size = (await this.send(page, "Page.getLayoutMetrics")).cssContentSize;
          params.captureBeyondViewport = true;
          params.clip = { x: 0, y: 0, width: Math.min(size.width, 2000), height: Math.min(size.height, 8000), scale: 1 };
        }
        const shot = await this.send(page, "Page.captureScreenshot", params);
        return { content: [{ type: "image", data: shot.data, mimeType: "image/jpeg" }, { type: "text", text: await this.where(page) }] };
      }
      case "evaluate": {
        const page = await this.page(a, "evaluate");
        const r = await this.script(page, String(a.js ?? ""));
        if (r.exceptionDetails) throw new Error(cut(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "The script threw.", 2000));
        const v = r.result?.value;
        const out = v === undefined ? (r.result?.description ?? "undefined") : typeof v === "string" ? v : JSON.stringify(v, null, 1);
        return out.length > 8000 ? `${out.slice(0, 8000)}\n… ${out.length - 8000} more characters cut. Return less.` : out;
      }
      case "console": {
        const page = await this.page(a);
        const lines = page.console.slice(-50);
        const more = page.console.length - lines.length;
        if (a.clear) page.console.length = 0;
        return lines.length ? `${more > 0 ? `(${more} earlier messages left out)\n` : ""}${lines.join("\n")}` : "No console messages.";
      }
      case "close": {
        const page = await this.page(a, null, true);
        this.gone(page, false);
        await this.wire?.send("Target.closeTarget", { targetId: page.id }).catch(() => {});
        await this.closePane(page);
        this.release();
        return `Closed tab ${handleOf(page.id)}.${this.current ? ` Your current page is now ${handleOf(this.current)}.` : ""}`;
      }
    }
    throw new Error(`Unknown tool: ${name}`);
  }

  async go(page, url) {
    const navs = page.navs;
    page.loaded = false;
    const r = await this.send(page, "Page.navigate", { url });
    if (r.errorText && r.errorText !== "net::ERR_ABORTED") { page.loaded = true; throw new Error(`${url} didn't load: ${r.errorText}`); }
    const loaded = await this.until(() => this.loaded(page, navs), 15000);
    return `${await this.where(page)}${loaded ? "" : " (still loading)"}`;
  }
}

// The server ----------------------------------------------------------------------------------

function serve() {
  const session = new Session();
  const ctx = { platform: process.platform, init: (client) => { session.agent = agentName(client); }, call: (name, args) => session.call(name, args) };
  const write = (msg) => { if (msg) process.stdout.write(`${JSON.stringify(msg)}\n`); };
  // One tool call at a time: clicks and keys on a page have an order.
  let queue = Promise.resolve(), buffer = "", ending = false;
  const end = async () => {
    if (ending) return;
    ending = true;
    await Promise.race([queue.then(() => session.end()).catch(() => {}), sleep(6000)]);
    process.exit(0);
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    const { messages, rest } = frames(buffer + chunk);
    buffer = rest;
    for (const msg of messages) {
      if (msg?.method === "tools/call") queue = queue.then(() => handle(msg, ctx)).then(write, () => {});
      else handle(msg, ctx).then(write, () => {});
    }
  });
  process.stdin.on("end", end);
  process.on("SIGINT", end); process.on("SIGTERM", end); process.on("SIGHUP", end);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const what = process.argv[2];
  if (what === "install") install();
  else if (what === "uninstall") uninstall();
  else serve();
}
