// The side panel's width (Files, Changes, DevOps and GitHub share the panel): alt-+ / alt-- in Files
// and the palette make it wider or narrower by a step, alt-0 brings back the layout's width. The
// numbers are layouts/nebula.json's for "panel" (tests/files-search.test.mjs checks they agree);
// dragging its edge stays within the same min and max. No herdr imports, so the tests run it.
export const PANEL = { px: 475, min: 280, max: 900, step: 80 };

// The width for `how` ("wider", "narrower", "reset") from the width it has now.
export function panelWidth(current, how) {
  if (how === "reset") return PANEL.px;
  const now = Number.isFinite(current) ? current : PANEL.px;
  return Math.max(PANEL.min, Math.min(PANEL.max, now + (how === "wider" ? PANEL.step : -PANEL.step)));
}

// The bar's commands (keys.json, the palette) and what each does to the width.
export const PANEL_COMMANDS = { "files-wider": "wider", "files-narrower": "narrower", "files-width-reset": "reset" };
