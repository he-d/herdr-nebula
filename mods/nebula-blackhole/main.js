// The black hole: a window over the whole app that redraws what is on screen and lets a black
// hole swallow it. Opened by nebula-bar (quit) and nebula-close (closing the shown tab or space) with
//   props: { mode: "app" | "tab", preview?: true, still?: 0..1, request? }
// "app": the wallpaper's galaxy starts to turn counterclockwise, moves to the middle, becomes a
// black hole and pulls in every piece of text; then the window closes. "tab": a small hole in the
// tab's area takes that tab's text; then nebula-close closes the tab or the space (`request`). `preview` plays
// it and closes nothing (`still`: holds that moment for 4 s instead, to look at). Any key or click ends it at once (and closes what it was about to).
//
// Herdr's own text can't be moved, so this draws a copy: each terminal's screen from `hc read`,
// placed over the real text (pane rectangles from the layout and the tab's split tree), cut
// into pieces that each follow a spiral. Terminal text is only ever held in this view's memory.
// The timing, geometry and paths are in effect.js; the sprite sheet comes from
// scripts/generate-blackhole-sprites.mjs.

import { View, div, image } from "gpui-kit";
import { props, layout, settings, theme, fonts, spaces, panes, agents, focused, hc, exec, run, appHome, closeOverlay, shared, setShared, checking, window as win } from "herdr";
import {
  APP_MS, TAB_MS, SHEET, STARS, FLASH, GALAXY, MAX_CHUNKS, clamp, smoothstep, stageAt, frameAt, cellOf, coverRect, layoutRects,
  paneRects, guessPaneRects, tabTree, textGrid, chunkScreens, screenLines, schedule, fall, heatColor,
} from "./effect.js";

const INK = "#0d0d14"; // the wallpapers' darkest colour
const LOAD_MS = 400; // wait at most this long for the screens before starting without them
const RULER = { count: 40, size: 20 }; // the line of text that measures the terminal font
const STILL_MS = 4000; // how long a preview's still stays
const FADE_MS = 180; // the copy fading away after a preview or a closed tab
const WALLPAPER = { width: 1920, height: 1080 }; // the layout's own pictures

// The core's herdr-app document (spaces, tabs, split trees): `hc connect` speaks JSON-RPC on
// stdin, and exec has no stdin, so a shell pipes the one request this mod ships.
async function splitDocument() {
  const windows = win()?.platform === "windows";
  const r = windows
    ? await exec("cmd", ["/d", "/c", "type mods\\nebula-blackhole\\doc-get.json | hc connect"], { cwd: appHome(), timeout: 3000 })
    : await exec("sh", ["-c", "hc connect < mods/nebula-blackhole/doc-get.json"], { cwd: appHome(), timeout: 3000 });
  return JSON.parse(r.stdout.split("\n").find((line) => line.trim()) ?? "null")?.result?.value ?? null;
}

const short = (path) => String(path ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

export default class BlackHole extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.mode === "tab" ? "tab" : "app";
    // Opened without props (mod.open from a list of mods), it must never close the window.
    this.preview = p.preview === true || !p.mode;
    this.duration = this.mode === "tab" ? TAB_MS : APP_MS;
    this.still = this.preview && Number.isFinite(p.still) ? clamp(p.still, 0, 1) : null;
    this.phase = "load"; // load → play → (hold →) fade → closed
    this.pieces = [];
    this.opened = Date.now();
    // `herdr-app check` runs init for real: no programs, no keyboard, no timers there.
    if (checking() || !p.overlay) return;
    this.pane = focused()?.pane ?? null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.measure();
    cx.spawn(async (cx) => {
      // Start on time even if a terminal is slow to answer: then with less text.
      await Promise.race([this.gather().catch(() => null), cx.sleep(LOAD_MS)]);
      if (this.phase !== "load") return;
      this.phase = "play";
      this.started = Date.now();
      cx.notify();
    });
    // The spiral paths are not something `transition` can follow, so this one short effect
    // redraws on a timer; the timer ends with the overlay.
    cx.timer.every(16, (cx) => this.tick(cx));
  }

  // The window, the layout's rectangles and where the stage is, in px at zoom 1.
  measure() {
    const s = settings();
    const zoom = Number(s.zoom) || 1;
    const view = globalThis.window.viewport_size();
    this.width = view.width / zoom;
    this.height = view.height / zoom;
    const root = layout();
    this.rects = layoutRects(root, this.width, this.height);
    const picture = root?.background?.image ?? "";
    // The layout's own pictures are 1920x1080; another one (the desktop's) is only faded out.
    this.wallpaper = picture.startsWith("backgrounds/nebula/") ? picture : null;
    const whole = { x: 0, y: 0, w: this.width, h: this.height };
    this.stage = this.mode === "tab" ? this.rects.tab?.rect ?? whole : whole;
    this.cover = coverRect(WALLPAPER.width, WALLPAPER.height, this.width, this.height);
    // The galaxy wallpaper's own galaxy is where the turning one starts.
    this.from = this.mode === "app" && picture.endsWith(GALAXY.file)
      ? { x: this.cover.x + GALAXY.x * this.cover.w, y: this.cover.y + GALAXY.y * this.cover.h, size: GALAXY.span * this.cover.h }
      : null;
    const installed = fonts();
    this.font = installed.includes(s.font_family) ? s.font_family : "JetBrains Mono";
    this.fontSize = Number(s.font_size) || 14;
    this.fontWeight = Number(s.font_weight) || 500;
    this.uiFont = s.ui_font_family ?? this.font;
    const pad = Array.isArray(s.terminal_padding) ? s.terminal_padding : [s.terminal_padding ?? 0, s.terminal_padding ?? 0];
    this.padding = { x: Number(pad[0]) || 0, y: Number(pad[1] ?? pad[0]) || 0 };
    this.veil = clamp(Number(s.terminal_opacity ?? 1), 0, 1);
  }

  // Reads the shown tab's screens and turns them, and the chrome's labels, into pieces.
  async gather() {
    const tabBlock = this.rects.tab;
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((t) => t.active);
    if (!tabBlock || !tab) return;
    const mine = panes().filter((p) => p.tab === tab.id);
    const frameOf = tabBlock.node.content.pane ?? {};
    const framed = mine.length > 1 || frameOf.lone;
    const header = framed && frameOf.header ? frameOf.header.height ?? 0 : 0;
    const frame = {
      border: framed ? frameOf.border?.width ?? 0 : 0, header, headerBottom: frameOf.header?.position === "bottom",
      padX: this.padding.x, padY: this.padding.y,
    };
    // Everything is asked at once: each answer takes a process, and the screen waits for them.
    // The split tree is in the core's document on the space's machine; here only for this one.
    const asked = space.machine ? null : splitDocument().catch(() => null);
    const reads = mine.filter((p) => p.terminal).map(async (p) => {
      const [info, read] = await Promise.all([hc(["get", p.terminal, "--json"]), hc(["read", p.terminal, "--json"])]);
      const { cols, rows } = JSON.parse(info.stdout);
      return { pane: p.pane, cols, rows, lines: screenLines(JSON.parse(read.stdout).text, rows, cols) };
    }).map((task) => task.catch(() => null));
    const [doc, ...read] = await Promise.all([asked, ...reads]);
    const tree = tabTree(doc, tab.id);
    const zoomed = mine.find((p) => p.zoomed)?.pane ?? null;
    const gap = frameOf.gap ?? 0;
    const rects = tree ? paneRects(tree, tabBlock.rect, gap, zoomed)
      : zoomed ? [{ pane: zoomed, ...tabBlock.rect }] : guessPaneRects(mine, tabBlock.rect, gap);
    const screens = rects.map((rect) => {
      const screen = read.find((s) => s?.pane === rect.pane);
      return screen && { grid: textGrid(rect, screen.cols, screen.rows, frame), lines: screen.lines };
    }).filter(Boolean);

    const labels = this.mode === "app" ? this.labels(space, mine, rects, frame) : [];
    const lists = chunkScreens(screens, Math.max(40, MAX_CHUNKS - labels.length));
    const pieces = [];
    screens.forEach((screen, i) => {
      const { x, y, cellW, cellH } = screen.grid;
      for (const piece of lists[i]) {
        pieces.push({
          // With the font's advance measured (a monospace one is near 0.6), the copy's letters are
          // as wide as the terminal's cells.
          text: piece.text, font: this.font, size: this.advance > 0.4 && this.advance < 0.8 ? cellW / this.advance : this.fontSize, weight: this.fontWeight, line: cellH,
          w: piece.text.length * cellW, x: x + (piece.col + piece.text.length / 2) * cellW, y: y + (piece.row + 0.5) * cellH,
        });
      }
    });
    for (const label of labels) {
      const w = label.text.length * label.size * 0.6;
      pieces.push({ ...label, font: this.uiFont, weight: 400, line: label.size * 1.4, w, x: label.x + w / 2 });
    }
    // Stage coordinates, and each piece's own start and end.
    const cx = this.stage.w / 2, cy = this.stage.h / 2;
    const reach = Math.hypot(cx, cy);
    pieces.forEach((piece, i) => {
      piece.x -= this.stage.x;
      piece.y -= this.stage.y;
      Object.assign(piece, schedule(Math.hypot(piece.x - cx, piece.y - cy), reach, i));
    });
    this.pieces = pieces;
  }

  // The chrome's text, redrawn from live data where the default Nebula layout shows it. Other
  // mods' rendered text can't be read, so the places are approximate: [{ text, x, y, size }]
  // with x the left edge and y the middle of the line.
  labels(space, mine, rects, frame) {
    const out = [];
    const put = (rect, x, y, text, size = 12) => {
      if (rect && text && x < rect.w - 20 && y < rect.h - 6) out.push({ text: String(text).slice(0, 40), x: rect.x + x, y: rect.y + y, size });
    };
    const r = this.rects.rects;
    const all = spaces();
    put(r["bar-left"], 136, 15, [space.name, short(focused()?.cwd), space.branch].filter(Boolean).join("  "));
    if ((r.sidebar?.w ?? 0) >= 160) {
      put(r.spaces, 18, 23, `spaces ${all.length}`, 11);
      all.slice(0, 12).forEach((s, i) => put(r.spaces, 40, 55 + i * 28, s.name));
      const list = agents();
      put(r.agents, 18, 23, `agents ${list.length}`, 11);
      list.slice(0, 10).forEach((a, i) => put(r.agents, 44, 76 + i * 28, a.title || a.program?.name));
      [["Prefs", 39, 28], ["Keys", 149, 28], ["Mods", 39, 57], ["Add", 149, 57]].forEach(([text, x, y]) => put(r["sidebar-footer"], x, y, text));
      // The usage block's lines, as nebula-usage last drew them.
      (shared("nebula-usage.lines") ?? []).forEach((text, i) => put(r["sidebar-usage"], 14, 17 + i * 19, text, i ? 11 : 10.5));
    }
    space.tabs.slice(0, 8).forEach((t, i) => put(r.tabs, 30 + i * 189, 16, t.name.slice(0, 18)));
    if (r.tabs) [["Files", 296], ["Changes", 228], ["DevOps", 137], ["GitHub", 51]].forEach(([text, right]) => put(r.tabs, r.tabs.w - right, 16, text));
    if (frame.header && !frame.headerBottom) {
      for (const rect of rects) {
        const pane = mine.find((p) => p.pane === rect.pane);
        put(rect, 34, frame.border + frame.header / 2, pane?.name || short(pane?.cwd) || pane?.title);
      }
    }
    return out;
  }

  progress() {
    if (this.still !== null) return this.still;
    return this.started ? clamp((Date.now() - this.started) / this.duration, 0, 1) : 0;
  }

  tick(cx) {
    if (this.phase === "play" && (this.still !== null ? Date.now() - this.started > STILL_MS : this.progress() >= 1)) this.finish(false);
    else if (this.phase === "hold") {
      // A closing tab: stay until it is gone; a closing space: until the space is. A closing
      // window: until the app is; if it stays (the close was refused), give the screen back.
      const gone = this.mode === "tab" && (this.spaceId
        ? !spaces().some((s) => s.id === this.spaceId)
        : !spaces().some((s) => s.tabs.some((t) => t.id === this.tabId)));
      if (gone || Date.now() - this.held > (this.mode === "tab" && !this.spaceId ? 1500 : 2500)) this.fade();
    } else if (this.phase === "fade" && Date.now() - this.faded >= FADE_MS) return this.close();
    if (this.phase !== "load" && this.phase !== "closed") cx.notify();
  }

  // The effect is over (or was cut short): now do what it stood in front of.
  finish(aborted) {
    if (this.phase === "hold" || this.phase === "fade" || this.phase === "closed") return;
    const p = props() ?? {};
    if (this.preview) return aborted ? this.close() : this.fade();
    this.phase = "hold";
    this.held = Date.now();
    if (this.mode === "app") return void run("window.close");
    if (p.request?.command === "space.close") this.spaceId = p.request.args.id;
    else this.tabId = p.request?.args?.id ?? p.tab;
    if (p.request) {
      // nebula-close closes the tab the safe way; `played` keeps it from opening this again.
      setShared("nebula-close.requests", [...(shared("nebula-close.requests") ?? []), { ...p.request, played: true }]);
      run("nebula-close.process");
    }
    if (aborted) this.close();
  }

  fade() {
    this.phase = "fade";
    this.faded = Date.now();
  }

  close() {
    if (this.phase === "closed") return;
    this.phase = "closed";
    closeOverlay(props().overlay);
    // The keyboard goes back to where it was (a closed tab's pane is gone: Herdr picks one).
    if (this.pane && panes().some((p) => p.pane === this.pane)) run("pane.focus", { pane: this.pane });
  }

  render() {
    let root = div().id("nebula-blackhole").size_full().relative().overflow_hidden();
    if (!this.handle || this.phase === "closed") return root;
    // Any key or click ends it. Not the key that started it, still held down.
    root = root.track_focus(this.handle)
      .on_key_down((e, cx) => {
        cx.stop_propagation();
        if (!e.is_held && Date.now() - this.opened > 120) this.finish(true);
      });
    for (const button of ["left", "right", "middle"]) {
      root = root.on_mouse_down(button, (_e, cx) => { cx.stop_propagation(); this.finish(true); });
    }
    const sheet = (size) => image(SHEET.file).absolute().w(SHEET.cols * size).h(SHEET.rows * size);
    if (this.phase === "load") {
      // Nothing to see yet, but the pictures load now instead of during the first frames.
      // The ruler tells how wide the terminal font's letters are, per px of text size.
      const zoom = Number(settings().zoom) || 1;
      const ruler = div().id("ruler").absolute().left(0).top(4).font_family(this.font).font_weight(this.fontWeight).text_size(RULER.size)
        .whitespace_nowrap().opacity(0.01).child("0".repeat(RULER.count))
        .on_size_change((size) => { this.advance = size.width / zoom / (RULER.count * RULER.size); });
      return root.child(ruler).child(div().absolute().left(0).top(0).w(2).h(2).overflow_hidden().opacity(0.01)
        .child(sheet(2)).child(image(STARS.file).absolute().w(2).h(2)).child(image(FLASH.file).absolute().w(2).h(2)));
    }
    const p = this.phase === "play" ? this.progress() : 1;
    const tab = this.mode === "tab";
    const st = stageAt(p, { width: this.stage.w, height: this.stage.h }, this.from, this.mode);
    const out = this.phase === "fade" ? 1 - clamp((Date.now() - this.faded) / FADE_MS, 0, 1) : 1;
    const cover = this.cover;
    const picture = (file) => image(file).absolute().left(cover.x - this.stage.x).top(cover.y - this.stage.y).w(cover.w).h(cover.h);
    let box = div().absolute().left(this.stage.x).top(this.stage.y).w(this.stage.w).h(this.stage.h).overflow_hidden().opacity(out);

    // 1. What covers the real screen: fades in fast, so the real text gives way to its copy.
    let back = div().absolute().inset_0().bg(INK).opacity(smoothstep(0, 0.07, p));
    if (tab) {
      // The tab's area stays what it was, without its text: wallpaper under the terminal's tint.
      if (this.wallpaper) back = back.child(picture(this.wallpaper));
      back = back.child(div().absolute().inset_0().bg(theme().background).opacity(this.veil));
    } else {
      back = back.child(picture(STARS.file));
      if (this.wallpaper && st.wallpaper > 0) back = back.child(picture(this.wallpaper).opacity(st.wallpaper));
    }
    box = box.child(back);

    // 2. The galaxy becoming a black hole: two neighbouring cells of the sheet, blended.
    if (st.size > 1 && this.phase === "play") {
      const f = frameAt(st.u);
      const cell = (index, opacity) => {
        // Cut a little inside the cell (its rim is empty): the sheet's own edge can show a hairline.
        const at = cellOf(index), cut = st.size * 0.01;
        return div().absolute().left(st.x - st.size / 2 + cut).top(st.y - st.size / 2 + cut).w(st.size - 2 * cut).h(st.size - 2 * cut).overflow_hidden().opacity(opacity)
          .child(sheet(st.size).left(-at.col * st.size - cut).top(-at.row * st.size - cut));
      };
      box = box.child(cell(f.index, st.opacity));
      if (f.blend > 0.02) box = box.child(cell(f.next, st.opacity * f.blend));
    }

    // 3. The text, each piece on its spiral.
    if (this.phase === "play") {
      const centre = { x: st.x, y: st.y, hole: st.hole };
      const base = theme().foreground;
      // The copy comes in as the real text goes: where it sits a row off, that reads as a start.
      const arrive = smoothstep(0, 0.05, p);
      for (const piece of this.pieces) {
        const at = fall(p, piece, centre);
        at.alpha *= arrive;
        if (at.alpha <= 0.02) continue;
        const el = div().absolute().left(at.x - (piece.w * at.scale) / 2).top(at.y - (piece.line * at.scale) / 2)
          .font_family(piece.font).font_weight(piece.weight).text_size(Math.max(2, piece.size * at.scale)).line_height(`${Math.max(2, piece.line * at.scale)}px`)
          .whitespace_nowrap().text_color(heatColor(base, at.heat)).child(piece.text);
        box = box.child(at.alpha < 0.98 ? el.opacity(at.alpha) : el);
      }
      // 4. The last collapse: a short flash where the hole was, then (quitting) darkness.
      if (st.flash > 0.01) {
        // Clipped a little inside the picture: a scaled picture can show a hairline at its edge.
        const size = st.flashSize, cut = size * 0.03;
        box = box.child(div().absolute().left(st.x - size / 2 + cut).top(st.y - size / 2 + cut).w(size - 2 * cut).h(size - 2 * cut).overflow_hidden().opacity(st.flash)
          .child(image(FLASH.file).absolute().left(-cut).top(-cut).w(size).h(size)));
      }
    }
    if (!tab && (st.dark > 0 || this.phase !== "play")) box = box.child(div().absolute().inset_0().bg("#000000").opacity(this.phase === "play" ? st.dark : 1));
    return root.child(box);
  }
}
