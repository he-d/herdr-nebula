import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, theme, closeOverlay, run, nextCommand } from "herdr";
import { surface, button, inputFrame, dialogHeader, UI } from "./ui.js";
import { runNebula } from "./ui-actions.js";
import { requestFocus } from "./section.js";

// A button's label with its key letter underlined ("Discard", "d": the D), or the plain text.
function keyed(text, letter) {
  const at = letter ? text.toLowerCase().indexOf(letter) : -1;
  if (at < 0) return text;
  return h_flex().children([text.slice(0, at), div().underline().child(text[at]), text.slice(at + 1)].filter((part) => part !== ""));
}

// Props: { mode: "prompt" | "confirm", title, detail?, hint?, value?, command: { name, args } } and,
// for a confirm, optionally `confirm` (the button's word), `danger` (a red button), `keys`
// ({ confirm, cancel } letters, underlined in the buttons) and `returnTo` (the section,
// ui/section.js, that gets the keyboard back when the dialog closes).
export default class Dialog extends View {
  init(_props, cx) {
    if (!props()?.overlay) {
      cx.spawn(async cx => {
        for (;;) {
          const command = await nextCommand();
          if (command === "rename-tab") runNebula("tab.rename");
          if (command === "rename-space") runNebula("space.rename");
          cx.notify();
        }
      });
      return;
    }
    this.handle = cx.focus_handle();
    this.text = props().value ?? "";
    if (props().mode === "prompt") {
      this.inputFocused = true;
      this.input = InputState.new({ value: this.text });
      this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
      this.input.on("submit", () => this.submit());
      this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
      this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
      this.input.set_selected_range({ start: 0, end: this.text.length });
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
    } else this.handle.focus();
  }

  // Closed one way or the other: the opener's section gets the keyboard back.
  done() {
    if (this.closed) return;
    this.closed = true;
    const back = props()?.returnTo;
    if (back) requestFocus(back);
  }

  cancel() {
    closeOverlay(props().overlay);
    this.done();
  }

  submit() {
    const p = props();
    const args = { ...p.command.args, ...(p.mode === "prompt" ? { name: this.text } : {}) };
    closeOverlay(p.overlay);
    // Through runNebula: a confirmed space close takes the closing effect's way (nebula-close).
    runNebula(p.command.name, args);
    this.done();
  }

  // Herdr closed it (its own Esc): the keyboard still goes back.
  close() { this.done(); }

  render() {
    const p = props();
    if (!p?.overlay) return div().size_full();
    const t = theme();
    const cancel = () => this.cancel();
    const keys = p.mode === "prompt" ? null : p.keys;
    return surface(t, v_flex().id("nebula-dialog").role("dialog").accessibility_label(p.title)
      .track_focus(this.handle).size_full().min_h(0)).p(UI.padding).gap(UI.gap).text_size(UI.text)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (e.key === "escape" || (keys && k === keys.cancel)) cancel();
        else if ((e.key === "enter" && p.mode !== "prompt") || (keys && k === keys.confirm)) this.submit();
        else return;
        cx.stop_propagation();
      })
      .child(dialogHeader(t, p.title, cancel))
      .when(Boolean(p.detail), el => el.child(div().flex_1().min_h(0).overflow_y_scroll().text_color(t.muted).child(p.detail)))
      .when(p.mode === "prompt", el => el.child(inputFrame(t, Input.new(this.input), this.inputFocused)))
      .when(Boolean(p.hint), el => el.child(div().text_size(12).text_color(t.muted).child(p.hint)))
      .when(!p.detail, el => el.child(div().flex_1().min_h(0)))
      .child(h_flex().justify_end().gap(UI.gap)
        .child(button(t, "dialog-cancel", keyed("Cancel", keys?.cancel), cancel))
        .child(button(t, "dialog-submit", p.mode === "prompt" ? "Save" : keyed(p.confirm ?? "Confirm", keys?.confirm), () => this.submit(), p.danger ? "danger" : "primary")));
  }
}
