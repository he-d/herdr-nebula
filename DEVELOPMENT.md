# Working on herdr-nebula

Each folder under `mods/` is a self-contained Herdr mod, with its own copy of every icon it draws: nothing refers to Herdr's shipped mods, which are replaced at every start. `main.js` is its entry point. Keep helper imports within that folder so the mod can be installed independently. Herdr runs the UI with `gpui-kit`, `gpui-base`, and `herdr`; Node APIs are available only in tests and scripts.

## Where to make changes

| Change | File |
| --- | --- |
| Layout, tile sizes, spacing, radius, veil, terminal opacity | `layouts/nebula.json` |
| Layout preview in Herdr's settings | `layouts/nebula.svg` |
| Theme colors | `themes/kanagawa.json` |
| Wallpapers (every theme) | `backgrounds/nebula/` |
| Galaxy wallpaper (and the black hole the closing effect's sprites reuse) | `scripts/generate-backgrounds.mjs` (`npm run backgrounds`) |
| Black hole effect: durations (`APP_MS`, `TAB_MS`), the galaxy's schedule, where the sprite goes, text pieces and their spiral, pane geometry (tested; the layout's rectangles come from the shared `ui/layout-rects.js`) | `mods/nebula-blackhole/effect.js` |
| Black hole effect: what it reads (`hc get`, `hc read`, the split tree), the layers it draws, abort, what happens after | `mods/nebula-blackhole/main.js` |
| Black hole effect: on or off (Settings → Look → Closing effect) | `ui/section.js` (`effectOn`, `setEffect`), `mods/nebula-settings/look.js` |
| Black hole effect: its pictures (`collapse.png`, `stars.png`, `flash.png`) | `scripts/generate-blackhole-sprites.mjs` (`npm run blackhole`), which draws what `frameParams` in `effect.js` says |
| Black hole effect: when it plays (the × and Quit; closing the shown tab) | `mods/nebula-bar/main.js` (`quit`), `mods/nebula-close/safe-close.js` (`playsEffect`), `mods/nebula-close/main.js` (`play`) |
| Section focus, fading, list keys (shared) | `ui/section.js`, then `npm run sync-ui` |
| Section keys `alt-s/a/f/g/d/i` (show the section, ask it for the keyboard; again closes the panel) | `mods/nebula-bar/main.js` (`focusSection`) |
| Wallpaper (desktop picture or the layout's), next-wallpaper command | `mods/nebula-bar/main.js`, `mods/nebula-bar/wallpaper.js` |
| Self-update from this repo (`REPO`; on Windows the PowerShell copy and removal; order: mods, then layout and keys; `nebula-bar.updating` for Mod Manager) | `mods/nebula-bar/update.js` |
| Update checks: the 6-hour timer and the `check-update` command (`mods/nebula-bar/main.js`), when checks ran (`CHECKED` in `update.js`), Settings → Updates' herdr-nebula row and its Check now | `mods/nebula-settings/main.js` (`nebulaRow`, `nebulaLooking`) |
| Files tree, preview (Preview/Code for Markdown), editor and save | `mods/nebula-files/main.js` |
| Files: which files are Markdown, front matter as a yaml block, where a link in the rendered view goes (no imports, tested) | `mods/nebula-files/markdown.js` |
| Spaces list | `mods/nebula-spaces/main.js` |
| Agents list | `mods/nebula-agents/main.js`; each agent's planet in `planet.js` (layers in `planet/`), its kind and colours in `planet-kind.js` |
| Agents as a universe: where the stars sit (golden-angle packing, centred), the turn (`PERIOD`, `STEP`), the supernova's phases (`NOVA`), what happened between two looks, the demo (no imports, tested) | `mods/nebula-agents/universe.js` |
| Agents as a universe: what each state looks like, births, departures, planets, the supernova's ray, the machines' rings, the "Needs you" note | `mods/nebula-agents/universe-view.js`; switched in `main.js` (`agents.view`, the header's `ag-view`, `v`, `toggle-view`) |
| Agents as a universe: its pictures (glow, core, corona, disks, dust, photon ring, ray, field, one orbit per planet) | `scripts/generate-universe-sprites.mjs` (`npm run universe`) into `mods/nebula-agents/universe/` |
| Layout rectangles (shared by the black hole and the universe view; no imports, tested) | `ui/layout-rects.js`, then `npm run sync-ui` |
| Which key the palette and the pane buttons' tooltips name (the layout's own first; on Windows one without the Windows key; no imports, tested) | `ui/key-hint.js`, then `npm run sync-ui` |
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
| Files: the search's list of every file (`git ls-files`, else a bounded walk) and its fuzzy ranking (no herdr imports, tested) | `mods/nebula-files/search.js`; the field, the results and their keys in `mods/nebula-files/main.js` (`searchBox`, `resultsView`, `loadIndex`, `pick`) |
| Side panel width: `alt-+`/`alt--`/`alt-0` in Files (`mod:nebula-files` in `keys.json`) and the palette; the bar does it, since `<mod>.<command>` reaches only shown copies and Files may be hidden | `mods/nebula-bar/panel.js` (step, limits, the layout's width; tested against `layouts/nebula.json`), `mods/nebula-bar/main.js` (`resizeFiles`) |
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
| Claude's own sub-agents as planets: the hook that labels Claude's terminal (`nebula.sub.*`; install) | `hooks/claude-subagents.mjs`; read by `labelKids` in `mods/nebula-agents/universe.js` |
| Keybindings list | `mods/nebula-keys/main.js` |
| Keybindings list: labels, groups, the filter that reads `alt+d` as `alt-d` (no herdr imports, tested) | `mods/nebula-keys/describe.js` |
| Browser button: where terminal-browser is (`BROWSER_FIND`), its tab (`browserTab`), the Windows tab (`panelTab`) | `mods/nebula-bar/browser.js` |
| Browser on Windows: Edge in the background, the page's pictures, clicks, scrolling and keys, address bar, back and forward | `mods/nebula-browser/main.js` |
| Browser on Windows: where Edge is, how it starts, the address bar, keys as DevTools key events (no imports, tested) | `mods/nebula-browser/cdp.js` |
| Browser on Windows: Edge's PowerShell script (a context per space, kept sign-ins, Edge's end, the wait for Herdr, the cache's limit), the spaces' files, the history's list and its offers | `mods/nebula-browser/cdp.js` (`edgeScript`, `GRACE`, `CACHE_BYTES`, `addVisit`, `suggest`) |
| Browser on Windows: a tab's space and its context (`spaceId`, `newPage`), the offers under the address bar, what a closing tab leaves | `mods/nebula-browser/main.js` |
| Browser on Windows: Keep sign-ins, Remember visited pages, Clear history (Settings → Privacy) | `ui/section.js` (`browserKeeps`, `applyBrowserKeeps`), `mods/nebula-settings/main.js` (`privacy`) |
| Browser on Windows: the palette's Clear browser data of this space | `mods/nebula-palette/main.js` (`NEBULA`), `mods/nebula-bar/main.js` (`clearBrowserData`), `mods/nebula-bar/browser.js` (`clearFiles`) |
| Browser on Windows, for agents: who uses a page (`agentNote`), the two files a page shares with the agent's server (`agentFile`, `holdFile`) | `mods/nebula-browser/cdp.js` |
| Browser on Windows, for agents: showing the page the server made (`props.target`), the line over the page, Take over and Stop | `mods/nebula-browser/main.js` (`watchAgent`, `hold`, `stop`) |
| Browser on Windows, for agents: the MCP server (tools, snapshot text, refs, keys, the session's browser context, panes, Edge's lifetime, install) | `mcp/nebula-browser.mjs` |
| Notifications (layout root `toast`) | `mods/nebula-toast/main.js` |
| Program icons in tabs and pane headers: the coloured logos that replace Herdr's one-colour glyphs (Neovim, `mods/nebula-chrome/neovim.svg`) | `ui/program-icon.js`, then `npm run sync-ui` |
| Notifications in the system's center: the setting's key and the command per platform, Windows' script (`WINDOWS_SCRIPT`, written to `data/nebula-toast/notify.ps1`; the app it posts as kept in `windows-app.txt`), the notes that stay in Herdr (`COPIED`) (shared, no herdr imports, tested; the script runs for real on Windows) | `ui/system-notify.js`, then `npm run sync-ui` |
| Terminal selection: "Copied to clipboard" and the highlight cleared after a mouse selection; which release finished a selection, how long before it clears (no imports, tested) | `mods/nebula-bar/copied.js` (`SelectionWatch`, `AFTER_DRAG`, `AFTER_CLICK`); the window's mouse, the clear and the note in `mods/nebula-bar/main.js` (`released`) |
| Settings → Alerts → Notifications (In Herdr or System, Send a test) | `mods/nebula-settings/main.js` (`notifications`) |
| Terminal right-click menu (layout root `terminal_menu`), space and tab menus | `mods/nebula-menu/main.js` |
| Go-to picker (search button, palette) | `mods/nebula-picker/main.js` |
| Add a machine dialog | `mods/nebula-machine-add/main.js` |

## Shared UI

Edit `ui/components.js` for surfaces, headings, controls, inputs and menu rows, `ui/actions.js` for dialog routing, `ui/scroll-rail.js` for the collapsed sidebar, `ui/section.js` for section focus and the optional panels, `ui/worklist.js` and `ui/text.js` for the DevOps and GitHub panels, `ui/editors.js` for Files' Open ▾ (Files and Settings), `ui/titles.js` for tab and pane names, `ui/system-notify.js` for system notifications (the toast, Settings and the bar's "Copied"), `ui/program-icon.js` for program icons (tabs and pane headers), `ui/layout-rects.js` for where the layout's nodes are (the black hole and the agents' universe), `ui/key-hint.js` for which key a tooltip or the palette names (on Windows one without the Windows key). Then run `npm run sync-ui` once to update every consumer.

Herdr rejects imports outside a mod folder. `scripts/sync-ui.mjs` copies the shared sources into each mod that imports them (`ui.js`, `ui-actions.js`, `scroll-rail.js`, `section.js`, `worklist.js`, `text.js`). Do not edit those generated copies; `npm test` checks that they match.

## Check changes

From the repo root, run `npm test` (Node's built-in runner, no install step; provider tests use fake login files and HTTP responses). On Windows, 11 tests fail before any change because they need Linux (`/proc`, `sh`, `python3`, `file://` paths): reopen and agent sessions, GNOME wallpapers, the safe-close coordinator and the commit graph. Compare the failing set with that.

Everything has to work on Windows, Linux and macOS. Code that runs programs branches on `window()?.platform` ("windows", "macos", else Linux): PowerShell with .NET on Windows, POSIX `sh` and tools without GNU-only flags elsewhere. Tests run the real tools of the platform they run on. On Windows, `NEBULA_UNIX_TOOLS=1 node --test tests/mod-manager-core.test.mjs` also runs Mod Manager's Linux/macOS commands, with Git for Windows' `sh`, `cp` and `rm`.

Copy changed mods to `~/.config/herdr-app/mods/` and check each one:

```sh
herdr-app check ~/.config/herdr-app/mods/nebula-files
```

`check` loads the entry point, helper imports, and initial UI. It does not exercise later clicks, keys or asynchronous states, so also try the change in Herdr. Repo edits and the installed copy are separate.

## Agents as a universe

With agents at work, switch the view and look at it; without any, play the demo (five stars on two machines, every state on a 24 s loop, supernovas included):

```sh
herdr-app do nebula-agents.toggle-view       # list ↔ universe (also the header's button, or v in the section)
herdr-app do nebula-agents.universe-demo     # the scripted universe; again to stop
herdr-app shot
```

Claude's own sub-agents come from the hook's labels. To try the planets without Claude, run the hook by hand in a Herdr terminal (it labels that terminal):

```sh
echo '{"hook_event_name":"SubagentStart","agent_id":"one","agent_type":"Explore"}' | NEBULA_SUBAGENTS_DEBUG=1 node hooks/claude-subagents.mjs
echo '{"hook_event_name":"SubagentStop","agent_id":"one"}' | node hooks/claude-subagents.mjs
```

The demo's states change at fixed seconds of its loop (`demoStars` in `universe.js`), so a shot at a chosen second shows one: the "reviewer" goes supernova at 8 s, its ray stands at about 9.5–10 s. The stars move every `STEP` (1 s) and glide in between, so two shots a few seconds apart show the turn. Repeating motion (disks, breathing, planets, the question's flicker) is `spin`/`loop` and runs only while drawn. With two agents the universe took about 16 % of one core here, the list about 7.5 %: animations keep Herdr drawing. After changing `ORBIT` or the look of a picture, run `npm run universe`.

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

On Windows terminal-browser needs WSL, so the button opens `nebula-browser`, a prototype. Mods can't hold a web view, so Edge runs headless (`hc run --bg --name nebula-edge`, one for every browser tab and every agent) and each tab is one of its pages, reached over the DevTools protocol with the `websocket` module. The page's screencast frames become pictures; clicks, the wheel and keys go back as `Input.dispatch*`. Headless Edge has a clipboard of its own that Windows doesn't see, so the person's `Ctrl+C`/`Ctrl+X` read the page's selection with `Runtime.evaluate` and write it with `cx.write_to_clipboard`, and `Ctrl+V` reads `cx.read_from_clipboard()` and sends it as `Input.insertText` (a page gets no `paste` event then); an agent's keys (`press`) stay with Edge's clipboard. AltGr comes as `ctrl-alt` with the character in `key_char` (`altGr` in `cdp.js`).

Edge crashed (0xC0000005, all of it) when a page in a context made with `Target.createBrowserContext` left a Microsoft sign-in page: after a Business Central sign-in with a second factor, the step after `login.microsoftonline.com/common/SAS/ProcessAuth`. Edge 159's public symbols put it in `EdgeIgnoreCAWTracker::HasIgnoreCAWCookie` (a null tracker, which such a context doesn't have), called by `EdgeGuidedSwitchHelper::HandleMicrosoftWebsiteLoginScenarios`, Edge's offer to switch profiles. No sign-in is needed to see it: a headless Edge on a scratch profile, a page in a new context, `Page.navigate` to `https://login.microsoftonline.com/common/oauth2/authorize?client_id=00000000-0000-0000-0000-000000000000&response_type=code&redirect_uri=https%3A%2F%2Fexample.com%2F`, then to `https://example.com/`. Measured: crashed 4 of 4 times; with `msGuidedSwitchAllowed` and `msWebAuthNavigationListener` both in `--disable-features` it lived 3 of 3 times, with only one of them it crashed. `EDGE_FEATURES_OFF` in `cdp.js` has them; the names are Edge's, so after a new Edge try those two steps again. A page in Edge's default context didn't crash, but it would share cookies between spaces and keep them on disk.

Edge runs inside a PowerShell script (`edgeScript` in `cdp.js`). The script first sets an old profile aside, then deletes the old profile while Edge runs, and deletes the profile again when Edge ends. The emptied `~/.cache/nebula-browser` goes too; Edge makes it again when it starts. The mod's `fs` can't write outside `~/.config/herdr-app`, which is why PowerShell does the deleting. Whoever starts Edge (a pane, or the MCP server) writes the script to `data/nebula-browser/edge.ps1` first and starts it as `powershell -Command "& ([scriptblock]::Create([IO.File]::ReadAllText('<file>'))) 'edge'"`. Not `-EncodedCommand`: measured on a company computer, PowerShell took 0.7 ms to start for every character passed that way, 9.2 s for 12,000, and 1 s for the same script read from its file. Not `-File`: an execution policy can forbid script files.

### Spaces, sign-ins and Edge's end

The browser tabs of one space share one browser context; the script is what owns the contexts, because it runs as long as Edge does and no pane does (a space can be open with no browser tab, and a tab that was never in front has no copy running).

- **The space.** The globe button passes the shown space's id as `props.space` (and makes the tab there); a tab without it finds its space through its pane's tab once `ownPane()` knows the pane, and gets a page in Edge's own context until then. Space ids last: of the 24 terminals in spaces now open on the computer this was measured on, 9 were made before the running `herdr-app` started and 8 before herdr-core started and before the last boot (the oldest 10.9 days earlier), and their `herdr.space` labels still name spaces that `herdr-app ls` lists. The ids are in herdr-core's `docs.json`. `app.restart` itself wasn't run for this.
- **The context.** `newPage` reads `data/nebula-browser/spaces/<space id>.json` (`{ context }`); if Edge still has that context (`Target.getBrowserContexts`) the page is made in it, else a new one is made (without `disposeOnDetach`: it must outlive the pane's connection) and written down. Two tabs of a space that start together take turns (`inTurn`, module scope, which the copies share). A context can't be given a folder: `Target.createBrowserContext` took `userDataDir` and `dataDir` without complaint and made no folder, and nothing of a context reaches the disk (see Browser contexts below).
- **What the script does** (`Start-Edge`), measured with a stand-in process for Herdr and a file for `herdr-app ls`, on a scratch home:
  - every 2 s: a `<space id>.clear` file (the top bar writes it for the palette's Clear browser data) drops that space's context and kept sign-ins. Gone 2.7 s after the file was written; the other space untouched. The files are deleted before the context: the space's tabs lose their page with it and start over at once, and one that read the old file, or had its new file deleted, left a context nobody knew (measured, then fixed).
  - every 10 s: `herdr-app ls` (the program is the running process's own path). A space missing twice in a row loses its context and kept sign-ins: 19.9 s after the list changed. A list that is empty or doesn't come closes nothing.
  - with no context left (no space's, no agent's) and no page in use, twice in a row, Edge ends: 14.5 s later.
  - once no `herdr-app` process has been there for `GRACE` (15 s), Edge ends: the script was done 20 s after the process went. Gone for 9 s and back: Edge, the page and its cookies were as before. A pane's `close()` comes on quit too; it leaves page and address alone when its pane is still in `panes()` (it isn't when the tab closed), or, for a copy that never learned its pane, when no browser pane is missing. A restart of the real Herdr wasn't run (it was in use).
- **Keep sign-ins** (`data/nebula-browser/keep-signins` exists; Settings writes it, a pane makes the files follow the switch when it connects). Every 30 s and before Edge ends the script asks `Storage.getCookies` for each space's context and, when the answer changed, writes the cookie list as Edge sent it, through `ProtectedData.Protect` (`CurrentUser`), to `signins/<space id>.bin`; `restore` reads it back into `Storage.setCookies`. The cookies never pass through a mod, a command line or a plain file. Measured: both spaces' files 29.4 s after the switch; six cookies (lasting, session, `HttpOnly`, `SameSite=Lax` and `Strict`, `__Host-` with `Secure`) were 1526 bytes, with none of their names or values readable in the file; in a new context after `restore` the server got all six, the session cookie too; `localStorage`, `sessionStorage` and IndexedDB were empty. Another space's `restore` said `none`; a file that isn't a DPAPI blob said `failed` and changed nothing. `restore` takes 2.9 s, a tab in a space with kept sign-ins 6 s to its page after Edge started anew. Not tried: a real sign-in at GitHub or Microsoft (no account to use). A site that keeps its sign-in in `localStorage` and not in a cookie would be signed out.
- **An Edge from an earlier version** runs in a script that knows nothing of this. `edge.running` holds the script's version while Edge runs; a pane that finds another one, or none, ends that Edge (`hc kill`, `wipeRun`) and starts it anew, once it has no context and no page in use.
- **Not run in a window:** the pane's side of all this (`newPage`, the offers, `close()`). It was run as it is, outside Herdr, with stand-ins for Herdr's modules, against a real Edge in the real script: two tabs of a space shared a context and a cookie, a tab of another space had neither; a closed tab's page went and the context stayed; Clear gave the tab a new page in a new context; after Edge had ended and started again a new tab was signed in.
- **History** is one file, `history.json`, read again before each write, one tab after the other (two tabs that loaded together each wrote the list without the other's page). A page is written down once it has loaded and has a title. A search isn't (`addVisit` leaves out what starts with `SEARCH`).

What the pictures have to respect, measured in Herdr 0.9.4 (`image()` only takes a file):

- A file rewritten under the same name isn't reliably drawn again; a new name is.
- Not under `mods/`: every file saved there (any folder, mod or not) makes Herdr load every picture again, and the whole page went blank for about 40 ms with each frame (with a magenta page background: 3 of 100 window shots blank at 14 frames). Writing into a mod's own folder also reloads that mod. Under `data/nebula-browser/frames/` none of 240 shots was blank, at up to 12 frames a second.
- With the old files deleted, memory stays flat there (195 frames: Herdr's working set and GPU memory unchanged). Kept files, each name stays loaded (150 frames: +126 MB).
- A new picture draws nothing while it loads, so the last three lie on top of each other.
- Edge sends a screencast frame only when the page paints: a still page would stay blank after a reload of the mod or a return to its tab, so each start of the screencast begins with one `Page.captureScreenshot`.
- `GAP`, `GAP_ACTIVE` and `ACTIVE` in `main.js` set the pace: at most 5 pictures a second on a page that animates by itself, the quick pace for 1.5 s after a click, key or scroll, a navigation, or a frame whose scroll position differs from the one before (so also when an agent scrolls). Scrolling at about 12 a second cost Herdr a few percent of one core more than at 8.
- The quick pace is about 15 pictures a second, not the 30 `GAP_ACTIVE` allows, and Herdr's `websocket` sets that: a `ws.write` takes 25 to 40 ms (median; 60 at the 90th percentile), Edge sends the next frame only after the one before is acknowledged, and each acknowledgement is a write. Writing a picture's file takes 10 ms. Edge by itself, same page and size, sent 41 a second.
- One `ws.write` at a time (`write`). A second one started while the first ran ended the connection ("actor stopped before completing the operation", then "WebSocket connection is closed"). A wheel turned quickly did that: with a wheel event every 16 ms the picture stopped after 3 frames, the pane connected again, the same happened, and a third run got no frame at all (the pane gives up after two such ends); the same with the mod as it was before agents. So wheel events and pointer moves go one at a time (`motion`): until Edge has answered one, the wheel's are added up and of the moves only the newest is kept.
- Measured through the files' arrival, wheel over the page for 2.5 s (posted with `PostMessage`, see below), three runs each. A wheel event every 60 ms: 11.6 to 12.4 pictures a second before, 15 to 17 after; the longest wait between two 125 to 198 ms before, 130 to 183 after. Every 16 ms: 2.3, 1.8 and 0 before (the connection ended), 13 to 17 after, the longest wait 86 to 199 ms, and the page scrolled all the way.
- The wait before a picture is what is left of the gap: `sleep(40)` took 47 to 64 ms, and a frame that came 20 ms after the last picture waited all of it. Old pictures are deleted on their own (`empty`): one delete took 200 ms once, and the next picture waited for it.
- With these changes, 100 window shots during 50 s of scrolling (an agent's and the wheel's together, on a page without white): none blank.
- `herdr-app check` doesn't run `init` past `checking()`, so whether `cx.bind_keys` took the keys shows only in a real tab (it answers 6).

Edge's lifetime, measured the same way:

- When a tab closes, its pane is already gone from `panes()` by the time `close()` runs. `close()` reads from that whether the tab closed or Herdr quits (see Spaces, sign-ins and Edge's end). A hot reload of the mod doesn't call `close()`.
- A copy whose Edge connection ends (Edge ended by hand or crashed) connects again: Edge starts if needed, and a new page opens at the same address. If connections keep ending within seconds, it stops after two tries and shows the error over the last picture, with Try again.
- A tab that was never shown doesn't start its copy, so `tab.new` with `focus: false` tests none of this.
- The profile, measured on a real Edge started through the script (a probe name and a scratch profile):
  - **Size:** After one page it held about 390 files; the shared one had grown to 465 MB over a day of testing.
  - **Timing:** It was gone about 1 s after `Browser.close`, after `hc kill` plus `wipeRun`, and after the watched process ended. In `close()`, `hc kill` took 120 ms and starting the wipe 140 ms.
  - **Rename while held:** Renaming fails while a file in it is still open, so it is retried.
  - **Long paths:** Edge's deepest files lie past 260 characters, which `Remove-Item` in PowerShell 5 can't delete. Folders set aside go through `[IO.Directory]::Delete` with `\\?\` instead.
  - **Next start:** While a just-ended Edge's script still holds the name, `hc run` is refused. `edgePort` asks again each second.

Try it without the button: `herdr-app do tab.new --mod nebula-browser --props '{"id":"t1","url":"https://duckduckgo.com"}'`, then `herdr-app shot`.

Clicks and keys can be tried without the keyboard. `PostMessage` to Herdr's main window reaches only Herdr, even when it isn't in front. Post `WM_LBUTTONDOWN`/`WM_LBUTTONUP` at a point on the page, in client pixels as `herdr-app shot` shows them, then `WM_KEYDOWN`/`WM_KEYUP`. The wheel: `WM_MOUSEMOVE` at the point, then `WM_MOUSEWHEEL` with the delta (-120 a notch down) in the high word of `wParam` and the point in screen pixels (`ClientToScreen`) in `lParam`; `Start-Sleep` between two takes at least 16 ms. How many pictures a pane shows: watch `data/nebula-browser/frames/` for new `<id>-<n>.jpg` files. Then read the field over DevTools, e.g. `document.activeElement.value`. Don't use SendKeys or SendInput: they go to whichever window is in front. Click first: without the click the page doesn't have the keyboard, and the keys go somewhere else in Herdr. Handlers in the view that throw fail without a word, so for a key that seems not to arrive, catch and write down the error.

### Agents in the browser

`mcp/nebula-browser.mjs` is an MCP server that Claude Code starts (stdio, one JSON message per line; only Node, 22 or newer for `fetch` and `WebSocket`). It is not a mod, and Herdr's updates don't copy it. `install` copies it and `cdp.js` to `~/.claude/mcp/nebula-browser/` and runs `claude mcp remove --scope user nebula-browser`, then `claude mcp add --scope user nebula-browser -- node <copy>` (through a shell: `claude` is a `.cmd` on Windows). It imports `cdp.js` from next to itself, else from `../mods/nebula-browser/`, so where Edge is, how it starts and how a key becomes DevTools events exist once.

- **One Edge, one connection.** The server connects to the browser address of the shared Edge (`DevToolsActivePort`, then `/json/version`) and attaches to pages as flat sessions (`Target.attachToTarget`, `flatten`). The pane keeps its own connection to `/devtools/page/<id>`; two clients on one page work (measured: both evaluate, the pane's screencast and screenshots go on).
- **A page is always in a pane.** `open` makes the page (`Target.createTarget` in the session's context), then splits a `nebula-browser` pane to the right of the agent's terminal with props `{ id, url, target, agent }`. The terminal's pane comes from `HC_TERMINAL_ID` and `herdr-app ls`; a further page goes below the one before it; with no such pane it is a tab with `focus: false`. The server makes the page and not the pane, because a pane in a tab that isn't in front doesn't start its copy until it shows: the page exists and works meanwhile, and the copy takes it (`props.target`) when it starts. If Herdr can't make the pane, the page is closed again and `open` fails. Measured: `pane.split` with a `pane` in a tab of a space that isn't shown works, takes 0.5 s, and leaves the shown space, tab and focused pane as they were. A page made with `newWindow`, 1200×800, has that size until its pane shows (without it: 756×487, Edge's own); a second page in a context without `newWindow` is refused a size ("Target position can only be set for new windows").
- **Not verified in a window:** the split when the agent's own tab is in front. The server reads `focused_pane` before and after and gives the keyboard back to the split pane with `pane.focus` if the split took it; whether it does take it, and the line over the page with its buttons in a live pane, were only run under `herdr-app check` (a copy of the mod with the state set renders all three lines; a wrong method there fails the check).
- **Browser contexts**, measured on a scratch profile (Edge 159, `--headless=new`):
  - **Work:** `Target.createBrowserContext` answers in 7 ms; `Target.createTarget` with its `browserContextId` makes a page that `/json/list` lists and `/devtools/page/<id>` drives like any other: evaluate, screenshot and screencast frames came through a second connection.
  - **Apart:** a cookie the default context's page had set wasn't sent for the context's page, which got its own; a second page in the same context had it. `Storage.getCookies` counted 1 in the context, 17 in the default one.
  - **Disk:** nothing. A page in the context and one in the default context each set a cookie, `localStorage`, an IndexedDB entry and a cacheable body with a marker; after 20 s and after 40 s the default page's markers were in `Default\Cache`, `Local Storage`, `IndexedDB` and `History`, and none of the context page's markers was in any file of the profile.
  - **Dropped:** with `disposeOnDetach`, closing the connection that made the context closed its pages (the pane's socket ended 12 ms later) and removed it. Without it the context and its pages stayed until `Target.disposeBrowserContext`. Closing a context's last page keeps the context: a page made in it afterwards still had the cookie. So a session's sign-ins last until the server ends, Edge ends, or the last page that anyone has open is closed.
- **The pane and the server share two files per page** under `data/nebula-browser/agents/` (a mod can write only under `~/.config/herdr-app`, and `<mod>.<command>` reaches shown copies only). `<target>.json`: the server writes `{ agent, at, action, pane }` with each tool that changes the page; the pane reads it once a second for its own page, shows the line, and learns which pane it is (so `ownPane()` is right with several browser panes, and the page's title goes to the pane instead of the agent's tab). `<target>.hold`: the pane writes it on Take over and deletes it on Hand back; the server looks before each tool that changes the page and refuses. On a tab the person opened, the line shows for a minute after the agent's last action. A new session deletes the files of pages that no longer exist.
- **The agent's session ends:** the server closes its pages and panes on end of input, SIGINT and SIGTERM (measured with one page: about 1.5 s, ending Edge included). Ended hard, Edge still drops the context; the pane then says the agent's session ended (it doesn't open a new page by itself, which would be in the person's context) and offers Open it yourself.
- **Edge's lifetime** is Edge's script's business (see Spaces, sign-ins and Edge's end): the session's context counts there like a space's, so Edge runs while the session has a page. With its last page closed the server ends its connection, Edge drops the context, and the script ends Edge once nobody else uses it. When Edge isn't running, `open` writes the script and starts it, exactly as a pane does. When Edge ends in the middle, the next tool says so, the session's panes close, and the next `open` starts again. Measured with probe names on a scratch home (with the script before this one): the first `open` took 5.8 s including Edge's start, one right after Edge was ended 17 s (the ended Edge's script holds the name while it deletes the profile).
- **Whose page.** A page in a space's context (the contexts the spaces' files name) is the person's, like one in Edge's own context; any other context is another agent's.
- **Refs of elements the page made anew.** A page that draws a list again (GitHub's file list while it scrolls) makes new elements, and the old refs fail ("Node is detached from document"; an element taken out of the page still answers `DOM.resolveNode`, so `isConnected` is asked first). Each snapshot's refs are kept with role and name; a ref that is gone is looked for in a new accessibility tree (`refind`), and the tool goes on with the one element that has both, saying so. None or several, or an element without a name: the error as before. A navigation forgets the names. Tried on a page that redraws two links: the click went to the new link; with a second link of the same name added it failed as before.
- **Snapshot.** `Accessibility.getFullAXTree` instead of a walk over the DOM: Edge already leaves out what is hidden or decorative, names every control as a screen reader would, and gives each node its `backendDOMNodeId`, which is the ref (`e<id>`) and stays the same while the element exists, so no state is put into the page. A frame's tree hangs on its `Iframe` node: a frame of the same site through `frameId`, a frame of another site (its own process) through its own session (`Target.setAutoAttach`), with refs `f<n>e<id>`. A click goes to the middle of `DOM.getContentQuads` after `DOM.scrollIntoViewIfNeeded`, plus the frame element's content box for a frame in its own process (measured: a button in a `localhost` frame on a `127.0.0.1` page was hit). The 15 tool definitions are 5.9 KB, which every session carries; a snapshot is cut at 6000 characters unless asked otherwise.
- **What the person sees of the agent's work.** The pane was told of the agent only by `<target>.json`, read once a second, so it stayed at the slow pace for up to a second after each action. Measured through the files' arrival: one `scroll` of 600 px gave 1 or 2 pictures; ten in a row 6.4 a second with waits up to 249 ms. Now a frame that has scrolled, and a navigation, set the quick pace by themselves, the file is read when it changes (`watchFolder`, with the read once a second kept), and the server sends a `scroll` as wheel steps of at most 100 px every 16 ms, because headless Edge doesn't animate a scroll and one jump is hard to follow: one `scroll` of 600 px gives 5 or 6 pictures in 0.6 s, ten in a row 13.6 a second. A click or a navigation changes the picture once or twice, and that is what comes: the first picture 50 to 160 ms after the call.
- **The agent's screenshots.** One of the view sends the pane one more frame, nothing else. One of the whole page lays the page out at its full height for a moment, and one frame of that came to the pane (985×8000 for a 1000×700 pane, shown squeezed); the pane leaves out a frame more than a fifth higher than the size it asked for. The page's size is as before afterwards.
- **Loading.** A page back from the back/forward cache fires no `Page.loadEventFired` (`navigate back` waited its whole 10 s), so `Page.frameStoppedLoading` counts too. Requests still open when a new load starts are forgotten, or `wait idle` waits for requests of the page before (7 s measured).
- **`evaluate`** runs the script with `replMode` (an `await` at the top, `let x` again in the next call) and without `returnByValue`: measured with Edge, `replMode` hands back a promise the script returns unawaited, which by value was `{}`, and a rejection vanished. A promise is then awaited (`Runtime.awaitPromise`), any other object read by value (`Runtime.callFunctionOn`), and the object group let go (`Session.script`).
- **Try it without Claude:** write JSON-RPC lines to `node mcp/nebula-browser.mjs` (`initialize`, then `tools/call` with `open`, `snapshot`, …). `NEBULA_BROWSER_DEBUG=1` prints each `herdr-app do` and its answer to stderr. Close what you open: an `open` makes a real pane.
- Where `os.tmpdir()` is a short (8.3) path, PowerShell 5's `Rename-Item -LiteralPath` doesn't find a folder under it. The two profile tests in `tests/browser-cdp.test.mjs` fail on such a machine for that reason, before any change, and a scratch profile for a probe needs the long path. The real profile (`~/.cache`) isn't affected.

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

`nebula-usage` reads the logins Claude Code and Codex already have, runs the usage commands of `agy`, `muse` and `grok` where they are installed (`where`/`command -v` first; on Windows through `cmd /d /c`, so `.cmd` shims work; `agy` with `AGY_CLI_DISABLE_AUTO_UPDATE=true`, since its updater opens a terminal window on Windows), and calls Z.ai, Kimi Code and Moonshot with their keys, every 5 minutes while the window is visible. A provider this computer doesn't have is looked for again every 30 minutes. Try it without clicking:

```sh
herdr-app do nebula-usage.next      # what › (in the rail a click) does: the next signed-in provider
herdr-app do nebula-usage.prev      # what ‹ does: the one before
herdr-app do nebula-usage.refresh   # every provider, now
herdr-app shot                      # look at it
```

The calls are the providers' internal ones (Claude Code's `/usage`, Codex's `/status`; the others as CodexBar reads them); `usage.js` turns their answers into rows, so a changed answer is fixed there and in `tests/usage.test.mjs`. The mod never renews a login: an expired one shows a note until the agent renews it.
