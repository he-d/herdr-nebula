import { exec, appHome, layout, readTextFile, writeTextFile, window } from "herdr";
import * as fs from "fs/promises";

// The layout's own wallpapers, for every theme.
const WALLPAPERS = "backgrounds/nebula";
// Wallpapers an earlier version shipped. An update only adds files, so the bar deletes these when
// it starts (matchWallpaper), after putting the first wallpaper in place of one that was shown.
export const RETIRED = [`${WALLPAPERS}/2-black-hole.png`];

const cache = () => `${appHome()}/backgrounds/desktop`;

// Copies the picture into backgrounds/desktop/ (the layout only takes paths in the app home).
// Its type comes from its first bytes: GNOME's ~/.config/background and Windows' TranscodedWallpaper have no extension.
// Named by content, so an edited file at the same path still changes; only the current one stays.
async function cached(src) {
  if (window()?.platform === "windows") return cachedOnWindows(src);
  const script = `
    src=$(readlink -f "$1") || exit 1
    magic=$(od -An -tx1 -N12 "$src" | tr -d ' \n') || exit 1
    case "$magic" in
      89504e47*) ext=png ;;
      ffd8ff*) ext=jpg ;;
      52494646????????57454250) ext=webp ;;
      *) exit 1 ;;
    esac
    hash=$(sha256sum < "$src") || exit 1
    hash=\${hash%% *}
    file="$2/current-$hash.$ext"
    mkdir -p "$2" || exit 1
    if [ ! -f "$file" ]; then cp -- "$src" "$file" || exit 1; fi
    for old in "$2"/current-*; do
      if [ "$old" != "$file" ] && [ -f "$old" ]; then rm -f -- "$old"; fi
    done
    printf 'backgrounds/desktop/current-%s.%s' "$hash" "$ext"
  `;
  const r = await exec("sh", ["-c", script, "sh", src, cache()]).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
}

async function cachedOnWindows(src) {
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  const script = `
    $ErrorActionPreference = 'Stop'
    $src = ${quote(src)}; $dir = ${quote(cache())}
    $bytes = New-Object byte[] 12
    $stream = [IO.File]::OpenRead($src); [void]$stream.Read($bytes, 0, 12); $stream.Close()
    $magic = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    if ($magic.StartsWith('89504e47')) { $ext = 'png' }
    elseif ($magic.StartsWith('ffd8ff')) { $ext = 'jpg' }
    elseif ($magic.StartsWith('52494646') -and $magic.EndsWith('57454250')) { $ext = 'webp' }
    else { exit 1 }
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash.ToLower()
    $name = "current-$hash.$ext"; $file = Join-Path $dir $name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    if (-not (Test-Path -LiteralPath $file)) { Copy-Item -LiteralPath $src -Destination $file }
    Get-ChildItem -LiteralPath $dir -Filter 'current-*' -File | Where-Object { $_.Name -ne $name } | Remove-Item -Force
    [Console]::Out.Write("backgrounds/desktop/$name")
  `;
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
}

// settings.json's "follow_desktop_wallpaper": off unless set.
async function following() {
  try {
    return JSON.parse((await readTextFile(`${appHome()}/settings.json`)) ?? "{}").follow_desktop_wallpaper === true;
  } catch {
    return false;
  }
}

async function gnomeWallpaper() {
  const get = async (key) => {
    const r = await exec("gsettings", ["get", ...key]).catch(() => null);
    return r?.code === 0 ? r.stdout.trim().replace(/^'|'$/g, "") : "";
  };
  const dark = (await get(["org.gnome.desktop.interface", "color-scheme"])) === "prefer-dark";
  const uri = (dark && (await get(["org.gnome.desktop.background", "picture-uri-dark"]))) || (await get(["org.gnome.desktop.background", "picture-uri"]));
  if (!uri.startsWith("file://")) return null;
  try {
    return decodeURIComponent(new URL(uri).pathname);
  } catch {
    return null;
  }
}

// Through PowerShell in UTF-8: reg.exe prints in the console's code page, which garbles accented paths.
async function windowsWallpaper() {
  const script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::Out.Write((Get-ItemProperty 'HKCU:\\Control Panel\\Desktop').WallPaper)";
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]).catch(() => null);
  return (r?.code === 0 && r.stdout.trim()) || null;
}

// Where the desktop's picture is, when asked: GNOME's or Windows' setting.
// macOS is left out: it asks permission first, and its built-in pictures are HEIC.
async function desktopSource() {
  if (!(await following())) return null;
  const platform = window()?.platform;
  const path = platform === "windows" ? await windowsWallpaper() : platform === "linux" ? await gnomeWallpaper() : null;
  return path ? { path } : null;
}

async function desktopWallpaper() {
  const source = await desktopSource();
  return source ? cached(source.path) : null;
}

let updating = Promise.resolve();

// The desktop's picture while following it, else one of the layout's own (kept if already shown
// and not retired).
export function matchWallpaper() {
  updating = updating.catch(() => {}).then(async () => {
    const desktop = await desktopWallpaper();
    const shown = wallpaperLayout()?.background?.image;
    if (desktop) {
      if (shown !== desktop) await setWallpaper(desktop);
    } else if (!shown?.startsWith(`${WALLPAPERS}/`) || RETIRED.includes(shown)) {
      const [first] = await wallpapers();
      if (first) await setWallpaper(first);
    }
    for (const old of RETIRED) await fs.unlink(`${appHome()}/${old}`).catch(() => {});
  });
  return updating;
}

export function nextWallpaper() {
  updating = updating.catch(() => {}).then(async () => {
    const source = await desktopSource();
    const all = await wallpapers();
    if (!all.length) return;
    if (source && (await cached(source.path))) {
      if (window()?.platform !== "linux") return;
      const file = `${appHome()}/settings.json`;
      try {
        const raw = await readTextFile(file);
        const prefs = JSON.parse(raw ?? "{}");
        if (prefs.follow_desktop_wallpaper === true) {
          prefs.follow_desktop_wallpaper = false;
          await writeTextFile(file, JSON.stringify(prefs, null, 2) + "\n", raw);
        }
      } catch {
        return;
      }
    }
    const shown = wallpaperLayout()?.background?.image;
    const next = all[(all.indexOf(shown) + 1) % all.length];
    // The only one, already shown: writing the layout again would change nothing.
    if (next !== shown) await setWallpaper(next);
  });
  return updating;
}

// The layout's wallpapers: the pictures in backgrounds/nebula/ (the shipped one and any added
// there), in name order, retired ones left out. None: []. Read with fs, not `ls`: Windows has none.
export async function wallpapers() {
  const names = await fs.readdir(`${appHome()}/${WALLPAPERS}`).catch(() => []);
  return names.filter((f) => /\.(webp|jpe?g|png)$/i.test(f)).sort().map((f) => `${WALLPAPERS}/${f}`).filter((w) => !RETIRED.includes(w));
}

function findRoot(node) {
  if (node?.id === "root") return node;
  return node?.children?.map(findRoot).find(Boolean);
}
function wallpaperLayout() {
  const current = layout();
  return findRoot(current) ?? current;
}
// Through the CLI: run() refuses an argument nested deeper than 16 levels, and this layout's tree is deeper.
export async function setWallpaper(image) {
  const l = layout();
  if (!l) return;
  const root = findRoot(l);
  const apply = node => ({ ...node, background: { ...node.background, image } });
  const next = root ? withNode(l, root.id, apply) : apply(l);
  await exec("herdr-app", ["do", "layout.set", JSON.stringify({ layout: next })]);
}

function withNode(node, id, edit) {
  if (node?.id === id) return edit(node);
  if (!node?.children) return node;
  return { ...node, children: node.children.map((c) => withNode(c, id, edit)) };
}

// A zoomed pane gets a thicker frame, so a zoomed tab looks different.
export const ZOOM_BORDER = 4;

export async function setZoomBorder(zoomed) {
  const l = layout();
  if (!l) return;
  const width = zoomed ? ZOOM_BORDER : 2;
  const look = (b) => ({ ...b, width });
  const next = withNode(l, "main", (main) => {
    const pane = main.content.pane;
    return { ...main, content: { ...main.content, pane: { ...pane, border: look(pane.border), focus: look(pane.focus) } } };
  });
  await exec("herdr-app", ["do", "layout.set", JSON.stringify({ layout: next })]);
}
