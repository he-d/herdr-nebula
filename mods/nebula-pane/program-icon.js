// Generated from ui/program-icon.js. Edit that source, then run npm run sync-ui.
// A program's icon, as Herdr's program table gives it (`program` on panes and agents): a one-colour
// glyph is tinted, a picture drawn as it is. A few glyphs have a coloured logo of their own here,
// so a tab with Neovim in it shows Neovim's colours.
import { svg, image } from "gpui-kit";

const COLOURED = { "icons/nvim.svg": "mods/nebula-chrome/neovim.svg" };

export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  const own = COLOURED[p.icon];
  if (own) return image(own).w(size).h(size).flex_none();
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}
