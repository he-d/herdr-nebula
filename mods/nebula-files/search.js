// Files' search: every file under the folder shown (Git's list in a repository, otherwise a
// bounded walk), ranked fuzzily as you type. No herdr imports, so the tests run it as it is.
import { psQuote } from "./listing.js";

// How many files the search knows, and how many results it shows.
export const SEARCH_LIMIT = 20000;
export const SHOWN = 100;
// Never walked outside Git (in a repository, .gitignore decides).
export const SKIPPED = [".git", "node_modules", ".cache", "__pycache__", ".venv"];

// In a repository: tracked and untracked files, without the ignored ones, relative to the folder
// shown (git answers relative to its working folder). Deleted files are listed by --cached too;
// GIT_DELETED names them so the search can leave them out.
export const GIT_FILES = ["-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--others", "--exclude-standard"];
export const GIT_DELETED = ["-c", "core.quotepath=off", "ls-files", "-z", "--deleted"];

// Outside Git on Windows: a walk, nearest folders first, that stops after `limit` files or 8 s.
// Links and hidden or system folders (AppData in a home folder) are not entered. One path per
// line: Windows names can't hold a line break.
export function windowsWalk(path, limit = SEARCH_LIMIT) {
  const skip = SKIPPED.map(psQuote).join(",");
  return ["-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; " +
    `$root = ${psQuote(path)}; $skip = @(${skip}); $limit = ${limit}; ` +
    "$queue = [Collections.Generic.Queue[string]]::new(); $queue.Enqueue(''); $n = 0; " +
    "$out = [Text.StringBuilder]::new(); $watch = [Diagnostics.Stopwatch]::StartNew(); " +
    "$enter = [IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::Hidden -bor [IO.FileAttributes]::System; " +
    "if (-not [IO.Directory]::Exists($root)) { [Console]::Error.Write('Cannot list this folder'); exit 1 }; " +
    "while ($queue.Count -and $n -lt $limit -and $watch.ElapsedMilliseconds -lt 8000) { " +
    "$rel = $queue.Dequeue(); $dir = if ($rel) { [IO.Path]::Combine($root, $rel) } else { $root }; " +
    "try { foreach ($i in [IO.DirectoryInfo]::new($dir).EnumerateFileSystemInfos()) { " +
    "$path = if ($rel) { $rel + '/' + $i.Name } else { $i.Name }; " +
    "if ($i.Attributes -band [IO.FileAttributes]::Directory) { if (-not ($skip -contains $i.Name) -and -not ($i.Attributes -band $enter)) { $queue.Enqueue($path) } } " +
    "else { [void]$out.Append($path).Append(\"`n\"); $n++; if ($n -ge $limit) { break } } } } catch {} }; " +
    "[Console]::Out.Write($out.ToString())"];
}

// Outside Git elsewhere: find, without the skipped folders and hidden ones (a dot in front, as
// ~/.local or ~/.npm; hidden files are still listed), at most `limit` files. One path per line
// (a name with a line break is cut in two and found as neither).
export function shWalk(limit = SEARCH_LIMIT) {
  const prune = [...SKIPPED.map((name) => `-name '${name}'`), "\\( -type d -name '.*' \\)"].join(" -o ");
  return ["-c", `cd "$1" || exit 1; find . -mindepth 1 \\( ${prune} \\) -prune -o -type f -print 2>/dev/null | head -n ${limit}`, "files"];
}

// What the listing printed, as paths relative to the folder shown, at most `limit`.
export function parseListing(stdout, separator, limit = SEARCH_LIMIT, gone = new Set()) {
  const files = [];
  for (let path of String(stdout ?? "").split(separator)) {
    path = path.replace(/\r$/, "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    if (!path || gone.has(path)) continue;
    files.push(path);
    if (files.length >= limit) break;
  }
  return files;
}

// The files and the folders above them: what the search goes through.
export function entries(files) {
  const out = [], folders = new Set();
  for (const path of files) {
    for (let at = path.indexOf("/"); at > 0; at = path.indexOf("/", at + 1)) {
      const folder = path.slice(0, at);
      if (!folders.has(folder)) { folders.add(folder); out.push({ path: folder, dir: true }); }
    }
    out.push({ path, dir: false });
  }
  return out;
}

const START = /[\s/\\\-_.]/;

// The letters of `q` in `t` in order, each as early as it goes, from `from` on; null: not all.
function greedy(q, t, from = 0) {
  const hits = [];
  let at = from;
  for (const ch of q) {
    const i = t.indexOf(ch, at);
    if (i < 0) return null;
    hits.push(i);
    at = i + 1;
  }
  return hits;
}

// Word starts and runs of letters count most; each break costs, a long gap a little more.
function points(hits, t) {
  let score = 0;
  hits.forEach((i, n) => {
    const run = n > 0 && hits[n - 1] === i - 1;
    score += 1 + (i === 0 || START.test(t[i - 1]) ? 6 : 0) + (run ? 4 : 0);
    if (n > 0 && !run) score -= 1.5 + Math.min(i - hits[n - 1] - 1, 8) * 0.25;
  });
  return score;
}

// The best of the matches that start where the first letter occurs (at most 24 tries).
function best(q, t) {
  let top = null;
  for (let i = t.indexOf(q[0]), tries = 0; i >= 0 && tries < 24; i = t.indexOf(q[0], i + 1), tries++) {
    const hits = greedy(q, t, i);
    if (!hits) break;
    const score = points(hits, t);
    if (!top || score > top.score) top = { score, hits };
  }
  return top;
}

// The query as the search reads it: lower case, without spaces.
export const normal = (query) => String(query ?? "").toLowerCase().replace(/\s+/g, "");

// How well `q` (normal()) fits `path`, and which letters of it matched; null: not at all. As much
// of the query as fits goes to the name, the rest to the folders before it, so "barmain" finds
// nebula-bar/main.js and "main" ranks main.js above domain/x.js. Shorter paths win a tie.
export function match(q, path) {
  if (!q) return null;
  const p = path.toLowerCase();
  if (!greedy(q, p)) return null;
  const cut = p.lastIndexOf("/") + 1, name = p.slice(cut), dir = p.slice(0, cut);
  for (let k = 0; k <= q.length; k++) {
    const tail = q.slice(k), head = q.slice(0, k);
    const inName = tail ? best(tail, name) : { score: 0, hits: [] };
    if (!inName) continue;
    const inDir = head ? best(head, dir) : { score: 0, hits: [] };
    if (!inDir) continue;
    let score = inDir.score + inName.score * 1.5 - path.length * 0.05;
    if (!head) score += 10;
    if (tail.length > 1 && name.includes(tail)) score += 10;
    if (name.startsWith(q)) score += 8;
    if (name === q || name.slice(0, name.lastIndexOf(".")) === q) score += 12;
    return { score, hits: [...inDir.hits, ...inName.hits.map((i) => i + cut)] };
  }
  return null;
}

// The best `limit` of `list` (entries()) for `query`, best first; a folder just below an equal file.
export function rank(query, list, limit = SHOWN) {
  const q = normal(query);
  if (!q) return [];
  const found = [];
  for (const entry of list) {
    const m = match(q, entry.path);
    if (m) found.push({ ...entry, score: m.score - (entry.dir ? 1 : 0), hits: m.hits });
  }
  return found.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path)).slice(0, limit);
}

// Text cut into [part, matched] runs, for drawing the matched letters apart. `hits` are positions
// in the whole path (UTF-16 units, as indexOf counts); `offset` is where `text` starts in it.
export function runs(text, hits, offset = 0) {
  const lit = new Set(hits.map((i) => i - offset));
  const out = [];
  text.split("").forEach((ch, i) => {
    const on = lit.has(i);
    if (out.length && out[out.length - 1][1] === on) out[out.length - 1][0] += ch;
    else out.push([ch, on]);
  });
  return out;
}
