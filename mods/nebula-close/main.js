import { View, div } from "gpui-kit";
import { spaces, panes, focused, exec, notify, nextCommand, shared, setShared, openOverlay, run } from "herdr";
import { closeSafely } from "./safe-close.js";
import { effectOn } from "./section.js";

export default class NebulaClose extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      let playing = null;
      const api = {
        spaces, panes, focused, notify, run,
        sleep: ms => cx.sleep(ms),
        command: async (command, args) => {
          const result = await exec("herdr-app", ["do", command, JSON.stringify(args)]);
          if (result.code !== 0) throw new Error(result.stderr || result.stdout);
          const value = JSON.parse(result.stdout);
          if (value.error) throw new Error(value.error);
          return value;
        },
        // Closing the shown tab or space: the black hole (nebula-blackhole) plays first and hands the request
        // back with `played` when it is done or cut short; only then is the tab closed.
        play: request => {
          // Switched off in Settings → Look: the tab closes at once.
          if (!effectOn()) return closeSafely(request.command, request.args, api, true);
          // Asked again while it plays: right away (a repeating key) it stays one show per tab;
          // later, the effect evidently didn't take over (it failed to open): close without it,
          // as a second click on the window's × does.
          if (playing?.id === request.args.id && Date.now() - playing.at < 3000) {
            if (Date.now() - playing.at < 600) return;
            playing = null;
            return closeSafely(request.command, request.args, api, true);
          }
          playing = { id: request.args.id, at: Date.now() };
          openOverlay({ mod: "nebula-blackhole", kind: "window", key: "nebula-blackhole", frame: "none", width: 1, height: 1, props: { mode: "tab", request } });
        },
      };
      for (;;) {
        const command = await nextCommand();
        if (command === "pane" || command === "tab") {
          await closeSafely(`${command}.close`, {}, api);
        } else if (command === "process") {
          while (shared("nebula-close.requests")?.length) {
            const [request, ...rest] = shared("nebula-close.requests");
            setShared("nebula-close.requests", rest);
            await closeSafely(request.command, request.args, api, request.played);
          }
        }
        cx.notify();
      }
    });
  }
  render() { return div().size_full(); }
}
