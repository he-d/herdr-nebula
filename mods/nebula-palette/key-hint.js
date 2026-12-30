// Generated from ui/key-hint.js. Edit that source, then run npm run sync-ui.
// The key to show for an action, in a tooltip or beside a palette entry.
//
// `bound` is keys() ({ section, keys, action }), `action` "pane.zoom" or "pane.split:right".
// This layout's own section comes before the global one, because it wins while the layout
// shows; a global key the layout binds to something else does not count. On Windows a key
// without the Windows key comes first where there is one: Windows keeps most Win+ keys for
// itself (Win+F opens the Feedback Hub, Win+W the widgets, Win+V the clipboard history), so
// they never reach Herdr. Null when nothing is bound.
export function keyHint(bound, action, { layout = "", platform = "" } = {}) {
  const here = `layout:${layout}`;
  const own = (bound ?? []).filter((b) => b.section === here);
  const taken = new Set(own.map((b) => b.keys));
  const found = [
    ...own.filter((b) => b.action === action),
    ...(bound ?? []).filter((b) => b.section === "global" && b.action === action && !taken.has(b.keys)),
  ].map((b) => b.keys);
  if (platform === "windows") {
    // Else any other section's (terminal.copy is ctrl-shift-c in `terminal`).
    const elsewhere = (bound ?? []).find((b) => b.action === action && b.section !== here && b.section !== "global" && !windowsKey(b.keys));
    return found.find((k) => !windowsKey(k)) ?? elsewhere?.keys ?? found[0] ?? null;
  }
  return found[0] ?? null;
}

// "super-f", "win-f", "cmd-shift-k": a key held with the Windows key.
export function windowsKey(keys) {
  return /(^|-)(super|win|windows|cmd|command)-/.test(keys);
}

// Whether Windows keeps the key for itself, so Herdr never sees it: the Windows key with a letter
// or digit (Win+F the Feedback Hub, Win+W the widgets, Win+V the clipboard history, Win+K cast,
// Win+C Copilot; Windows has one for nearly every letter), with space (the keyboard language),
// tab or an arrow. Win+Enter is not among them.
export function windowsTakes(keys) {
  if (!windowsKey(keys) || keys.includes(" ")) return false;
  const last = keys.endsWith("--") ? "-" : keys.split("-").pop();
  return /^([a-z0-9]|space|tab|left|right|up|down)$/.test(last);
}

// For the keys list on Windows: a key Windows keeps, what to say beside it ("Windows takes it ·
// ctrl-shift-z") and in its tooltip; null for a key that reaches Herdr. `binding` is one of
// keys(); the other key comes from its own section first, then as keyHint finds it.
export function windowKeyNote(bound, binding, layout = "") {
  if (!windowsTakes(binding.keys)) return null;
  const same = (bound ?? []).find((b) => b.section === binding.section && b.action === binding.action && !windowsKey(b.keys))?.keys;
  const other = same ?? keyHint(bound, binding.action, { layout, platform: "windows" });
  const name = winName(binding.keys);
  if (other && !windowsKey(other)) return { note: `Windows takes it · ${other}`, tip: `Windows keeps ${name} for itself, so it never reaches Herdr. ${other} does the same.` };
  return { note: "Windows takes it", tip: `Windows keeps ${name} for itself, so it never reaches Herdr. The palette runs it.` };
}

// "super-shift-space" -> "Win+Shift+Space".
function winName(keys) {
  const parts = keys.endsWith("--") ? [...keys.slice(0, -2).split("-"), "-"] : keys.split("-");
  return parts.map((p) => (/^(super|win|windows|cmd|command)$/.test(p) ? "Win" : p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join("+");
}
