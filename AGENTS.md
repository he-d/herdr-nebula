# Agent notes

herdr-nebula is a Herdr layout (`layouts/nebula.json`) with its own mods (`mods/nebula-*`). Before changing the layout, keys or mods, read `~/.config/herdr-app/AGENTS.md` (Herdr's manual for this version). Where each part lives and how to test it: `DEVELOPMENT.md`. What a person sees and the keys: `README.md`. The full brief: `RECIPE.md`.

## Rules

- Edit shared UI only in `ui/` (`components.js`, `actions.js`, `scroll-rail.js`, `section.js`, `worklist.js`, `text.js`, `editors.js`, `state-colors.js`, `titles.js`, `system-notify.js`, `program-icon.js`, `layout-rects.js`, `key-hint.js`), then run `npm run sync-ui`. The copies in the mods are generated.
- Every section (spaces, agents, files, changes, devops, github) follows `ui/section.js`: `takeFocus` on render, `fade` on its root with `track_focus` (except agents, which never fades), `Esc` → `leave()`. `FocusHandle.focus()` is refused during render; that is why `takeFocus` steps out of render first.
- Keep `"place": "none"` in every `mod.json`: the layout places its mods; a docking mod would land in whatever layout the person shows.
- The layout binds no `terminal` keys. New keys go into `layout:nebula` in `keys.json` and into the Keys table in `README.md`.
- Keep the license notices: `LICENSE` carries herdr-omarchy's license text (the code is derived from it), and the mods' own `LICENSE`/`NOTICE` files stay with them.

## Check before you finish

1. `npm test`. On Windows some tests fail before any change (they need `/proc`, `sh`, `python3`, symlinks or `file://` paths); compare the failing set, not the count of zero.
2. `herdr-app check <mod folder>` for each changed mod, after copying it to `~/.config/herdr-app/mods/`.
3. Switch to the layout (`herdr-app do layout.switch --name nebula`), look at it (`herdr-app shot`), and check `herdr-app status` shows `"errors": []`.
