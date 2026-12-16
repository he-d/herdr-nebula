// Generated from ui/titles.js. Edit that source, then run npm run sync-ui.
// Names for tabs and pane headers from what a terminal reports. No imports, so the tests can load it.

// Windows starts a console with its program's path as the title ("C:\Program Files\…\pwsh.exe",
// "Administrator: C:\WINDOWS\system32\cmd.exe"), and cmd adds " - <command>" while one runs. The
// path says nothing: what's left is the command, or nothing.
const PROGRAM_PATH = /^(?:[^:\\/]{1,40}:\s+)?(?:[a-z]:[\\/]|\\\\)[^\r\n]*?\.(?:exe|com|bat|cmd)(?:\s+-\s+(.*))?$/i;

export function titleText(title) {
  const text = String(title ?? "").trim();
  const path = PROGRAM_PATH.exec(text);
  return path ? (path[1] ?? "").trim() : text;
}

// A folder's name: its last part, "~" for the home folder. Windows paths come with backslashes and
// in any letter case; /home/<user> and /root count too (another machine's home).
export function folderName(cwd, home) {
  const trim = (p) => String(p ?? "").replace(/(?<=.)[\\/]+$/, "");
  const path = trim(cwd);
  if (!path) return "";
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path);
  const same = (a, b) => windows ? a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase() : a === b;
  const h = trim(home);
  if ((h && same(path, h)) || /^\/(?:home\/[^/]+|root)$/.test(path)) return "~";
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
