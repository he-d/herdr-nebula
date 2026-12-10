// An agent as a glowing planet. Its colour and the mark on it say which program it is, its motion
// what it does: working, a moon circles it and its surface turns; a question, a violet ring swells
// and fades while the planet pulses; done, a steady green ring; idle, dimmed and still.
//
// Each layer is a one-colour SVG Herdr tints (`text_color`); the gradients in them are opacity,
// which tinting keeps. Every motion is native (`spin`, `loop`): no timer, and none while hidden.
import { div, svg } from "gpui-kit";
import { PLANET_COLORS, planetKind, stateColor } from "./planet-kind.js";

const DIR = "mods/nebula-agents/planet";
const MARK = "#1f1f28"; // dark on every planet colour, whatever the theme
const TURN = 2600; // the surface, once round
const ORBIT = 1900; // the moon, once round
const PULSE = 1100; // a question, there and back

// `status`: working, blocked, done or idle. `mark: false` leaves the program's mark off (sub-agents).
export function planet(t, agent, status, size, { mark = true } = {}) {
  const color = PLANET_COLORS[planetKind(agent)];
  const working = status === "working", blocked = status === "blocked";
  const layer = (name, tint, turns) => svg(`${DIR}/${name}.svg`).absolute().left(0).top(0).size(size).text_color(tint)
    .when(Boolean(turns), (el) => el.spin(TURN));
  const ask = stateColor(t, "blocked");
  return div().relative().size(size).flex_none()
    .child(div().absolute().left(0).top(0).size(size)
      .when(status === "idle", (el) => el.opacity(0.55))
      .when(blocked, (el) => el.loop("opacity", { from: 0.7, to: 1, period: PULSE }))
      .child(layer("atmosphere", color))
      .child(layer("disc", color))
      .child(layer("bands-dark", "#000000", working))
      .child(layer("bands-light", "#ffffff", working))
      .child(layer("shade", "#000000"))
      .child(layer("highlight", "#ffffff"))
      .when(mark, (el) => el.child(markOf(agent, size))))
    .when(working, (el) => el.child(svg(`${DIR}/moon.svg`).absolute().left(-0.3 * size).top(-0.3 * size).size(1.6 * size)
      .text_color(t.foreground).spin(ORBIT)))
    .when(blocked, (el) => el.child(div().absolute().left(0).top(0).size(size).rounded_full().border(1.5).border_color(ask)
      .loop("width", { from: size, to: 1.6 * size, period: PULSE })
      .loop("height", { from: size, to: 1.6 * size, period: PULSE })
      .loop("left", { from: 0, to: -0.3 * size, period: PULSE })
      .loop("top", { from: 0, to: -0.3 * size, period: PULSE })
      .loop("opacity", { from: 0.95, to: 0.08, period: PULSE })))
    .when(status === "done", (el) => el.child(div().absolute().left(-3).top(-3).size(size + 6).rounded_full().border(1.5)
      .border_color(stateColor(t, "done")).opacity(0.95)));
}

// The program's own icon from Herdr's table, drawn dark as a silhouette: Claude Code's and Pi's are
// one shape each, other agents' one-colour glyphs (`tint`) too. Codex's icon is a filled tile that
// would read as a square, so it has a mark of its own (>_), as has an agent with no usable icon (a star).
const ICON_SHARE = { claude: 0.48, pi: 0.54 };
function markOf(agent, size) {
  const kind = planetKind(agent), p = agent?.program;
  if (kind !== "codex" && p?.icon && (p.tint || kind in ICON_SHARE)) {
    const s = Math.round(size * (ICON_SHARE[kind] ?? 0.42));
    return svg(p.icon).absolute().left((size - s) / 2).top((size - s) / 2).size(s).text_color(MARK);
  }
  return svg(`${DIR}/mark-${kind === "codex" ? "codex" : "other"}.svg`).absolute().left(0).top(0).size(size).text_color(MARK);
}
