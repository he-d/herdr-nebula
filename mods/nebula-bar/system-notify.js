// Generated from ui/system-notify.js. Edit that source, then run npm run sync-ui.
// Settings → Alerts → Notifications: Herdr's own corner (the default) or the system's notifications
// (Windows' notification center, macOS' Notification Center, a Linux desktop's notifications).
// nebula-toast hands each note over and closes itself; if the system won't take it, the note shows
// in the corner after all. Nothing here imports herdr, so it is tested as is.

export const NOTIFICATIONS = "nebula.notifications";
// The note after a terminal selection is copied (nebula-bar). It only means something while you
// look at Herdr, so it stays in the corner: the system's center would collect one per selection.
export const COPIED = "Copied to clipboard";
export const deliveryOf = (value, note) => (value === "system" && note?.title !== COPIED ? "system" : "app");

// Windows has no notifications command: PowerShell 5.1 (in every Windows 10 and 11) posts one
// through WinRT, as Herdr (the Start menu's app, so it shows Herdr's name and icon), else as
// Windows PowerShell. The script is a file (NOTIFY_SCRIPT, written whenever it isn't this
// version's) started as `& ([scriptblock]::Create([IO.File]::ReadAllText(<file>))) <title> <text>
// <app file>`. Not -EncodedCommand: on a company computer PowerShell took 0.7 ms to start for
// every character passed that way (about 2 s for this script, before each note; see the
// browser's cdp.js). Not -File: an execution policy can forbid script files.
// Finding Herdr in the Start menu takes about two seconds, so the script keeps the app in
// NOTIFY_APP for every later note, after a restart of Herdr too. It looks again when that app is
// a path that's gone (Herdr moved), and a day after it last found no Herdr there.
export const NOTIFY_DATA = "data/nebula-toast";
export const NOTIFY_SCRIPT = `${NOTIFY_DATA}/notify.ps1`;
export const NOTIFY_APP = `${NOTIFY_DATA}/windows-app.txt`;
const POWERSHELL_APP = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function base64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | (b << 8) | c;
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

export function utf8(text) {
  const out = [];
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

// The same for every note: the note's words come as base64 arguments and go into the XML as text
// nodes, never as code or markup. `$known` is NOTIFY_APP.
export const WINDOWS_SCRIPT = [
  "param([string]$title = '', [string]$body = '', [string]$known = '')",
  "$ErrorActionPreference = 'Stop'",
  "$words = { param($s) [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }",
  `$fallback = '${POWERSHELL_APP}'`,
  "$app = ''",
  "try { $app = [IO.File]::ReadAllText($known).Trim(); $age = [DateTime]::Now - [IO.File]::GetLastWriteTime($known) } catch {}",
  "if (($app -match '^[A-Za-z]:\\\\' -and -not [IO.File]::Exists($app)) -or ($app -eq $fallback -and $age.TotalDays -ge 1)) { $app = '' }",
  "if (-not $app) {",
  "  try { $app = (Get-StartApps | Where-Object Name -eq 'Herdr' | Select-Object -First 1).AppID } catch {}",
  "  if (-not $app) { $app = $fallback }",
  "  try { [IO.File]::WriteAllText($known, $app) } catch {}",
  "}",
  "$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
  "$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]",
  "$x = [Windows.Data.Xml.Dom.XmlDocument]::new()",
  "$x.LoadXml('<toast><visual><binding template=\"ToastGeneric\"><text/>' + $(if ($body) { '<text/>' } else { '' }) + '</binding></visual></toast>')",
  "$t = $x.GetElementsByTagName('text')",
  "$null = $t.Item(0).AppendChild($x.CreateTextNode((& $words $title)))",
  "if ($body) { $null = $t.Item(1).AppendChild($x.CreateTextNode((& $words $body))) }",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))",
].join("\n");

const psString = (s) => `'${String(s).replace(/'/g, "''")}'`;

// The command that posts { title, body, level } as a system notification on `platform`, or null.
// `appHome`: on Windows, the folder NOTIFY_SCRIPT and NOTIFY_APP are in (herdr's appHome()).
export function systemCommand(platform, { title, body, level } = {}, appHome = "") {
  // A system notification shows a line or two: the rest of a long error would be cut off anyway.
  const clip = (s, n) => { const t = String(s ?? "").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const head = clip(title, 120) || "Herdr", text = clip(body, 400);
  if (platform === "windows") {
    const file = (rel) => psString(`${appHome}/${rel}`.replace(/\//g, "\\"));
    const words = (s) => `'${base64(utf8(s))}'`;
    return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
      `& ([scriptblock]::Create([IO.File]::ReadAllText(${file(NOTIFY_SCRIPT)}))) ${words(head)} ${words(text)} ${file(NOTIFY_APP)}`] };
  }
  if (platform === "macos") {
    // The words go in as arguments, never into the script. "herdr" first: osascript reads
    // options only up to the first argument, so a title starting with "-" stays a title.
    return { cmd: "osascript", args: ["-e", "on run argv", "-e", "display notification (item 3 of argv) with title (item 2 of argv)", "-e", "end run", "herdr", head, text] };
  }
  if (platform === "linux") {
    return { cmd: "notify-send", args: ["--app-name=Herdr", `--urgency=${level === "error" ? "critical" : "normal"}`, "--", head, ...(text ? [text] : [])] };
  }
  return null;
}

const MISSING = { linux: "notify-send isn't installed (libnotify, e.g. the libnotify-bin package)", macos: "osascript is missing", windows: "Windows PowerShell is missing" };

// Writes NOTIFY_SCRIPT unless it is this version's already. One call at a time: a second note
// mustn't rewrite the file while the first note's PowerShell reads it.
let writing = Promise.resolve();
function writeWindowsScript({ appHome, fs } = {}) {
  const next = writing.then(async () => {
    if (!appHome || !fs) throw new Error("Nebula doesn't know where to keep its notification script.");
    const file = `${appHome}/${NOTIFY_SCRIPT}`;
    if ((await fs.readFile(file, "utf8").catch(() => null)) === WINDOWS_SCRIPT) return;
    try {
      await fs.mkdir(`${appHome}/${NOTIFY_DATA}`, { recursive: true });
      await fs.writeFile(file, WINDOWS_SCRIPT);
    } catch (e) {
      throw new Error(`Nebula couldn't write its notification script: ${e?.message ?? e}`);
    }
  });
  writing = next.catch(() => {});
  return next;
}

// Posts the note with `exec` (herdr's). `files`, needed on Windows: { appHome, fs } (herdr's
// appHome() and "fs/promises"), for the script. Rejects with a reason a person can act on.
export async function postToSystem(exec, platform, note, files = {}) {
  const command = systemCommand(platform, note, files.appHome);
  if (!command) throw new Error("This system has no notifications Nebula can post to.");
  if (platform === "windows") await writeWindowsScript(files);
  let r;
  try {
    r = await exec(command.cmd, command.args, { timeout: 20000 });
  } catch (e) {
    const message = String(e?.message ?? e);
    throw new Error(/time/i.test(message) ? "The system's notifications didn't answer in time." : MISSING[platform] ? `${MISSING[platform]}.` : message);
  }
  if (r.code !== 0) {
    const why = String(r.stderr || r.stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
    throw new Error(why ? `The system refused the notification: ${why}` : `The system refused the notification (exit ${r.code}).`);
  }
}
