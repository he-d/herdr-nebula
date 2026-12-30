// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
// A viewed done agent stays in Done until left. A double-click (or `r`) renames one, a right-click
// shows its menu: the name is Herdr's for its pane, so the agent and its session keep theirs.
// The header's second button (or `v`, or the palette) shows them as a universe instead: each
// agent a star, its sub-agents planets (universe.js, universe-view.js). The rail keeps the list.

import { surface, menuRow } from "./ui.js";
import { ScrollRail } from "./scroll-rail.js";
import { takeFocus, leave, step } from "./section.js";
import { View, div, svg } from "gpui-kit";
import { requestClose } from "./close.js";
import { runNebula } from "./ui-actions.js";
import { planet } from "./planet.js";
import { PLANET_COLORS, planetKind, stateColor } from "./planet-kind.js";
import { Universe, universeArea } from "./universe-view.js";
import { STEP, demoStars, labelKids } from "./universe.js";
import { layoutRects } from "./layout-rects.js";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, home, settings, nextCommand } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
// About how many characters a row's text gets at the sidebar's width (12px mono is ~7px; icon, time and status take ~120px).
const room = () => Math.floor(((find(layout(), "sidebar")?.size?.px ?? 243) - 120) / 7);

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const telling = live && live !== prog && !/^[~/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
// The list or the universe, for every copy and across restarts.
const universeShown = () => shared("agents.view") === "universe";
const toggleView = () => setShared("agents.view", universeShown() ? "list" : "universe");
const WORD = { blocked: "needs you", done: "done", working: "working", idle: "idle" };
const SECTION = { 4: "needs you", 3: "done", 2: "working", 1: "idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export default class Agents extends View {
  init(_props, cx) {
    this.rail = new ScrollRail();
    if (props()?.sortMenu) return;
    // The keyboard: alt-a (keys.json) asks for it; j/k move the cursor, Enter goes to the agent, Esc leaves.
    this.handle = cx.focus_handle();
    this.cursor = null;
    this.order = [];
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
    // The universe moves its stars on every STEP; the list has nothing to move.
    this.universe = new Universe();
    cx.timer.every(STEP, (cx) => {
      if ((universeShown() || this.demo) && !narrow()) cx.notify();
    });
    // The palette's "Agents as a universe or a list" (nebula-agents.toggle-view). Each turn
    // touches cx, so a reloaded copy's old loop ends instead of taking the command.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle-view") toggleView();
        // A scripted universe to look at (DEVELOPMENT.md); again to stop.
        if (command === "universe-demo") {
          this.demo = !this.demo;
          if (this.demo && !universeShown()) toggleView();
        }
        cx.notify();
      }
    });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  // Looking at a done agent makes it idle; it stays with Done until you leave
  // it rather than drop away under you. Any other change moves it at once.
  hold(list) {
    const cur = list.find((a) => a.focused);
    const same = cur && cur.address === this.held?.address;
    // Arriving, or any change but done turning idle, sets what it was.
    if (!same || cur.status !== "idle") this.held = cur ? { address: cur.address, rank: RANK[cur.status] ?? 0 } : null;
  }

  rank(a) {
    const sawDone = a.address === this.held?.address && this.held.rank === RANK.done && a.status === "idle";
    return sawDone ? RANK.done : RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return surface(t, v_flex(), "menu")
      .w_full()
      .p(4)
      .text_size(12)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("sort agents"))
      .children(SORTS.map((s) => menuRow(t, h_flex(), s.id === on)
        .id(`sort-${s.id}`)
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/nebula-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/nebula-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .tooltip(k.address)
      .pl(39)
      .pr(8)
      .rounded(6)
      .h(24)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.foreground + "2e"))
      .hover((s) => s.bg(t.foreground + "14"))
      .on_hover((over, cx) => {
        if (over) this.hovered = k.address;
        else if (this.hovered === k.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => this.peek(k.address))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .child(div().mr(8).child(planet(t, k, st, 14, { mark: false })))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .when(st === "blocked", (el) => el.child(this.status(t, { status: st }, compact)))
      .when(this.hovered === k.address || this.arming === k.address, (el) => el.child(this.closer(t, k.address, st)));
  }

  // Stops the agent. One that is working or needs you takes a second click within 3s.
  closer(t, address, status) {
    const armed = this.arming === address;
    return div()
      .id(`kill-${address}`)
      .flex_none()
      .ml(4)
      .p(2)
      .rounded(6)
      .text_color(armed ? t.blocked : t.dim)
      .when(armed, (el) => el.bg(t.blocked + "26"))
      .cursor_pointer()
      .hover((s) => s.bg(t.foreground + "14").text_color(armed ? t.blocked : t.foreground))
      .tooltip(armed ? "Click again to stop it" : "Stop agent")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if ((status === "working" || status === "blocked") && !armed) {
          this.arming = address;
          cx.timer.after(3000, (cx) => { if (this.arming === address) this.arming = null; cx.notify(); });
        } else {
          this.arming = null;
          this.hovered = null;
          requestClose("terminal.kill", { terminal: address });
        }
        cx.notify();
      })
      .child(svg("mods/nebula-chrome/x.svg").size(13));
  }

  // A row's planet shows its state; this is the "Needs you" sign beside one with a question, and a
  // folded group's most urgent state. compact: a ! where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = stateColor(t, a.status), ask = stateColor(t, "blocked");
    if (a.status === "working") return div().size(7).mx(3).flex_none().rounded(6).bg(color).loop("opacity", { from: 0.35, to: 1, period: 1200 });
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(6).bg(ask + "30").text_size(10.5).font_bold().text_color(ask).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(6).bg(ask + "30").text_size(10.5).font_semibold().text_color(ask).flex().items_center().child("Needs you");
    // Idle: a hollow square; done: a filled one.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(6).border(1).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(6).bg(a.status === "done" ? color : t.dim + "00");
  }

  // Herdr's name for the agent's pane (runNebula asks for it). Only the list and the pane show it.
  rename(pane) {
    if (pane) runNebula("pane.rename", { pane });
  }

  menu(a) {
    openOverlay({ frame: "none", mod: "nebula-menu", kind: "popup", width: 200, props: { tab: "agent", target: { pane: a.pane, terminal: a.address } } });
  }

  key(e, cx) {
    const next = step(e, this.order.map((a) => a.address), this.cursor);
    if (next) this.cursor = next;
    else if (e.keystroke === "r") this.rename(this.order.find((a) => a.address === this.cursor)?.pane);
    else if (e.keystroke === "v") toggleView();
    else if (e.keystroke === "enter" || e.keystroke === "space") {
      const pane = this.order.find((a) => a.address === this.cursor)?.pane;
      if (pane) run("pane.focus", { pane });
      else leave();
    } else if (e.keystroke === "escape") leave();
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const squeezed = (find(layout(), "sidebar")?.size?.px ?? 243) < 230;
    const sort = sortOf();
    let list = agents();
    // The universe keeps the agents where they are (space, tab, pane order): sorted, they would jump.
    const natural = list;
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    this.hold(list);
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));
    this.order = list.map((a) => ({ address: a.address, pane: a.pane }));
    takeFocus(this, "agents", cx, () => {
      if (!this.order.some((a) => a.address === this.cursor)) this.cursor = (list.find((a) => a.focused) ?? list[0])?.address ?? null;
      this.handle.focus();
    });

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(6)
        .text_size(11)
        .text_color(open || !top ? t.dim : stateColor(t, top))
        .cursor_pointer()
        .hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/nebula-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const allPanes = panes();
    const leads = leadPanes(allPanes);
    const tabLabels = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, title(tab, leads.get(tab.id))]));
    const labels = new Map(list.map(a => [a.address, tabLabels.get(a.tab) ?? (a.title || a.program?.name || "")]));
    const label = (a) => labels.get(a.address);
    // The icon already names the program, so a detail that is only "Claude Code" or "Codex" says nothing.
    const isProgram = (a, l) => !l || /^\d+$/.test(l) || l === a.program?.name || l === "Claude Code";
    const work = a => {
      if (!isProgram(a, label(a))) return label(a);
      const own = (a.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
      return isProgram(a, own) ? null : own;
    };
    const detail = new Map(list.map(a => [a.address, work(a)]));
    const seen = {};
    // Where the agent is now (its pane's live folder), not where its space was started.
    const cwdOf = new Map(allPanes.map(p => [p.pane, p.cwd]));
    // Windows folders come with backslashes ("C:\Users\me\project") and any case: the last part either way.
    const slashes = (p) => {
      const s = String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
      return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s;
    };
    const place = a => {
      const c = cwdOf.get(a.pane);
      if (!c) return a.space_name;
      return slashes(c) === slashes(home()) ? "~" : c.split(/[\\/]/).filter(Boolean).pop() || a.space_name;
    };
    for (const a of list) { const k = `${place(a)}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${place(a)}\u0000`] > 1 && !isProgram(a, label(a))) detail.set(a.address, label(a));
    }

    // The universe instead of the list (not on the rail, and not without agents).
    const showUniverse = (universeShown() || this.demo) && !collapsed && (list.length > 0 || this.demo);
    const universe = () => {
      // Stars that were away a while (the list shown, the sidebar folded) start afresh: no
      // supernovas for what finished meanwhile.
      if (!this.universeAt || now - this.universeAt > 3 * STEP) this.universe = new Universe();
      this.universeAt = now;
      const machineOf = new Map(spaces().map((sp) => [sp.id, sp.machine ?? null]));
      const labelsOf = new Map(all.map((tm) => [tm.address, tm.labels]));
      const keyboard = this.handle.is_focused();
      const few = natural.length <= 5;
      const stars = this.demo ? demoStars(now, PLANET_COLORS) : natural.map((a) => {
        // Named as in the priority list: a name you gave it, else its folder; the task in the tooltip.
        const where = place(a), task = detail.get(a.address);
        const name = a.pane_name?.trim() || where || task || label(a) || a.address;
        const host = machineOf.get(a.space) ?? null;
        // Its sub-agents: Herdr's (started with hc run) and Claude's own (labels from hooks/claude-subagents.mjs).
        const claude = labelKids(a.address, labelsOf.get(a.address));
        const kids = [...this.tree(all, a.address).map((k) => ({ address: k.t.address, status: kidStatus(k.t, this.listed) })), ...claude];
        const when = this.since(a);
        const cursor = keyboard && this.cursor === a.address;
        return {
          address: a.address, pane: a.pane, agent: a, status: a.status, host, hostName: host ?? "this computer",
          color: PLANET_COLORS[planetKind(a)], label: name, kids, focused: a.focused, cursor,
          // Every name while there are few; else the ones that matter now (the rest on hover).
          showLabel: few || a.focused || cursor || this.hovered === a.address || a.status === "blocked" || a.status === "done",
          tip: [name, ...[where, task].filter((x) => x && x !== name), WORD[a.status], when ? duration(now - when) : null,
            kids.length ? `${kids.length} sub-agent${kids.length === 1 ? "" : "s"}${claude.length ? ` (${claude.map((k) => k.kind).join(", ")})` : ""}` : null].filter(Boolean).join(" \u00b7 "),
        };
      });
      this.universe.look(stars, now);
      // Its room: the agents block (from the layout, at zoom 1) less the header and the margins.
      const view = globalThis.window?.viewport_size?.();
      const zoom = Number(settings()?.zoom) || 1;
      const rect = view ? layoutRects(layout(), view.width / zoom, view.height / zoom).rects.agents : null;
      const w = (rect?.w ?? 243) - 16, h = (rect?.h ?? 360) - 44;
      const on = {
        click: (s, e) => s.pane && (e?.click_count === 2 ? this.rename(s.pane) : run("pane.focus", { pane: s.pane })),
        menu: (s) => s.agent && this.menu(s.agent),
        hover: (s, over, cx) => {
          if (over) this.hovered = s.address;
          else if (this.hovered === s.address) this.hovered = null;
          cx.notify();
        },
      };
      const drawn = this.universe.render(t, { stars, w, h, now, on });
      // A birth, a supernova or a question under way needs the view again sooner than the next step.
      const wake = this.universe.wake(now);
      if (wake != null && !(this.wakeAt > now && this.wakeAt <= now + wake)) {
        const at = (this.wakeAt = now + wake);
        cx.spawn(async (cx) => {
          await cx.sleep(wake);
          if (this.wakeAt === at) this.wakeAt = null;
          cx.notify();
        });
      }
      const asking = stars.filter((st) => st.status === "blocked");
      return universeArea(t, drawn, asking.length,
        () => asking[0]?.pane && run("pane.focus", { pane: asking[0].pane }));
    };

    const row = (a, i, subs = []) => {
      const more = detail.get(a.address);
      // The 44px rail: the agent's planet in a square; the planet shows its state.
      if (collapsed) {
        return div()
          .id(`ag-${a.address}`)
          .relative()
          .size(30)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(6)
          .border(1)
          .text_size(11)
          .font_bold()
          .tooltip([a.pane_name?.trim(), label(a), more, a.address].filter(Boolean).join(" \u00b7 "))
          .when(a.focused, (el) => el.bg(t.foreground + "2e").border_color(t.foreground + "40"))
          .when(!a.focused, (el) => el.border_color(t.border).hover((s) => s.bg(t.foreground + "14").border_color(t.foreground + "40")))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(a); })
          .child(planet(t, a, a.status, 20));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(6)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/nebula-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const where = place(a) || label(a);
      // A name you gave it (Rename) goes first, its folder beside it.
      const named = a.pane_name?.trim() || null;
      const name = named ?? (full ? where : more ?? where);
      // The other half: the task beside the folder (else its space, when that differs), or the folder beside the task.
      const also = named ? where : full ? more ?? (a.space_name !== where ? a.space_name : null) : more ? where : null;
      // Two cut-off halves ("flexspring-wizar… · …") read as broken: the second shows only when both fit whole.
      const fitsMore = Boolean(also) && also !== name && (name?.length ?? 0) + also.length + 3 <= room();
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      return h_flex()
        .id(`ag-${a.address}`)
        .tooltip([name, also !== name ? also : null, a.address].filter(Boolean).join(" · "))
        .relative()
        .px(squeezed ? 6 : 8)
        .h(26)
        .flex_none()
        .rounded(6)
        .border(1)
        .border_color(t.foreground + "00")
        .when(this.cursor === a.address && this.handle.is_focused(), (el) => el.border_color(t.accent))
        .items_center()
        .gap(squeezed ? 5 : 8)
        .when(a.focused, (el) => el.bg(t.foreground + "2e").child(div().absolute().left(-1).top(-1).bottom(-1).w(2).bg(t.accent)))
        .cursor_pointer()
        .when(!a.focused, (el) => el.hover((s) => s.bg(t.foreground + "14").border_color(t.foreground + "40")))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        // A double-click renames it, a right-click shows its menu (Rename, Pin).
        .on_click((e) => e?.click_count === 2 ? this.rename(a.pane) : run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(a); })
        // Its planet; with sub-agents a click on it folds them, as the chevron does.
        .child(div().id(`agent-fold-${a.address}`).flex_none()
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(planet(t, a, a.status, 22)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(fitsMore, el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${also}`))))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(Boolean(when) && !squeezed, el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .when(a.status === "blocked", el => el.child(this.status(t, a, byPriority && !isPinned)))
        .when(this.hovered === a.address || this.arming === a.address, el => el.child(this.closer(t, a.address, a.status)));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(6)
        .h(26)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(g.status ? stateColor(t, g.status) : t.dim).child((g.label ?? "").toLowerCase()))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/nebula-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = showUniverse
      ? []
      : collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    // Unlike the other sections the agents list never fades: what the agents are doing should read
    // at a glance, whatever has the keyboard. The row under the cursor still shows when it does.
    return v_flex().id("agents-root").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .min_h(0)
      .bg(t.chrome).rounded(8)
      .pt(collapsed ? 0 : 10)
      .text_size(12)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .pl(18)
            .pr(10)
            .h(26)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11).text_color(t.dim).child(`agents ${list.length}`))
            .child(h_flex().gap(2).items_center()
              .child(div()
                .id("ag-view")
                .p(3)
                .rounded(6)
                .text_color(t.dim)
                .hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
                .on_click(() => toggleView())
                .tooltip(universeShown() ? "Show agents as a list (v)" : "Show agents as a universe (v)")
                .child(svg(`mods/nebula-chrome/${universeShown() ? "list" : "orbit"}.svg`).size(14)))
              // Sorting says how the list goes; the universe keeps its places.
              .when(!universeShown(), (el) => el.child(
              div()
                .id("ag-sort")
                .text_size(11)
                .p(3)
                .rounded(6)
                .text_color(t.dim)
                .hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
                .on_click(() => openOverlay({ frame: "none", mod: "nebula-agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/nebula-chrome/${sort.icon}.svg`).size(14)))),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(collapsed
        ? this.rail.render("agents-rail", rows, t.chrome, 10)
        : showUniverse
        ? universe()
        : v_flex().id("ag-list").flex_1().min_h(0).px(10).pb(10).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(40)
            .flex_none()
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .size(30)
                .flex()
                .items_center()
                .justify_center()
                .border(1)
                .border_color(t.foreground + "00")
                .bg(t.foreground + "0a")
                .text_color(t.muted)
                .tooltip("Expand sidebar")
                .hover((s) => s.bg(t.foreground + "14").border_color(t.foreground + "40").text_color(t.foreground))
                .on_click(toggleSidebar)
                .child(svg("mods/nebula-chrome/chevron-right.svg").size(14)),
            ),
        ),
      );
  }
}
