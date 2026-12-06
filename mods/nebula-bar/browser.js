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
// headless, shown in a pane; a prototype) in a new tab. `id` keeps each tab's page its own.
export const panelTab = (id) => ({ mod: "nebula-browser", props: { id, url: HOME_PAGE }, name: "Browser" });
