// nebula-browser without Herdr: where Edge is, how it starts, what the address bar means, and how
// a key becomes a DevTools key event. No imports, so the tests can load it in Node, and so can
// mcp/nebula-browser.mjs (the MCP server for agents), which starts and drives the same Edge.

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

// The profile (cache, what Edge itself keeps) lives only as long as its Edge: Edge starts through
// a PowerShell script that first sets an old profile aside, then deletes it while Edge runs, and
// deletes this one when Edge ends. WIPE_NAME deletes it after an `hc kill`, which ends the script
// together with Edge (nothing in the layout does that any more; it is there for doing it by hand).
export const WIPE_NAME = "nebula-edge-wipe";

// Edge's disk cache, at most (bytes).
export const CACHE_BYTES = 100 * 1024 * 1024;
// How long Edge outlives Herdr (seconds): a restart or an update of Herdr keeps the open pages.
export const GRACE = 15;

// Spaces -------------------------------------------------------------------------------------
// The browser tabs of one Herdr space share one browser context (cookies and site storage apart
// from every other space's, in memory only). Files under ~/.config/herdr-app say which:
// spaces/<space id>.json is { context }, written by the pane that made the context;
// signins/<space id>.bin is that context's cookies, encrypted for this Windows user (DPAPI), and
// only there while the keep-signins file is (Settings > Privacy > Keep sign-ins).
export const DATA = "data/nebula-browser";
export const SPACES = `${DATA}/spaces`;
export const SIGNINS = `${DATA}/signins`;
export const KEEP = `${DATA}/keep-signins`;
const idOf = (id) => String(id ?? "").replace(/[^\w-]/g, "");
export const spaceFile = (space) => `${SPACES}/${idOf(space)}.json`;
export const signinsFile = (space) => `${SIGNINS}/${idOf(space)}.bin`;
// A browser context's id as Edge writes it.
export const contextId = (text) => { try { const c = JSON.parse(text)?.context; return /^[0-9A-F]{16,64}$/.test(c) ? c : null; } catch { return null; } };

// Edge's arguments: headless, its own profile, a free port written to DevToolsActivePort.
// EDGE_FEATURES_OFF: Translate and the sidebar have no place in a pane. msGuidedSwitchAllowed and
// msWebAuthNavigationListener: with either on, a page in a context made over DevTools (every
// space's and agent's) that leaves a Microsoft sign-in page crashed all of Edge (0xC0000005 in
// EdgeIgnoreCAWTracker::HasIgnoreCAWCookie, called by EdgeGuidedSwitchHelper, which offers to switch
// Edge profiles; that tracker doesn't exist in such a context). Measured with Edge 159: with both
// off it lives, with one off it still crashes. The names are Edge's and may change with a new Edge.
export const EDGE_FEATURES_OFF = ["Translate", "msEdgeSidebarV2", "msGuidedSwitchAllowed", "msWebAuthNavigationListener"];
export function edgeArgs(profile) {
  return ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    `--disk-cache-size=${CACHE_BYTES}`, "--no-first-run", "--no-default-browser-check", "--disable-sync", `--disable-features=${EDGE_FEATURES_OFF.join(",")}`, "about:blank"];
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

// PowerShell that talks to Edge over DevTools and keeps the spaces' files (the first part of the
// script below). The cookies go from Edge to the encrypted file and
// back inside PowerShell: never through a command line, a mod or a plain file.
function edgeSteps(profile, appHome) {
  const dir = (rel) => psString(`${appHome}/${rel}`.replace(/\//g, "\\"));
  return [...wipeSteps(profile),
    `$spaces = ${dir(SPACES)}; $signins = ${dir(SIGNINS)}; $keep = ${dir(KEEP)}`,
    "Add-Type -AssemblyName System.Security",
    "$none = [Threading.CancellationToken]::None; $cdpId = 0; $saved = @{}",
    // One connection to the browser (not to a page), or nothing when Edge isn't there. Without a
    // proxy: looking for one took 5 s of each run (measured).
    "function Open-Cdp { try { $port = [IO.File]::ReadAllLines((Join-Path $p 'DevToolsActivePort'))[0]; $wc = New-Object Net.WebClient; $wc.Proxy = $null; $v = $wc.DownloadString('http://127.0.0.1:' + $port + '/json/version') | ConvertFrom-Json; $ws = New-Object Net.WebSockets.ClientWebSocket; $ws.Options.Proxy = $null; if ($ws.ConnectAsync([Uri]$v.webSocketDebuggerUrl, $none).Wait(5000)) { return $ws } } catch {}; $null }",
    "function Close-Cdp($ws) { try { $ws.Abort(); $ws.Dispose() } catch {} }",
    // One call: the answer as text, or nothing.
    "function Send-Cdp($ws, $method, $params) { try { $script:cdpId++; $start = '{\"id\":' + $script:cdpId + ','; $out = [Text.Encoding]::UTF8.GetBytes($start + '\"method\":\"' + $method + '\",\"params\":' + $params + '}'); if (-not $ws.SendAsync((New-Object 'ArraySegment[byte]' (,$out)), 'Text', $true, $none).Wait(5000)) { return $null }; $buf = New-Object byte[] 65536; $ms = New-Object IO.MemoryStream; for (;;) { $r = $ws.ReceiveAsync((New-Object 'ArraySegment[byte]' (,$buf)), $none); if (-not $r.Wait(10000)) { return $null }; $ms.Write($buf, 0, $r.Result.Count); if ($r.Result.EndOfMessage) { $t = [Text.Encoding]::UTF8.GetString($ms.ToArray()); $ms.SetLength(0); if ($t.StartsWith($start)) { return $t } } } } catch {}; $null }",
    "function Get-Context($file) { try { $c = ([IO.File]::ReadAllText($file) | ConvertFrom-Json).context; if ($c -match '^[0-9A-F]{16,64}$') { return $c } } catch {}; $null }",
    "function Get-SpaceFiles { @(Get-ChildItem -LiteralPath $spaces -Filter '*.json' -File) }",
    // A space's cookies, encrypted for this Windows user, when they changed since the last time.
    "function Save-Signins($ws, $id, $ctx) { $t = Send-Cdp $ws 'Storage.getCookies' ('{\"browserContextId\":\"' + $ctx + '\"}'); if ($t -notmatch '^\\{\"id\":\\d+,\"result\":\\{\"cookies\":(\\[.*\\])\\}\\}$') { return }; $plain = [Text.Encoding]::UTF8.GetBytes($Matches[1]); $hash = [BitConverter]::ToString((New-Object Security.Cryptography.SHA256Managed).ComputeHash($plain)); if ($saved[$id] -eq $hash) { return }; try { [void][IO.Directory]::CreateDirectory($signins); $file = Join-Path $signins ($id + '.bin'); [IO.File]::WriteAllBytes($file + '.new', [Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser')); Move-Item -LiteralPath ($file + '.new') -Destination $file -Force; $saved[$id] = $hash } catch {} }",
    "function Save-All { if (-not (Test-Path -LiteralPath $keep)) { return }; $ws = Open-Cdp; if (-not $ws) { return }; foreach ($f in Get-SpaceFiles) { $ctx = Get-Context $f.FullName; if ($ctx) { Save-Signins $ws $f.BaseName $ctx } }; Close-Cdp $ws }",
    "function Restore-Signins($ws, $id, $ctx) { try { $file = Join-Path $signins ($id + '.bin'); if (-not (Test-Path -LiteralPath $keep) -or -not (Test-Path -LiteralPath $file)) { return 'none' }; $plain = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file), $null, 'CurrentUser')); $t = Send-Cdp $ws 'Storage.setCookies' ('{\"cookies\":' + $plain + ',\"browserContextId\":\"' + $ctx + '\"}'); if ($t -and $t -notmatch '\"error\"') { return 'restored' } } catch {}; 'failed' }",
    // The files first: a tab of the space, whose page goes with the context, starts over at once, and
    // must find no file naming the old context and have its new one's file left alone.
    "function Remove-Space($ws, $id, $ctx) { Remove-Item -LiteralPath (Join-Path $spaces ($id + '.json')), (Join-Path $signins ($id + '.bin')) -Force; $saved.Remove($id); if ($ctx -and $ws) { [void](Send-Cdp $ws 'Target.disposeBrowserContext' ('{\"browserContextId\":\"' + $ctx + '\"}')) } }",
  ];
}

// What Herdr's spaces are: `herdr-app ls`, with the program taken from the running process.
const lsOf = (watch) => `& (Get-Process -Name ${psString(watch)} | Select-Object -First 1).Path ls`;

// The browser's PowerShell script, a file (SCRIPT) under ~/.config/herdr-app that whoever starts
// Edge writes first. Called with "edge" it is what Edge runs in: an empty profile, Edge, and the
// profile gone again when Edge ends. It is also what owns the spaces' contexts, since it runs as
// long as Edge and no pane does:
// - every 2 s it looks for <space id>.clear (the palette's Clear browser data) and drops that
//   space's context with everything in it, and its kept sign-ins;
// - every 10 s it asks Herdr for its spaces and does the same for a space that was missing twice
//   in a row; a context Edge no longer has loses its file;
// - with no context left (no space's, no agent's) and no page in use, twice in a row, Edge ends;
// - every 30 s, and before Edge ends, it saves the spaces' cookies if sign-ins are kept;
// - once Herdr (`watch`, a process name) has been gone for GRACE seconds, Edge ends: a restart of
//   Herdr keeps the pages, a quit doesn't.
// Called with "restore", "save" or "clear" and a space id it does that one thing and prints
// restored, none or failed (restore), saved, or cleared. `lister` (PowerShell that prints
// `herdr-app ls`) is for the tests.
export const SCRIPT = `${DATA}/edge.ps1`;
// While Edge runs in this script, RUNNING holds the script's version: an Edge that an earlier
// version of the layout started knows nothing of spaces, and is started anew once nobody uses it.
export const RUNNING = `${DATA}/edge.running`;
export const SCRIPT_VERSION = "2";
// Pages Edge keeps for itself in its default context, which no pane shows: the about:blank it
// starts with, and a new-tab page it sometimes loads ahead (measured on a fresh profile).
export const edgesOwn = (url) => !url || url === "about:blank" || /^(edge|chrome):\/\/(newtab|new-tab-page)\b/i.test(url);
export function edgeScript(edge, profile, appHome, watch = "herdr-app", lister = lsOf(watch)) {
  return ["param([string]$do = 'edge', [string]$space = '')",
    ...edgeSteps(profile, appHome),
    "$space = $space -replace '[^\\w-]', ''; $missing = @{}",
    `function Get-SpaceIds { try { $ls = (${lister}) | Out-String | ConvertFrom-Json; $ids = @($ls.spaces | ForEach-Object { $_.id }); if ($ids.Count) { return $ids } } catch {}; $null }`,
    "function Clear-Asked { foreach ($f in @(Get-ChildItem -LiteralPath $spaces -Filter '*.clear' -File)) { $ws = Open-Cdp; if ($ws) { Remove-Space $ws $f.BaseName (Get-Context (Join-Path $spaces ($f.BaseName + '.json'))); Close-Cdp $ws }; Remove-Item -LiteralPath $f.FullName -Force } }",
    // True when nobody uses Edge any more.
    "function Sweep { $ids = Get-SpaceIds; $ws = Open-Cdp; if (-not $ws) { return $false }; $t = Send-Cdp $ws 'Target.getBrowserContexts' '{}'; if (-not $t) { Close-Cdp $ws; return $false }; $live = @((ConvertFrom-Json $t).result.browserContextIds); foreach ($f in Get-SpaceFiles) { $id = $f.BaseName; $ctx = Get-Context $f.FullName; if ($live -notcontains $ctx) { Remove-Item -LiteralPath $f.FullName -Force; continue }; if ($ids -and $ids -notcontains $id) { $missing[$id] = 1 + $missing[$id]; if ($missing[$id] -ge 2) { Remove-Space $ws $id $ctx; $live = @($live | Where-Object { $_ -ne $ctx }) } } else { $missing.Remove($id) } }; $used = $live.Count -gt 0; if (-not $used) { $t = Send-Cdp $ws 'Target.getTargets' '{}'; if (-not $t) { $used = $true } else { foreach ($i in (ConvertFrom-Json $t).result.targetInfos) { if ($i.type -eq 'page' -and $i.url -and $i.url -ne 'about:blank' -and $i.url -notmatch '^(edge|chrome)://(newtab|new-tab-page)') { $used = $true } } } }; Close-Cdp $ws; -not $used }",
    "function Start-Edge {",
    // A new Edge has none of the contexts the files name.
    "  Set-Aside; Remove-Item -Path (Join-Path $spaces '*.json'), (Join-Path $spaces '*.clear') -Force",
    `  $edge = Start-Process -FilePath ${psString(edge)} -ArgumentList ${psString(commandLine(edgeArgs(profile)))} -NoNewWindow -PassThru`,
    `  Remove-Old; $tick = 0; $gone = 0; $idle = 0; [IO.File]::WriteAllText(${psString(`${appHome}/${RUNNING}`.replace(/\//g, "\\"))}, '${SCRIPT_VERSION}')`,
    `  while ($edge -and -not $edge.WaitForExit(2000)) { $tick++; if (-not (Get-Process -Name ${psString(watch)})) { $gone += 2; if ($gone -ge ${GRACE}) { break }; continue }; $gone = 0; Clear-Asked; if ($tick % 5 -eq 0) { if (Sweep) { $idle++ } else { $idle = 0 }; if ($idle -ge 2) { break } }; if ($tick % 15 -eq 0) { Save-All } }`,
    "  if ($edge -and -not $edge.HasExited) { Save-All; Stop-Process -Id $edge.Id -Force; [void]$edge.WaitForExit(5000) }",
    `  Remove-Item -Path (Join-Path $spaces '*.json'), (Join-Path $spaces '*.clear'), ${psString(`${appHome}/${RUNNING}`.replace(/\//g, "\\"))} -Force; Set-Aside; Remove-Old; Remove-Empty`,
    "}",
    "if ($do -eq 'edge') { Start-Edge; return }",
    "$ctx = Get-Context (Join-Path $spaces ($space + '.json')); $ws = Open-Cdp",
    "if ($do -eq 'restore') { if ($ctx -and $ws) { Restore-Signins $ws $space $ctx } else { 'failed' } }",
    "if ($do -eq 'save' -and $ctx -and $ws -and (Test-Path -LiteralPath $keep)) { Save-Signins $ws $space $ctx; 'saved' }",
    "if ($do -eq 'clear') { Remove-Space $ws $space $ctx; 'cleared' }",
    "Close-Cdp $ws"];
}

// The script's command line (program first). Not -File: a machine's execution policy can forbid
// script files. Not -EncodedCommand: with it, starting took 0.7 ms for every character of the
// script here (9 s for 12,000), and 1 s for the same script read from its file.
export function scriptCommand(appHome, action = "edge", space = "") {
  const path = `${appHome}/${SCRIPT}`.replace(/\//g, "\\");
  return ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
    `& ([scriptblock]::Create([IO.File]::ReadAllText(${psString(path)}))) ${psString(action)} ${psString(idOf(space))}`];
}

// `hc run` arguments for the shared Edge (in its script, which is written first).
export function edgeRun(appHome) {
  return ["run", "--bg", "--json", "--no-parent", "--rm", "--name", EDGE_NAME, "--", ...scriptCommand(appHome, "edge")];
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

const printable = (ch) => typeof ch === "string" && ch.length > 0 && !/[\u0000-\u001f\u007f]/.test(ch);

// Windows' AltGr arrives as Ctrl+Alt with the character it types (`@` is AltGr+Q on a German
// keyboard, `{` AltGr+7): that is typing, not a shortcut. Ctrl+Alt with the key's own letter or
// digit (as an agent's "ctrl+alt+q" spells it) stays a shortcut.
export function altGr(e) {
  const m = e?.modifiers ?? {}, ch = e?.key_char, key = String(e?.key ?? "").toLowerCase();
  return Boolean(m.control && m.alt && !m.platform && printable(ch) && !(/^[a-z0-9]$/.test(key) && ch.toLowerCase() === key));
}

// A Herdr key event -> the DevTools key events that type it, or null when the page shouldn't get it.
export function keyEvents(e) {
  const m = e?.modifiers ?? {}, bits = modifiers(m), key = String(e?.key ?? "").toLowerCase();
  const typesAltGr = altGr(e);
  const shortcut = (m.control || m.platform) && !typesAltGr;
  if (shortcut && !m.alt && EDITING[key]) {
    const command = key === "z" && m.shift ? "redo" : EDITING[key];
    return [{ type: "keyDown", key: e.key, modifiers: bits, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), commands: [command] }, { type: "keyUp", key: e.key, modifiers: bits }];
  }
  const special = SPECIAL[key];
  if (special && !typesAltGr) {
    const [k, code, vk, text] = special;
    const down = { type: text && !shortcut && !m.alt ? "keyDown" : "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers: bits };
    if (down.type === "keyDown") Object.assign(down, { text, unmodifiedText: text });
    return [down, { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: bits }];
  }
  const ch = e?.key_char;
  if (typesAltGr || (ch && !shortcut && !m.alt)) {
    const vk = /^[a-z0-9]$/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : 0;
    // AltGr's Ctrl and Alt are left out: with them the page would take the character for a shortcut.
    const typed = typesAltGr ? bits & 8 : bits;
    return [{ type: "keyDown", key: ch, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, modifiers: typed }, { type: "keyUp", key: ch, windowsVirtualKeyCode: vk, modifiers: typed }];
  }
  return null;
}

// The person's Ctrl+C, Ctrl+X and Ctrl+V go through the system clipboard: headless Edge keeps a
// clipboard of its own, which nothing outside it sees. (An agent's keys stay with Edge's.)
export function clipboardKey(e) {
  const m = e?.modifiers ?? {}, key = String(e?.key ?? "").toLowerCase();
  if (!(m.control || m.platform) || m.alt) return null;
  if (key === "v") return "paste";
  if (m.shift) return null;
  return key === "c" ? "copy" : key === "x" ? "cut" : null;
}

// Clipboard text as the page should get it: Windows' line ends as the web's.
export const pasteText = (text) => (typeof text === "string" && text ? text.replace(/\r\n?/g, "\n") : null);

// What the page has selected, for Copy and Cut: in a text field its selected part (never a
// password's), else the page's selection; inside same-origin frames and shadow roots too. A field
// without a selection API (email: selectionStart is null) is in the page's selection: Edge's
// getSelection() gives its selected text (measured).
export const SELECTED_TEXT = `(() => {
  let doc = document, el = doc.activeElement;
  for (;;) {
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    let inner = null;
    try { inner = el && el.contentDocument; } catch (e) {}
    if (!inner) break;
    doc = inner;
    el = doc.activeElement;
  }
  if (el && typeof el.value === "string" && typeof el.selectionStart === "number") {
    if (String(el.type).toLowerCase() === "password") return "";
    return el.value.slice(Math.min(el.selectionStart, el.selectionEnd), Math.max(el.selectionStart, el.selectionEnd));
  }
  const s = doc.getSelection && doc.getSelection();
  return s ? String(s) : "";
})()`;

// The browser's own keys, bound to the view's key context: a binding there comes before anything
// further out, and before the view's on_key_down. Not alt-left/right or alt-d: the layout uses them.
export const KEY_CONTEXT = "NebulaBrowser";
export const BINDINGS = [
  ["f5", "reload"], ["ctrl-r", "reload"], ["ctrl-f5", "hard-reload"], ["shift-f5", "hard-reload"],
  ["ctrl-l", "address"], ["f6", "address"],
].map(([keystroke, what]) => ({ keystroke, action: `nebula-browser-${what}`, context: KEY_CONTEXT }));

// GPUI's mouse buttons -> CDP's.
export const BUTTONS = { left: "left", right: "right", middle: "middle", back: "back", forward: "forward" };

// Agents ---------------------------------------------------------------------------------------
// An agent drives pages through mcp/nebula-browser.mjs (an MCP server, its own process). The pane
// and that server share two small files per page, under ~/.config/herdr-app (the one folder a mod
// can write): <target>.json, written by the server with each thing the agent does, and
// <target>.hold, written by the pane while the person has taken the page over.
export const AGENTS = "data/nebula-browser/agents";
const safe = (target) => String(target ?? "").replace(/[^\w-]/g, "");
export const agentFile = (target) => `${AGENTS}/${safe(target)}.json`;
export const holdFile = (target) => `${AGENTS}/${safe(target)}.hold`;

// What the server wrote: { agent, at, action?, pane? }, or null for anything else.
export function parseAgent(text) {
  try {
    const s = JSON.parse(text);
    if (!s || typeof s.agent !== "string" || !s.agent.trim() || !Number.isFinite(s.at)) return null;
    return { agent: s.agent.trim().slice(0, 40), at: s.at, action: typeof s.action === "string" ? s.action.slice(0, 24) : null, pane: typeof s.pane === "string" ? s.pane : null };
  } catch { return null; }
}

// How long after its last action an agent counts as at work, and how long a page of the person's
// own keeps saying an agent was there.
export const AGENT_BUSY = 4000, AGENT_SEEN = 60000;

// The line over the page: who uses it. `own` is a page the agent opened (it always says whose it
// is); on the person's page the line goes once the agent hasn't touched it for a minute.
export function agentNote(state, { held = false, own = false, now = Date.now() } = {}) {
  if (!state) return null;
  const idle = now - state.at;
  if (held) return { text: `You took over. ${state.agent} waits.`, held: true, busy: false };
  if (idle < AGENT_BUSY) return { text: `${state.agent} is using this page${state.action ? ` (${state.action})` : ""}`, held: false, busy: true };
  if (own) return { text: `${state.agent}'s page`, held: false, busy: false };
  return idle < AGENT_SEEN ? { text: `${state.agent} used this page`, held: false, busy: false } : null;
}

// History --------------------------------------------------------------------------------------
// Only while Settings > Privacy > Remember visited pages is on: one list for every space, newest
// first, each address once, in a plain file. It feeds the address bar's suggestions.
export const HISTORY = `${DATA}/history.json`;
export const HISTORY_MAX = 500;

export function parseHistory(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((v) => v && typeof v.url === "string" && Number.isFinite(v.at)).map((v) => ({ url: v.url, title: typeof v.title === "string" ? v.title : "", at: v.at })) : [];
  } catch { return []; }
}

// The list with one more visit. Web pages only, and no search's words: a search is kept as the
// search engine's address without what was asked.
export function addVisit(list, { url, title = "", at = Date.now() }) {
  if (!/^https?:\/\//i.test(url ?? "") || url.startsWith(SEARCH)) return list;
  const visit = { url, title: String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 200), at };
  return [visit, ...list.filter((v) => v.url !== url)].slice(0, HISTORY_MAX);
}

// What to offer for what is typed: every word in the address or the title, newest first.
export function suggest(list, typed, limit = 6) {
  const words = String(typed ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const v of list) {
    const hay = `${v.url} ${v.title}`.toLowerCase();
    if (v.url !== typed && words.every((w) => hay.includes(w))) out.push(v);
    if (out.length === limit) break;
  }
  return out;
}
