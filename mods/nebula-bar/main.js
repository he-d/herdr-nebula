import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, theme, run, exec, window, props, layout, shared, setShared, focused, home, appHome, readTextFile, nextCommand, notify, openOverlay, closeOverlay, settings, checking } from "herdr";
import * as fs from "fs/promises";
import { matchWallpaper, nextWallpaper, setZoomBorder, ZOOM_BORDER } from "./wallpaper.js";
import { SelectionWatch, selectionKey } from "./copied.js";
import { COPIED } from "./system-notify.js";
import { checkUpdate, applyUpdate } from "./update.js";
import { BROWSER_FIND, browserTab, panelTab, clearFiles } from "./browser.js";
import { requestFocus, OPTIONAL_PANELS, panelShown, effectOn } from "./section.js";
import { panelWidth, PANEL_COMMANDS } from "./panel.js";

const NAMES = { devops: "DevOps", github: "GitHub" };

// alt-s / alt-a / alt-f / alt-g / alt-d / alt-i (keys.json): bring a section into
// view, then hand it the keyboard. Pressed again while its side panel shows and has the keyboard,
// it closes the panel. A panel switched off in Settings → Panels stays closed and says so.
function focusSection(target) {
  if (OPTIONAL_PANELS.includes(target) && !panelShown(target)) {
    notify({ title: `${NAMES[target]} panel is off`, body: "Turn it on in Settings → Panels." });
    return;
  }
  let toggle = false;
  if (target === "spaces" || target === "agents") {
    if (find(layout(), "sidebar")?.hidden) run("layout.show", { id: "sidebar" });
  } else {
    const root = layout();
    toggle = !find(root, "panel")?.hidden && find(root, "panel-body")?.active === target;
    run("layout.select", { stack: "panel-body", child: target });
    if (target === "changes") run("layout.select", { stack: "changes", child: "changes-view" });
    run("layout.show", { id: "panel" });
  }
  requestFocus(target, toggle);
}
const SECTIONS = { "focus-spaces": "spaces", "focus-agents": "agents", "focus-files": "files", "focus-changes": "changes", "focus-devops": "devops", "focus-github": "github" };

// alt-+ / alt-- / alt-0 in Files (keys.json) and the palette: the side panel wider, narrower, or
// back to the layout's width (panel.js). From the palette it shows Files first, if it isn't showing.
function resizeFiles(how) {
  const root = layout(), panel = find(root, "panel");
  if (!panel) return;
  if (panel.hidden || find(root, "panel-body")?.active !== "files") {
    run("layout.select", { stack: "panel-body", child: "files" });
    run("layout.show", { id: "panel" });
  }
  run("layout.resize", { id: "panel", px: panelWidth(panel.size?.px, how) });
}

// The black hole (nebula-blackhole) covers the window, plays, and then closes what `props` says:
// { mode: "app" } the window, { mode: "tab", preview: true } nothing. See that mod's main.js.
const blackhole = (props) => openOverlay({ mod: "nebula-blackhole", kind: "window", key: "nebula-blackhole", frame: "none", width: 1, height: 1, props });
// The close button and the palette's Quit: the galaxy swallows the screen, then the window closes.
// Asked again while it plays: no second show, the window closes now.
let quitAt = 0;
const quit = () => {
  // Switched off in Settings → Look, or clicked again while it plays: close at once.
  if (!effectOn() || Date.now() - quitAt < 3000) return void run("window.close");
  quitAt = Date.now();
  blackhole({ mode: "app" });
};

const own = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same toggle as nebula-chrome's header: the rail goes by width.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  const narrow = (width ?? Infinity) < 160;
  if (!narrow) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow);
  run("layout.resize", { id: "sidebar", px: narrow ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// A browser in a new tab of the shown space: terminal-browser, or on Windows nebula-browser.
function openBrowser(path, windows) {
  run("tab.new", windows ? panelTab(Date.now().toString(36) + Math.random().toString(36).slice(2, 6), spaces().find((s) => s.active)?.id) : browserTab(path));
}

// The palette's Clear browser data (Windows): the shown space's cookies, cache and site storage,
// and its kept sign-ins. Its browser tabs stay and load their pages again.
async function clearBrowserData() {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  const files = clearFiles(space.id), at = (rel) => `${appHome()}/${rel}`;
  const open = (await readTextFile(at(files.context)).catch(() => null)) !== null;
  const kept = await fs.unlink(at(files.signins)).then(() => true, () => false);
  if (open) await fs.writeFile(at(files.ask), "").catch(() => {});
  notify(open || kept
    ? { title: "Browser data cleared", body: `${space.name}: cookies, cache, site storage and kept sign-ins are gone. Its browser tabs load their pages again.` }
    : { title: "No browser data", body: `${space.name} has none.` });
}

export default class NebulaBar extends View {
  init(_props, cx) {
    // The bar is in the layout twice; one copy takes the key and watches terminal selections.
    if (props()?.part !== "left") return;
    this.selection = new SelectionWatch();
    // The browser button: where terminal-browser is found (asked once), and always on Windows,
    // where it opens nebula-browser (browser.js).
    const windows = window()?.platform === "windows" || /^[a-z]:/i.test(home() ?? "");
    this.windows = windows;
    this.browser = windows;
    if (!windows && !checking()) {
      cx.spawn(async (cx) => {
        const r = await exec(BROWSER_FIND[0], BROWSER_FIND.slice(1)).catch(() => null);
        this.browserPath = r?.code === 0 ? r.stdout.trim() : null;
        this.browser = Boolean(this.browserPath);
        cx.notify();
      });
    }
    // Each step touches cx, so a reloaded bar's old loop ends instead of eating the key.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "next-wallpaper") await nextWallpaper();
        // Settings sends this when "Desktop wallpaper" is switched.
        if (command === "match-wallpaper") await matchWallpaper();
        // Mod Manager's Update on one of the layout's mods.
        if (command === "update") await applyUpdate();
        // Settings → Updates' Check now. Not awaited: the section keys don't wait for GitHub.
        if (command === "check-update") checkUpdate().catch(() => {});
        if (SECTIONS[command]) focusSection(SECTIONS[command]);
        if (PANEL_COMMANDS[command]) resizeFiles(PANEL_COMMANDS[command]);
        if (command === "quit") quit();
        if (command === "clear-browser-data") await clearBrowserData();
        // Plays the effect and closes nothing: `herdr-app do nebula-bar.blackhole-preview` (the
        // tab's: blackhole-tab-preview). With a number, a still at that percent for 4 s: blackhole-preview-60.
        const preview = /^blackhole(-tab)?-preview(?:-(\d+))?$/.exec(command);
        if (preview) blackhole({ mode: preview[1] ? "tab" : "app", preview: true, ...(preview[2] ? { still: Number(preview[2]) / 100 } : {}) });
        cx.notify();
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        await cx.sleep(10000);
        await checkUpdate();
        cx.notify();
        await cx.sleep(6 * 60 * 60 * 1000);
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        await cx.sleep(60000);
        await matchWallpaper();
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const part = props()?.part;
    const row = h_flex().id(`nebula-${part}`).size_full().items_center().bg(t.chrome).text_size(12).text_color(t.muted).overflow_hidden();
    if (part === "right") return this.right(row, t);
    return this.left(row, t);
  }

  // A mouse selection in a terminal, which Herdr copied when the button went up: as in the herdr
  // TUI the highlight goes and a short note says so (copied.js). With Herdr's `copy_on_select: false`
  // nothing was copied, and the selection stays for Ctrl+Shift+C.
  released(cx) {
    const done = this.selection?.release(focused(), Date.now());
    if (!done || settings()?.copy_on_select === false) return;
    cx.timer.after(done.wait, () => {
      // A press since (the third click of a triple click, a new selection) made another one: it counts.
      if (selectionKey(focused()) !== done.key) return;
      run("terminal.clear_selection", { terminal: done.terminal });
      // One note at a time, however fast you copy.
      if (this.copiedNote) closeOverlay(this.copiedNote);
      this.copiedNote = notify({ title: COPIED, level: "success", timeout: 1500 });
    });
  }

  // The right part holds the window buttons, or nothing where the system draws its own.
  fit(buttons) {
    this.buttons = buttons;
    const px = buttons ? 90 : 0, current = find(layout(), "bar-right")?.size;
    if (current && current.px !== px) run("layout.resize", { id: "bar-right", px });
  }

  left(row, t) {
    if (!this.matched) {
      this.matched = true;
      matchWallpaper();
    }
    const list = spaces();
    const zoomed = Boolean(list.find((s) => s.active)?.tabs.find((tab) => tab.active)?.zoomed);
    if (zoomed !== this.zoomed) {
      // First render only fixes a thick frame left over from a zoom when the app quit.
      if (zoomed || this.zoomed !== undefined || find(layout(), "main")?.content?.pane?.focus?.width === ZOOM_BORDER) setZoomBorder(zoomed);
      this.zoomed = zoomed;
    }
    const space = list.find((s) => s.active);
    const f = focused();
    this.selection?.see(f, Date.now());
    const cwd = f?.cwd;
    // Windows folders come with backslashes.
    const here = cwd ? (cwd === home() ? "~" : cwd.split(/[\\/]/).filter(Boolean).pop()) : null;
    const sep = () => div().flex_none().mx(10).text_color(t.border).child("│");
    // macOS draws its window buttons over this corner; leave them room.
    const w = window();
    // Toggling the system title bar adds or removes the bar's window buttons.
    const buttons = Boolean(w?.buttons);
    if (buttons !== this.buttons) this.fit(buttons);
    return row.pl(w?.platform === "macos" && !w.fullscreen ? 76 : 4)
      // The whole window's left drags and releases, terminals' too, for `released`.
      .on_window_mouse_move((e) => this.selection?.move(e.pressed_button === "left", Date.now()))
      .on_window_mouse_up("left", (_e, cx) => this.released(cx))
      .child(own(div().id("menu").flex_none().size(24).mr(6).flex().items_center().justify_center().cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click(() => run("mod.open", { name: "nebula-palette" }))
        .text_color(t.accent).child(svg("mods/nebula-bar/nebula.svg").size(14))))
      .child(own(div().id("sidebar-toggle").flex_none().w(30).h_full().flex().items_center().justify_center().cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(toggleSidebar)
        .child(svg("mods/nebula-chrome/sidebar.svg").size(14))))
      .when(this.browser === true, (el) => el.child(own(div().id("browser").flex_none().w(30).h_full().flex().items_center().justify_center().cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => openBrowser(this.browserPath, this.windows))
        .tooltip(this.windows ? "Browser in a new tab (Edge, prototype)" : "terminal-browser in a new tab")
        .child(svg("mods/nebula-bar/globe.svg").size(14)))))
      .child(own(div().id("search").flex_none().w(30).h_full().flex().items_center().justify_center().cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => run("mod.open", { name: "nebula-picker" }))
        .child(svg("mods/nebula-chrome/search.svg").size(14))))
      .when(Boolean(space), (el) => el.child(sep())
        .child(div().flex_none().text_color(t.foreground).child(space.name))
        // The focused terminal may have moved away from the folder its space was named after.
        .when(Boolean(here) && here !== space.name, (e) => e.child(div().flex_none().ml(8).text_color(t.muted).child(here)))
        .when(Boolean(space.branch), (e) => e.child(div().flex_none().ml(8).text_color(t.dim).child(space.branch)))
        .when(Boolean(space.machine), (e) => e.child(div().flex_none().ml(8).text_color(t.dim).child(`@${space.machine}`))));
  }

  right(row, t) {
    const w = window();
    const btn = (id, icon, cmd, danger) => own(
      div().id(id).flex_none().w(30).h_full().flex().items_center().justify_center().cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(danger ? t.blocked : t.hover).text_color(danger ? t.background : t.foreground))
        .on_click(() => (typeof cmd === "function" ? cmd() : run(cmd)))
        .child(svg(`mods/nebula-bar/${icon}.svg`).size(14)));
    return row.justify_end()
      .when(Boolean(w?.buttons), (el) => el
        .child(btn("wb-min", "win-min", "window.minimize"))
        .child(btn("wb-max", w.maximized ? "win-restore" : "win-max", "window.maximize"))
        .child(btn("wb-close", "win-close", quit, true)));
  }
}
