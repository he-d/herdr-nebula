// Files' "Open ▾": the button in the header (Open: the file manager or the default app; ▾: the
// menu), the editors looked for once per start, and the menu itself, which is this mod opened as
// a popup with props { openWith: { root, file, on } }.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, run, home, window, shared, setShared, openOverlay, closeOverlay, props, theme, checking } from "herdr";
import { surface, menuRow } from "./ui.js";
import { FOUND, HIDDEN, REMOTE, findEditors, defaultOpen, menuEditors, openIn, native, reveal, manager } from "./editors.js";

export const platform = () => window()?.platform ?? (/^[a-z]:/i.test(home() ?? "") ? "windows" : "linux");
const base = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

// This computer's editors, once per start, in the background: the menu shows the last start's
// list meanwhile. Shared state changes (and every mod redraws) only when the list did.
export function lookForEditors(cx) {
  if (checking()) return;
  cx.spawn(async (cx) => {
    try {
      const found = await findEditors(exec, platform(), home());
      const was = shared(FOUND);
      if (was?.platform !== platform() || JSON.stringify(was?.found) !== JSON.stringify(found)) setShared(FOUND, { platform: platform(), at: Date.now(), found });
    } catch {}
    cx.notify();
  });
}

export function openDefault(target) {
  const d = target.root ? defaultOpen(target, platform()) : null;
  if (d) exec(d.cmd, d.args).catch(() => null);
}

// A web page (a link in a Markdown preview) in the default browser; only http(s).
export function openUrl(url) {
  if (!/^https?:\/\//i.test(url ?? "")) return;
  const p = platform();
  const opening = p === "windows" ? exec("rundll32.exe", ["url.dll,FileProtocolHandler", url])
    : p === "macos" ? exec("open", [url]) : exec("xdg-open", [url]);
  opening.catch(() => null);
}

// The menu: at the pointer from the ▾, centered from the keyboard (shift-o).
export function openMenu(target, atPointer) {
  if (!target.root) return;
  openOverlay({ frame: "none", mod: "nebula-files", kind: atPointer ? "popup" : "dialog", width: 240, props: { openWith: target } });
}

// The split button: "Open" and "▾". On another machine only the ▾ works (terminal editors).
export function openButton(t, target) {
  const d = target.root ? defaultOpen(target, platform()) : null;
  const part = (id, label, tip, onClick) => div().id(id).h_full().px(8).flex().items_center().tooltip(tip)
    .when(Boolean(onClick), (el) => el.cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.foreground + "14").text_color(t.foreground))
      .on_click((_e, cx) => { onClick(); cx.notify(); }))
    .when(!onClick, (el) => el.text_color(t.dim))
    .child(label);
  return h_flex().id("files-open").flex_none().h(24).rounded(6).border(1).border_color(t.border).overflow_hidden().text_size(11.5)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(part("files-open-default", "Open", d?.tip ?? "Another machine's folder: open it in a terminal editor from ▾", d ? () => openDefault(target) : null))
    .child(div().w(1).h_full().bg(t.border))
    .child(part("files-open-with", svg("mods/nebula-files/chevron-down.svg").size(12), `Open ${target.file ? base(target.file) : base(target.root)} in… (shift-o)`, target.root ? () => openMenu(target, true) : null));
}

// The popup ------------------------------------------------------------------------------

export function initMenu(view, cx) {
  view.handle = cx.focus_handle();
  view.handle.focus();
  view.cursor = 0;
  const on = props()?.openWith?.on;
  // Another machine: its terminal editors, asked there the first time.
  if (on && !shared(REMOTE)?.[on] && !checking()) {
    view.searching = true;
    cx.spawn(async (cx) => {
      try {
        const found = await findEditors(exec, platform(), home(), on);
        setShared(REMOTE, { ...(shared(REMOTE) ?? {}), [on]: { at: Date.now(), found } });
      } catch {}
      view.searching = false;
      cx.notify();
    });
  }
}

function items(target) {
  const p = platform(), found = (target.on ? shared(REMOTE)?.[target.on]?.found : shared(FOUND)?.found) ?? {};
  const list = menuEditors(found, shared(HIDDEN) ?? [], target).map((e) => ({
    id: e.id, label: e.name, hint: e.kind === "terminal" ? "new tab" : "",
    go: () => openIn(e.id, target, { exec, run, platform: p, found }),
  }));
  if (!target.on) {
    const n = native(target), how = n.file ? reveal(n.file, p) : defaultOpen(target, p);
    list.push({ id: "file-manager", label: n.file ? `Show in ${manager(p)}` : `Open in ${manager(p)}`, hint: "", line: true, go: () => exec(how.cmd, how.args).catch(() => null) });
  }
  return list;
}

function choose(view, i) {
  const it = items(props().openWith)[i];
  if (!it) return;
  closeOverlay(props().overlay);
  it.go();
}

export function menuKey(view, e, cx) {
  const n = items(props().openWith).length, k = e.keystroke;
  if (k === "down" || k === "j") view.cursor = Math.min(n - 1, view.cursor + 1);
  else if (k === "up" || k === "k") view.cursor = Math.max(0, view.cursor - 1);
  else if (k === "enter") choose(view, view.cursor);
  else if (k === "escape") closeOverlay(props().overlay);
  else return;
  cx.stop_propagation();
  cx.notify();
}

export function renderMenu(view) {
  const t = theme(), target = props().openWith, list = items(target);
  const waiting = view.searching || (!target.on && !shared(FOUND));
  const editors = list.filter((it) => it.id !== "file-manager").length;
  return surface(t, v_flex(), "menu").id("files-open-menu").track_focus(view.handle).on_key_down((e, cx) => menuKey(view, e, cx))
    .w_full().p(4).text_size(12)
    .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(`open ${base(target.file ?? target.root)} in`))
    .when(!editors, (el) => el.child(div().px(8).py(5).text_color(t.dim).child(waiting ? "Looking for editors…" : target.on ? "No terminal editor found there" : "No editors found")))
    .children(list.map((it, i) => v_flex()
      .when(Boolean(it.line) && editors > 0, (el) => el.child(div().mx(6).my(3).h(1).bg(t.border)))
      .child(menuRow(t, h_flex(), i === view.cursor).id(`open-${it.id}`)
        .on_click(() => choose(view, i))
        .child(div().flex_1().min_w(0).truncate().child(it.label))
        .when(Boolean(it.hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(it.hint))))))
    .child(div().id("open-choose").px(8).pt(6).pb(3).text_size(10.5).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.muted))
      .on_click(() => { closeOverlay(props().overlay); openOverlay({ frame: "none", mod: "nebula-settings", kind: "dialog", width: 970, height: 0.86, props: { section: "panels" } }); })
      .child("Choose editors: Settings → Panels"));
}
