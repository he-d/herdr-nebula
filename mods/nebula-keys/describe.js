// Plain-English label and type for a key's action, and alt-1..alt-9 style runs folded into one row.

export const GROUPS = ["Spaces", "Tabs", "Panes", "Agents", "Terminal", "Dialogs", "Look", "Other"];

const DIRS = { left: "left", right: "right", up: "up", down: "down" };
const FIXED = {
  "nebula-dialog.rename-tab": ["Tabs", "Rename tab"], "nebula-dialog.rename-space": ["Spaces", "Rename space"],
  "nebula-close.tab": ["Tabs", "Close tab"], "nebula-close.pane": ["Panes", "Close pane"],
  "space.next": ["Spaces", "Next space"], "space.prev": ["Spaces", "Previous space"],
  "space.new": ["Spaces", "New space"], "space.rename": ["Spaces", "Rename space"],
  "tab.next": ["Tabs", "Next tab"], "tab.prev": ["Tabs", "Previous tab"],
  "tab.new": ["Tabs", "New tab"], "tab.close": ["Tabs", "Close tab"], "tab.rename": ["Tabs", "Rename tab"],
  "nebula-tabs.tab-next": ["Tabs", "Next running tab"],
  "nebula-tabs.tab-prev": ["Tabs", "Previous running tab"],
  "nebula-tabs.reopen": ["Tabs", "Reopen closed tab"],
  "pane.close": ["Panes", "Close pane"], "pane.zoom": ["Panes", "Zoom pane"],
  "agent.next": ["Agents", "Next agent"], "agent.prev": ["Agents", "Previous agent"],
  "terminal.open": ["Terminal", "New terminal"], "terminal.copy": ["Terminal", "Copy"],
  "terminal.paste": ["Terminal", "Paste"], "terminal.paste_image": ["Terminal", "Paste image"],
  "app.palette": ["Dialogs", "Command palette"], "app.settings": ["Dialogs", "Settings"], "app.help": ["Dialogs", "Help"],
  "layout.switch": ["Look", "Switch layout"], "nebula-bar.next-wallpaper": ["Look", "Next wallpaper"],
  "nebula-bar.quit": ["Other", "Quit (the black hole, then close the window)"],
  "nebula-bar.focus-spaces": ["Spaces", "Focus spaces list"], "nebula-bar.focus-agents": ["Agents", "Focus agents list"],
  "nebula-bar.focus-files": ["Other", "Files panel (again: close)"], "nebula-bar.focus-changes": ["Other", "Git changes panel (again: close)"],
  "nebula-bar.focus-devops": ["Other", "DevOps panel (again: close)"], "nebula-bar.focus-github": ["Other", "GitHub panel (again: close)"],
  "nebula-bar.files-wider": ["Look", "Widen files panel"], "nebula-bar.files-narrower": ["Look", "Narrow files panel"],
  "nebula-bar.files-width-reset": ["Look", "Reset files panel width"],
  "app.zoom_in": ["Look", "Zoom in"], "app.zoom_out": ["Look", "Zoom out"], "app.zoom_reset": ["Look", "Reset zoom"],
};
const DIALOG = { palette: "command palette", "mod-manager": "mod manager", keys: "keybindings", picker: "space picker" };

export function describe(action) {
  if (FIXED[action]) return { group: FIXED[action][0], label: FIXED[action][1] };
  const [cmd, arg = ""] = action.split(/:(.*)/s);
  if (cmd === "space.select") return { group: "Spaces", label: `Go to space ${arg}` };
  if (cmd === "tab.select") return { group: "Tabs", label: `Go to tab ${arg}` };
  if (cmd === "pane.go" && DIRS[arg]) return { group: "Panes", label: `Focus pane ${arg}` };
  if (cmd === "pane.swap" && DIRS[arg]) return { group: "Panes", label: `Swap pane ${arg}` };
  if (cmd === "pane.split" && DIRS[arg]) return { group: "Panes", label: `Split ${arg}` };
  if (cmd === "send") return { group: "Terminal", label: "Send keys" };
  if (cmd === "layout.toggle") return { group: "Look", label: `Show or hide ${arg}` };
  if (cmd === "mod.open") {
    const name = arg.replace(/^nebula-/, "");
    return { group: "Dialogs", label: `Open ${DIALOG[name] ?? name.replace(/-/g, " ")}` };
  }
  return { group: "Other", label: action };
}

// The filter. People type a key the way their keyboard or another app writes it: "alt+d",
// "Alt + D", "Strg+Shift+P", "⌘K", "ctrl-shift-p". Herdr writes "alt-d", with its own names
// for some keys (cmd and super are the same key, as are enter and return).
const MODIFIERS = {
  ctrl: "ctrl", control: "ctrl", ctl: "ctrl", strg: "ctrl", "⌃": "ctrl",
  alt: "alt", option: "alt", opt: "alt", "⌥": "alt",
  shift: "shift", umschalt: "shift", "⇧": "shift",
  super: "super", cmd: "super", command: "super", win: "super", windows: "super", "⌘": "super",
  fn: "fn",
};
const KEYS = {
  return: "enter", "↵": "enter", "⏎": "enter", esc: "escape", del: "delete", entf: "delete", ins: "insert", einfg: "insert",
  pgup: "pageup", pgdn: "pagedown", pgdown: "pagedown",
  "←": "left", "→": "right", "↑": "up", "↓": "down", leertaste: "space",
  plus: "+", minus: "-", comma: ",", period: ".", dot: ".", slash: "/",
};

// "ctrl-shift-p" -> ["ctrl", "shift", "p"]; "ctrl--" -> ["ctrl", "-"].
export const keyParts = (k) => (k.endsWith("--") ? [...k.slice(0, -2).split("-"), "-"] : k.split("-"));

const strokeOf = (parts) => {
  const mods = new Set(), rest = [];
  for (const p of parts) (MODIFIERS[p] ? mods.add(MODIFIERS[p]) : rest.push(KEYS[p] ?? p));
  return { mods, key: rest.join("-") };
};

// A query that names a key ("alt+d", "ctrl shift", "⌘k", "shift-f2"): its modifiers and its key
// ("" while only modifiers are typed). Null when it reads as words ("zoom", "go to tab").
export function parseKeyQuery(query) {
  const q = String(query ?? "").trim().toLowerCase().replace(/[⌃⌥⇧⌘]/g, (s) => ` ${s} `).trim();
  if (!q) return null;
  let parts;
  if (q.includes("+")) {
    // "ctrl++" is ctrl and the plus key; a trailing "+" means more is coming.
    parts = q.replace(/\+\+$/, "+plus").split("+").flatMap((p) => p.trim().split(/\s+/)).filter(Boolean);
  } else if (/\s/.test(q)) parts = q.split(/\s+/);
  else parts = keyParts(q).filter(Boolean);
  const last = parts[parts.length - 1];
  const mods = parts.slice(0, MODIFIERS[last] ? parts.length : -1);
  if (!mods.length || mods.some((p) => !MODIFIERS[p])) return null;
  return strokeOf(parts);
}

// Whether a binding (`keys` as Herdr writes them, maybe a sequence "ctrl-k ctrl-s") is the key the
// query names: the same modifiers and key, or, with only modifiers typed, at least those.
function keyMatches(keys, wanted) {
  return keys.split(" ").some((stroke) => {
    const { mods, key } = strokeOf(keyParts(stroke.toLowerCase()));
    if (![...wanted.mods].every((m) => mods.has(m))) return false;
    if (!wanted.key) return true;
    return mods.size === wanted.mods.size && (key === wanted.key || (wanted.key.length > 1 && key.startsWith(wanted.key)));
  });
}

// Whether a key row (with describe()'s label and group) matches what was typed.
export function matches(k, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  const key = parseKeyQuery(q);
  if (key && keyMatches(k.keys, key)) return true;
  // A key query reads the keys whole: "alt-d" is not part of "ctrl-alt-down". Words that only look
  // like one ("command palette") still find labels.
  return [key ? null : k.keys, k.action, k.label, k.group].some((v) => String(v ?? "").toLowerCase().includes(q));
}

// alt-1 tab.select:1 ... alt-9 tab.select:9 -> one row "alt-1…9", "tab.select:1…9".
export function fold(list) {
  const out = [];
  for (const k of list) {
    const km = k.keys.match(/^(.*-)(\d)$/), am = k.action.match(/^(.*:)(\d)$/);
    const last = out[out.length - 1];
    if (km && am && km[2] === am[2] && last?.run && last.keyBase === km[1] && last.actBase === am[1] && last.to + 1 === +km[2]) {
      last.to = +km[2];
      last.keys = `${km[1]}${last.from}…${last.to}`;
      last.action = `${am[1]}${last.from}…${last.to}`;
      continue;
    }
    out.push(km && am && km[2] === am[2]
      ? { ...k, run: true, keyBase: km[1], actBase: am[1], from: +km[2], to: +km[2] }
      : k);
  }
  return out;
}
