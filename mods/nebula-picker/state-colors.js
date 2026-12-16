// Generated from ui/state-colors.js. Edit that source, then run npm run sync-ui.
// An agent's state as a colour, the same everywhere it shows: the agents' planets, the spaces list,
// the tab strip and the pane headers. A question in the theme's violet (ANSI 5), done in its
// bright green (ANSI 10), working and idle as the theme says. A theme without ANSI colours keeps
// its own blocked and done. No imports, so the tests can load it in Node.
export function statusColor(t, status) {
  if (status === "blocked") return t.ansi5 ?? t.blocked;
  if (status === "done") return t.ansi10 ?? t.done;
  if (status === "working") return t.working;
  return t.idle ?? t.dim;
}
