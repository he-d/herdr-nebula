// Generated from ui/section.js. Edit that source, then run npm run sync-ui.
// Sections (spaces, agents, files, changes, devops, github) and the keyboard. A shortcut asks a section
// for the keyboard through shared state; the section takes it on its next render. A
// section without the keyboard fades, so the one that has it stands out at a glance.
import { shared, setShared, focused, panes, run } from "herdr";

export const DIM = 0.5;
const REQUEST = "nebula.focus";
const PANELS = "nebula.panels";

// Settings → Panels: whether the DevOps and GitHub views get a button. On unless switched off.
export const OPTIONAL_PANELS = ["devops", "github"];
export const panelShown = (id) => (shared(PANELS) ?? {})[id] !== false;
export function showPanel(id, on) {
  setShared(PANELS, { ...(shared(PANELS) ?? {}), [id]: Boolean(on) });
}

// Settings → Look → Closing effect: the black hole (nebula-blackhole) before the window or the
// shown tab closes. On unless switched off.
const EFFECT = "nebula.blackhole";
export const effectOn = () => shared(EFFECT) !== false;
export function setEffect(on) {
  setShared(EFFECT, Boolean(on));
}

// Asks `target` ("spaces", "agents", "files", "changes", "devops", "github") to take the keyboard.
// `toggle`: the target was already the shown side panel, so if it holds the keyboard too,
// the same key closes the panel instead.
export function requestFocus(target, toggle = false) {
  setShared(REQUEST, { target, at: Date.now(), toggle });
}

// Call from a section's render: runs `take` once per fresh request for `target`.
// `holds` says whether the section has the keyboard now (a field inside it counts).
export function takeFocus(view, target, cx, take, holds = () => view.handle?.is_focused() ?? false) {
  const request = shared(REQUEST);
  if (!request || request.target !== target || request.at === view.focusRequest) return;
  view.focusRequest = request.at;
  // A request older than a moment was for an earlier copy (a layout switch, a reload).
  if (Date.now() - request.at > 3000) return;
  const close = Boolean(request.toggle) && holds();
  // focus() is refused during render: the task first steps out of it, which also lets a
  // panel the shortcut just showed finish laying out.
  cx.spawn(async (cx) => {
    await cx.sleep(30);
    if (close) {
      run("layout.hide", { id: "panel" });
      leave();
      return;
    }
    take(cx);
    cx.notify();
    // The handle reports the keyboard a frame later: draw the cursor again then.
    await cx.sleep(60);
    cx.notify();
  });
}

// Gives the keyboard back to the tab's focused terminal pane.
export function leave() {
  const pane = focused()?.pane ?? panes().find((p) => p.focused)?.pane;
  if (pane) run("pane.focus", { pane });
}

// Full strength while the element tracking the section's handle has the keyboard
// (`active` covers a field inside it), faded otherwise.
export function fade(element, active = false) {
  return element.opacity(active ? 1 : DIM).focus((s) => s.opacity(1));
}

// j/k, arrows, g/G, home/end over `ids`: the id to move to, or null when the key isn't a move.
export function step(event, ids, current) {
  if (!ids.length) return null;
  const k = event.keystroke;
  const at = ids.indexOf(current);
  if (k === "down" || k === "j") return ids[at < 0 ? 0 : Math.min(ids.length - 1, at + 1)];
  if (k === "up" || k === "k") return ids[at < 0 ? 0 : Math.max(0, at - 1)];
  if (k === "home" || k === "g") return ids[0];
  if (k === "end" || k === "shift-g") return ids[ids.length - 1];
  return null;
}
