import { shared, setShared, run, focused } from "herdr";

export function requestClose(command, args = {}) {
  const focus = focused();
  const target = command === "tab.close" ? { id: args.id ?? focus?.tab }
    : command === "pane.close" ? { pane: args.pane ?? focus?.pane } : args;
  if (command === "pane.close" && !target.pane) return;
  if (command === "tab.close" && !target.id) return;
  setShared("nebula-close.requests", [...(shared("nebula-close.requests") ?? []), { command, args: target }]);
  run("nebula-close.process");
}
