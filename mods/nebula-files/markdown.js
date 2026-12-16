// Markdown in the Files preview: which files are Markdown, the text the rendered view shows, and
// where a link in it goes. No imports, so the tests can load it in Node.

// .md, .markdown, .mdown and .mkd in any case. A README without an extension is plain text.
export const isMarkdown = (path) => /[^/\\]\.(?:md|markdown|mdown|mkd)$/i.test(String(path ?? ""));

// YAML front matter (a first line of ---, up to the next --- or ... line) would render as a rule
// and a heading: it shows as a yaml code block instead. Empty front matter shows nothing.
export function frontMatterAsCode(text) {
  const source = String(text ?? "");
  const lines = source.replace(/^\uFEFF/, "").split("\n");
  if (!/^---[ \t]*\r?$/.test(lines[0])) return source;
  const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*\r?$/.test(line));
  if (end < 0) return source;
  const yaml = lines.slice(1, end).join("\n").replace(/\r$/gm, "");
  const rest = lines.slice(end + 1).join("\n");
  if (!yaml.trim()) return rest;
  // A fence longer than any run of backticks inside, so the YAML can't close it.
  const fence = "`".repeat(Math.max(3, ...(yaml.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return `${fence}yaml\n${yaml}\n${fence}\n\n${rest}`;
}

// Where a link in the rendered view of `file` (a path in the tree, "/" between folders) goes:
// { url } for a web page; { path, folder } for a file or folder in the tree, "/" between folders
// and "" for the folder shown itself (folder: the link ends in a slash, so it is one); null for
// everything else. The query and #section are dropped. Backslashes separate folders too, as
// links written on Windows use them.
export function linkTarget(href, file) {
  const link = String(href ?? "").trim();
  if (/^https?:\/\/[^/]/i.test(link)) return { url: link };
  // An #anchor, mailto: and other schemes (a drive letter, C:\, looks like one), and paths from a
  // root: / on GitHub means the repository's, which need not be the folder shown.
  if (!link || link.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(link) || /^[/\\]/.test(link)) return null;
  let path = link.replace(/[?#].*$/s, "");
  try { path = decodeURIComponent(path); } catch { return null; }
  if (!path) return null;
  const parts = String(file ?? "").split("/").slice(0, -1), steps = path.split(/[/\\]/);
  for (const step of steps) {
    if (step === "..") {
      // Out of the folder shown: not followed.
      if (!parts.length) return null;
      parts.pop();
    } else if (step && step !== ".") parts.push(step);
  }
  const last = steps[steps.length - 1];
  return { path: parts.join("/"), folder: last === "" || last === "." || last === ".." };
}
