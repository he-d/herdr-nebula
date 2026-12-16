import { exec, home, appHome, readTextFile, writeTextFile, shared, setShared, notify, window } from "herdr";

// The bar keeps the layout up to date with this repo's main: it checks, the person applies it from
// Mod Manager. Its own clone, apart from any checkout the person works in.
// Empty: updates are off. This layout's public repository.
export const REPO = "https://github.com/he-d/herdr-nebula.git";
export const RECORD = "nebula-bar.update"; // { sha, layout }: what was applied last
export const AVAILABLE = "nebula-bar.update-available"; // { sha, mods } while main is ahead of RECORD
// How the last update applied goes, for Mod Manager: { state: "running" | "done" | "failed", at, sha?, error? }.
export const PROGRESS = "nebula-bar.updating";
// The checks, for Settings → Updates: { checking, checked, failed }, each a time in ms or null:
// one running since, the last that reached main, the last that didn't.
export const CHECKED = "nebula-bar.update-checked";
const progress = (state, more) => setShared(PROGRESS, { state, at: Date.now(), ...more });
const clone = () => `${home()}/.cache/herdr-nebula`;
const short = (sha) => sha.slice(0, 7);

const git = async (args) => {
  const r = await exec("git", args, { timeout: 120000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
};
const windows = () => window()?.platform === "windows";

// Windows has no sh, find, cmp, cp or rm: there the copy and the clone's removal are PowerShell.
// `powershell -Command` joins all its arguments into one script, so every path goes into the
// script as a single-quoted literal, where only quote marks need doubling (PowerShell counts the
// typographic single quotes as quote marks too). .NET does the file work: no wildcards in names,
// and no cmdlet that may not load (Get-FileHash is a module function Windows PowerShell can't find
// when PowerShell 7's module path is set, as it is here).
export const psQuote = (text) => `'${String(text).replace(/['‘’‚‛]/g, "$&$&")}'`;
const winPath = (path) => String(path).replace(/\//g, "\\");
export const powershell = (script) => ["-NoProfile", "-NonInteractive", "-Command", script];

// Copies the files under `paths` (relative to `from`) to the same places under `to`, only where
// they differ (length, then SHA-256), so unchanged mods don't reload. Exit 1 with the reason on
// stderr when something fails.
export function windowsCopyScript(from, to, paths) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "function Hash($path) { $s = [IO.File]::OpenRead($path); try { [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s)) } finally { $s.Dispose() } }",
    "try {",
    `  $from = ${psQuote(winPath(from))}; $to = ${psQuote(winPath(to))}`,
    `  foreach ($p in @(${paths.map((p) => psQuote(winPath(p))).join(", ")})) {`,
    "    $src = [IO.Path]::Combine($from, $p)",
    "    if ([IO.Directory]::Exists($src)) { $files = [IO.Directory]::EnumerateFiles($src, '*', [IO.SearchOption]::AllDirectories) }",
    "    elseif ([IO.File]::Exists($src)) { $files = @($src) } else { continue }",
    "    foreach ($f in $files) {",
    "      $dest = [IO.Path]::Combine($to, $f.Substring($from.Length).TrimStart([char]92, [char]47))",
    "      if ([IO.File]::Exists($dest) -and (New-Object IO.FileInfo $f).Length -eq (New-Object IO.FileInfo $dest).Length -and (Hash $f) -eq (Hash $dest)) { continue }",
    "      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))",
    "      [IO.File]::Copy($f, $dest, $true)",
    "    }",
    "  }",
    "} catch { [Console]::Error.Write($_.Exception.Message); exit 1 }",
  ].join("\n");
}

// Removes a folder and everything in it. git's object files are read-only, which .NET won't delete,
// so every file is made writable first.
export const windowsRemoveScript = (dir) => [
  `$d = ${psQuote(winPath(dir))}`,
  "if ([IO.Directory]::Exists($d)) {",
  "  foreach ($f in [IO.Directory]::EnumerateFiles($d, '*', [IO.SearchOption]::AllDirectories)) { [IO.File]::SetAttributes($f, [IO.FileAttributes]::Normal) }",
  "  [IO.Directory]::Delete($d, $true)",
  "}",
].join("\n");

// Fetches main into the clone and says whether it is ahead: the sidebar's Mods row shows a dot,
// and Mod Manager marks the layout's mods. The bar checks on a timer; Settings' Check now asks
// for one through `nebula-bar.check-update`.
// Checks and updates take turns: both use the one clone.
let queue = Promise.resolve();
const inTurn = (job) => (queue = queue.catch(() => {}).then(job));

export const checkUpdate = () => inTurn(check);

async function check() {
  if (!REPO) return;
  const last = shared(CHECKED) ?? {};
  setShared(CHECKED, { checking: Date.now(), checked: last.checked ?? null, failed: last.failed ?? null });
  let ok = false;
  try {
    const sha = await fetchMain();
    if (!sha) return;
    ok = true;
    const ahead = sha !== shared(RECORD)?.sha;
    const mods = ahead ? (await git(["-C", clone(), "ls-tree", "--name-only", "HEAD", "mods/"]))?.split("\n").map((m) => m.slice(5)) : null;
    const next = ahead && mods ? { sha, mods } : null;
    if (JSON.stringify(next) !== JSON.stringify(shared(AVAILABLE) ?? null)) setShared(AVAILABLE, next);
  } finally {
    setShared(CHECKED, { checking: null, checked: ok ? Date.now() : last.checked ?? null, failed: ok ? last.failed ?? null : Date.now() });
  }
}

async function fetchMain() {
  const dir = clone();
  if (await git(["-C", dir, "rev-parse", "--git-dir"])) {
    if ((await git(["-C", dir, "fetch", "-q", "--depth", "1", REPO, "main"])) === null) return null;
    if ((await git(["-C", dir, "reset", "-q", "--hard", "FETCH_HEAD"])) === null) return null;
  } else {
    await (windows() ? exec("powershell", powershell(windowsRemoveScript(dir))) : exec("rm", ["-rf", dir])).catch(() => null);
    // LF as in the repository, whatever core.autocrlf says, so unchanged files compare equal.
    if ((await git(["clone", "-q", "-c", "core.autocrlf=false", "--depth", "1", "--branch", "main", REPO, dir])) === null) return null;
  }
  return git(["-C", dir, "rev-parse", "HEAD"]);
}

const parse = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

// New keys are added; a key the person already has stays theirs.
async function mergeKeys(dir) {
  const ours = parse(await readTextFile(`${dir}/keys.json`));
  const file = `${appHome()}/keys.json`;
  const raw = await readTextFile(file);
  const theirs = raw ? parse(raw) : {};
  if (!ours || !theirs) return;
  let added = false;
  for (const [section, keys] of Object.entries(ours)) {
    theirs[section] ??= {};
    for (const [key, action] of Object.entries(keys)) {
      if (key in theirs[section]) continue;
      theirs[section][key] = action;
      added = true;
    }
  }
  if (added) await writeTextFile(file, JSON.stringify(theirs, null, 2) + "\n", raw);
}

// The layout file also holds the person's wallpaper, theme pair and title bar choice, so it is
// only replaced when main changed it, and those stay. Without a record of the last update it stays as it is.
async function updateLayout(dir, blob) {
  const last = shared(RECORD)?.layout;
  if (!last || last === blob) return;
  const file = `${appHome()}/layouts/nebula.json`;
  const raw = await readTextFile(file);
  const next = parse(await readTextFile(`${dir}/layouts/nebula.json`));
  if (!next) return;
  const mine = parse(raw);
  if (mine?.background?.image) next.background = { ...next.background, image: mine.background.image };
  if (mine?.theme) next.theme = mine.theme;
  if (mine?.titlebar) next.titlebar = mine.titlebar;
  // Writing the layout reloads it: only when something in it changed.
  const text = JSON.stringify(next, null, 2) + "\n";
  if (text !== raw) await writeTextFile(file, text, raw);
}

// Copies only files that differ, so unchanged mods don't reload.
async function copyFiles(dir, paths) {
  const script = `
    cd "$1" || exit 1
    to=$2
    shift 2
    find "$@" -type f | while IFS= read -r f; do
      if ! cmp -s "$f" "$to/$f"; then
        mkdir -p "$to/$(dirname "$f")" && cp -- "$f" "$to/$f" || exit 1
      fi
    done
  `;
  const r = await (windows()
    ? exec("powershell", powershell(windowsCopyScript(dir, appHome(), paths)), { timeout: 120000 })
    : exec("sh", ["-c", script, "sh", dir, appHome(), ...paths])).catch(() => null);
  return r?.code === 0;
}

// Mod Manager shows the run from the moment it is asked for, also while a check still holds the clone.
export const applyUpdate = () => {
  progress("running");
  return inTurn(() => apply().catch((e) => fail(String(e?.message ?? e))));
};

function fail(error) {
  progress("failed", { error });
  notify({ title: "herdr-nebula update failed", body: error, level: "error" });
}

// The mods first, then the layout and keys that name them: a layout naming a mod that isn't
// copied yet shows an error until it is.
async function apply() {
  if (!REPO) return progress("failed", { error: "updates are off" });
  const sha = await fetchMain();
  const blob = sha && (await git(["-C", clone(), "rev-parse", "HEAD:layouts/nebula.json"]));
  if (!blob) return fail("Could not fetch main.");
  const others = (await git(["-C", clone(), "ls-tree", "--name-only", "HEAD", "mods/"]))?.split("\n").filter((m) => m !== "mods/nebula-bar") ?? [];
  if (!others.length || !(await copyFiles(clone(), [...others, "themes", "backgrounds/nebula", "layouts/nebula.svg"]))) return fail("Could not copy the files.");
  await updateLayout(clone(), blob);
  await mergeKeys(clone());
  // Herdr reloads the bar once its own files change, which may end this function: record first.
  const before = shared(RECORD);
  setShared(RECORD, { sha, layout: blob });
  setShared(AVAILABLE, null);
  progress("done", { sha });
  notify({ title: "herdr-nebula updated", body: `Now at ${short(sha)}.`, level: "success" });
  if (!(await copyFiles(clone(), ["mods/nebula-bar"]))) {
    setShared(RECORD, before);
    fail("Could not copy the files.");
  }
}
