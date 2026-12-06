// Generated from ui/editors.js. Edit that source, then run npm run sync-ui.
// Files' "Open ▾": the editors it knows, how each is found once per start, and how it opens the
// folder Files shows or the file open in it. No imports (the caller passes exec and run), so the
// tests can load it in Node.

// Shared state. FOUND: { platform, at, found: { [id]: path or "app:Name" } } of this computer.
// HIDDEN: [id], switched off in Settings → Panels. REMOTE: { [machine]: { at, found } }, terminal
// editors only (a window here can't open another machine's files).
export const FOUND = "nebula.editors";
export const HIDDEN = "nebula.editors.hidden";
export const REMOTE = "nebula.editors.remote";

// kind "gui" opens its own window here; "terminal" runs in a new tab of the space, on its machine.
// files: opens files only. win: names on PATH; winPaths: Windows paths with %VARS% and * (newest
// match wins); mac: app names (/Applications, ~/Applications, /System/Applications); unix: names
// on PATH (macOS and Linux); unixPaths: more places, ~ for home. style: what a file opens with:
// "vscode" the folder and `-g file`, "pair" the folder and the file, "file" only the file,
// "npp" only the file (a folder as Notepad++'s workspace).
const jetbrains = (id, name, exe, dir, mac) => ({
  id, name, kind: "gui", style: "pair",
  win: [exe],
  winPaths: [`%LOCALAPPDATA%\\JetBrains\\Toolbox\\scripts\\${exe}.cmd`, `%LOCALAPPDATA%\\Programs\\${dir}*\\bin\\${exe}64.exe`, `%ProgramFiles%\\JetBrains\\${dir}*\\bin\\${exe}64.exe`],
  mac, unix: [exe, `${exe}.sh`],
  unixPaths: [`~/.local/share/JetBrains/Toolbox/scripts/${exe}`, `~/Library/Application Support/JetBrains/Toolbox/scripts/${exe}`],
});

export const EDITORS = [
  { id: "vscode", name: "VS Code", kind: "gui", style: "vscode", win: ["code"], winPaths: ["%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\bin\\code.cmd", "%ProgramFiles%\\Microsoft VS Code\\bin\\code.cmd"], mac: ["Visual Studio Code"], unix: ["code"] },
  { id: "cursor", name: "Cursor", kind: "gui", style: "vscode", win: ["cursor"], winPaths: ["%LOCALAPPDATA%\\Programs\\cursor\\resources\\app\\bin\\cursor.cmd"], mac: ["Cursor"], unix: ["cursor"] },
  { id: "windsurf", name: "Windsurf", kind: "gui", style: "vscode", win: ["windsurf"], winPaths: ["%LOCALAPPDATA%\\Programs\\Windsurf\\bin\\windsurf.cmd"], mac: ["Windsurf"], unix: ["windsurf"] },
  { id: "zed", name: "Zed", kind: "gui", style: "pair", win: ["zed"], winPaths: ["%LOCALAPPDATA%\\Programs\\Zed\\bin\\zed.exe", "%LOCALAPPDATA%\\Programs\\Zed\\Zed.exe"], mac: ["Zed"], unix: ["zed", "zeditor"], unixPaths: ["~/.local/bin/zed"] },
  { id: "sublime", name: "Sublime Text", kind: "gui", style: "pair", win: ["subl"], winPaths: ["%ProgramFiles%\\Sublime Text\\subl.exe", "%ProgramFiles%\\Sublime Text 3\\subl.exe"], mac: ["Sublime Text"], unix: ["subl"] },
  jetbrains("idea", "IntelliJ IDEA", "idea", "IntelliJ IDEA", ["IntelliJ IDEA", "IntelliJ IDEA Ultimate", "IntelliJ IDEA CE"]),
  jetbrains("webstorm", "WebStorm", "webstorm", "WebStorm", ["WebStorm"]),
  jetbrains("pycharm", "PyCharm", "pycharm", "PyCharm", ["PyCharm", "PyCharm Professional Edition", "PyCharm CE", "PyCharm Community Edition"]),
  jetbrains("rider", "Rider", "rider", "JetBrains Rider", ["Rider"]),
  jetbrains("goland", "GoLand", "goland", "GoLand", ["GoLand"]),
  jetbrains("phpstorm", "PhpStorm", "phpstorm", "PhpStorm", ["PhpStorm"]),
  jetbrains("clion", "CLion", "clion", "CLion", ["CLion"]),
  jetbrains("rubymine", "RubyMine", "rubymine", "RubyMine", ["RubyMine"]),
  jetbrains("rustrover", "RustRover", "rustrover", "RustRover", ["RustRover"]),
  { id: "emacs", name: "Emacs", kind: "gui", style: "file", win: ["runemacs"], winPaths: ["%ProgramFiles%\\Emacs\\emacs-*\\bin\\runemacs.exe", "%ProgramFiles%\\Emacs\\x86_64\\bin\\runemacs.exe"], mac: ["Emacs"], unix: ["emacs"] },
  { id: "notepadpp", name: "Notepad++", kind: "gui", style: "npp", win: ["notepad++"], winPaths: ["%ProgramFiles%\\Notepad++\\notepad++.exe", "%ProgramFiles(x86)%\\Notepad++\\notepad++.exe"] },
  { id: "notepad", name: "Notepad", kind: "gui", style: "file", files: true, win: ["notepad"] },
  { id: "textedit", name: "TextEdit", kind: "gui", style: "file", files: true, mac: ["TextEdit"] },
  { id: "gedit", name: "gedit", kind: "gui", style: "file", files: true, unix: ["gedit"] },
  { id: "mousepad", name: "Mousepad", kind: "gui", style: "file", files: true, unix: ["mousepad"] },
  { id: "nvim", name: "Neovim", kind: "terminal", win: ["nvim"], winPaths: ["%ProgramFiles%\\Neovim\\bin\\nvim.exe"], unix: ["nvim"] },
  { id: "vim", name: "Vim", kind: "terminal", win: ["vim"], winPaths: ["%ProgramFiles%\\Vim\\vim*\\vim.exe"], unix: ["vim"] },
  { id: "helix", name: "Helix", kind: "terminal", win: ["hx"], unix: ["hx", "helix"] },
];
export const editor = (id) => EDITORS.find((e) => e.id === id) ?? null;

// What to look for on a platform ("windows", "macos", anything else is Linux and the like):
// [{ id, names, paths }], paths "app:Name" for a macOS app. `terminalOnly` for another machine.
export function probes(platform, home = "", terminalOnly = false) {
  const tilde = (p) => (p.startsWith("~/") ? `${home}${p.slice(1)}` : p);
  return EDITORS.filter((e) => !terminalOnly || e.kind === "terminal").map((e) => {
    if (platform === "windows") return { id: e.id, names: e.win ?? [], paths: e.winPaths ?? [] };
    const paths = (e.unixPaths ?? []).map(tilde).filter((p) => platform === "macos" ? !p.includes("/.local/share/") : !p.includes("/Library/"));
    return { id: e.id, names: e.unix ?? [], paths: [...paths, ...(platform === "macos" ? (e.mac ?? []).map((a) => `app:${a}`) : [])] };
  }).filter((p) => p.names.length || p.paths.length);
}

const ps = (s) => `'${String(s).replace(/['‘’‚‛]/g, "$&$&")}'`;
const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// One PowerShell run finds them all: each name as name.exe or name.cmd in the PATH folders, in
// PATH order (a plain existence check: Get-Command takes seconds for this list, and also finds
// Git's extensionless shell scripts), then the paths. Prints { id: path } as JSON, in UTF-8.
export function windowsSearch(list) {
  const arr = (xs) => `@(${xs.map(ps).join(",")})`;
  return ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'; $o=[ordered]@{}; " +
    "$d=@($env:PATH -split ';' | Where-Object { $_ } | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.Trim('\"')) }); " +
    "function W($x){ foreach($p in $d){ foreach($e in '.exe','.cmd'){ try { $f=[IO.Path]::Combine($p, $x + $e); if([IO.File]::Exists($f)){ return $f } } catch {} } }; return $null }; " +
    "function F($i,$n,$g){ foreach($x in $n){ $r=W $x; if($r){ $o[$i]=$r; return } }; " +
    "foreach($x in $g){ $f=Get-ChildItem -Path ([Environment]::ExpandEnvironmentVariables($x)) | Sort-Object FullName -Descending | Select-Object -First 1; if($f){ $o[$i]=$f.FullName; return } } }; " +
    list.map((p) => `F ${ps(p.id)} ${arr(p.names)} ${arr(p.paths)}; `).join("") +
    "$o | ConvertTo-Json -Compress"]];
}

// The same with sh: the login shell's PATH first (GUI apps start with a short one), then
// `command -v`, then the paths and apps. Prints "id<TAB>path" lines.
export function unixSearch(list) {
  return ["sh", ["-c",
    `P=$("\${SHELL:-/bin/sh}" -lc 'printf "%s" "$PATH"' 2>/dev/null); case "$P" in */*) PATH="$P:$PATH";; esac; ` +
    `f(){ i=$1; shift; for x in "$@"; do case "$x" in ` +
    `app:*) for d in /Applications "$HOME/Applications" /System/Applications; do [ -d "$d/\${x#app:}.app" ] && { printf '%s\\t%s\\n' "$i" "$x"; return; }; done;; ` +
    `/*) [ -x "$x" ] && { printf '%s\\t%s\\n' "$i" "$x"; return; };; ` +
    `*) p=$(command -v "$x" 2>/dev/null) && case "$p" in /*) printf '%s\\t%s\\n' "$i" "$p"; return;; esac;; ` +
    `esac; done; }; ` +
    list.map((p) => `f ${[p.id, ...p.names, ...p.paths].map(sh).join(" ")}; `).join("") + "true"]];
}

// Their answers -> { id: path }.
export function parseFound(stdout, platform) {
  const out = {};
  if (platform === "windows") {
    try { Object.assign(out, JSON.parse(String(stdout ?? "").trim() || "{}")); } catch {}
  } else {
    for (const line of String(stdout ?? "").split("\n")) {
      const [id, path] = line.replace(/\r$/, "").split("\t");
      if (id && path) out[id] = path;
    }
  }
  for (const id of Object.keys(out)) if (!editor(id) || typeof out[id] !== "string") delete out[id];
  return out;
}

// Looks once: here (`on` null), or the terminal editors on another machine.
export async function findEditors(exec, platform, home, on = null) {
  const list = probes(on ? "linux" : platform, home, Boolean(on));
  const [cmd, args] = !on && platform === "windows" ? windowsSearch(list) : unixSearch(list);
  const r = await exec(cmd, args, { timeout: 60000, ...(on ? { on } : {}) });
  return parseFound(r?.stdout, on ? "linux" : platform);
}

// Where Files is: { root, file (relative, "/"-separated) or null, on (machine) or null }.
const winLike = (p) => /^[a-z]:[\\/]|^\\\\/i.test(p ?? "");
export function native(target) {
  const root = String(target.root ?? "");
  if (!target.file) return { root, file: null };
  if (winLike(root)) return { root: root.replace(/\//g, "\\"), file: `${root.replace(/[\\/]+$/, "").replace(/\//g, "\\")}\\${target.file.replace(/\//g, "\\")}` };
  return { root, file: `${root.replace(/\/+$/, "")}/${target.file}` };
}
const base = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

// Files a double-click would run instead of open: the default app is not asked for these;
// the file manager shows them instead.
const RUNS = new Set(["exe", "com", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "msi", "msp", "msc", "scr", "lnk", "url", "hta", "cpl", "jar", "reg", "application", "appref-ms", "pif", "scf", "app", "command", "tool", "terminal", "pkg", "desktop", "appimage", "run", "sh"]);
export const wouldRun = (file) => RUNS.has(String(file ?? "").split(/[\\/]/).pop().split(".").slice(1).pop()?.toLowerCase() ?? "");

export const manager = (platform) => (platform === "windows" ? "Explorer" : platform === "macos" ? "Finder" : "the file manager");

// The Open button: the folder in the file manager, the file in its default app, or (when that
// would run it) the file shown in the file manager. { cmd, args, label, tip }, or null elsewhere.
export function defaultOpen(target, platform) {
  if (target.on) return null;
  const n = native(target), fm = manager(platform);
  if (!n.file) {
    const cmd = platform === "windows" ? "explorer.exe" : platform === "macos" ? "open" : "xdg-open";
    return { cmd, args: [n.root], label: `Open in ${fm}`, tip: `Open ${base(n.root)} in ${fm} (o)` };
  }
  if (wouldRun(n.file)) return { ...reveal(n.file, platform), tip: `Show ${base(n.file)} in ${fm}: its default app would run it (o)` };
  const cmd = platform === "windows" ? "explorer.exe" : platform === "macos" ? "open" : "xdg-open";
  return { cmd, args: [n.file], label: "Open with default app", tip: `Open ${base(n.file)} with its default app (o)` };
}

// The file selected in the file manager (Linux: its folder).
export function reveal(file, platform) {
  const fm = manager(platform);
  if (platform === "windows") return { cmd: "explorer.exe", args: [`/select,${file}`], label: `Show in ${fm}` };
  if (platform === "macos") return { cmd: "open", args: ["-R", file], label: `Show in ${fm}` };
  return { cmd: "xdg-open", args: [file.slice(0, file.lastIndexOf("/")) || "/"], label: `Show in ${fm}` };
}

// The menu's editors for this place: found ones, not switched off; on another machine only its
// terminal editors; with no file open, only those that open folders.
export function menuEditors(found, hidden, target) {
  return EDITORS.filter((e) => found?.[e.id] && !(hidden ?? []).includes(e.id)
    && (!target.on || e.kind === "terminal") && (target.file || !e.files));
}

// How an editor opens the target: { exec: [cmd, args] } (detached, nothing waits for it) or
// { tab: { argv, folder, name } } (a new tab in the shown space).
export function launch(id, path, target, platform) {
  const e = editor(id);
  if (!e || !path) return null;
  const n = native(target);
  if (e.kind === "terminal") {
    const name = `${base(path).replace(/\.exe$/i, "")} ${base(target.file ?? n.root)}`.trim();
    return { tab: { argv: [path, target.file ?? "."], folder: target.root, name } };
  }
  const args = !n.file ? (e.style === "npp" ? ["-openFoldersAsWorkspace", n.root] : [n.root])
    : e.style === "vscode" ? [n.root, "-g", n.file]
    : e.style === "pair" ? [n.root, n.file]
    : [n.file];
  if (path.startsWith("app:")) return { exec: ["open", ["-a", path.slice(4), ...args.filter((a) => a !== "-g")]] };
  if (platform === "windows") {
    // A .cmd shim (code.cmd, a Toolbox script) starts its app and returns. cmd runs it as
    // .\name from its folder, so no quoted path comes first (cmd would strip those quotes), and
    // the explicit .\ works where cmd doesn't search the current folder (NoDefaultCurrentDirectoryInExePath).
    if (/\.(cmd|bat)$/i.test(path)) {
      const cut = path.lastIndexOf("\\");
      return { exec: ["cmd.exe", ["/d", "/c", `.\\${path.slice(cut + 1)}`, ...args], { cwd: path.slice(0, cut) }] };
    }
    return { exec: ["cmd.exe", ["/d", "/c", "start", "", path, ...args]] };
  }
  return { exec: ["sh", ["-c", 'nohup "$0" "$@" >/dev/null 2>&1 &', path, ...args]] };
}

// Opens it. deps: { exec, run, platform, found }.
export function openIn(id, target, { exec, run, platform, found }) {
  const how = launch(id, found?.[id], target, platform);
  if (!how) return false;
  if (how.tab) run("tab.new", how.tab);
  else exec(how.exec[0], how.exec[1], how.exec[2] ?? {}).catch(() => null);
  return true;
}
