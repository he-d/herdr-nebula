# Working on herdr-nebula

Each folder under `mods/` is a self-contained Herdr mod, with its own copy of every icon it draws: nothing refers to Herdr's shipped mods, which are replaced at every start. `main.js` is its entry point. Keep helper imports within that folder so the mod can be installed independently. Herdr runs the UI with `gpui-kit`, `gpui-base`, and `herdr`; Node APIs are available only in tests and scripts.

## Where to make changes

| Change | File |
| --- | --- |
| Layout, tile sizes, spacing, radius, veil, terminal opacity | `layouts/nebula.json` |
| Layout preview in Herdr's settings | `layouts/nebula.svg` |
| Theme colors | `themes/kanagawa.json` |
| Wallpapers (every theme) | `backgrounds/nebula/` |
| Galaxy and black hole wallpapers | `scripts/generate-backgrounds.mjs` (`npm run backgrounds`) |
| Black hole effect: durations (`APP_MS`, `TAB_MS`), the galaxy's schedule, where the sprite goes, text pieces and their spiral, pane geometry (no imports, tested) | `mods/nebula-blackhole/effect.js` |
| Black hole effect: what it reads (`hc get`, `hc read`, the split tree), the layers it draws, abort, what happens after | `mods/nebula-blackhole/main.js` |
| Black hole effect: on or off (Settings → Look → Closing effect) | `ui/section.js` (`effectOn`, `setEffect`), `mods/nebula-settings/look.js` |
| Black hole effect: its pictures (`collapse.png`, `stars.png`, `flash.png`) | `scripts/generate-blackhole-sprites.mjs` (`npm run blackhole`), which draws what `frameParams` in `effect.js` says |
| Black hole effect: when it plays (the × and Quit; closing the shown tab) | `mods/nebula-bar/main.js` (`quit`), `mods/nebula-close/safe-close.js` (`playsEffect`), `mods/nebula-close/main.js` (`play`) |
| Section focus, fading, list keys (shared) | `ui/section.js`, then `npm run sync-ui` |
| Section keys `alt-s/a/f/g/d` (show the section, ask it for the keyboard; again closes the panel) | `mods/nebula-bar/main.js` (`focusSection`) |
| Wallpaper (desktop picture or the layout's), next-wallpaper command | `mods/nebula-bar/main.js`, `mods/nebula-bar/wallpaper.js` |
| Self-update from this repo (`REPO`; on Windows the PowerShell copy and removal; order: mods, then layout and keys; `nebula-bar.updating` for Mod Manager) | `mods/nebula-bar/update.js` |
| Files tree, preview, editor and save | `mods/nebula-files/main.js` |
| Spaces list | `mods/nebula-spaces/main.js` |
| Agents list | `mods/nebula-agents/main.js`; each agent's planet in `planet.js` (layers in `planet/`), its kind and colours in `planet-kind.js` |
| Command palette, its Nebula group | `mods/nebula-palette/main.js` |
| Commit graph table, header, Manygit list | `mods/nebula-changes/graph/graph.js` |
| Git commands, parsing, menus, dialogs | `mods/nebula-changes/graph/git.js` |
| Changes view: diff, wrap, split, branches, staging, commit | `mods/nebula-changes/main.js` |
| Branch, upstream, stashes and changed files from one `git status --porcelain=v2` | `mods/nebula-changes/status.js` (`parseStatus`) |
| Diff rows and their side-by-side pairs, Split's minimum width | `mods/nebula-changes/diff.js` (`diffRows`, `splitRows`, `SPLIT_MIN`) |
| Staged / unstaged / conflict from `git status` XY | `mods/nebula-changes/appearance.js` (`stageState`) |
| Create PR: the provider's create page from origin's URL | `mods/nebula-changes/pr.js` (`prTarget`, `prUrl`); the button and push in `mods/nebula-changes/main.js` (`createPr`) |
| Discard one file: confirm text and git commands | `mods/nebula-changes/graph/git.js` (`discardDetail`, `commandsFor` case `discard`) |
| Discard one file: the confirm and its answer | `mods/nebula-changes/main.js` (`discard`, `discardConfirmed`), `mods/nebula-dialog/main.js` (`keys`, `danger`, `returnTo`) |
| Files: listing a Windows folder (PowerShell quoting) | `mods/nebula-files/listing.js` |
| Files: the `Open ▾` button, its menu (the mod opened as a popup with `openWith` props), looking for editors once per start | `mods/nebula-files/open.js` |
| The editors Open ▾ knows, where each is looked for, how each opens a folder or a file, the guard against running a file (no imports, tested) | `ui/editors.js`, then `npm run sync-ui` |
| Which editors the Open ▾ menu lists (Settings → Panels) | `mods/nebula-settings/main.js` (`editors`) |
| Settings state, persistence, machine actions | `mods/nebula-settings/main.js` |
| Layout, theme, appearance, font pickers | `mods/nebula-settings/look.js` |
| Settings buttons, rows, toggles, steppers | `mods/nebula-settings/controls.js` |
| Mod installation, updates, removal | `mods/nebula-mod-manager/core.js` |
| Mod Manager's folder work: list, copy, remove (`sh`/`cp`/`rm`, on Windows .NET through PowerShell `-EncodedCommand`; links never followed) | `mods/nebula-mod-manager/files.js` |
| Mod Manager text contrast and colors | `mods/nebula-mod-manager/palette.js` |
| Mod Manager navigation and display; the herdr-nebula update's spinner and result (`layoutProgress`) | `mods/nebula-mod-manager/main.js` |
| Files, Changes, DevOps and GitHub buttons, reopen closed tab: snapshot and reopen key | `mods/nebula-tabs/main.js` |
| DevOps panel: sign-in (az), REST calls, list, detail and keys | `mods/nebula-devops/main.js` |
| DevOps: remote parsing, shown states (`STATES`), query (`@me`; `WIQL_ALL` for All), organizations, rows, detail fields and mentions | `mods/nebula-devops/ado.js` |
| DevOps and GitHub: the All switch (every project or repository), remembered per panel | `ui/worklist.js` (`allSwitch`, `loadAll`, `saveAll`), then `npm run sync-ui`; the lists in each panel's `main.js` (`toggleAll`, `scope`) |
| GitHub panel: `gh` calls, list, detail and keys | `mods/nebula-github/main.js` |
| GitHub: remote parsing, search (`assignee:@me`; `allQuery` for All), rows, comments | `mods/nebula-github/gh.js` |
| Subscription usage block: logins, calls, which provider shows, refresh, the block and the rail | `mods/nebula-usage/main.js` |
| Subscription usage: the providers' answers to rows, window names, reset times (no imports, tested) | `mods/nebula-usage/usage.js` |
| Subscription usage on or off (Settings → Panels) | `ui/section.js` (`panelShown("usage")`), `mods/nebula-settings/main.js`; `mods/nebula-chrome/main.js` (`syncUsage`) shows or hides the block |
| Work item panels (shared): location, links, the list/detail split, the detail | `ui/worklist.js`, then `npm run sync-ui` |
| Age, pictures to links (shared, no imports, tested) | `ui/text.js`, then `npm run sync-ui` |
| Which optional panels show (Settings → Panels) | `ui/section.js` (`panelShown`, `showPanel`), `mods/nebula-settings/main.js` |
| Reopen: agent resume commands | `mods/nebula-tabs/reopen.js` |
| Reopen: process scan, exact pane tree restore | `mods/nebula-tabs/reopen.py` |
| Claude sessions after a restart: the SessionStart hook (OSC 7577 report, finding Claude, Windows console, install) | `hooks/claude-resume.mjs` |
| Keybindings list | `mods/nebula-keys/main.js` |
| Browser button: where terminal-browser is (`BROWSER_FIND`), its tab (`browserTab`), the Windows tab (`panelTab`) | `mods/nebula-bar/browser.js` |
| Browser on Windows: Edge in the background, the page's pictures, clicks, scrolling and keys, address bar, back and forward | `mods/nebula-browser/main.js` |
| Browser on Windows: where Edge is, how it starts, the address bar, keys as DevTools key events (no imports, tested) | `mods/nebula-browser/cdp.js` |
| Notifications (layout root `toast`) | `mods/nebula-toast/main.js` |
| Terminal right-click menu (layout root `terminal_menu`), space and tab menus | `mods/nebula-menu/main.js` |
| Go-to picker (search button, palette) | `mods/nebula-picker/main.js` |
| Add a machine dialog | `mods/nebula-machine-add/main.js` |

## Shared UI

Edit `ui/components.js` for surfaces, headings, controls, inputs and menu rows, `ui/actions.js` for dialog routing, `ui/scroll-rail.js` for the collapsed sidebar, `ui/section.js` for section focus and the optional panels, `ui/worklist.js` and `ui/text.js` for the DevOps and GitHub panels, `ui/editors.js` for Files' Open ▾ (Files and Settings). Then run `npm run sync-ui` once to update every consumer.

Herdr rejects imports outside a mod folder. `scripts/sync-ui.mjs` copies the shared sources into each mod that imports them (`ui.js`, `ui-actions.js`, `scroll-rail.js`, `section.js`, `worklist.js`, `text.js`). Do not edit those generated copies; `npm test` checks that they match.

## Check changes

From the repo root, run `npm test` (Node's built-in runner, no install step; provider tests use fake login files and HTTP responses). On Windows, 11 tests fail before any change because they need Linux (`/proc`, `sh`, `python3`, `file://` paths): reopen and agent sessions, GNOME wallpapers, the safe-close coordinator and the commit graph. Compare the failing set with that.

Everything has to work on Windows, Linux and macOS. Code that runs programs branches on `window()?.platform` ("windows", "macos", else Linux): PowerShell with .NET on Windows, POSIX `sh` and tools without GNU-only flags elsewhere. Tests run the real tools of the platform they run on. On Windows, `NEBULA_UNIX_TOOLS=1 node --test tests/mod-manager-core.test.mjs` also runs Mod Manager's Linux/macOS commands, with Git for Windows' `sh`, `cp` and `rm`.

Copy changed mods to `~/.config/herdr-app/mods/` and check each one:

```sh
herdr-app check ~/.config/herdr-app/mods/nebula-files
```

`check` loads the entry point, helper imports, and initial UI. It does not exercise later clicks, keys or asynchronous states, so also try the change in Herdr. Repo edits and the installed copy are separate.

## Black hole effect

Preview it without closing anything, from a shell:

```sh
herdr-app do nebula-bar.blackhole-preview        # quitting, 1.5 s
herdr-app do nebula-bar.blackhole-tab-preview    # closing the shown tab, 1 s
herdr-app do nebula-bar.blackhole-preview-60     # a still at 60 % for 4 s (also blackhole-tab-preview-60)
herdr-app shot still.png                         # look at it
```

The real triggers close things: the top bar's × and the palette's Quit close the window, `ctrl-shift-w` and a tab's × close the tab. To try a real tab close, open an empty tab first. `mod.open nebula-blackhole` (no props) only previews.

The effect is one overlay window over the whole app that redraws on a timer (about 33 frames a second) for its duration, because text on a spiral is nothing `transition` can do; everything it shows per frame comes from `stageAt`, `frameAt` and `fall` in `effect.js`. After changing `frameParams`, `SHEET`, `STARS` or `FLASH`, run `npm run blackhole` (about 40 s) and copy the PNGs along. `scripts/generate-backgrounds.mjs` must keep producing the same two wallpapers byte for byte: its `opt` parameters exist only for the sprite script.

## Browser

The Browser button in the top bar opens a new tab. On Linux and macOS it runs [terminal-browser](https://terminal-browser.com/) on DuckDuckGo there: terminal-browser draws into the terminal with Kitty graphics, which Herdr shows, so no other terminal is needed. The layout doesn't install it; the button only shows where `BROWSER_FIND` finds it (the login shell's PATH, else an interactive shell's).

On Windows terminal-browser needs WSL, so the button opens `nebula-browser`, a prototype. Mods can't hold a web view, so Edge runs headless (`hc run --bg --name nebula-edge`, one for every browser tab, ended by `hc kill` with the last one) and each tab is one of its pages, reached over the DevTools protocol with the `websocket` module. The page's screencast frames become pictures; clicks, the wheel and keys go back as `Input.dispatch*`.

Nothing of the browsing stays. Edge runs inside a PowerShell script (`edgeScript` in `cdp.js`, passed as `-EncodedCommand`). The script first sets an old profile aside, then deletes the old profile while Edge runs. It deletes the profile again when Edge ends, and it ends Edge itself once no `herdr-app` process is left: `close()` might not come on quit. `hc kill` ends the script together with Edge, so the pane that closes the last page then starts `nebula-edge-wipe` (`wipeRun`), which deletes the profile in its own terminal. The emptied `~/.cache/nebula-browser` goes too; Edge makes it again when it starts. A closing tab also clears its remembered address and target in `localStorage`. The mod's `fs` can't write outside `~/.config/herdr-app`, which is why PowerShell does the deleting.

What the pictures have to respect, measured in Herdr 0.9.4 (`image()` only takes a file):

- A file rewritten under the same name isn't reliably drawn again; a new name is.
- Not under `mods/`: every file saved there (any folder, mod or not) makes Herdr load every picture again, and the whole page went blank for about 40 ms with each frame (with a magenta page background: 3 of 100 window shots blank at 14 frames). Writing into a mod's own folder also reloads that mod. Under `data/nebula-browser/frames/` none of 240 shots was blank, at up to 12 frames a second.
- With the old files deleted, memory stays flat there (195 frames: Herdr's working set and GPU memory unchanged). Kept files, each name stays loaded (150 frames: +126 MB).
- A new picture draws nothing while it loads, so the last three lie on top of each other.
- Edge sends a screencast frame only when the page paints: a still page would stay blank after a reload of the mod or a return to its tab, so each start of the screencast begins with one `Page.captureScreenshot`.
- `GAP`, `GAP_ACTIVE` and `ACTIVE` in `main.js` set the pace: at most 5 pictures a second on a page that animates by itself, up to 30 for 1.5 s after a click, key or scroll. Scrolling at about 12 a second cost Herdr a few percent of one core more than at 8.
- `herdr-app check` doesn't run `init` past `checking()`, so whether `cx.bind_keys` took the keys shows only in a real tab (it answers 6).

Edge's lifetime, measured the same way:

- When a tab closes, its pane is already gone from `panes()` by the time `close()` runs. Counting browser panes there ended Edge under another browser tab that was still open, which then showed its last picture and took no input. `close()` now counts the browser panes that aren't the one the copy knew as its own (`this.pane`); `ownPane()` can't be asked then, since it would take the remaining pane for its own. A hot reload of the mod doesn't call `close()`.
- A copy whose Edge connection ends (Edge ended by hand or crashed) connects again: Edge starts if needed, and a new page opens at the same address. If connections keep ending within seconds, it stops after two tries and shows the error over the last picture, with Try again.
- A tab that was never shown doesn't start its copy, so `tab.new` with `focus: false` tests none of this.
- The profile, measured on a real Edge started through the script (a probe name and a scratch profile):
  - **Size:** After one page it held about 390 files; the shared one had grown to 465 MB over a day of testing.
  - **Timing:** It was gone about 1 s after `Browser.close`, after `hc kill` plus `wipeRun`, and after the watched process ended. In `close()`, `hc kill` took 120 ms and starting the wipe 140 ms.
  - **Rename while held:** Renaming fails while a file in it is still open, so it is retried.
  - **Long paths:** Edge's deepest files lie past 260 characters, which `Remove-Item` in PowerShell 5 can't delete. Folders set aside go through `[IO.Directory]::Delete` with `\\?\` instead.
  - **Next start:** While a just-ended Edge's script still holds the name, `hc run` is refused. `edgePort` asks again each second.

Try it without the button: `herdr-app do tab.new --mod nebula-browser --props '{"id":"t1","url":"https://duckduckgo.com"}'`, then `herdr-app shot`.

Clicks and keys can be tried without the keyboard. `PostMessage` to Herdr's main window reaches only Herdr, even when it isn't in front. Post `WM_LBUTTONDOWN`/`WM_LBUTTONUP` at a point on the page, in client pixels as `herdr-app shot` shows them, then `WM_KEYDOWN`/`WM_KEYUP`. Then read the field over DevTools, e.g. `document.activeElement.value`. Don't use SendKeys or SendInput: they go to whichever window is in front. Click first: without the click the page doesn't have the keyboard, and the keys go somewhere else in Herdr. Handlers in the view that throw fail without a word, so for a key that seems not to arrive, catch and write down the error.

## Claude after a restart

herdr-core brings a kept terminal back after a reboot or crash (Herdr's terminals are kept). It runs whatever the program in it last reported over OSC 7577, the [Program Resume Protocol](https://www.superlogical.com/rex/docs/build/program-resume), and otherwise only a shell. Claude Code doesn't report itself, so `hooks/claude-resume.mjs` does it for Claude on `SessionStart` (startup, `/resume`, `/clear`, compact). It is not a mod: Claude Code runs it, and Herdr's updates don't copy it.

- **What it writes.** It writes `ESC ] 7577 ; pid=…:time=…:argv=…:cwd=…:mac=… ESC \`. `argv` (`claude`, `--resume`, the session id) and `cwd` (the session's folder) are base64. `mac` is `sha256(body ":" OSC7577_TOKEN)` in hex. It is not an HMAC, and `tests/claude-resume.test.mjs` checks it against the protocol's own examples.
- **Which pid.** `pid` is Claude's, not the hook's: the first ancestor that isn't a shell (`sh -c`, Git Bash, `cmd`). herdr-core drops a report about 2 s after that process ends normally. So `/exit` leaves a plain shell, and there is no SessionEnd hook. A lost terminal keeps the report. `claude -p` is skipped.
- **Where it writes.** On Linux and macOS it writes to Claude's terminal (`/proc/<pid>/fd/1`, `ps -o tty=`, else `/dev/tty`). On Windows, Claude starts hooks (and its Bash tool) in a hidden console of their own: `CONOUT$` there reaches nothing. One PowerShell run lists the ancestors (`Get-CimInstance Win32_Process`), takes the finished report on stdin, and then attaches to Claude's console (`AttachConsole`) and writes it there. It takes about 1.3 s.
- **Measured on Windows with herdr-core (`hc`) 0.1.23.** A real `SessionStart` in `hc run --bg claude` was saved in `terminals.json` under `resume.words.<claude pid>.record`, as `argv` and `reported_cwd`, with the pid's ancestors up to the terminal's shell. Reported for a stand-in that then ended normally, the record got `gone_since` and was `null` 2 s later.

Try it in a Herdr terminal without starting Claude anew: pipe a session's JSON into the hook with `NEBULA_RESUME_DEBUG=1` set, and it prints `reported` (or why not) to stderr. Then look for the record in herdr-core's `terminals.json`. On Windows that is `%LOCALAPPDATA%\herdr-core\default`; elsewhere, in herdr-core's state folder (`find ~ -name terminals.json -path '*herdr-core*'`):

```sh
echo '{"session_id":"<id>","cwd":"'"$PWD"'"}' | NEBULA_RESUME_DEBUG=1 node hooks/claude-resume.mjs
```

The real test is a restart: start Claude in a Herdr terminal, write something, and reboot (or end herdr-core's holder). The tab should come back with `claude --resume <id>` running in it.

## Subscription usage

`nebula-usage` reads the logins Claude Code and Codex already have and asks each provider for its numbers every 5 minutes while the window is visible. Try it without clicking:

```sh
herdr-app do nebula-usage.next      # what a click or › does: the next signed-in provider
herdr-app do nebula-usage.prev      # what ‹ does: the one before
herdr-app do nebula-usage.refresh   # every provider, now
herdr-app shot                      # look at it
```

Both calls are the providers' internal ones (Claude Code's `/usage`, Codex's `/status`); `usage.js` turns their answers into rows, so a changed answer is fixed there and in `tests/usage.test.mjs`. The mod never renews a login: an expired one shows a note until the agent renews it.
