// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.
// Settings → Alerts → Notifications → System: each note goes to the system's notifications
// instead (system-notify.js) and this copy closes at once; one the system won't take shows here,
// and so does "Copied to clipboard" after a terminal selection.

import { surface, UI } from "./ui.js";
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, shared, exec, window, checking } from "herdr";
import { NOTIFICATIONS, deliveryOf, postToSystem } from "./system-notify.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

// The Windows app the last note was posted as: finding it takes PowerShell about two seconds.
let windowsApp = null;

export default class Toast extends View {
  init(_props, cx) {
    // `herdr-app check` runs init for real: post nothing then.
    const p = props() ?? {};
    if (deliveryOf(shared(NOTIFICATIONS), p) !== "system" || checking()) return;
    this.handing = true;
    cx.spawn(async (cx) => {
      try {
        const app = await postToSystem(exec, window()?.platform, p, windowsApp);
        if (app) windowsApp = app;
        closeOverlay(p.overlay);
        return;
      } catch (e) {
        console.log(`nebula-toast: shown in Herdr, the system's notifications didn't take it: ${e?.message ?? e}`);
      }
      this.handing = false;
      cx.notify();
    });
  }

  render(cx) {
    // Nothing to see while the system takes it (well under a second once the app is known).
    if (this.handing) return div();
    const t = theme();
    const p = props() ?? {};
    const color = t[DOT[p.level] ?? "accent"];
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    // fitHeight: Herdr sizes the toast to its text (a long error shows whole and scrolls),
    // so the text wraps; otherwise the toast has a fixed size and each line is cut short.
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    return surface(t, h_flex(), "toast")
      .id("toast")
      .role(p.level === "error" ? "alert" : "status")
      .when(Boolean(p.fitHeight), (el) => el.w_full().min_h(56).flex_none().py(10))
      .when(!p.fitHeight, (el) => el.size_full().py(8))
      .px(UI.padding)
      .gap(UI.gap)
      .items_center()
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(div().w(3).h(28).flex_none().bg(color))
      .when(Boolean(p.icon), el => el.child(image(p.icon).w(16).h(16).flex_none()))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .overflow_hidden()
          .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(p.body), (el) => el.child(text(p.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(6).border_1().border_color(t.border).bg(t.chrome)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      )
      .child(div().id("toast-dismiss").role("button").accessibility_label("Dismiss notification")
        .size(24).flex_none().flex().items_center().justify_center().border_1().border_color(t.border)
        .text_size(16).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); }).child("×"));
  }
}
