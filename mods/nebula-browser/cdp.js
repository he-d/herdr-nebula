// nebula-browser without Herdr: where Edge is, how it starts, what the address bar means, and how
// a key becomes a DevTools key event. No imports, so the tests can load it in Node.

export const SEARCH = "https://duckduckgo.com/?q=";
// The headless Edge every browser pane shares, as a herdr-core terminal (hidden: no labels).
export const EDGE_NAME = "nebula-edge";

// Where Edge (else Chrome) usually is on Windows.
export function edgePaths(home) {
  const local = `${home}\\AppData\\Local`;
  return [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    `${local}\\Microsoft\\Edge\\Application\\msedge.exe`,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    `${local}\\Google\\Chrome\\Application\\chrome.exe`,
  ];
}

// Edge and Chrome keep <name>.VisualElementsManifest.xml next to their exe: reading it tells
// whether that one is installed, without starting a process.
export const manifestOf = (exe) => exe.replace(/\.exe$/i, ".VisualElementsManifest.xml");

// The profile (cookies, history, cache, site storage) lives only as long as its Edge: Edge starts
// through a PowerShell script that first sets an old profile aside, then deletes it while Edge
// runs, and deletes this one when Edge ends by itself. `hc kill` ends the script with Edge, so the
// pane that closes the last page starts WIPE_NAME, which deletes it then.
export const WIPE_NAME = "nebula-edge-wipe";

// Edge's arguments: headless, its own profile, a free port written to DevToolsActivePort.
export function edgeArgs(profile) {
  return ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-features=Translate,msEdgeSidebarV2", "about:blank"];
}

// One Windows command line from arguments (the quoting CommandLineToArgvW reads back).
export function commandLine(args) {
  return args.map((a) => {
    const s = String(a);
    if (s && !/[\s"]/.test(s)) return s;
    return `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
  }).join(" ");
}

const psString = (s) => `'${String(s).replace(/'/g, "''")}'`;

// PowerShell's -EncodedCommand: the script as UTF-16LE in base64, so no quoting can break it.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function encodeCommand(script) {
  const s = String(script), bytes = [];
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); bytes.push(c & 255, c >> 8); }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

// Moves the profile aside (a rename: it fails while Edge still holds a file, and a new Edge can
// start in a fresh folder at once), then deletes every folder set aside, and the folder they were
// in (~/.cache/nebula-browser) once nothing else is left there. Deleted through .NET with
// \\?\: Edge's deepest files lie past 260 characters, which Remove-Item in PowerShell 5 can't delete.
function wipeSteps(profile) {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'; $ProgressPreference = 'SilentlyContinue'",
    `$p = ${psString(profile)}`,
    "$parent = [IO.Path]::GetDirectoryName($p); $leaf = [IO.Path]::GetFileName($p)",
    "function Set-Aside { for ($i = 0; $i -lt 40 -and (Test-Path -LiteralPath $p); $i++) { Rename-Item -LiteralPath $p -NewName ($leaf + '.old-' + [guid]::NewGuid().ToString('N').Substring(0, 8)); if (Test-Path -LiteralPath $p) { Start-Sleep -Milliseconds 250 } } }",
    "function Get-Old { @(Get-ChildItem -LiteralPath $parent -Directory -Filter ($leaf + '.old-*')) }",
    "function Remove-Old { for ($i = 0; $i -lt 40 -and (Get-Old).Count; $i++) { foreach ($d in Get-Old) { $long = if ($d.FullName.StartsWith('\\\\')) { $d.FullName } else { '\\\\?\\' + $d.FullName }; try { [IO.Directory]::Delete($long, $true) } catch {} }; if ((Get-Old).Count) { Start-Sleep -Milliseconds 250 } } }",
    // Not recursive: it fails while anything is in the folder (a new Edge's profile, say).
    "function Remove-Empty { if (-not (Test-Path -LiteralPath $p)) { try { [IO.Directory]::Delete($parent) } catch {} } }",
  ];
}

const powershell = (lines) => ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodeCommand(lines.join("\n"))];

// The script Edge runs in: an empty profile, Edge, and the profile gone again when Edge ends. Edge
// also ends when Herdr (`watch`, a process name) is no longer running: a pane's close() may not
// come on quit, and nothing would end Edge then.
export function edgeScript(edge, profile, watch = "herdr-app") {
  return [...wipeSteps(profile),
    "Set-Aside",
    `$edge = Start-Process -FilePath ${psString(edge)} -ArgumentList ${psString(commandLine(edgeArgs(profile)))} -NoNewWindow -PassThru`,
    "Remove-Old",
    `if ($edge) { while (-not $edge.WaitForExit(2000)) { if (-not (Get-Process -Name ${psString(watch)})) { Stop-Process -Id $edge.Id -Force } } }`,
    "Set-Aside; Remove-Old; Remove-Empty"];
}

// `hc run` arguments for the shared Edge (in its script).
export function edgeRun(edge, profile, watch) {
  return ["run", "--bg", "--json", "--no-parent", "--rm", "--name", EDGE_NAME, "--", ...powershell(edgeScript(edge, profile, watch))];
}

// `hc run` arguments that delete the profile after `hc kill` ended Edge: its own terminal, so it
// finishes after the pane (and Herdr) is gone.
export function wipeRun(profile) {
  return ["run", "--bg", "--json", "--no-parent", "--rm", "--name", WIPE_NAME, "--", ...powershell([...wipeSteps(profile), "Set-Aside; Remove-Old; Remove-Empty"])];
}

// DevToolsActivePort: the port, then the browser's path.
export function parsePort(text) {
  const [port, path] = String(text ?? "").split(/\r?\n/);
  return /^\d+$/.test(port?.trim() ?? "") ? { port: Number(port), path: (path ?? "").trim() } : null;
}

// What the address bar means: a URL as typed, a host (with a dot or a port, no spaces) over https
// (http for localhost), else a search.
export function toUrl(text) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/^(https?|file|about|edge|chrome):/i.test(t)) return t;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(t)) return `http://${t}`;
  if (!/\s/.test(t) && (/^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(t) || /^[^/]+:\d+(\/.*)?$/.test(t))) return `https://${t}`;
  return SEARCH + encodeURIComponent(t);
}

// CDP's modifier bits.
export const modifiers = (m) => (m?.alt ? 1 : 0) | (m?.control ? 2 : 0) | (m?.platform ? 4 : 0) | (m?.shift ? 8 : 0);

const SPECIAL = {
  enter: ["Enter", "Enter", 13, "\r"], backspace: ["Backspace", "Backspace", 8], tab: ["Tab", "Tab", 9],
  escape: ["Escape", "Escape", 27], delete: ["Delete", "Delete", 46],
  left: ["ArrowLeft", "ArrowLeft", 37], up: ["ArrowUp", "ArrowUp", 38], right: ["ArrowRight", "ArrowRight", 39], down: ["ArrowDown", "ArrowDown", 40],
  home: ["Home", "Home", 36], end: ["End", "End", 35], pageup: ["PageUp", "PageUp", 33], pagedown: ["PageDown", "PageDown", 34],
  space: [" ", "Space", 32, " "],
};
// Ctrl (Cmd) shortcuts headless Edge only follows as editing commands.
const EDITING = { a: "selectAll", c: "copy", x: "cut", v: "paste", z: "undo", y: "redo" };

// A Herdr key event -> the DevTools key events that type it, or null when the page shouldn't get it.
export function keyEvents(e) {
  const m = e?.modifiers ?? {}, bits = modifiers(m), key = String(e?.key ?? "").toLowerCase();
  const shortcut = m.control || m.platform;
  if (shortcut && EDITING[key]) {
    const command = key === "z" && m.shift ? "redo" : EDITING[key];
    return [{ type: "keyDown", key: e.key, modifiers: bits, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), commands: [command] }, { type: "keyUp", key: e.key, modifiers: bits }];
  }
  const special = SPECIAL[key];
  if (special) {
    const [k, code, vk, text] = special;
    const down = { type: text && !shortcut && !m.alt ? "keyDown" : "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers: bits };
    if (down.type === "keyDown") Object.assign(down, { text, unmodifiedText: text });
    return [down, { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: bits }];
  }
  const ch = e?.key_char;
  if (ch && !shortcut && !m.alt) {
    const vk = /^[a-z0-9]$/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : 0;
    return [{ type: "keyDown", key: ch, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, modifiers: bits }, { type: "keyUp", key: ch, windowsVirtualKeyCode: vk, modifiers: bits }];
  }
  return null;
}

// The browser's own keys, bound to the view's key context: a binding there comes before anything
// further out, and before the view's on_key_down. Not alt-left/right or alt-d: the layout uses them.
export const KEY_CONTEXT = "NebulaBrowser";
export const BINDINGS = [
  ["f5", "reload"], ["ctrl-r", "reload"], ["ctrl-f5", "hard-reload"], ["shift-f5", "hard-reload"],
  ["ctrl-l", "address"], ["f6", "address"],
].map(([keystroke, what]) => ({ keystroke, action: `nebula-browser-${what}`, context: KEY_CONTEXT }));

// GPUI's mouse buttons -> CDP's.
export const BUTTONS = { left: "left", right: "right", middle: "middle", back: "back", forward: "forward" };
