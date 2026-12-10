// Generated from ui/worklist.js. Edit that source, then run npm run sync-ui.
// The work item panels (DevOps, GitHub): where the focused terminal is, links, and the list
// with the selected item's detail split below it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { spaces, panes, focused, exec, window, home, settings } from "herdr";
import { ago, cleanHtml, cleanMarkdown, isBlank } from "./text.js";
import { copySelection } from "./ui-actions.js";

// The focused terminal's folder and the machine it runs on.
export function here() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
export const hereKey = () => JSON.stringify(here());

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export const platform = () => window()?.platform ?? (/^[a-z]:/i.test(home() ?? "") ? "windows" : null);

export function openUrl(url) {
  if (!/^https?:\/\//i.test(url ?? "")) return;
  const p = platform();
  const run = p === "windows" ? exec("rundll32.exe", ["url.dll,FileProtocolHandler", url])
    : p === "macos" ? exec("open", [url]) : exec("xdg-open", [url]);
  run.catch(() => null);
}

// "All": the panel lists what's yours everywhere instead of in the focused folder's repository.
// Each panel remembers it (localStorage is per mod).
export function loadAll() {
  try { return localStorage.getItem("all") === "1"; } catch { return false; }
}
export function saveAll(on) {
  try { localStorage.setItem("all", on ? "1" : "0"); } catch {}
}

// The scope line's switch: off = this repository, on = all of yours.
export function allSwitch(t, id, on, onClick, tip) {
  return h_flex().id(id).flex_none().gap(5).items_center().cursor_pointer().tooltip(tip)
    .on_click((_e, cx) => onClick(cx))
    .child(div().text_color(on ? t.foreground : t.dim).child("All"))
    .child(div().w(24).h(14).p(2).flex().items_center().rounded(7).border_1()
      .border_color(on ? t.accent : t.border).bg(on ? t.accent : t.background).when(on, (e) => e.justify_end())
      .child(div().size(8).rounded(4).bg(on ? t.accent_foreground : t.muted)));
}

// The small outlined buttons in a panel's header.
export function chip(t, id, label, icon, onClick, tip) {
  return h_flex().id(id).h(22).px(7).gap(5).flex_none().items_center().border_1().border_color(t.border).rounded(6)
    .cursor_pointer().text_size(11).text_color(t.muted).hover((s) => s.text_color(t.foreground).border_color(t.foreground + "40"))
    .when(Boolean(tip), (e) => e.tooltip(tip)).on_click((_e, cx) => onClick(cx))
    .when(Boolean(icon), (e) => e.child(svg(icon).size(12))).when(Boolean(label), (e) => e.child(label));
}

// Rich text from the service: "markdown", else HTML. Links open in the browser; what you select
// is copied (ui/actions.js).
export function rich(t, id, text, format) {
  const view = format === "markdown" ? TextView.markdown(id, cleanMarkdown(text)) : TextView.html(id, cleanHtml(text));
  return div().w_full().min_w(0).text_size(12.5).line_height("19px").text_color(t.foreground)
    .child(view.selectable(true).on_link_click((url) => openUrl(url)).on_selection_change((s, cx) => s?.position && copySelection(s.text, cx)));
}

// The list on top, the detail below; the line between them drags (its height is kept per mod).
export function split(view, t, id, list, detail) {
  if (!detail) return list;
  const zoom = Number(settings()?.zoom) || 1;
  if (view.detailShare === undefined) {
    try { view.detailShare = Number(localStorage.getItem("detail-share")) || 0.55; } catch { view.detailShare = 0.55; }
  }
  const total = view.splitHeight ?? 0;
  const height = total > 0 ? Math.round(total * view.detailShare) : 280;
  const done = () => {
    view.dragging = false;
    try { localStorage.setItem("detail-share", String(view.detailShare)); } catch {}
  };
  return v_flex().id(`${id}-split`).flex_1().min_h(0)
    .on_size_change((size, cx) => {
      const h = size.height / zoom;
      if (Math.abs(h - (view.splitHeight ?? 0)) >= 1) { view.splitHeight = h; cx.notify(); }
    })
    .on_window_mouse_move((e, cx) => {
      if (!view.dragging) return;
      if (e.pressed_button !== "left") { done(); cx.notify(); return; }
      const all = view.splitHeight || e.bounds?.height / zoom || 1;
      view.detailShare = Math.min(0.85, Math.max(0.2, (all - e.local_position.y / zoom) / all));
      cx.notify();
    })
    .on_window_mouse_up("left", (_e, cx) => { if (view.dragging) { done(); cx.notify(); } })
    .child(list.flex_1().min_h(0))
    .child(div().id(`${id}-divider`).h(7).flex_none().flex().items_center().cursor_row_resize()
      .on_mouse_down("left", (_e, cx) => { view.dragging = true; cx.stop_propagation(); cx.notify(); })
      .child(div().w_full().h(view.dragging ? 2 : 1).bg(view.dragging ? t.accent : t.border)))
    .child(v_flex().h(height).flex_none().min_h(0).child(detail));
}

const label = (t, text) => div().text_size(10.5).text_color(t.muted).child(text.toUpperCase());

// One item in full. d: { id, key, kicker, stripe, title, meta: [{ text, dot? }], url, openTip,
// onClose, loading, error, sections: [{ title, text, format }], comments: [{ by, at, text, format }] }.
export function detailPane(t, icons, d) {
  const sections = (d.sections ?? []).filter((s) => !isBlank(s.text));
  const comments = d.comments ?? [];
  const empty = !d.loading && !d.error && d.comments && !sections.length && !comments.length;
  return v_flex().id(d.id).size_full().min_h(0)
    .child(h_flex().flex_none().px(14).pt(10).pb(8).gap(8).items_start()
      .child(v_flex().flex_1().min_w(0).gap(5)
        .child(h_flex().min_w(0).gap(6).items_center().text_size(11).text_color(t.dim)
          .child(div().w(3).h(12).flex_none().rounded(2).bg(d.stripe ?? t.dim))
          .child(div().flex_none().child(d.kicker))
          .children((d.meta ?? []).filter((m) => m?.text).map((m) => h_flex().flex_none().gap(5).items_center()
            .child(div().text_color(t.dim).child("·"))
            .when(Boolean(m.dot), (e) => e.child(div().size(7).rounded(4).bg(m.dot)))
            .child(div().text_color(t.muted).child(m.text)))))
        .child(div().text_size(13.5).line_height("19px").font_semibold().text_color(t.foreground).child(d.title ?? "")))
      .when(Boolean(d.url), (e) => e.child(chip(t, `${d.id}-open`, "Open", icons.external, () => openUrl(d.url), d.openTip ?? "Open in the browser (Enter)")))
      .child(chip(t, `${d.id}-close`, null, icons.close, (cx) => d.onClose(cx), "Close the detail (x)")))
    .child(v_flex().id(`${d.id}-body`).flex_1().min_h(0).px(14).pb(14).gap(14).overflow_y_scrollbar()
      .when(d.loading && !sections.length && !comments.length, (e) => e.child(div().text_size(12).text_color(t.dim).child("Loading…")))
      .when(Boolean(d.error), (e) => e.child(div().text_size(12).text_color(t.ansi1).child(d.error)))
      .when(empty, (e) => e.child(div().text_size(12).text_color(t.dim).child("No description and no comments.")))
      .children(sections.map((s, i) => v_flex().gap(6).child(label(t, s.title)).child(rich(t, `${d.id}-${d.key}-s${i}`, s.text, s.format))))
      .when(comments.length > 0, (e) => e.child(v_flex().gap(8)
        .child(label(t, `Comments · ${comments.length}`))
        .children(comments.map((c, i) => v_flex().gap(4).p(10).rounded(6).bg(t.foreground + "0d")
          .child(h_flex().gap(6).items_center().text_size(11)
            .child(div().min_w(0).truncate().font_medium().text_color(t.foreground).child(c.by ?? ""))
            .child(div().flex_none().text_color(t.dim).child(ago(c.at))))
          .child(rich(t, `${d.id}-${d.key}-c${i}`, c.text, c.format)))))));
}
