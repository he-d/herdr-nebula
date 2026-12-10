// Generated from ui/actions.js. Edit that source, then run npm run sync-ui.
import { focused, spaces, panes, openOverlay, run, layout, exec, shared, setShared, settings } from "herdr";

// Text selected with the mouse in a panel goes to the clipboard when the button is released, as in
// a terminal (a TextView's selection has a `position` then; select-all has none and isn't copied).
// Herdr's own `copy_on_select: false` (settings.json) switches it off here too.
export function copySelection(text, cx) {
  if (!text || settings()?.copy_on_select === false) return false;
  cx.write_to_clipboard(text);
  return true;
}

export function showDialog(spec) {
  return openOverlay({ mod: "nebula-dialog", kind: "dialog", frame: "none", width: 420, height: spec.mode === "prompt" ? (spec.hint ? 180 : 160) : (spec.detail ? 150 : 130), props: spec });
}

// Through the CLI: run() refuses an argument nested deeper than 16 levels, and the layout's tree is deeper.
function toggleTitlebar() {
  const l = layout();
  if (!l) return;
  return exec("herdr-app", ["do", "layout.set", JSON.stringify({ layout: { ...l, titlebar: l.titlebar === "none" ? "system" : "none" } })]);
}

export function runNebula(name, args = {}) {
  if (name === "window.titlebar") return toggleTitlebar();
  if (name === "space.close" && !args.confirmed) {
    const space = spaces().find(s => s.id === (args.id ?? focused()?.space));
    if (!space) return;
    return showDialog({ mode: "confirm", title: "Close space?", detail: space.name,
      command: { name, args: { ...args, id: space.id, confirmed: true } } });
  }
  // Confirmed, it goes through nebula-close like a tab's close: the black hole plays first when it
  // is the space on screen (and the closing effect is on), then the space closes.
  if (name === "space.close") {
    const id = args.id ?? focused()?.space;
    if (!id) return;
    setShared("nebula-close.requests", [...(shared("nebula-close.requests") ?? []), { command: "space.close", args: { id } }]);
    return run("nebula-close.process");
  }
  if ((name === "tab.rename" || name === "space.rename") && args.name === undefined) {
    const isTab = name === "tab.rename";
    const id = args.id ?? (isTab ? focused()?.tab : focused()?.space);
    const target = isTab ? spaces().flatMap(s => s.tabs).find(t => t.id === id) : spaces().find(s => s.id === id);
    if (!target) return;
    return showDialog({ mode: "prompt", title: isTab ? "Rename tab" : "Rename space", value: target.name ?? "",
      command: { name, args: { ...args, id } } });
  }
  // A pane's name is what Herdr shows for it (the agents list, its frame); the program in it keeps
  // its own (an agent's session is not renamed). "" goes back to no name.
  if (name === "pane.rename" && args.name === undefined) {
    const id = args.pane ?? focused()?.pane;
    const pane = panes().find(p => p.pane === id);
    if (!pane) return;
    return showDialog({ mode: "prompt", title: pane.status ? "Rename agent" : "Rename pane", value: pane.name ?? "",
      hint: "Only the name Herdr shows. Empty: the usual name.", command: { name, args: { ...args, pane: id } } });
  }
  if (name === "mod.clone" && !args.name) {
    return showDialog({ mode: "prompt", title: "Duplicate mod", hint: "Mod to copy; creates <name>-copy", command: { name, args } });
  }
  const panels = { "app.settings": "nebula-settings", "app.help": "nebula-keys", "app.palette": "nebula-palette" };
  return panels[name] ? run("mod.open", { name: panels[name] }) : run(name, args);
}
