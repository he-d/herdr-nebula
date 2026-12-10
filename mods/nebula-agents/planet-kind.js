// What an agent's planet shows, without Herdr: which program it is (its colour and mark) and the
// colour of each state. No imports, so the tests can load it in Node.

// Kanagawa colours that say nothing about a state: violet (a question) and green (done) are the
// states', so no program gets those.
export const PLANET_COLORS = {
  claude: "#ffa066", // surimiOrange
  codex: "#7fb4ca", // springBlue
  pi: "#d27e99", // sakuraPink
  other: "#e6c384", // carpYellow
};

// "claude", "codex", "pi" or "other", from the program table's key, the agent's report or its name.
export function planetKind(agent) {
  const words = [agent?.program?.key, agent?.app, agent?.program?.name].map((w) => String(w ?? "").toLowerCase());
  if (words.some((w) => w.includes("claude"))) return "claude";
  if (words.some((w) => w.includes("codex"))) return "codex";
  if (words.some((w) => w === "pi" || w === "oh-my-pi" || w.startsWith("pi-"))) return "pi";
  return "other";
}

// A question in the theme's violet (ANSI 5), done in its bright green (ANSI 10); working and idle
// as the theme says.
export function stateColor(t, status) {
  if (status === "blocked") return t.ansi5 ?? t.blocked;
  if (status === "done") return t.ansi10 ?? t.done;
  if (status === "working") return t.working;
  return t.idle ?? t.dim;
}
