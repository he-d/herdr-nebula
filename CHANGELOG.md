# Changelog

All notable changes to herdr-nebula are listed here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.5.0] - 2026-12-30

### Added

- Claude's own sub-agents in the agents' universe: an optional Claude Code hook (`node hooks/claude-subagents.mjs install`) labels Claude's terminal while each of its Agent tool's sub-agents runs, and the universe draws them as planets round Claude's star. Herdr itself only sees sub-agents started with `hc run`.
- Agents as a universe: the orbit button in the agents' header, `v` there, or the palette's "Agents as a universe or a list" shows the agents as stars instead of a list, after [Agent Universe](https://github.com/he-d/agent-universe). Each agent is a star in its program's colour, its sub-agents planets going round it; each machine's stars sit in a ring of their own, and all of it turns slowly counterclockwise. Idle, a star breathes; working, it is a black hole with a turning disk; with a question it swells, big and bright, rings go out from it and "Needs you" shows at the top; done, it goes supernova and keeps a green ring until you look. New agents light up, ended ones fade, new sub-agents come out of their star and go back in when they end. A click goes to the agent, a right-click shows its menu. The choice is kept; the folded sidebar keeps the list. Every motion that repeats is Herdr's own animation; the view itself redraws once a second.

### Changed

- Pane headers: the close button is at the right end, where a window has it (the zoom button was), and every header button says on hover what it does and its key, e.g. "Close this pane (ctrl-shift-x)".
- The palette and those tooltips name, on Windows, a key without the Windows key where there is one, since Windows keeps most Win+ keys for itself: zoom shows `ctrl-shift-z` (Herdr's own, it always worked) instead of `super-f`, which opens the Feedback Hub there. The keys list dims, on Windows, a key Windows keeps for itself (the Windows key with a letter, digit, space, tab or arrow) and names the key that does the same, e.g. "Windows takes it · ctrl-shift-z"; copy and paste name Herdr's `ctrl-shift-c`/`ctrl-shift-v`.

### Removed

- The black hole wallpaper (`2-black-hole.png`). The galaxy stays; pictures of your own in `~/.config/herdr-app/backgrounds/nebula/` take turns with it through "Next wallpaper". An update deletes the old file, and if it was shown, the galaxy takes its place.

### Fixed

- "Next wallpaper" on Windows: it listed the wallpapers with `ls`, which Windows doesn't have, so it did nothing.
- System notifications on Windows (Settings → Alerts → Notifications → System) no longer come seconds after the sound. Finding Herdr in the Start menu took 2–3 s and was forgotten at every start of Herdr and every layout update; it is kept now (`data/nebula-toast/windows-app.txt`). The script is a file now (`data/nebula-toast/notify.ps1`) instead of `-EncodedCommand`, whose start took about 2 s more for each note on some computers. A note takes about 0.6 s, PowerShell starting.

## [1.4.1] - 2026-12-21

### Changed

- Text selected with the mouse in a terminal: when you let go, "Copied to clipboard" shows for a moment and the highlight goes, as in the herdr TUI. Herdr copied it but left it highlighted and said nothing. A double click (a word) or a triple click (a line) counts too; a selection made from the keyboard stays. The note stays in Herdr's corner even with Settings → Alerts → Notifications → System, and with Herdr's `"copy_on_select": false` nothing changes: the selection stays and isn't copied.
- Usage: only `‹` and `›` switch to another subscription. A click anywhere on the block did too; now it reads the shown one again. In the collapsed sidebar, which has no room for the arrows, a click still goes to the next one.

### Fixed

- Browser on Windows: `Ctrl+V` pastes the text on the Windows clipboard, and `Ctrl+C`/`Ctrl+X` put what you selected on the page there (headless Edge kept a clipboard of its own). A password field's text isn't copied.
- Browser on Windows: characters typed with AltGr (`@`, `{`, `[`, `\`, `€` on a German keyboard) reach the page; they were taken for Ctrl+Alt shortcuts and dropped.
- Browser on Windows: signing in through Microsoft's sign-in page (`login.microsoftonline.com`, e.g. for Business Central) no longer ends Edge, and with it every browser tab and agent page, right after the sign-in page (after the second factor). Edge's offer to switch profiles crashed in the pages' contexts; it is off now (`msGuidedSwitchAllowed`, `msWebAuthNavigationListener`).
- Browser for agents: `evaluate` waits for a promise the script returns (an async function called at once), as its description says, and reports when it fails; it answered `{}` before. Run `node mcp/nebula-browser.mjs install` again to get it: layout updates don't touch the server.

## [1.4.0] - 2026-12-16

### Added

- Files: a search next to the FILES label finds any file or folder below the folder shown by a few of its letters in order (`barmain` → `mods/nebula-bar/main.js`), names first. `/` in the tree goes there; `↑`/`↓` choose, `Enter` opens, `Esc` clears. It searches what Git lists in a repository and otherwise the first 20,000 files, without `node_modules`, `.git` and hidden folders.
- Files: `alt-+` (`alt-=`) and `alt--` while Files has the keyboard make the side panel 80px wider or narrower (280 to 900px), `alt-0` brings back 475px; also in the palette as "Widen files panel", "Narrow files panel" and "Reset files panel width".
- Usage: Antigravity (`agy usage`), Z.ai's GLM Coding Plan, Kimi Code, Moonshot (balance), Meta's Muse Code (`muse usage`) and Grok (`grok usage`) next to Claude and ChatGPT. Only the providers this computer has appear (the CLI installed and signed in, or the key set), and `‹ ›` only with more than one. `agy` is asked with its auto-update off: its updater, which any run starts every 15 minutes, opens a terminal window on Windows.
- The terminal's right-click menu starts with Paste, showing its key (`ctrl-v` on Windows).
- Notifications can go to the system: Settings → Alerts → Notifications → System posts them to Windows' notification center (as Herdr), macOS' Notification Center (`osascript`) or a Linux desktop's (`notify-send`), so they show while Herdr is in the background. In Herdr, the corner of the window, stays the default. Send a test tries the choice and says why the system refused, if it did; a notification the system won't take shows in Herdr's corner.
- Files: a Markdown file (`.md`, `.markdown`, `.mdown`, `.mkd`) opens rendered. `Preview | Code` in the header, or `v`, switches to the source and back; the choice is kept for every Markdown file and after a restart. Web links open in the browser, links to other files in the folder open them in Files, and front matter shows as a code block. Pictures show only from web addresses: Herdr's renderer doesn't load files from disk.
- Windows: an agent can use the built-in browser. `node mcp/nebula-browser.mjs install` registers an MCP server with Claude Code (user scope) with 15 tools: list tabs, open, navigate, snapshot (the page as short text with refs), click, fill, type, press, scroll, select, wait, screenshot, evaluate, console, close. A page the agent opens shows in a browser pane beside its terminal; a line over the page says who uses it, with Take over (the agent waits while you sign in) and Stop. The agent's pages keep their own cookies and storage, in memory only, until its session ends. Your tabs are listed to it and touched only when it names one. An element the page has made anew since the snapshot is found again by its role and name, when exactly one fits. On Linux and macOS the tools answer that the browser isn't available there.
- Browser on Windows: the browser tabs of a space share their sign-ins and no other space has them. They last until the space closes (not only until its last browser tab does) and across a restart of Herdr: Edge now ends 15 s after Herdr is gone, or when no space and no agent uses it.
- Browser on Windows: Settings → Privacy → Keep sign-ins (off at first) keeps each space signed in after a quit or a reboot, until the space closes. Its cookies are saved encrypted for your Windows account (DPAPI); other site storage is not kept.
- Browser on Windows: Settings → Privacy → Remember visited pages (off at first) keeps addresses and titles and offers them under the address bar while you type; Clear history empties the list.
- Browser on Windows: the palette's "Clear browser data of this space" removes the shown space's cookies, cache, site storage and kept sign-ins; its tabs stay and load again.
- `alt-i` opens the GitHub panel and gives it the keyboard; again, while it has the keyboard, closes it (as `alt-d` does for DevOps). It had no key.
- Settings → Updates: a herdr-nebula row below Herdr's own, with the version, when the layout last looked for a newer one, and Check now to look right away instead of waiting for the 6-hour check (`nebula-bar.check-update`). A newer version there has Open Mods to apply it.

### Changed

- Browser on Windows: Edge's disk cache is limited to 100 MB.
- Spaces, tabs, pane headers and the picker show a question in violet and done in green, as the agents' planets do (they were red and blue).
- The agents list no longer fades to half strength while something else has the keyboard, so its planets read at a glance. The spaces list and the side panel still fade.
- A tab or pane header with Neovim in it shows Neovim's logo in its colours instead of a grey glyph.

### Fixed

- Browser on Windows: scrolling quickly (a free-spinning wheel, a touchpad) froze the page's picture: the pane's connection to Edge ended. Wheel events now go to Edge one at a time, added up while it is busy. Scrolling shows about 15 pictures a second instead of about 12.
- Windows: a shell's tab was named after its whole folder path, and a PowerShell tab and its pane header after the program's path (`C:\Program Files\WindowsApps\Microsoft.PowerShell…\pwsh.exe`). Now they show the folder's name, `~` for the home folder.
- The keys list found nothing for a key typed as `alt+d`: it compared the text as written, and Herdr writes `alt-d`. It now reads `+`, `-` and spaces between the parts, any order of modifiers, other names (`Strg`, `option`, `cmd`/`win`/`super`, `return`, `esc`) and macOS' ⌘⌥⌃⇧, and matches the whole key: `alt+d` no longer lists `ctrl-alt-d` or `alt-down`.
- Notifications cut a long message to one line; they now show it whole and scroll when it doesn't fit, as Herdr's own toast does now.
- The tab strip started `python3` every 10 seconds, for reopening a closed tab exactly, also on Windows and macOS where that scan can't work (it reads Linux's `/proc`). On Windows without Python this ran the Microsoft Store's `python3` placeholder each time, and on macOS without the developer tools `python3` can ask to install them. Now only a Linux machine with `python3` is scanned; another machine is asked once, and this computer on Windows or macOS not at all. Reopening there restores a row of panes, as before.

## [1.3.0] - 2026-12-10

### Added

- Agents as planets: each agent in the agents list is a glowing planet in its program's colour (Claude Code orange, Codex blue, Pi pink, others yellow) with the program's icon on it. Working, a moon circles it and its clouds turn; a question, a violet ring pulses; done, a green ring; idle, dim and still. They replace the program icons and status dots; "Needs you" is violet now and the "done" header green.
- Agents: a name of your own for an agent: double-click its row, `r` in the agents list, or its new right-click menu (Rename, Pin to the top). It is Herdr's name for the agent's pane; the agent and its session keep theirs. Terminal panes' right-click menus have Rename too.
- Copy on select in the panels: text selected with the mouse in the Files preview or a work item (DevOps, GitHub) is copied when you let go, as in the terminal. Herdr's `copy_on_select: false` switches it off.
- Usage: `‹` and `›` next to the reset time switch between the signed-in subscriptions (`nebula-usage.prev` is new).

### Changed

- Spaces keep their order: an agent's activity no longer moves its space to the top. A worktree's space still sits under its checkout's.

### Fixed

- Windows: the agents list, the top bar, tabs and pane headers showed a folder as its whole path (`C:\Users\…`) instead of its name; pane headers now shorten the home folder to `~` there too.

## [1.2.1] - 2026-12-07

### Changed

- Updating herdr-nebula from Mod Manager shows a spinner while it runs and then the version it updated to (or why it failed), with no extra confirmation. The update copies the mods before it writes the layout that names them, and leaves the layout file alone when nothing in it changed (a write reloads it).

### Fixed

- Mod Manager on Windows: the list stayed empty with "could not list the mods: find …: FIND: Parameterformat falsch" (Windows' `find` searches text). Listing, installing, updating and removing mods now work there too, and Open folder and Open repo use Explorer and the default browser.

## [1.2.0] - 2026-12-06

### Added

- DevOps and GitHub: an `All` switch in the project line (or `a`) lists yours from every project of every organization you belong to (DevOps) or every repository (GitHub), also outside a repository. Each panel remembers it.
- A subscription usage block above Prefs and Keys: Claude's current session and weekly (all models) usage, or ChatGPT's (Codex) windows, for the focused agent's provider; a click switches. Settings → Panels switches it off.

- Claude sessions come back after a reboot or crash: an optional Claude Code hook (`node hooks/claude-resume.mjs install`) reports `claude --resume <session>` to Herdr's terminal over OSC 7577, and herdr-core runs it there when it brings the terminal back. A normal quit leaves a plain shell. Linux, macOS and Windows.

- Files: `Open ▾` in the header opens the folder in Explorer/Finder or the open file with its default app (a file that app would run is shown in Explorer instead), and its menu opens it in an installed editor: VS Code, Cursor, Windsurf, Zed, Sublime Text, JetBrains IDEs, Emacs, Notepad++, Notepad, TextEdit, gedit, Mousepad, or Neovim, Vim and Helix in a new tab. Keys `o` and `shift-o`. Editors are looked for once per start in the background; Settings → Panels hides the ones you don't want.

### Changed

- Subscription usage: the bars go from green through yellow to red with the usage, in the theme's colors.
- The browser button opens a new tab instead of a Ghostty window: terminal-browser on Linux and macOS (only it is needed now, found also when only an interactive shell has it in PATH), and on Windows `nebula-browser`, a prototype that shows a headless Edge's page in the tab. Nothing of the browsing stays. Closing the last browser tab, or quitting Herdr, ends Edge and deletes its whole profile (cookies, history, cache, site storage). A closed tab forgets its address.

## [1.1.0] - 2026-12-03

### Added

- The closing effect also plays when you close the space you are looking at (after confirming); then the whole space closes. Another space still closes at once, and Settings → Look → Closing effect switches it off with the rest.

## [1.0.0] - 2026-12-03

### Added

- First version: the `nebula` layout, its mods (`mods/nebula-*`), wallpapers, theme, keys and tests, as described in README.md.
- Changes: stage and unstage each file with its box, Stage all and Unstage all next to Stash; tooltips on Wrap, Graph and Commit.
- Changes: discard every change to one file (undo arrow on the hovered or open row), after a confirm.
- Updates on Windows too: the layout's update check and apply copy with PowerShell where there is no `sh`.
- Changes: a pull request button right of Push. It pushes what isn't pushed yet and opens the create page on GitHub or Azure DevOps (from `origin`) for the current branch.
- Changes keys: `space` stages or unstages the shown file, `r` discards its changes (after the confirm), `c` goes to the commit message.
- Changes: `Split` shows the diff side by side when the diff is at least 760px wide, otherwise in one column.

### Changed

- Changes: the sync row's buttons have Kanagawa colours instead of grey: Fetch orange, Pull blue, Push green, PR violet, Stage/Unstage aqua, Stash/Pop yellow; the stage boxes are aqua too.
- Changes: Commit commits only the staged files when there are any; with nothing staged it still commits every change.

### Fixed

- The discard confirm took no keyboard, so only the mouse worked. It is now a `nebula-dialog` confirm: `d` or `Enter` discards, `c` or `Esc` cancels (D and C underlined), and the keyboard goes back to Changes.
- Changes was slow where starting a process is slow (Windows with a virus scanner): a refresh ran seven git calls one after another (about 5 s measured), staging waited for it, and keys pressed meanwhile were dropped. Now a refresh is three calls side by side (about 1 s), the box changes at once, staging keys queue, and the view polls every 5 s only while shown (instead of every 10 s, hidden or not).
- Opening Files, Changes, DevOps or GitHub with the mouse left the keyboard in the terminal; now it goes to the panel, as with the section keys, and back to the terminal when the panel is closed.
- Changes: `j`/`k`, arrows and `g`/`G` move through the files (they did nothing).
- Files on Windows: folders whose path has a space or an apostrophe failed to list ("path not found"), and names with umlauts or other non-ASCII characters came out garbled.

[Unreleased]: https://github.com/he-d/herdr-nebula/compare/v1.5.0...HEAD
[1.5.0]: https://github.com/he-d/herdr-nebula/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/he-d/herdr-nebula/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/he-d/herdr-nebula/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/he-d/herdr-nebula/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/he-d/herdr-nebula/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/he-d/herdr-nebula/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/he-d/herdr-nebula/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/he-d/herdr-nebula/releases/tag/v1.0.0
