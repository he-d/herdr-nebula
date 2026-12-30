// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "nebula-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; while hovered, buttons split, zoom
// and (rightmost, where windows have theirs) close this pane, each saying what it does and its key.
// Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, keys, shared, window } from "herdr";
import { requestClose } from "./close.js";
import { keyHint } from "./key-hint.js";
import { statusColor } from "./state-colors.js";
import { titleText } from "./titles.js";
import { programIcon } from "./program-icon.js";

const icon = programIcon;

function folder(cwd) {
  if (!cwd) return "";
  const h = home() ?? "";
  // Windows folders come with backslashes: C:\Users\me\project reads ~\project.
  return cwd === h ? "~" : h && cwd.startsWith(h) && /^[\\/]/.test(cwd.slice(h.length)) ? "~" + cwd.slice(h.length) : cwd;
}

// The key bound to `action` ("pane.zoom", "pane.split:right"), as the palette finds it: this
// layout's own before the global ones, on Windows one without the Windows key; null when none is.
function keyFor(action) {
  return keyHint(keys(), action, { layout: shared("layout") ?? "", platform: window()?.platform });
}

// What a header button does, for its tooltip: the words, then its key if it has one.
const BUTTONS = {
  "split-right": ["Split right: a new terminal beside this one", "pane.split:right"],
  "split-down": ["Split down: a new terminal below this one", "pane.split:down"],
  zoom: ["Zoom: this pane fills the tab", "pane.zoom"],
  unzoom: ["Unzoom: the tab's other panes come back", "pane.zoom"],
  close: ["Close this pane", "pane.close"],
};
const tipOf = (icon) => {
  const [words, action] = BUTTONS[icon];
  const key = keyFor(action);
  return key ? `${words} (${key})` : words;
};

export default class Pane extends View {
  init() {
    this.hovered = false;
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  // A tab's only pane has nothing to zoom over.
  alone(p) {
    return panes().filter((other) => other.tab === p.tab).length === 1;
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(6)
      .border_1()
      .border_color(t.surface)
      .text_color(t.dim)
      .hover((s) => s.bg(t.foreground + "14").border_color(t.foreground + "40").text_color(t.foreground))
      .tooltip(tipOf(icon))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (command === "pane.close") requestClose(command, args);
        else run(command, args);
      })
      .child(svg(`mods/nebula-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    // The icon names the program; the header says what it works on: its title, else the folder.
    const clean = titleText(p.title).replace(/^[^\p{L}\p{N}]+/u, "").trim();
    // A shell's title is often just its terminal address ("t4c"), which says nothing either.
    const own = clean && clean !== p.program?.name && clean !== "Claude Code" && clean !== p.terminal ? clean : "";
    const name = own || folder(p.cwd).split(/[\\/]/).pop() || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .rounded_t(8)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd) !== name ? folder(p.cwd) : ""))
      .when(st === "working", el => el.child(svg("mods/nebula-pane/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(6).bg(statusColor(t, "blocked") + "30").text_size(10.5).font_semibold().text_color(statusColor(t, "blocked")).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(6).bg(statusColor(t, "done"))))
      // A zoomed pane shows only its unzoom button, always.
      .when(p.zoomed, el => el.child(this.button(t, `ph-z-${pane}`, "unzoom", "pane.zoom", { pane })))
      .when(this.hovered && !p.zoomed, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .when(!this.alone(p), (e) => e.child(this.button(t, `ph-z-${pane}`, "zoom", "pane.zoom", { pane })))
        // Close last, at the right end, as a window's.
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
