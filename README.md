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
- **Kanagawa colors, galaxy wallpaper.** Two generated wallpapers: a blue and violet spiral galaxy (default) and a black hole with yellow stars. The palette's "Next wallpaper" cycles them, whatever theme you pick in Settings (`ctrl-,`). The terminals are see-through (`terminal_opacity` in `layouts/nebula.json`), so the wallpaper shows behind your text.
- **A black hole to leave by.** Closing the window with the top bar's × (or the palette's Quit) sets the wallpaper's galaxy turning counterclockwise; it drifts to the middle, collapses into a black hole with a glowing disk, and every piece of text on screen spirals into it, shrinking and glowing red at the edge, before a last flash and the dark (1.5 s). Closing the tab you are looking at (`ctrl-shift-w` or its ×) plays a shorter one in the tab's area that takes only that tab's text (1 s); so does closing the space you are looking at (its × in the sidebar, its menu or the palette's Close space, after you confirm), and then the whole space closes. Any key or click skips it and closes at once. Settings (`ctrl-,`) → Look → Closing effect switches it off.
- **Stage what you commit.** In Changes each file has a box: click it to stage the file (a check), click again to unstage it; a dash means partly staged (staged from a terminal). `+` and `−` next to Stash stage or unstage everything. The pull request button right of Push pushes what isn't pushed yet and opens GitHub's or Azure DevOps' "create pull request" page for your branch (whichever hosts `origin`), where you add the title, reviewers and work items; on the default branch it asks you to make a branch first. The undo arrow at the end of the hovered (or open) row discards every change to that file, staged or not, after a red confirm; an untracked or new file is deleted. Commit takes the staged files; with nothing staged it commits every change. `Wrap` wraps long diff lines instead of cutting them off. `Split` shows the diff side by side (removed lines left, added right) once the diff is at least 760px wide: drag the side panel wider (up to 900px); narrower, it stays in one column until there is room.
- **Files and Changes side by side.** Both buttons sit at the right end of the tab strip, as in Herdr's own layout; a click opens the panel with the keyboard in it, as the section keys do, and closing it gives the keyboard back to the terminal; outside a Git repository Changes says so.
- **Azure DevOps work items.** The DevOps button next to Changes lists your open work items (assigned to whoever ran `az login`; New, Active, Waiting, Reopen, Specify / Estimate) changed in the last 30 days, newest first, of the project the focused folder's repository belongs to: organization and project come from its Azure Repos remote, nothing to set up. A click shows the item below the list: description, repro steps, acceptance criteria and comments. A double-click or `Enter` opens it in the browser, `Open` the project's Recently updated page. Sign-in is the Azure CLI's (`az login`).
- **GitHub issues and pull requests.** The GitHub button does the same for a repository with a github.com remote: your open issues and pull requests (assigned to whoever ran `gh auth login`) updated in the last 30 days, with their text and comments below the list. Sign-in is the GitHub CLI's.
- **Only the panels you use.** Settings (`ctrl-,`) → Panels switches the DevOps and GitHub buttons on or off; both are on until you switch one off.
- **Also on board:** agents with live status, reopen a closed tab (`ctrl-alt-shift-t`), Git changes with diff, staging, branches and commit, the full commit graph, a mod manager.

## Install

Ask your agent in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/he-d/herdr-nebula
```

The agent copies `layouts/nebula.json`, the `mods/nebula-*` folders, `themes/` and `backgrounds/nebula/` into `~/.config/herdr-app` and merges `keys.json`. Your own layout stays; `ctrl-shift-l` switches between layouts.

**Updates.** The layout looks for a newer version of this repository's `main` 10 seconds after Herdr starts and then every 6 hours, on Linux, macOS and Windows. A new one puts a dot on Mods in the sidebar; Mod Manager (`ctrl-shift-m`) shows it, and its Update applies it. New keys are added and the keys you changed stay yours; the layout file is only replaced when the update changed it, and then your wallpaper, theme and title bar choice stay. What changed is in [CHANGELOG.md](CHANGELOG.md). Right after installing, the first check offers an update too, because the layout doesn't know yet which version it has; applying it copies nothing that is already the same and remembers the version.

> [!NOTE]
> Some mods use the network, run programs or read files outside their folder:
> - `nebula-spaces`, `nebula-files` and `nebula-changes` run `git` in your folders; the commit graph also runs `find`. `nebula-files` lists folders with PowerShell on Windows and `sh` elsewhere, and writes a file only when you save it.
> - `nebula-bar` checks once with `sh` whether `setsid`, `ghostty` and `terminal-browser` are there (not on Windows) and only then shows its browser button, which starts Ghostty with `terminal-browser`. For updates it keeps a clone of this repository's `main` in `~/.cache/herdr-nebula` (`git fetch` from github.com) and copies what changed into `~/.config/herdr-app` (with `sh`, or PowerShell on Windows), only when you apply an update.
> - `nebula-devops` runs `git remote -v` in the focused folder and `az account get-access-token` (Azure CLI), and sends that token only to `dev.azure.com` (work item types, work items, comments) and `vssps.dev.azure.com` (names of people mentioned in comments). The token and the work items stay in memory; work item type colors are cached in the mod's `localStorage`. It opens links with the system browser.
> - `nebula-github` runs `git remote -v` in the focused folder and `gh api` (GitHub CLI) to search your issues and pull requests in that repository and read their comments; `gh` signs the calls in, the mod never sees a token. Nothing is stored. It opens links with the system browser.
> - `nebula-blackhole` (the closing effect) runs `hc get` and `hc read` on the terminals of the tab you see, and `hc connect` through `cmd` or `sh` to read how that tab is split. The text it reads is drawn once and kept only in memory: nothing is written or sent anywhere.
> - `nebula-changes` opens the create-pull-request page of your repository's host (GitHub or Azure DevOps) in the system browser when you press its pull request button, after a `git push`.
> - `nebula-mod-manager` searches GitHub (`gh` or the public API) and runs `git`, `gh` and `herdr-app check` when you install a mod.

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
| Spaces, agents | `j`/`k` or `↑`/`↓` move, `g`/`G` first/last, `Enter` switches, `Esc` back to the terminal |
| Files (tree) | `j`/`k` move, `Enter` opens a file or folds a folder, `l`/`→` unfolds, `h`/`←` folds or goes to the parent, `e` edits, `Esc` back to the terminal |
| Files (file) | `e` edits, `Esc` or `h` back to the tree |
| Files (editing) | `ctrl-s` saves, `Esc` stops editing (twice to drop unsaved changes) |
| Changes | `j`/`k` or `↑`/`↓` move through the files and show each diff, `g`/`G` first/last, `space` stages or unstages the shown file, `r` asks to discard its changes (`d` or `Enter` discards, `c` or `Esc` cancels, as the underlined letters say; then you are back in Changes), `c` goes to the commit message, `Esc` leaves the commit message, then goes back to the terminal |
| DevOps, GitHub | `j`/`k` (or a click) select an item and show it below the list, `g`/`G` first/last, `Enter` (or a double-click) opens it in the browser, `x` closes the detail, `o` opens the list in the browser, `r` refreshes, `Esc` back to the terminal. Drag the line between list and detail to resize. |

Quitting has no key: the top bar's × and the palette's "Quit" play the black hole and then close the window. `alt-f4` and the taskbar close it at once, without the effect.

The layout binds no `terminal` keys, so Ctrl+arrow word movement in your shell stays as it is. `alt-a`, `alt-s`, `alt-f`, `alt-g`, `alt-d` and `alt-h/j/k/l` are taken from terminal programs while the layout is shown: in PowerShell `alt-a` selects a command argument and `alt-d` deletes the next word; in Claude Code `alt-f` moves a word forward (`ctrl-right` still does) and `alt-d` deletes the next word.

### Windows

- Many `super-*` keys (Win+K, Win+W, Win+F, Win+C, Win+V) are taken by Windows; every action is in the palette (`ctrl-shift-p`).
- Reopening a closed tab restores a row of panes; exact splits and agent resume need Linux (`/proc`, `python3`).
- The browser button (globe) is hidden: it needs Ghostty, terminal-browser and `setsid`, which Windows doesn't have.

## What is inside

| Path | Contents |
| --- | --- |
| `layouts/nebula.json` | The layout: tile tree, radius, veil, theme, wallpaper |
| `layouts/nebula.svg` | The picture Herdr's settings show for the layout |
| `mods/nebula-*` | One folder per mod, each installable on its own |
| `themes/kanagawa.json` | The Kanagawa color theme (default) |
| `backgrounds/nebula/` | The two generated wallpapers: `1-spiral-galaxy.png` and `2-black-hole.png` |
| `keys.json` | The layout keys (`layout:nebula`) and the editor's save key (`mod:nebula-files`) |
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
