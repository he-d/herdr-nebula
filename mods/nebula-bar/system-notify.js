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
// Windows PowerShell. The script prints the app it used, which the caller keeps for next time:
// looking it up takes about two seconds.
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

// -EncodedCommand takes the script as UTF-16LE in base64: no quoting, whatever the note says.
function utf16(text) {
  const s = String(text), out = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8);
  return out;
}

// The note's words go into the script as base64 too, and into the XML as text nodes, never as markup.
function windowsScript(title, body, app) {
  const text = (s) => `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64(utf8(s))}'))`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$app = ${text(app ?? "")}`,
    "if (-not $app) { try { $app = (Get-StartApps | Where-Object Name -eq 'Herdr' | Select-Object -First 1).AppID } catch {} }",
    `if (-not $app) { $app = '${POWERSHELL_APP}' }`,
    "$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
    "$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]",
    "$x = [Windows.Data.Xml.Dom.XmlDocument]::new()",
    `$x.LoadXml('<toast><visual><binding template="ToastGeneric">${body ? "<text/><text/>" : "<text/>"}</binding></visual></toast>')`,
    "$t = $x.GetElementsByTagName('text')",
    `$null = $t.Item(0).AppendChild($x.CreateTextNode(${text(title)}))`,
    ...(body ? [`$null = $t.Item(1).AppendChild($x.CreateTextNode(${text(body)}))`] : []),
    "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))",
    "$app",
  ].join("\n");
}

// The command that posts { title, body, level } as a system notification on `platform`, or null.
// `app`: on Windows, the app a previous note was posted as.
export function systemCommand(platform, { title, body, level } = {}, app = null) {
  // A system notification shows a line or two: the rest of a long error would be cut off anyway.
  const clip = (s, n) => { const t = String(s ?? "").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const head = clip(title, 120) || "Herdr", text = clip(body, 400);
  if (platform === "windows") {
    return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", base64(utf16(windowsScript(head, text, app)))] };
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

// Posts the note with `exec` (herdr's). Resolves with the Windows app it was posted as ("" elsewhere);
// rejects with a reason a person can act on.
export async function postToSystem(exec, platform, note, app = null) {
  const command = systemCommand(platform, note, app);
  if (!command) throw new Error("This system has no notifications Nebula can post to.");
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
  return platform === "windows" ? String(r.stdout ?? "").trim().split(/\r?\n/).pop() || "" : "";
}
