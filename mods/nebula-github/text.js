// Generated from ui/text.js. Edit that source, then run npm run sync-ui.
// Text for the work item panels (DevOps, GitHub): times and rich text made safe to show.
// No imports, so the tests can load it in Node.

// How long ago: "now", "12m", "3h", "5d", else the date.
export function ago(iso, now = Date.now()) {
  const at = Date.parse(iso);
  if (!at) return "";
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return new Date(at).toLocaleDateString();
}

// Pictures in a work item need the person's sign-in to load, and the panel has none:
// each one becomes a link to it instead.
export function cleanHtml(html) {
  return String(html ?? "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.trim();
      return src ? `<a href="${src}">[image${alt ? `: ${alt}` : ""}]</a>` : "";
    });
}

export function cleanMarkdown(md) {
  return cleanHtml(md).replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_m, alt, src) => `[image${alt.trim() ? `: ${alt.trim()}` : ""}](${src})`);
}

// Rich text that is really empty: no words once the markup is gone.
export function isBlank(text) {
  return !String(text ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;/gi, " ").trim();
}
