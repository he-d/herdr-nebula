// A web page in a pane (a prototype, for Windows, where terminal-browser needs WSL). Microsoft Edge
// runs headless in the background, started once through herdr-core and shared by every browser
// pane; each pane is one of its pages. The pane shows the page's screencast as a picture and sends
// clicks, scrolling and keys back over the DevTools protocol.
//
// Each frame is a new file, data/nebula-browser/frames/<id>-<n>.jpg; the pane shows the last three
// stacked and deletes older ones. Measured in Herdr: a rewritten file isn't reliably shown again, a
// new name is; a new picture draws nothing while it loads, so the one under it shows meanwhile.
// Not under mods/: every file saved there makes Herdr load all pictures again, and the page blinked
// with each frame. Under data/ nothing blinks, and with the old files deleted memory stays flat.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { hc, exec, run, home, appHome, props, theme, settings, window, panes, spaces, focused, readTextFile, nextCommand, checking } from "herdr";
import { WebSocket } from "websocket";
import { Buffer } from "buffer";
import * as fs from "fs/promises";
import { EDGE_NAME, edgePaths, manifestOf, edgeRun, wipeRun, parsePort, toUrl, keyEvents, modifiers, BUTTONS, KEY_CONTEXT, BINDINGS } from "./cdp.js";

const I = (name) => `mods/nebula-browser/${name}.svg`;
const FRAMES = "data/nebula-browser/frames";
const profile = () => `${home()}\\.cache\\nebula-browser\\profile`;
const zoom = () => Number(settings()?.zoom) || 1;
// A new picture at most every GAP ms, every GAP_ACTIVE ms for ACTIVE ms after a click, key,
// scroll or navigation; the last LAYERS stacked. Measured while scrolling: about 12 a second cost
// Herdr a few percent of one core more than 8 did.
const GAP = 200, GAP_ACTIVE = 33, ACTIVE = 1500, LAYERS = 3;

async function alive(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok; } catch { return false; }
}
const readPort = async () => parsePort(await readTextFile(`${profile()}\\DevToolsActivePort`).catch(() => null));

// The shared Edge's port: the running one, else started now (Edge or Chrome, the first installed).
// Two panes starting at once: herdr-core refuses the second name, and that one waits for the port.
// Asked again each second: an Edge that just ended holds the name while its script deletes the
// profile, and a new one can start only after that.
async function edgePort(cx) {
  const was = await readPort();
  if (was && (await alive(was.port))) return was.port;
  let edge = null;
  for (const path of edgePaths(home())) if ((await readTextFile(manifestOf(path)).catch(() => null)) !== null) { edge = path; break; }
  if (!edge) throw new Error("Microsoft Edge or Google Chrome is needed and wasn't found.");
  for (let i = 0; i < 200; i++) {
    if (i % 10 === 0) await hc(edgeRun(edge, profile())).catch(() => null);
    await cx.sleep(100);
    const now = await readPort();
    if (now && (await alive(now.port))) return now.port;
  }
  throw new Error("Edge didn't start.");
}

function openOutside(url) {
  if (/^https?:\/\//i.test(url ?? "")) exec("rundll32.exe", ["url.dll,FileProtocolHandler", url]).catch(() => null);
}

export default class Browser extends View {
  init(_props, cx) {
    this.key = String(props()?.id ?? "default").replace(/[^\w-]/g, "");
    let saved = null;
    try { saved = localStorage.getItem("url"); } catch {}
    this.url = saved || props()?.url || "https://duckduckgo.com";
    this.title = ""; this.loading = false; this.error = null; this.status = "Starting Edge…";
    this.frames = 0; this.layers = []; this.trash = []; this.size = null; this.casting = false; this.history = { back: false, forward: false };
    this.waiting = new Map(); this.next = 1;
    // The page's element id is new with each start: after a reload in place Herdr keeps the old
    // id's size and wouldn't report it again.
    this.instance = Date.now().toString(36);
    this.handle = cx.focus_handle();
    this.address = InputState.new({ placeholder: "Search or enter an address" });
    this.address.set_value(this.url);
    this.address.on("submit", (_e, cx) => { const url = toUrl(this.address.value()); if (url) this.navigate(url); this.handle.focus(); cx.notify(); });
    this.address.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.address.on("blur", (_e, cx) => { this.typing = false; this.address.set_value(this.url); cx.notify(); });
    if (checking()) return;
    try { cx.bind_keys(BINDINGS); } catch {}
    this.pane = null;
    cx.spawn(async (cx) => this.connect(cx));
    // pane.go (mod.json "focusable") hands this pane the keyboard.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.handle.focus();
        cx.notify();
      }
    });
    cx.timer.every(1000, (cx) => this.pace(cx));
  }

  // Connecting -----------------------------------------------------------------------------

  async connect(cx) {
    this.error = null; this.status = "Starting Edge…"; cx.notify();
    try {
      await fs.mkdir(`${appHome()}/${FRAMES}`, { recursive: true }).catch(() => {});
      // The only browser pane: nothing in the folder is anyone's.
      await this.sweep(panes().filter((p) => p.mod === "nebula-browser").length <= 1);
      const port = await edgePort(cx);
      this.port = port;
      // This tab's own page if Edge still has it (the mod reloaded), else a new one.
      let id = null;
      try { id = localStorage.getItem("target"); } catch {}
      const list = id ? await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() : [];
      let target = list.find((t) => t.id === id && t.type === "page");
      if (!target) {
        target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(this.url)}`, { method: "PUT" })).json();
        try { localStorage.setItem("target", target.id); } catch {}
      }
      this.target = target.id;
      this.ws = await WebSocket.connect(`ws://127.0.0.1:${port}/devtools/page/${target.id}`);
      this.connectedAt = Date.now();
      this.status = "Loading…";
      cx.spawn(async (cx) => this.listen(cx, this.ws));
      await this.send("Page.enable");
      this.casting = false;
      await this.resize(cx);
      await this.readHistory(cx);
    } catch (e) {
      this.error = e?.message ?? String(e);
    }
    cx.notify();
  }

  send(method, params = {}) {
    const ws = this.ws;
    if (!ws) return Promise.resolve(null);
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      ws.write(JSON.stringify({ id, method, params })).catch(() => { this.waiting.delete(id); resolve(null); });
    });
  }

  async listen(cx, ws) {
    for (;;) {
      let raw;
      try { raw = await ws.read(); } catch { break; }
      if (this.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8")); } catch { continue; }
      if (msg.id && this.waiting.has(msg.id)) { this.waiting.get(msg.id)(msg.result ?? null); this.waiting.delete(msg.id); continue; }
      const p = msg.params ?? {};
      if (msg.method === "Page.screencastFrame") this.frame(p, cx);
      else if (msg.method === "Page.frameNavigated" && !p.frame?.parentId) {
        this.url = p.frame.url;
        try { localStorage.setItem("url", this.url); } catch {}
        if (!this.typing) this.address.set_value(this.url);
        this.readHistory(cx);
      }
      else if (msg.method === "Page.frameStartedLoading" && !p.frameId?.includes(".")) { this.loading = true; cx.notify(); }
      else if (msg.method === "Page.loadEventFired" || msg.method === "Page.frameStoppedLoading") { this.loading = false; this.readHistory(cx); }
      // A link that opens a new window opens here instead; alerts and confirms are answered yes.
      else if (msg.method === "Page.windowOpen" && p.url) this.navigate(p.url);
      else if (msg.method === "Page.javascriptDialogOpening") this.send("Page.handleJavaScriptDialog", { accept: true });
    }
    if (this.ws !== ws) return;
    this.ws = null; this.casting = false;
    // Edge went away (ended by hand, crashed): started again, on a new page at the same address.
    // Twice at most while each connection ends within seconds; then it says so and waits for Try again.
    if (Date.now() - (this.connectedAt ?? 0) > 10000) this.retries = 0;
    this.retries = (this.retries ?? 0) + 1;
    if (this.retries <= 2) cx.spawn(async (cx) => { await cx.sleep(500 * this.retries); await this.connect(cx); });
    else this.error = "The connection to Edge ended.";
    cx.notify();
  }

  // Picture --------------------------------------------------------------------------------

  // Acknowledged at once so Edge keeps sending; while one frame waits for its turn, only the newest
  // is kept. Each is a new file laid over the ones before it: a new picture draws nothing until Herdr
  // has loaded it, and those under it show meanwhile. The oldest beyond LAYERS goes; a file Windows
  // won't delete yet (Herdr still reading it) is tried again with the next frame. The writing runs
  // as its own task: the caller's cx may end before it does.
  frame(p, cx) {
    if (p.sessionId != null) this.send("Page.screencastFrameAck", { sessionId: p.sessionId });
    if (this.writing) { this.pending = p.data; return; }
    this.writing = true;
    cx.spawn(async (cx) => {
      try {
        let data = p.data;
        while (data) {
          // Short steps, so a click during a slow wait is answered at the quick pace.
          while (Date.now() - (this.wroteAt ?? 0) < this.gap()) await cx.sleep(40);
          if (this.pending) { data = this.pending; this.pending = null; }
          const n = (this.serial = (this.serial ?? Date.now()) + 1);
          try {
            await fs.writeFile(this.file(n), Buffer.from(data, "base64"));
            this.wroteAt = Date.now();
            this.layers.push(n);
            if (this.layers.length > LAYERS) this.trash.push(this.layers.shift());
            this.frames++; this.status = null;
            cx.notify();
            this.trash = (await Promise.all(this.trash.map((m) => fs.unlink(this.file(m)).then(() => null, () => m)))).filter(Boolean);
          } catch {}
          data = this.pending; this.pending = null;
        }
      } finally {
        this.writing = false;
      }
    });
  }

  gap() {
    return Date.now() - (this.activeAt ?? 0) < ACTIVE ? GAP_ACTIVE : GAP;
  }

  // Something the person did: the next pictures come quickly.
  active() {
    this.activeAt = Date.now();
  }

  file(n, relative = false) {
    return `${relative ? "" : `${appHome()}/`}${FRAMES}/${this.key}-${n}.jpg`;
  }

  // Pictures an earlier copy of this pane left (a reload, a crash), or with `all` every one there;
  // not the ones this copy shows (connecting again after Edge went away).
  async sweep(all = false) {
    const mine = new Set([...this.layers, ...this.trash].map((n) => `${this.key}-${n}.jpg`));
    const names = await fs.readdir(`${appHome()}/${FRAMES}`).catch(() => []);
    for (const name of names) if ((all || name.startsWith(`${this.key}-`)) && name.endsWith(".jpg") && !mine.has(name)) await fs.unlink(`${appHome()}/${FRAMES}/${name}`).catch(() => {});
  }

  // The page as large as the pane, in CSS pixels; the screencast restarts at that size.
  async resize(cx) {
    if (!this.ws || !this.size) return;
    const width = Math.max(200, Math.round(this.size.width / zoom())), height = Math.max(150, Math.round(this.size.height / zoom()));
    await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    if (this.visible() !== false) await this.cast(true, cx, width, height);
  }

  // Edge sends a screencast frame only when the page paints, so a still page (after a reload of
  // the mod, or back from another tab) would stay as it was: one screenshot starts it off. A
  // screencast already running refuses a second start ("Screencast is already active") and keeps
  // its old size, so it is stopped first.
  async cast(on, cx, width, height) {
    if (!this.ws) return;
    if (!on) { if (this.casting) { this.casting = false; await this.send("Page.stopScreencast"); } return; }
    const w = width ?? Math.round((this.size?.width ?? 1000) / zoom()), h = height ?? Math.round((this.size?.height ?? 700) / zoom());
    this.casting = true;
    await this.send("Page.stopScreencast");
    await this.send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: w, maxHeight: h, everyNthFrame: 1 });
    const shot = await this.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
    if (shot?.data && this.casting && cx) this.frame({ data: shot.data }, cx);
  }

  // This view's pane (to pause while its tab is hidden, and to name the tab): the only browser
  // pane, or the focused one while this view has the keyboard. Mod panes aren't told their own.
  ownPane() {
    const mine = panes().filter((p) => p.mod === "nebula-browser");
    if (this.pane && mine.some((p) => p.pane === this.pane)) return this.pane;
    if (mine.length === 1) return (this.pane = mine[0].pane);
    const f = focused()?.pane;
    if (this.handle?.is_focused() && mine.some((p) => p.pane === f)) return (this.pane = f);
    return null;
  }

  // Shown: the window is visible and this pane's tab is the one in front.
  visible() {
    if (window()?.visible === false) return false;
    if (!this.ownPane()) return true;
    const tab = panes().find((p) => p.pane === this.pane)?.tab;
    const front = spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id;
    return !tab || tab === front;
  }

  // Once a second: frames only while shown.
  pace(cx) {
    if (this.title && !this.named && this.ownPane()) this.name(this.title);
    const shown = this.visible();
    // At the pane's size only: a screencast started before it is known comes at Edge's own size.
    if (shown && !this.casting && this.ws && this.size) { this.casting = true; cx.spawn(async (cx) => this.resize(cx)); }
    else if (!shown && this.casting) this.cast(false);
  }

  // Navigation -----------------------------------------------------------------------------

  navigate(url) {
    this.active();
    this.url = url;
    this.address.set_value(url);
    this.send("Page.navigate", { url });
  }

  async readHistory(cx) {
    const h = await this.send("Page.getNavigationHistory");
    if (!h?.entries) return;
    const at = h.currentIndex, entry = h.entries[at];
    this.entries = h.entries; this.at = at;
    this.history = { back: at > 0, forward: at < h.entries.length - 1 };
    const title = (entry?.title || "").trim();
    if (title && title !== this.title) {
      this.title = title;
      this.named = false;
      this.name(title);
    }
    cx.notify();
  }

  // The tab takes the page's title.
  name(title) {
    const tab = panes().find((p) => p.pane === this.ownPane())?.tab;
    if (!tab) return;
    this.named = true;
    run("tab.rename", { id: tab, name: title.length > 28 ? `${title.slice(0, 27)}…` : title });
  }

  go(step) {
    this.active();
    const entry = this.entries?.[this.at + step];
    if (entry) this.send("Page.navigateToHistoryEntry", { entryId: entry.id });
  }

  reload(hard = false) {
    if (!this.ws) return;
    this.active();
    this.send("Page.reload", hard ? { ignoreCache: true } : {});
  }

  // The address field with its text selected, ready to be typed over. Selected again a moment
  // later, in case taking the keyboard moves the cursor.
  focusAddress(cx) {
    this.address.focus();
    const select = () => { try { this.address.set_selected_range({ start: 0, end: this.address.value().length }); } catch {} };
    select();
    cx.timer.after(50, () => select());
  }

  // Input ----------------------------------------------------------------------------------

  point(e) {
    const p = e.local_position ?? { x: 0, y: 0 };
    return { x: Math.round(p.x / zoom()), y: Math.round(p.y / zoom()) };
  }

  mouse(type, e, extra = {}) {
    // Hovering alone doesn't speed the pictures up: a pointer resting on the page would keep them fast.
    if (type !== "mouseMoved" || this.pressed) this.active();
    const { x, y } = this.point(e);
    this.send("Input.dispatchMouseEvent", { type, x, y, modifiers: modifiers(e.modifiers), ...extra });
  }

  // The page's keys. F5, Ctrl+R and Ctrl+L come as actions (BINDINGS); the same keys here are the
  // fallback should the bindings not be installed. Not named `key`: that is this copy's id (a
  // string), which hid the method, and every key on the page failed without a word.
  keyDown(e, cx) {
    this.active();
    const k = e.keystroke;
    const shortcut = e.modifiers?.control || e.modifiers?.platform;
    if ((shortcut && e.key === "l") || k === "f6") this.focusAddress(cx);
    else if (k === "ctrl-f5" || k === "shift-f5") this.reload(true);
    else if (k === "f5" || (shortcut && e.key === "r")) this.reload();
    else {
      const events = keyEvents(e);
      if (!events) return;
      for (const ev of events) this.send("Input.dispatchKeyEvent", ev);
    }
    cx.stop_propagation();
    cx.notify();
  }

  // Drawing --------------------------------------------------------------------------------

  tool(t, id, icon, tip, onClick, enabled = true) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
        .on_click((_e, cx) => { onClick(); cx.notify(); }))
      .when(!enabled, (el) => el.text_color(t.dim))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(svg(I(icon)).size(14));
  }

  render(cx) {
    const t = theme();
    const bar = h_flex().h(38).flex_none().px(8).gap(4).items_center().border_b(1).border_color(t.border)
      .child(this.tool(t, "br-back", "chevron-left", "Back", () => this.go(-1), this.history.back))
      .child(this.tool(t, "br-forward", "chevron-right", "Forward", () => this.go(1), this.history.forward))
      .child(this.loading
        ? this.tool(t, "br-stop", "x", "Stop", () => this.send("Page.stopLoading"))
        : this.tool(t, "br-reload", "refresh", "Reload (F5)", () => this.reload(), Boolean(this.ws)))
      .child(div().id("br-address").flex_1().min_w(0).h(26).px(10).flex().items_center().rounded(6).border_1()
        .border_color(this.typing ? t.accent : t.border).bg(t.background).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.address).h_full().text_size(12).text_color(t.foreground)))
      .when(this.loading, (el) => el.child(svg(I("spinner")).size(12).flex_none().text_color(t.working).spin(900)))
      .child(this.tool(t, "br-outside", "external", "Open in your browser", () => openOutside(this.url)));
    const note = this.error ?? this.status;
    const page = div().id(`br-page-${this.instance}`).flex_1().min_h(0).relative().overflow_hidden().bg("#ffffff")
      .track_focus(this.handle).on_key_down((e, cx) => this.keyDown(e, cx))
      .on_size_change((size, cx) => {
        const same = this.size && Math.abs(this.size.width - size.width) < 1 && Math.abs(this.size.height - size.height) < 1;
        if (same) return;
        this.size = size;
        // Resizing settles before Edge is asked again.
        const asked = (this.resizeAt = Date.now());
        cx.spawn(async (cx) => { await cx.sleep(150); if (this.resizeAt === asked) { await this.resize(cx); cx.notify(); } });
      })
      .on_mouse_down("left", (e, cx) => { this.handle.focus(); this.pressed = "left"; this.mouse("mousePressed", e, { button: "left", clickCount: e.click_count }); cx.stop_propagation(); })
      .on_mouse_down("right", (e, cx) => { this.handle.focus(); this.mouse("mousePressed", e, { button: "right", clickCount: 1 }); cx.stop_propagation(); })
      .on_mouse_down("back", () => this.go(-1))
      .on_mouse_down("forward", () => this.go(1))
      .on_mouse_up("left", (e) => { this.pressed = null; this.mouse("mouseReleased", e, { button: "left", clickCount: e.click_count }); })
      .on_mouse_up("right", (e) => this.mouse("mouseReleased", e, { button: "right", clickCount: 1 }))
      .on_mouse_move((e) => {
        // Hover at most every 50 ms; a drag (selecting text) every move.
        const now = Date.now();
        if (!this.pressed && now - (this.movedAt ?? 0) < 50) return;
        this.movedAt = now;
        this.mouse("mouseMoved", e, this.pressed ? { button: BUTTONS[this.pressed], buttons: 1 } : {});
      })
      .on_scroll_wheel((e) => {
        const d = e.delta_lines ? { x: e.delta_lines.x * 40, y: e.delta_lines.y * 40 } : e.delta;
        this.mouse("mouseWheel", e, { deltaX: -(d.x / zoom()), deltaY: -(d.y / zoom()) });
      })
      .children(this.layers.map((n) => image(this.file(n, true)).absolute().top(0).left(0).size_full()))
      // An error covers the last picture too: a page that no longer answers mustn't look alive.
      .when(Boolean(this.error) || (Boolean(note) && !this.frames), (el) => el.child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center().bg(t.background)
        .child(v_flex().gap(10).items_center().max_w(420).px(20)
          .child(div().text_size(12.5).text_color(this.error ? t.ansi1 : t.dim).child(note))
          .when(Boolean(this.error), (e) => e.child(h_flex().gap(8)
            .child(div().id("br-retry").px(10).py(4).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.muted).cursor_pointer()
              .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { cx.spawn(async (cx) => this.connect(cx)); }).child("Try again"))
            .child(div().id("br-system").px(10).py(4).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.muted).cursor_pointer()
              .hover((s) => s.text_color(t.foreground)).on_click(() => openOutside(this.url)).child("Open in your browser")))))));
    return v_flex().id("nebula-browser").key_context(KEY_CONTEXT).size_full().bg(t.background).text_color(t.foreground)
      .on_action("nebula-browser-reload", (_e, cx) => { this.reload(); cx.notify(); })
      .on_action("nebula-browser-hard-reload", (_e, cx) => { this.reload(true); cx.notify(); })
      .on_action("nebula-browser-address", (_e, cx) => { this.focusAddress(cx); cx.notify(); })
      .child(bar).child(page);
  }

  // This tab is gone (or Herdr quits): nothing of it stays. Its pictures and remembered address go,
  // its page goes, and with the last browser pane Edge and its whole profile (cookies, history,
  // cache, site storage): `hc kill` ends Edge with its script, so WIPE_NAME deletes the profile, in
  // its own terminal that finishes after Herdr. Herdr gives this 250 ms (measured: kill 120 ms, the
  // wipe's start 140 ms), so the pictures go alongside. If close() doesn't come on quit, Edge's
  // script ends Edge once Herdr is gone. Measured: when a tab closes, its pane is already gone from
  // panes() here, so counting browser panes ended Edge under another browser tab, and ownPane()
  // would now take that other pane for this one. Others are the browser panes listed that aren't
  // the one this copy knew as its own (if it knew one).
  async close(_cx) {
    try { localStorage.removeItem("url"); localStorage.removeItem("target"); } catch {}
    const pictures = Promise.all([...this.layers, ...this.trash].map((n) => fs.unlink(this.file(n)).catch(() => {})));
    const others = panes().some((p) => p.mod === "nebula-browser" && p.pane !== this.pane);
    if (others && this.port && this.target) await fetch(`http://127.0.0.1:${this.port}/json/close/${this.target}`).catch(() => null);
    if (!others) {
      await hc(["kill", EDGE_NAME]).catch(() => null);
      await hc(wipeRun(profile())).catch(() => null);
    }
    await pictures;
  }
}
