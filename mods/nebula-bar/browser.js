// Whether BROWSER can start here: setsid, and ghostty and terminal-browser in the login shell's PATH.
export const BROWSER_CHECK = ["sh", "-c", 'command -v setsid >/dev/null && "${SHELL:-sh}" -lc "command -v ghostty && command -v terminal-browser" >/dev/null 2>&1'];
export const BROWSER = ["sh", "-c", 'setsid -f "${SHELL:-sh}" -lc "exec ghostty -e terminal-browser https://duckduckgo.com" >/dev/null 2>&1'];
