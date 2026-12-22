// A web page in a pane (a prototype, for Windows, where terminal-browser needs WSL). Microsoft Edge
// runs headless in the background, started once through herdr-core and shared by every browser
// pane; each pane is one of its pages. The pane shows the page's screencast as a picture and sends
// clicks, scrolling and keys back over the DevTools protocol.
//
// The browser tabs of one Herdr space share one browser context: their cookies and site storage
// are apart from every other space's and from the agents'. The context stays while its space is
// open, also with no browser tab left in it; Edge's script (cdp.js) drops it when the space closes
// and ends Edge when nobody uses it any more. No pane ends Edge.
//
// An agent can drive pages too, through mcp/nebula-browser.mjs (an MCP server outside Herdr). A page
// it opens comes as props { target, agent }: this pane shows that page instead of making one. A
// line under the toolbar says who uses the page, with Take over (the agent waits) and Stop.
//
// Each frame is a new file, data/nebula-browser/frames/<id>-<n>.jpg; the pane shows the last three
// stacked and deletes older ones. Measured in Herdr: a rewritten file isn't reliably shown again, a
// new name is; a new picture draws nothing while it loads, so the one under it shows meanwhile.
// Not under mods/: every file saved there makes Herdr load all pictures again, and the page blinked
// with each frame. Under data/ nothing blinks, and with the old files deleted memory stays flat.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { hc, exec, run, home, appHome, props, theme, settings, window, panes, spaces, focused, readTextFile, watchFolder, nextCommand, checking } from "herdr";
import { WebSocket } from "websocket";
import { Buffer } from "buffer";
import * as fs from "fs/promises";
import { EDGE_NAME, wipeRun, RUNNING, SCRIPT_VERSION, edgesOwn, edgePaths, manifestOf, edgeRun, edgeScript, scriptCommand, SCRIPT, SPACES, spaceFile, contextId, HISTORY, parseHistory, addVisit, suggest, parsePort, toUrl, keyEvents, clipboardKey, pasteText, SELECTED_TEXT, modifiers, BUTTONS, KEY_CONTEXT, BINDINGS, AGENTS, agentFile, holdFile, parseAgent, agentNote } from "./cdp.js";
import { browserKeeps, applyBrowserKeeps } from "./section.js";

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
// Edge's script is a file (see cdp.js), written whenever it isn't what this version would write:
// its one-off runs (a space's sign-ins put back) need it also under an Edge something else started.
async function writeScript() {
  let edge = null;
  for (const path of edgePaths(home())) if ((await readTextFile(manifestOf(path)).catch(() => null)) !== null) { edge = path; break; }
  if (!edge) throw new Error("Microsoft Edge or Google Chrome is needed and wasn't found.");
  const text = edgeScript(edge, profile(), appHome()).join("\n");
  const file = `${appHome()}/${SCRIPT}`;
  if ((await readTextFile(file).catch(() => null)) !== text) await fs.writeFile(file, text);
}

// One thing after another for each key (a space): two tabs of a space that start together would
// each make the space a context.
const turns = new Map();
function inTurn(key, work) {
  const turn = (turns.get(key) ?? Promise.resolve()).then(work);
  turns.set(key, turn.catch(() => {}));
  return turn;
}

// Calls to the browser itself (not to a page), on a connection of their own.
async function withBrowser(port, work) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = await WebSocket.connect(version.webSocketDebuggerUrl);
  let id = 0;
  const call = async (method, params = {}) => {
    const mine = ++id;
    await ws.write(JSON.stringify({ id: mine, method, params }));
    for (;;) {
      const raw = await ws.read();
      const msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8"));
      if (msg.id !== mine) continue;
      if (msg.error) throw new Error(msg.error.message ?? "Edge refused.");
      return msg.result ?? {};
    }
  };
  try { return await work(call); } finally { ws.close().catch(() => {}); }
}

async function edgePort(cx) {
  await fs.mkdir(`${appHome()}/${SPACES}`, { recursive: true }).catch(() => {});
  await writeScript();
  const was = await readPort();
  if (was && (await alive(was.port))) {
    // An Edge that an earlier version of the layout started runs in a script that knows nothing of
    // spaces (it never drops a context, and ends the moment Herdr does): once nobody uses it, it
    // is ended here, and the profile deleted, so that the next one starts in this version's script.
    const current = (await readTextFile(`${appHome()}/${RUNNING}`).catch(() => ""))?.trim() === SCRIPT_VERSION;
    const used = current || await withBrowser(was.port, async (call) =>
      ((await call("Target.getBrowserContexts")).browserContextIds ?? []).length > 0
      || ((await call("Target.getTargets")).targetInfos ?? []).some((t) => t.type === "page" && !edgesOwn(t.url))).catch(() => true);
    if (used) return was.port;
    await hc(["kill", EDGE_NAME]).catch(() => null);
    await hc(wipeRun(profile())).catch(() => null);
  }
  for (let i = 0; i < 200; i++) {
    if (i % 10 === 0) await hc(edgeRun(appHome())).catch(() => null);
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
    // An agent's page: the page to show (made by the agent's server) and the agent's name. `left`
    // once the person went on by themselves after the agent's session ended.
    this.adopt = typeof props()?.target === "string" ? props().target : null;
    this.agent = typeof props()?.agent === "string" && props().agent ? props().agent : null;
    this.left = false; this.agentState = null; this.held = false; this.noteText = null;
    // The address bar's suggestions (while the history is kept): what was visited, what fits what
    // is typed, and which of those the arrow keys chose.
    this.visits = []; this.offers = []; this.pick = -1;
    // The page's element id is new with each start: after a reload in place Herdr keeps the old
    // id's size and wouldn't report it again.
    this.instance = Date.now().toString(36);
    this.handle = cx.focus_handle();
    this.address = InputState.new({ placeholder: "Search or enter an address" });
    this.address.set_value(this.url);
    this.address.on("submit", (_e, cx) => { const url = this.offers[this.pick]?.url ?? toUrl(this.address.value()); this.offers = []; this.pick = -1; if (url) this.navigate(url); this.handle.focus(); cx.notify(); });
    this.address.on("focus", (_e, cx) => { this.typing = true; this.typedAt = this.address.value(); cx.spawn(async (cx) => this.readVisits(cx)); cx.notify(); });
    this.address.on("change", (_e, cx) => {
      // Offers only for what the person typed, not for the page's own address put into the field.
      const typed = this.address.value();
      this.offers = this.typing && typed !== this.typedAt && typed !== this.url ? suggest(this.visits, typed) : [];
      this.pick = -1;
      cx.notify();
    });
    // The offers stay a moment longer: a click on one takes the keyboard from the field first.
    this.address.on("blur", (_e, cx) => { this.typing = false; this.address.set_value(this.url); cx.timer.after(200, (cx) => { if (!this.typing) { this.offers = []; this.pick = -1; cx.notify(); } }); cx.notify(); });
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
    // The agent's file is read the moment it changes, so the pictures are quick from the agent's
    // first click on; pace() reads it once a second all the same, should the watch not come.
    cx.spawn(async (cx) => {
      const dir = `${appHome()}/${AGENTS}`;
      await fs.mkdir(dir, { recursive: true }).catch(() => {});
      for (;;) {
        try { await watchFolder(dir); } catch { return; }
        this.watchAgent(cx);
        await cx.sleep(30);
      }
    });
  }

  // Connecting -----------------------------------------------------------------------------

  async connect(cx) {
    this.error = null; this.status = "Starting Edge…"; cx.notify();
    try {
      await fs.mkdir(`${appHome()}/${FRAMES}`, { recursive: true }).catch(() => {});
      // The only browser pane: nothing in the folder is anyone's.
      await this.sweep(panes().filter((p) => p.mod === "nebula-browser").length <= 1);
      // An agent's page lives in the agent's own browser context, which goes with its session (and
      // with Edge): there is nothing to start again then, and a new page wouldn't be the agent's.
      const theirs = this.agent && !this.left;
      const gone = new Error(`${this.agent}'s session ended, and its page with it.`);
      if (theirs) { const was = await readPort(); if (!was || !(await alive(was.port))) throw gone; }
      const port = await edgePort(cx);
      this.port = port;
      // The files follow Settings (a switch turned off while no browser tab ran).
      await applyBrowserKeeps();
      // This tab's own page if Edge still has it (the mod reloaded), or the page the agent made,
      // else a new one.
      let id = null;
      try { id = localStorage.getItem("target"); } catch {}
      if (theirs) id ||= this.adopt;
      const list = id ? await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() : [];
      let target = list.find((t) => t.id === id && t.type === "page");
      if (!target && theirs) throw gone;
      if (target && theirs) { try { localStorage.setItem("target", target.id); } catch {} }
      if (!target) {
        target = { id: await this.newPage(cx, port) };
        try { localStorage.setItem("target", target.id); } catch {}
      }
      this.target = target.id;
      this.held = (await readTextFile(`${appHome()}/${holdFile(this.target)}`).catch(() => null)) !== null;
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

  // The space this tab is in: said when the tab was made (the globe button), else found through
  // this pane's tab once the pane knows which it is.
  spaceId() {
    const given = props()?.space;
    if (typeof given === "string" && given) return given;
    const tab = panes().find((p) => p.pane === this.ownPane())?.tab;
    return (tab && spaces().find((s) => s.tabs.some((t) => t.id === tab))?.id) || null;
  }

  // A new page in the space's context. The context is the one the space's file names if Edge still
  // has it, else a new one, written down, with the space's kept sign-ins put back first (one
  // PowerShell run, 1 to 3 s). A tab whose space isn't known gets a page in Edge's own context.
  async newPage(cx, port) {
    const space = this.spaceId();
    if (!space) return (await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(this.url)}`, { method: "PUT" })).json()).id;
    return inTurn(space, () => withBrowser(port, async (call) => {
      const file = `${appHome()}/${spaceFile(space)}`;
      const live = (await call("Target.getBrowserContexts")).browserContextIds ?? [];
      let context = contextId(await readTextFile(file).catch(() => null));
      if (!context || !live.includes(context)) {
        context = (await call("Target.createBrowserContext")).browserContextId;
        await fs.writeFile(file, JSON.stringify({ context }));
        if (browserKeeps("signins")) {
          this.status = "Bringing your sign-ins back…"; cx.notify();
          const [program, ...args] = scriptCommand(appHome(), "restore", space);
          await exec(program, args, { timeout: 20000 }).catch(() => null);
        }
      }
      return (await call("Target.createTarget", { url: this.url, browserContextId: context })).targetId;
    }));
  }

  // History, while it is kept ---------------------------------------------------------------

  async readVisits(cx) {
    this.visits = browserKeeps("history") ? parseHistory(await readTextFile(`${appHome()}/${HISTORY}`).catch(() => null)) : [];
    cx.notify();
  }

  // One list for every tab: read again before it is written, one tab after the other (two that
  // loaded at the same moment each wrote the list without the other's page).
  visited(url, title) {
    if (!browserKeeps("history") || (this.agent && !this.left)) return;
    const file = `${appHome()}/${HISTORY}`;
    inTurn("history", async () => {
      const was = parseHistory(await readTextFile(file).catch(() => null)), now = addVisit(was, { url, title });
      if (now !== was) await fs.writeFile(file, JSON.stringify(now)).catch(() => {});
    }).catch(() => {});
  }

  send(method, params = {}) {
    const ws = this.ws;
    if (!ws) return Promise.resolve(null);
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.write(ws, JSON.stringify({ id, method, params })).catch(() => { this.waiting.delete(id); resolve(null); });
    });
  }

  // One message at a time. Measured: a write takes up to 60 ms, and a second one started meanwhile
  // (a wheel turned quickly sends an event every few ms) ended the connection ("actor stopped
  // before completing the operation"), which froze the picture until the pane had connected again.
  write(ws, text) {
    const turn = (this.writes ?? Promise.resolve()).then(() => {
      if (this.ws !== ws) throw new Error("closed");
      return ws.write(text);
    });
    this.writes = turn.catch(() => {});
    return turn;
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
        // Also when an agent sent the page there: the next pictures come quickly.
        this.active();
        this.url = p.frame.url;
        try { localStorage.setItem("url", this.url); } catch {}
        if (!this.typing) this.address.set_value(this.url);
        this.readHistory(cx);
      }
      else if (msg.method === "Page.frameStartedLoading" && !p.frameId?.includes(".")) { this.loading = true; cx.notify(); }
      else if (msg.method === "Page.loadEventFired" || msg.method === "Page.frameStoppedLoading") { this.loading = false; this.readHistory(cx); }
      // A link that opens a new window opens here instead; alerts and confirms are answered yes.
      // On an agent's page its server does both (this copy may never have started), so the page
      // isn't sent there twice.
      else if (msg.method === "Page.windowOpen" && p.url && !(this.agent && !this.left)) this.navigate(p.url);
      else if (msg.method === "Page.javascriptDialogOpening") this.send("Page.handleJavaScriptDialog", { accept: true });
    }
    if (this.ws !== ws) return;
    this.ws = null; this.casting = false;
    // Nobody answers what was still asked.
    for (const answer of this.waiting.values()) answer(null);
    this.waiting.clear();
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
    // An agent's picture of the whole page lays the page out at its full height for a moment, and
    // one frame of that comes here too (measured: 985×8000 in a 1000×700 pane): not shown.
    if (p.metadata?.deviceHeight && this.asked && p.metadata.deviceHeight > this.asked.height * 1.2) return;
    // A page that scrolls is being used, by the person or by an agent (whose scrolling this copy
    // learns of no sooner): the quick pace, without waiting for the agent's file.
    const at = p.metadata ? `${p.metadata.scrollOffsetX},${p.metadata.scrollOffsetY}` : null;
    if (at !== null && this.scrolledTo != null && at !== this.scrolledTo) this.active();
    if (at !== null) this.scrolledTo = at;
    if (this.writing) { this.pending = p.data; return; }
    this.writing = true;
    cx.spawn(async (cx) => {
      try {
        let data = p.data;
        while (data) {
          // What is left of the gap, in short steps, so a click during a slow wait is answered at
          // the quick pace. Measured: sleep(40) took 47 to 64 ms, and a frame that came 20 ms
          // after the last picture waited all of that.
          for (;;) {
            const left = this.gap() - (Date.now() - (this.wroteAt ?? 0));
            if (left <= 0) break;
            await cx.sleep(Math.min(40, left));
          }
          if (this.pending) { data = this.pending; this.pending = null; }
          const n = (this.serial = (this.serial ?? Date.now()) + 1);
          try {
            await fs.writeFile(this.file(n), Buffer.from(data, "base64"));
            this.wroteAt = Date.now();
            this.layers.push(n);
            if (this.layers.length > LAYERS) this.trash.push(this.layers.shift());
            this.frames++; this.status = null;
            cx.notify();
            this.empty(cx);
          } catch {}
          data = this.pending; this.pending = null;
        }
      } finally {
        this.writing = false;
      }
    });
  }

  // Old pictures go on their own: one delete took up to 200 ms (measured, Herdr still reading the
  // file), and the next picture waited for it.
  empty(cx) {
    if (this.emptying || !this.trash.length) return;
    this.emptying = true;
    cx.spawn(async () => {
      try {
        const now = this.trash.splice(0);
        const kept = (await Promise.all(now.map((m) => fs.unlink(this.file(m)).then(() => null, () => m)))).filter(Boolean);
        this.trash.unshift(...kept);
      } finally {
        this.emptying = false;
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
    this.asked = { width, height };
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
    // The agent's server made this pane and says which one it is.
    const told = this.agentState?.pane;
    if (!this.left && this.agent && told && mine.some((p) => p.pane === told)) return (this.pane = told);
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

  // Agents -------------------------------------------------------------------------------

  // What the agent's server last wrote about this page (once a second, a small file), and the line
  // it makes; drawn again only when that line changes. An agent at work gets the quick pictures.
  watchAgent(cx) {
    if (!this.target || this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        const state = parseAgent(await readTextFile(`${appHome()}/${agentFile(this.target)}`).catch(() => null));
        if (state && state.at !== this.agentState?.at) this.active();
        this.agentState = state ?? (this.agent && !this.left ? { agent: this.agent, at: 0 } : null);
        const text = this.note()?.text ?? null;
        if (text !== this.noteText) { this.noteText = text; cx.notify(); }
      } finally {
        this.reading = false;
      }
    });
  }

  note() {
    return this.left ? null : agentNote(this.agentState, { held: this.held, own: Boolean(this.agent) });
  }

  // Take over: the agent's server reads the file and refuses to click, type or navigate here until
  // the person hands the page back. Reading it (a snapshot, a screenshot) stays possible.
  async hold(on, cx) {
    this.held = on;
    const file = `${appHome()}/${holdFile(this.target)}`;
    try {
      if (on) { await fs.mkdir(`${appHome()}/${AGENTS}`, { recursive: true }); await fs.writeFile(file, String(Date.now())); }
      else await fs.unlink(file);
    } catch {}
    cx.notify();
  }

  // Stop: the pane closes, and close() takes the page with it; the agent is told it is gone.
  stop() {
    const pane = this.ownPane();
    if (pane) run("pane.close", { pane });
  }

  // Once a second: frames only while shown.
  pace(cx) {
    this.watchAgent(cx);
    // How many browser panes there are, for close().
    this.others = panes().filter((p) => p.mod === "nebula-browser").length;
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
    // Written down once a page has its title (and again when either changes).
    const seen = `${entry?.url} ${title}`;
    if (entry?.url && title && !this.loading && seen !== this.seen) { this.seen = seen; this.visited(entry.url, title); }
    cx.notify();
  }

  // The tab takes the page's title.
  name(title) {
    const pane = this.ownPane();
    const tab = panes().find((p) => p.pane === pane)?.tab;
    if (!tab) return;
    this.named = true;
    const name = title.length > 28 ? `${title.slice(0, 27)}…` : title;
    // An agent's page sits beside the agent's terminal: that tab keeps its name, the pane takes the title.
    if (this.agent && panes().filter((p) => p.tab === tab).length > 1) run("pane.rename", { pane, name });
    else run("tab.rename", { id: tab, name });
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

  // The wheel and the pointer send events faster than Edge takes them (a free-spinning wheel or a
  // touchpad: one every few ms). One goes at a time; what comes until Edge has answered is added up
  // (the wheel) or replaced by the newest (a move). Measured on Edge alone, 120 wheel events in
  // 2.4 s: 41 pictures a second this way, 29 with every event sent as it came.
  motion(kind, e, extra, cx) {
    if (kind !== "mouseMoved" || this.pressed) this.active();
    const { x, y } = this.point(e), m = modifiers(e.modifiers);
    if (kind === "mouseWheel") {
      const w = (this.owedWheel ??= { deltaX: 0, deltaY: 0 });
      Object.assign(w, { x, y, modifiers: m, deltaX: w.deltaX + extra.deltaX, deltaY: w.deltaY + extra.deltaY });
    } else this.owedMove = { x, y, modifiers: m, ...extra };
    if (this.pumping) return;
    this.pumping = true;
    cx.spawn(async (cx) => {
      try {
        while (this.ws && (this.owedWheel || this.owedMove)) {
          const wheel = this.owedWheel, move = this.owedMove;
          this.owedWheel = this.owedMove = null;
          // Half a second at most: an answer that never comes mustn't hold the pointer for good.
          if (move) await Promise.race([this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...move }), cx.sleep(500)]);
          if (wheel) await Promise.race([this.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...wheel }), cx.sleep(500)]);
        }
      } finally {
        this.owedWheel = this.owedMove = null;
        this.pumping = false;
      }
    });
  }

  // The page's keys. F5, Ctrl+R and Ctrl+L come as actions (BINDINGS); the same keys here are the
  // fallback should the bindings not be installed. Not named `key`: that is this copy's id (a
  // string), which hid the method, and every key on the page failed without a word.
  keyDown(e, cx) {
    this.active();
    const k = e.keystroke;
    // Not with Alt: Ctrl+Alt is AltGr on Windows, which types (AltGr+L is ł on a Polish keyboard).
    const shortcut = (e.modifiers?.control || e.modifiers?.platform) && !e.modifiers?.alt;
    const clip = clipboardKey(e);
    if ((shortcut && e.key === "l") || k === "f6") this.focusAddress(cx);
    else if (k === "ctrl-f5" || k === "shift-f5") this.reload(true);
    else if (k === "f5" || (shortcut && e.key === "r")) this.reload();
    else if (clip) this.clipboard(clip, e, cx);
    else {
      const events = keyEvents(e);
      if (!events) return;
      for (const ev of events) this.send("Input.dispatchKeyEvent", ev);
    }
    cx.stop_propagation();
    cx.notify();
  }

  // Paste types the system clipboard's text where the page's cursor is (no text there, an image:
  // Edge pastes its own clipboard). Copy and Cut put the page's selection on the system clipboard,
  // read before the keys go on, so Cut still finds it; Edge's clipboard gets it too.
  clipboard(what, e, cx) {
    const events = keyEvents(e) ?? [];
    if (what === "paste") {
      const text = pasteText(cx.read_from_clipboard());
      if (text) this.send("Input.insertText", { text });
      else for (const ev of events) this.send("Input.dispatchKeyEvent", ev);
      return;
    }
    cx.spawn(async (cx) => {
      const r = await this.send("Runtime.evaluate", { expression: SELECTED_TEXT, returnByValue: true });
      const text = r?.result?.value;
      if (typeof text === "string" && text) cx.write_to_clipboard(text);
      for (const ev of events) this.send("Input.dispatchKeyEvent", ev);
    });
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
        // Down and up go through the offers; Enter then goes to the chosen one, Escape drops them.
        .on_key_down((e, cx) => {
          if (!this.offers.length) return;
          const step = e.key === "down" ? 1 : e.key === "up" ? -1 : 0;
          if (step) this.pick = Math.max(-1, Math.min(this.offers.length - 1, this.pick + step));
          else if (e.key === "escape") { this.offers = []; this.pick = -1; }
          else return;
          cx.stop_propagation(); cx.notify();
        })
        .child(Input.new(this.address).h_full().text_size(12).text_color(t.foreground)))
      .when(this.loading, (el) => el.child(svg(I("spinner")).size(12).flex_none().text_color(t.working).spin(900)))
      .child(this.tool(t, "br-outside", "external", "Open in your browser", () => openOutside(this.url)));
    const who = this.error ? null : this.note();
    const pill = (id, label, tip, onClick) => div().id(id).px(8).h(18).flex().items_center().rounded(5).border_1().border_color(t.border).text_size(11).text_color(t.muted).cursor_pointer().tooltip(tip)
      .hover((s) => s.text_color(t.foreground).bg(t.foreground + "14")).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(onClick).child(label);
    const strip = who && h_flex().id("br-agent").h(26).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border).bg(t.surface)
      .child(div().size(7).flex_none().rounded(4).bg(who.held ? t.blocked : who.busy ? t.working : t.dim).when(who.busy, (el) => el.loop("opacity", { from: 0.4, to: 1, period: 1200 })))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(who.held || who.busy ? t.foreground : t.muted).child(who.text))
      .child(who.held
        ? pill("br-agent-back", "Hand back", "Let the agent use the page again", (_e, cx) => { cx.spawn(async (cx) => this.hold(false, cx)); })
        : pill("br-agent-hold", "Take over", "The agent waits while you use the page (a sign-in, a CAPTCHA)", (_e, cx) => { cx.spawn(async (cx) => this.hold(true, cx)); }))
      .when(Boolean(this.agent), (el) => el.child(pill("br-agent-stop", "Stop", "Close this page; the agent can't use it any more", () => this.stop())));
    // What the history offers for what is typed, over the top of the page.
    const offers = this.offers.length > 0 && v_flex().id("br-offers").absolute().top(0).left(40).right(40).py(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_lg()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .children(this.offers.map((v, i) => h_flex().id(`br-offer-${i}`).h(26).px(10).gap(10).items_center().cursor_pointer()
        .when(i === this.pick, (el) => el.bg(t.selected)).hover((st) => st.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => { this.offers = []; this.pick = -1; this.navigate(v.url); this.handle.focus(); cx.stop_propagation(); cx.notify(); })
        .child(div().flex_none().max_w(260).truncate().text_size(12).text_color(t.foreground).child(v.title || v.url))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(v.url))));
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
      .on_mouse_up("left", (e) => { this.pressed = null; this.owedMove = null; this.mouse("mouseReleased", e, { button: "left", clickCount: e.click_count }); })
      .on_mouse_up("right", (e) => this.mouse("mouseReleased", e, { button: "right", clickCount: 1 }))
      .on_mouse_move((e, cx) => {
        // Hover at most every 50 ms; a drag (selecting text) as fast as Edge takes the moves.
        const now = Date.now();
        if (!this.pressed && now - (this.movedAt ?? 0) < 50) return;
        this.movedAt = now;
        this.motion("mouseMoved", e, this.pressed ? { button: BUTTONS[this.pressed], buttons: 1 } : {}, cx);
      })
      .on_scroll_wheel((e, cx) => {
        const d = e.delta_lines ? { x: e.delta_lines.x * 40, y: e.delta_lines.y * 40 } : e.delta;
        this.motion("mouseWheel", e, { deltaX: -(d.x / zoom()), deltaY: -(d.y / zoom()) }, cx);
      })
      .children(this.layers.map((n) => image(this.file(n, true)).absolute().top(0).left(0).size_full()))
      // An error covers the last picture too: a page that no longer answers mustn't look alive.
      .when(Boolean(this.error) || (Boolean(note) && !this.frames), (el) => el.child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center().bg(t.background)
        .child(v_flex().gap(10).items_center().max_w(420).px(20)
          .child(div().text_size(12.5).text_color(this.error ? t.ansi1 : t.dim).child(note))
          .when(Boolean(this.error), (e) => e.child(h_flex().gap(8)
            .child(div().id("br-retry").px(10).py(4).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.muted).cursor_pointer()
              .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { if (this.agent) this.left = true; cx.spawn(async (cx) => this.connect(cx)); }).child(this.agent && !this.left ? "Open it yourself" : "Try again"))
            .child(div().id("br-system").px(10).py(4).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.muted).cursor_pointer()
              .hover((s) => s.text_color(t.foreground)).on_click(() => openOutside(this.url)).child("Open in your browser")))))))
      .when(Boolean(offers), (el) => el.child(offers));
    return v_flex().id("nebula-browser").key_context(KEY_CONTEXT).size_full().bg(t.background).text_color(t.foreground)
      .on_action("nebula-browser-reload", (_e, cx) => { this.reload(); cx.notify(); })
      .on_action("nebula-browser-hard-reload", (_e, cx) => { this.reload(true); cx.notify(); })
      .on_action("nebula-browser-address", (_e, cx) => { this.focusAddress(cx); cx.notify(); })
      .child(bar).when(Boolean(strip), (el) => el.child(strip)).child(page);
  }

  // This tab is gone: its pictures, its remembered address and its page go. The space's context
  // stays (its other tabs, and a tab opened later, are still signed in) until Edge's script sees
  // the space closed; that script also ends Edge, no pane does.
  // Herdr quits or restarts: close() comes too, and then the page and the address stay, so the tab
  // shows the same page again if Herdr is back before Edge ends (GRACE in cdp.js). Told apart by
  // the panes still listed: when a tab closes, its pane is already gone from panes() here
  // (measured), on quit it is not. A copy that never learned which pane it is counts the browser
  // panes instead (fewer than it last saw: one closed, taken to be this one).
  async close(_cx) {
    const listed = panes().filter((p) => p.mod === "nebula-browser");
    const quitting = this.pane ? listed.some((p) => p.pane === this.pane) : listed.length >= (this.others ?? 1);
    if (this.held && this.target) fs.unlink(`${appHome()}/${holdFile(this.target)}`).catch(() => {});
    const pictures = Promise.all([...this.layers, ...this.trash].map((n) => fs.unlink(this.file(n)).catch(() => {})));
    if (!quitting) {
      try { localStorage.removeItem("url"); localStorage.removeItem("target"); } catch {}
      if (this.port && this.target) await fetch(`http://127.0.0.1:${this.port}/json/close/${this.target}`).catch(() => null);
    }
    await pictures;
  }
}
