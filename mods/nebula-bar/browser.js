export const HOME_PAGE = "https://duckduckgo.com";

// Linux and macOS: terminal-browser draws pages into the terminal it runs in (Kitty graphics, which
// Herdr shows) and knows Herdr, so it opens in a new tab of the space; no other terminal needed.
// Where it is: the login shell's PATH, else an interactive shell's (installers often add their
// folder in .bashrc or .zshrc only). Prints its path; fails when there is none.
export const BROWSER_FIND = ["sh", "-c",
  'for f in -lc -lic; do p=$("${SHELL:-sh}" "$f" "command -v terminal-browser" 2>/dev/null </dev/null | tail -n 1); ' +
  'case "$p" in /*) printf "%s" "$p"; exit 0;; esac; done; exit 1'];
export const browserTab = (path) => ({ argv: [path, "open", HOME_PAGE], name: "Browser" });

// Windows: terminal-browser runs there only inside WSL, so the button opens nebula-browser (Edge,
// headless, shown in a pane; a prototype) in a new tab. `id` keeps each tab's page its own;
// `space` is the space the tab is made in, whose browser tabs share their sign-ins.
export const panelTab = (id, space) => ({ mod: "nebula-browser", props: { id, url: HOME_PAGE, ...(space ? { space } : {}) }, name: "Browser", ...(space ? { space } : {}) });

// The palette's Clear browser data, for one space: nebula-browser's files for it. Writing `ask`
// makes Edge's script (nebula-browser's cdp.js, the same paths) drop the space's context, with its
// cookies, cache and site storage; the space's browser tabs then open their pages again in a new
// one. `signins` is what Keep sign-ins saved for the space.
const safe = (space) => String(space ?? "").replace(/[^\w-]/g, "");
export const clearFiles = (space) => ({
  context: `data/nebula-browser/spaces/${safe(space)}.json`,
  ask: `data/nebula-browser/spaces/${safe(space)}.clear`,
  signins: `data/nebula-browser/signins/${safe(space)}.bin`,
});
