<div align="center">

# herdr-nebula

**A calm, rounded [Herdr](https://herdr.dev) layout in Kanagawa colors, floating over a spiral galaxy.**

[Features](#features) · [Install](#install) · [Shortcuts](#shortcuts) · [What is inside](#what-is-inside) · [Development](#development) · [Credits](#credits-and-licenses)

![herdr-nebula in Herdr](preview.png)

</div>

Your terminals and coding agents sit in rounded tiles over a spiral galaxy. The section you work in is lit; every other section fades, so you always see where the keyboard is. Spaces, agents, files, Git changes and DevOps work items each have their own key, and one palette (`ctrl-shift-p`) reaches everything the layout can do. Files can be edited in place.

## Features

- **Rounded tiles.** Sidebar, tab strip, panes, side panel, dialogs, menus, buttons and badges all have rounded corners.
- **Focus you can see.** Panes other than the selected one are veiled. The spaces list, agents list and the side panel (Files, Changes, DevOps, GitHub) fade to half strength unless they hold the keyboard.
- **A key for every section.** `alt-s` spaces, `alt-a` agents, `alt-f` files, `alt-g` Git changes, `alt-d` DevOps. Pressed again while that panel has the keyboard, `alt-f`, `alt-g` and `alt-d` close it. Inside a section: `j`/`k` or arrows move, `Enter` opens, `Esc` goes back to the terminal.
- **Pane movement on `alt-h/j/k/l`.** Bound by the layout itself, so it works even if your global keys differ.
- **One palette for everything.** `ctrl-shift-p` lists Herdr's commands plus the layout's own: focus a section, edit or save a file, toggle panels, next wallpaper, keybindings, settings, mods, reopen a closed tab, quit.
- **Edit files in the Files panel.** Open a file, press `Edit` (or `e`), save with `ctrl-s` (`cmd-s` on macOS). A save only goes through if the file on disk is still the one you opened; otherwise you choose Reload or Overwrite.
- **Open in your editor.** `Open ▾` in the Files header opens the folder Files shows (the focused terminal's) in Explorer or Finder, or the open file with its default app; a file that app would run (`.js`, `.bat`, `.exe` on Windows and the like) is shown in Explorer instead. The `▾` lists the editors found on your computer: VS Code, Cursor, Windsurf, Zed, Sublime Text, the JetBrains IDEs, Emacs, Notepad++, Notepad, TextEdit, gedit, Mousepad, and Neovim, Vim and Helix, which open in a new tab of the space. A file opens in its project (VS Code, Zed and IntelliJ get the folder and the file). Files looks for them once per start, in the background; Settings (`ctrl-,`) → Panels switches off the ones you don't want listed. In a space on another machine only the terminal editors are offered.
- **Kanagawa colors, galaxy wallpaper.** Two generated wallpapers: a blue and violet spiral galaxy (default) and a black hole with yellow stars. The palette's "Next wallpaper" cycles them, whatever theme you pick in Settings (`ctrl-,`). The terminals are see-through (`terminal_opacity` in `layouts/nebula.json`), so the wallpaper shows behind your text.
- **A black hole to leave by.** Closing the window with the top bar's × (or the palette's Quit) sets the wallpaper's galaxy turning counterclockwise; it drifts to the middle, collapses into a black hole with a glowing disk, and every piece of text on screen spirals into it, shrinking and glowing red at the edge, before a last flash and the dark (1.5 s). Closing the tab you are looking at (`ctrl-shift-w` or its ×) plays a shorter one in the tab's area that takes only that tab's text (1 s); so does closing the space you are looking at (its × in the sidebar, its menu or the palette's Close space, after you confirm), and then the whole space closes. Any key or click skips it and closes at once. Settings (`ctrl-,`) → Look → Closing effect switches it off.
- **Stage what you commit.** In Changes each file has a box: click it to stage the file (a check), click again to unstage it; a dash means partly staged (staged from a terminal). `+` and `−` next to Stash stage or unstage everything. The pull request button right of Push pushes what isn't pushed yet and opens GitHub's or Azure DevOps' "create pull request" page for your branch (whichever hosts `origin`), where you add the title, reviewers and work items; on the default branch it asks you to make a branch first. The undo arrow at the end of the hovered (or open) row discards every change to that file, staged or not, after a red confirm; an untracked or new file is deleted. Commit takes the staged files; with nothing staged it commits every change. `Wrap` wraps long diff lines instead of cutting them off. `Split` shows the diff side by side (removed lines left, added right) once the diff is at least 760px wide: drag the side panel wider (up to 900px); narrower, it stays in one column until there is room.
- **Files and Changes side by side.** Both buttons sit at the right end of the tab strip, as in Herdr's own layout; a click opens the panel with the keyboard in it, as the section keys do, and closing it gives the keyboard back to the terminal; outside a Git repository Changes says so.
- **Azure DevOps work items.** The DevOps button next to Changes lists your open work items (assigned to whoever ran `az login`; New, Active, Waiting, Reopen, Specify / Estimate) changed in the last 30 days, newest first, of the project the focused folder's repository belongs to: organization and project come from its Azure Repos remote, nothing to set up. A click shows the item below the list: description, repro steps, acceptance criteria and comments. A double-click or `Enter` opens it in the browser, `Open` the project's Recently updated page. The `All` switch (or `a`) lists yours from every project of every organization you belong to instead, also outside a repository. Sign-in is the Azure CLI's (`az login`).
- **GitHub issues and pull requests.** The GitHub button does the same for a repository with a github.com remote: your open issues and pull requests (assigned to whoever ran `gh auth login`) updated in the last 30 days, with their text and comments below the list; `All` (or `a`) lists them from every repository. Sign-in is the GitHub CLI's.
- **Spaces stay put.** The spaces list keeps its order: an agent starting, finishing or asking something never moves its space. Drag a space to move it. A worktree's space sits under its repository's space.
- **Agents as planets.** Each agent in the list is a small glowing planet: its colour and the icon on it say which program it is (Claude Code orange, Codex blue, Pi pink, others yellow). While it works, a moon circles it and its clouds turn; when it has a question, a violet ring pulses around it; when it is done, a green ring stays until you look; idle, it is dim and still. Click a planet with sub-agents to fold them.
- **Name your agents.** Double-click an agent in the list (or press `r` there, or right-click → Rename) to give it a name of your own, such as "reviewer". The name is only Herdr's: the agent and its session keep theirs. Empty goes back to the usual name.
- **Select to copy.** Text you select with the mouse in the Files preview or in a work item is on the clipboard when you let go, as in the terminal. Herdr's `"copy_on_select": false` in `settings.json` switches both off.
- **Subscription usage.** Above Prefs and Keys the sidebar shows how much of your plan is used: for Claude the current session and the week over all models (as Claude Code's `/usage`), for ChatGPT the windows Codex's `/status` shows. It follows the focused agent (Claude Code → Claude, Codex → ChatGPT); `‹` and `›` next to the reset time (or a click on the block) switch to the other one. It reads the agents' own logins, nothing to set up. These are the providers' internal usage calls, the ones their apps use: they may change without notice.
- **Only the panels you use.** Settings (`ctrl-,`) → Panels switches the DevOps and GitHub buttons and the usage block on or off; all are on until you switch one off.
- **A browser in a tab.** The globe in the top bar opens a web page in a new tab of the space. On Linux and macOS that is [terminal-browser](https://terminal-browser.com/) (it draws pages into the terminal and knows Herdr), shown where it's installed. On Windows, where terminal-browser needs WSL, it is a prototype: Microsoft Edge runs hidden in the background and the tab shows its page as a picture, with back, forward, reload, an address bar (an address, or words to search DuckDuckGo) and a button to open the page in your own browser. Clicks, scrolling and typing reach the page; the picture follows up to 30 times a second right after you click, scroll or type, and up to 5 times a second on a page that moves by itself. `F5`/`Ctrl+R` reload (`Ctrl+F5` without the cache), `Ctrl+L`/`F6` go to the address bar. No video, no input methods, no clipboard; one page per tab. It keeps nothing: closing the last browser tab or quitting Herdr deletes cookies, history and cache.
- **Claude comes back after a restart.** An optional Claude Code hook (`hooks/claude-resume.mjs`, see [Install](#install)) tells Herdr's terminal which session runs in it. After a reboot or crash the terminal starts `claude --resume <that session>` in the session's folder by itself. A normal quit leaves a plain shell, as before.
- **Also on board:** agents with live status, reopen a closed tab (`ctrl-alt-shift-t`), Git changes with diff, staging, branches and commit, the full commit graph, a mod manager.

## Install

Ask your agent in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/he-d/herdr-nebula
```

The agent copies `layouts/nebula.json`, the `mods/nebula-*` folders, `themes/` and `backgrounds/nebula/` into `~/.config/herdr-app` and merges `keys.json`. Your own layout stays; `ctrl-shift-l` switches between layouts.

**Claude sessions after a restart.** From a clone of this repository (needs Node):

```sh
node hooks/claude-resume.mjs install
```

This copies the hook to `~/.claude/hooks/nebula-claude-resume.mjs` and adds it to `SessionStart` in `~/.claude/settings.json`; your other settings and hooks stay. Claude sessions started from then on are resumed after a reboot or crash, in the same tab. `node hooks/claude-resume.mjs uninstall` takes it out again. Outside Herdr's terminals the hook does nothing. Layout updates don't touch it: run `install` again to update it.

**Updates.** The layout looks for a newer version of this repository's `main` 10 seconds after Herdr starts and then every 6 hours, on Linux, macOS and Windows. A new one puts a dot on Mods in the sidebar; Mod Manager (`ctrl-shift-m`) shows it, and its Update applies it: a spinner while it runs (a few seconds), then the version it updated to. New keys are added and the keys you changed stay yours; the layout file is only replaced when the update changed it, and then your wallpaper, theme and title bar choice stay. What changed is in [CHANGELOG.md](CHANGELOG.md). Right after installing, the first check offers an update too, because the layout doesn't know yet which version it has; applying it copies nothing that is already the same and remembers the version.

> [!NOTE]
> Some mods use the network, run programs or read files outside their folder:
> - `nebula-spaces`, `nebula-files` and `nebula-changes` run `git` in your folders; the commit graph also runs `find`. `nebula-files` lists folders with PowerShell on Windows and `sh` elsewhere, and writes a file only when you save it. Once per start it looks for editors (one PowerShell run on Windows, `sh` elsewhere: names on PATH and the usual install folders), and it starts the editor, Explorer/Finder or default app you pick, without waiting for it.
> - `nebula-bar` asks the login shell once (with `sh`, then an interactive one) where `terminal-browser` is and only then shows its browser button, which opens it in a new tab; on Windows the button is always there and opens `nebula-browser`. For updates it keeps a clone of this repository's `main` in `~/.cache/herdr-nebula` (`git fetch` from github.com) and copies what changed into `~/.config/herdr-app` (with `sh`, or PowerShell on Windows), only when you apply an update.
> - `nebula-devops` runs `git remote -v` in the focused folder and `az account get-access-token` (Azure CLI), and sends that token only to `dev.azure.com` (work item types, work items, comments) `vssps.dev.azure.com` (names of people mentioned in comments) and, with `All`, `app.vssps.visualstudio.com` (your profile and organizations). The token and the work items stay in memory; work item type colors are cached in the mod's `localStorage`. It opens links with the system browser.
> - `nebula-github` runs `git remote -v` in the focused folder and `gh api` (GitHub CLI) to search your issues and pull requests in that repository (with `All`, in every repository) and read their comments; `gh` signs the calls in, the mod never sees a token. Nothing is stored. It opens links with the system browser.
> - `nebula-usage` reads Claude Code's login (`~/.claude/.credentials.json`; on macOS the keychain item `Claude Code-credentials`) and Codex's (`~/.codex/auth.json`), and sends each token only to its own provider: `api.anthropic.com` (Claude usage) and `chatgpt.com` (ChatGPT usage). Without an answer from ChatGPT it reads the last numbers Codex wrote into `~/.codex/sessions`. Tokens and numbers stay in memory and logins are never renewed; it remembers only which provider it showed (`localStorage`) and the lines it shows (shared state, for the closing effect).
> - `nebula-browser` (Windows) starts Microsoft Edge (else Chrome) headless through `hc run`, with its own profile in `~/.cache/nebula-browser/profile`, and talks to it over its DevTools port on `127.0.0.1`. It writes the page's pictures to `~/.config/herdr-app/data/nebula-browser/frames/` (the last few, deleted as new ones come) and remembers each tab's address in `localStorage`. Nothing of the browsing stays. Closing the last browser tab or quitting Herdr ends Edge, and a PowerShell script deletes the whole profile: cookies, history, cache and site storage. With it goes `~/.cache/nebula-browser` itself. A closed tab also forgets its address and its pictures. Each Edge starts with an empty profile, and an open tab whose Edge went away starts it again. It opens a page in your browser with the system's URL handler when you ask.
> - `nebula-blackhole` (the closing effect) runs `hc get` and `hc read` on the terminals of the tab you see, and `hc connect` through `cmd` or `sh` to read how that tab is split. The text it reads is drawn once and kept only in memory: nothing is written or sent anywhere.
> - `nebula-changes` opens the create-pull-request page of your repository's host (GitHub or Azure DevOps) in the system browser when you press its pull request button, after a `git push`.
> - `nebula-mod-manager` searches GitHub (`gh` or the public API) and runs `git`, `gh` and `herdr-app check` when you install a mod. It lists, copies and removes mod folders under `~/.config/herdr-app` with `sh`, `cp`, `rm` and `mkdir` (on Windows with PowerShell), and downloads into `~/.config/herdr-app/.mod-manager-cache` (deleted after the review; what a closed panel left behind goes once it is an hour old).
> - The Claude hook (`hooks/claude-resume.mjs`, only if you install it) runs when a Claude session starts. It reads which processes it runs under, to find Claude's process: `/proc` on Linux, `ps` on macOS, and on Windows one PowerShell run (`Get-CimInstance Win32_Process`). Then it writes one escape sequence to Claude's terminal: `claude --resume <session id>`, the session's folder, and a SHA-256 signature made with the terminal's `OSC7577_TOKEN`. On Windows the same PowerShell run attaches to Claude's console to write it, because Claude starts hooks in a hidden console of their own. Nothing is sent over the network, and nothing is written to disk apart from what herdr-core keeps.

## Shortcuts

Every key that works while the nebula layout is shown. **Nebula** keys come from this repository's `keys.json` (`layout:nebula`) and win over Herdr's own; **Herdr** keys are Herdr's own defaults on Windows, from its `keys.json` (yours may differ if you changed them). `super-k` shows the keys that are live right now. `super` is the Windows key; most `super-*` keys never reach Herdr on Windows, see [Windows](#windows).

### Sections and side panels

| Key | Action | From |
| --- | --- | --- |
| `alt-s` | Focus the spaces list | Nebula |
| `alt-a` | Focus the agents list (shows the sidebar if it's hidden) | Nebula |
| `alt-f` | Open Files and focus it; again, while it has the keyboard: close the panel | Nebula |
| `alt-g` | Open Git changes and focus it; again: close the panel | Nebula |
| `alt-d` | Open DevOps work items and focus it; again: close the panel | Nebula |
| `Esc` | In a section: give the keyboard back to the terminal | Nebula |
| `ctrl-shift-b` | Show or hide the sidebar | Herdr |
| `super-shift-space` | Show or hide the top bar | Nebula |

GitHub has no key of its own: the palette's "Focus GitHub issues and pull requests" opens it.

### Panes

| Key | Action | From |
| --- | --- | --- |
| `alt-h` / `alt-j` / `alt-k` / `alt-l` | Move to the pane left / down / up / right | Nebula |
| `alt-shift-h` / `alt-shift-j` / `alt-shift-k` / `alt-shift-l` | Swap the pane with its neighbour left / down / up / right | Herdr |
| `alt-enter` / `ctrl-shift-o` | Split the pane: new terminal to the right | Nebula / Herdr |
| `alt-shift-enter` / `ctrl-shift-e` | Split the pane: new terminal below | Nebula / Herdr |
| `super-return` | New terminal | Nebula |
| `super-f` / `ctrl-shift-z` | Zoom the pane, again to unzoom | Nebula / Herdr |
| `super-w` / `ctrl-shift-x` | Close the pane | Nebula |

### Tabs

| Key | Action | From |
| --- | --- | --- |
| `ctrl-shift-t` | New tab | Herdr |
| `alt-1` … `alt-9` / `ctrl-1` … `ctrl-9` | Go to tab 1 to 9 | Nebula / Herdr |
| `alt-left` / `alt-right` | Previous / next tab | Nebula |
| `ctrl-shift-tab` / `ctrl-tab`, `ctrl-pageup` / `ctrl-pagedown`, `alt-[` / `alt-]` | Previous / next tab | Herdr |
| `alt-shift-left` / `alt-shift-right` | Previous / next tab with a working or blocked agent | Nebula |
| `ctrl-shift-w` | Close the tab (the one on screen: after the black hole took its text; any key or click skips that) | Nebula |
| `ctrl-alt-shift-t` | Reopen the last closed tab | Nebula |
| `f2` | Rename the tab | Nebula |

### Spaces and agents

| Key | Action | From |
| --- | --- | --- |
| `ctrl-shift-n` | New space | Herdr |
| `alt-up` / `alt-down` | Previous / next space | Nebula |
| `ctrl-shift-pageup` / `ctrl-shift-pagedown` | Previous / next space | Herdr |
| `alt-shift-up` / `alt-shift-down` | Previous / next agent | Nebula |
| `ctrl-shift-k` | Go to a space or tab by name | Nebula |
| `shift-f2` | Rename the space | Nebula |

### In a terminal

| Key | Action | From |
| --- | --- | --- |
| `ctrl-shift-c` / `ctrl-insert` / `super-c` | Copy the selection | Herdr / Herdr / Nebula |
| `ctrl-shift-v` / `shift-insert` / `super-v` | Paste | Herdr / Herdr / Nebula |
| `ctrl-v` | Paste an image (on Windows: clipboard text too) | Herdr |
| `ctrl-shift-f` | Find in the terminal and its history | Herdr |
| `ctrl-left` / `ctrl-right` | Word left / right in the shell | Herdr |
| `ctrl-backspace` | Delete the word left of the cursor | Herdr |

### App

| Key | Action | From |
| --- | --- | --- |
| `ctrl-shift-p` | Command palette: every command, the layout's own included | Nebula |
| `super-k` / `ctrl-shift-/` | Show every key | Nebula |
| `ctrl-,` | Nebula settings: look, panels, machines, alerts, updates, privacy | Nebula |
| `ctrl-shift-m` | Mod manager | Nebula |
| `ctrl-shift-l` | Switch to the next layout | Herdr |
| `ctrl-+` / `ctrl-=` / `ctrl--` / `ctrl-0` | Zoom in / in / out / reset | Herdr |
| `ctrl-s` (`cmd-s`) | Save the file being edited in Files | Nebula |
| `ctrl-alt-shift-escape` | Way out: sets the shown layout and `keys.json` aside and goes back to Herdr's `main` layout (can't be rebound) | Herdr |

### Inside a focused section

| Section | Keys |
| --- | --- |
| Spaces, agents | `j`/`k` or `↑`/`↓` move, `g`/`G` first/last, `Enter` switches, `Esc` back to the terminal; in agents `r` renames the agent |
| Files (tree) | `j`/`k` move, `Enter` opens a file or folds a folder, `l`/`→` unfolds, `h`/`←` folds or goes to the parent, `e` edits, `o` opens the folder in Explorer (Finder), `shift-o` the Open in menu, `Esc` back to the terminal |
| Files (file) | `e` edits, `o` opens the file with its default app (or shows it in Explorer when that app would run it), `shift-o` the Open in menu, `Esc` or `h` back to the tree |
| Files (editing) | `ctrl-s` saves, `Esc` stops editing (twice to drop unsaved changes) |
| Changes | `j`/`k` or `↑`/`↓` move through the files and show each diff, `g`/`G` first/last, `space` stages or unstages the shown file, `r` asks to discard its changes (`d` or `Enter` discards, `c` or `Esc` cancels, as the underlined letters say; then you are back in Changes), `c` goes to the commit message, `Esc` leaves the commit message, then goes back to the terminal |
| Browser (Windows) | `F5`/`Ctrl+R` reload, `Ctrl+F5`/`Shift+F5` without the cache, `Ctrl+L`/`F6` the address bar (text selected), `Enter` there goes; every other key goes to the page |
| DevOps, GitHub | `j`/`k` (or a click) select an item and show it below the list, `g`/`G` first/last, `Enter` (or a double-click) opens it in the browser, `x` closes the detail, `o` opens the list in the browser, `a` switches All (every project or repository) on or off, `r` refreshes, `Esc` back to the terminal. Drag the line between list and detail to resize. |

Quitting has no key: the top bar's × and the palette's "Quit" play the black hole and then close the window. `alt-f4` and the taskbar close it at once, without the effect.

The layout binds no `terminal` keys, so Ctrl+arrow word movement in your shell stays as it is. `alt-a`, `alt-s`, `alt-f`, `alt-g`, `alt-d` and `alt-h/j/k/l` are taken from terminal programs while the layout is shown: in PowerShell `alt-a` selects a command argument and `alt-d` deletes the next word; in Claude Code `alt-f` moves a word forward (`ctrl-right` still does) and `alt-d` deletes the next word.

### Windows

- Many `super-*` keys (Win+K, Win+W, Win+F, Win+C, Win+V) are taken by Windows; every action is in the palette (`ctrl-shift-p`).
- Reopening a closed tab restores a row of panes; exact splits and agent resume need Linux (`/proc`, `python3`).
- The browser button (globe) opens the `nebula-browser` prototype in a new tab (Edge in the background, see Features); terminal-browser runs on Windows only inside WSL.

## What is inside

| Path | Contents |
| --- | --- |
| `layouts/nebula.json` | The layout: tile tree, radius, veil, theme, wallpaper |
| `layouts/nebula.svg` | The picture Herdr's settings show for the layout |
| `mods/nebula-*` | One folder per mod, each installable on its own |
| `themes/kanagawa.json` | The Kanagawa color theme (default) |
| `backgrounds/nebula/` | The two generated wallpapers: `1-spiral-galaxy.png` and `2-black-hole.png` |
| `keys.json` | The layout keys (`layout:nebula`) and the editor's save key (`mod:nebula-files`) |
| `hooks/claude-resume.mjs` | The optional Claude Code hook that brings Claude sessions back after a restart (`install`, `uninstall`) |
| `scripts/generate-backgrounds.mjs` | Renders the two space wallpapers (no dependencies) |
| `scripts/generate-blackhole-sprites.mjs` | Renders the closing effect's pictures into `mods/nebula-blackhole/` (same generator) |
| `RECIPE.md` | The brief an agent can rebuild the layout from |

## Development

See [`DEVELOPMENT.md`](DEVELOPMENT.md).

## Credits and licenses

- Layout, mods and tests: derived from [herdr-omarchy](https://github.com/shafiqimtiaz/herdr-omarchy) (MIT); its license text is part of [`LICENSE`](LICENSE).
- Kanagawa colors: [kanagawa.nvim](https://github.com/rebelot/kanagawa.nvim) by Tommaso Laurenzi, MIT.
- `nebula-tabs` and icons adapted from Herdr's shipped mods: Apache-2.0, see `mods/nebula-tabs/NOTICE` and `mods/nebula-tabs/LICENSE-APACHE`.
- Commit graph: from rabeeh-ta/herdr-git-graph, MIT, see `mods/nebula-changes/graph/LICENSE`. Icons: Lucide (`graph/icons/LICENSE-lucide.txt`), Charmed (`CHARMED-LICENSE.md`), globe (`mods/nebula-bar/LICENSE-globe`).
- Galaxy and black hole wallpapers and the closing effect's pictures: generated by `scripts/generate-backgrounds.mjs` and `scripts/generate-blackhole-sprites.mjs`, under this repository's license.
