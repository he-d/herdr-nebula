# Changelog

All notable changes to herdr-nebula are listed here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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

[Unreleased]: https://github.com/he-d/herdr-nebula/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/he-d/herdr-nebula/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/he-d/herdr-nebula/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/he-d/herdr-nebula/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/he-d/herdr-nebula/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/he-d/herdr-nebula/releases/tag/v1.0.0
