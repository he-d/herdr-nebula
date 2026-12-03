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
| Self-update from this repo (`REPO`; on Windows the PowerShell copy and removal) | `mods/nebula-bar/update.js` |
| Files tree, preview, editor and save | `mods/nebula-files/main.js` |
| Spaces list | `mods/nebula-spaces/main.js` |
| Agents list | `mods/nebula-agents/main.js` |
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
| Settings state, persistence, machine actions | `mods/nebula-settings/main.js` |
| Layout, theme, appearance, font pickers | `mods/nebula-settings/look.js` |
| Settings buttons, rows, toggles, steppers | `mods/nebula-settings/controls.js` |
| Mod installation, updates, removal | `mods/nebula-mod-manager/core.js` |
| Mod Manager text contrast and colors | `mods/nebula-mod-manager/palette.js` |
| Mod Manager navigation and display | `mods/nebula-mod-manager/main.js` |
| Files, Changes, DevOps and GitHub buttons, reopen closed tab: snapshot and reopen key | `mods/nebula-tabs/main.js` |
| DevOps panel: sign-in (az), REST calls, list, detail and keys | `mods/nebula-devops/main.js` |
| DevOps: remote parsing, shown states (`STATES`), query (`@me`), rows, detail fields and mentions | `mods/nebula-devops/ado.js` |
| GitHub panel: `gh` calls, list, detail and keys | `mods/nebula-github/main.js` |
| GitHub: remote parsing, search (`assignee:@me`), rows, comments | `mods/nebula-github/gh.js` |
| Work item panels (shared): location, links, the list/detail split, the detail | `ui/worklist.js`, then `npm run sync-ui` |
| Age, pictures to links (shared, no imports, tested) | `ui/text.js`, then `npm run sync-ui` |
| Which optional panels show (Settings → Panels) | `ui/section.js` (`panelShown`, `showPanel`), `mods/nebula-settings/main.js` |
| Reopen: agent resume commands | `mods/nebula-tabs/reopen.js` |
| Reopen: process scan, exact pane tree restore | `mods/nebula-tabs/reopen.py` |
| Keybindings list | `mods/nebula-keys/main.js` |
| Browser button: the Ghostty and terminal-browser command, and the check whether it can start (`BROWSER_CHECK`) | `mods/nebula-bar/browser.js` |
| Notifications (layout root `toast`) | `mods/nebula-toast/main.js` |
| Terminal right-click menu (layout root `terminal_menu`), space and tab menus | `mods/nebula-menu/main.js` |
| Go-to picker (search button, palette) | `mods/nebula-picker/main.js` |
| Add a machine dialog | `mods/nebula-machine-add/main.js` |

## Shared UI

Edit `ui/components.js` for surfaces, headings, controls, inputs and menu rows, `ui/actions.js` for dialog routing, `ui/scroll-rail.js` for the collapsed sidebar, `ui/section.js` for section focus and the optional panels, `ui/worklist.js` and `ui/text.js` for the DevOps and GitHub panels. Then run `npm run sync-ui` once to update every consumer.

Herdr rejects imports outside a mod folder. `scripts/sync-ui.mjs` copies the shared sources into each mod that imports them (`ui.js`, `ui-actions.js`, `scroll-rail.js`, `section.js`, `worklist.js`, `text.js`). Do not edit those generated copies; `npm test` checks that they match.

## Check changes

From the repo root, run `npm test` (Node's built-in runner, no install step; provider tests use fake login files and HTTP responses). On Windows, 17 tests fail before any change because they need Linux (`/proc`, `sh`, `python3`, symlinks, `file://` paths); compare the failing set with that.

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

The Browser button in the top bar starts [terminal-browser](https://terminal-browser.com/) on DuckDuckGo in a new Ghostty window, through the login shell. The layout does not install these programs; the button only shows where `BROWSER_CHECK` finds `setsid`, `ghostty` and `terminal-browser` (never on Windows).
