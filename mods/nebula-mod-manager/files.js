// What the manager does to folders: list, make, copy and remove them. Unix tools where they are
// (sh, find, cp, rm, mkdir); on Windows .NET through one PowerShell run per call, because Windows
// has no cp, rm or `mkdir -p` and its find.exe searches text. `exec` is Herdr's (or the tests'),
// `windows()` says where it runs. No Herdr imports, so the tests run both with the real tools.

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

// A path as one PowerShell literal: single quotes, where only quote marks need doubling (the
// typographic ones count too).
export const psQuote = (text) => `'${String(text).replace(/\//g, "\\").replace(/['‘’‚‛]/g, "$&$&")}'`;
const psArray = (items) => `@(${items.map(psQuote).join(", ")})`;

// Shared by the Windows scripts. A link (symlink or junction) is never followed: removing one
// removes the link, and its target stays. git makes its object files read-only, which .NET won't
// delete, so they are made writable first.
const PS_HELPERS = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Test-Link($info) { [bool]($info.Attributes -band [IO.FileAttributes]::ReparsePoint) }
function Clear-ReadOnly([string]$dir) {
  foreach ($e in [IO.DirectoryInfo]::new($dir).EnumerateFileSystemInfos()) {
    if (Test-Link $e) { continue }
    if ($e -is [IO.DirectoryInfo]) { Clear-ReadOnly $e.FullName }
    elseif ($e.Attributes -band [IO.FileAttributes]::ReadOnly) { $e.Attributes = [IO.FileAttributes]::Normal }
  }
}
function Remove-Path([string]$p) {
  if ([IO.Directory]::Exists($p)) {
    $info = [IO.DirectoryInfo]::new($p)
    if (Test-Link $info) { [IO.Directory]::Delete($p) } else { Clear-ReadOnly $p; [IO.Directory]::Delete($p, $true) }
  } elseif ([IO.File]::Exists($p)) { [IO.File]::SetAttributes($p, [IO.FileAttributes]::Normal); [IO.File]::Delete($p) }
}
function Copy-Path([string]$from, [string]$to) {
  if ([IO.File]::Exists($from)) { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to)); [IO.File]::Copy($from, $to, $true); return }
  [void][IO.Directory]::CreateDirectory($to)
  foreach ($e in [IO.DirectoryInfo]::new($from).EnumerateFileSystemInfos()) {
    Copy-Path $e.FullName ([IO.Path]::Combine($to, $e.Name))
  }
}
`;

export const windowsScripts = {
  list: (dir) => `$d = ${psQuote(dir)}
if ([IO.Directory]::Exists($d)) {
  foreach ($e in [IO.DirectoryInfo]::new($d).EnumerateFileSystemInfos()) {
    $kind = if (Test-Link $e) { 'link' } elseif ($e -is [IO.DirectoryInfo]) { 'dir' } else { 'file' }
    [Console]::Out.Write($kind + [char]9 + $e.Name + [char]10)
  }
}`,
  makeDirs: (paths) => `foreach ($p in ${psArray(paths)}) { [void][IO.Directory]::CreateDirectory($p) }`,
  remove: (paths) => `foreach ($p in ${psArray(paths)}) { Remove-Path $p }`,
  copy: (pairs) => `$pairs = ${psArray(pairs.flat())}
for ($i = 0; $i -lt $pairs.Count; $i += 2) { Copy-Path $pairs[$i] $pairs[$i + 1] }`,
  removeOlderThan: (dir, minutes) => `$d = ${psQuote(dir)}; $before = [DateTime]::Now.AddMinutes(-${Number(minutes)})
if ([IO.Directory]::Exists($d)) {
  foreach ($e in @([IO.DirectoryInfo]::new($d).EnumerateFileSystemInfos())) { if ($e.LastWriteTime -lt $before) { Remove-Path $e.FullName } }
}`,
};

// The whole command line for one script: helpers, the script, and the reason on stderr when it fails.
export const powershellArgs = (script) => ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand",
  encodeCommand(`${PS_HELPERS}\ntry {\n${script}\n} catch { [Console]::Error.Write($_.Exception.Message); exit 1 }`)];

// Lists a folder: [{ name, kind: "dir" | "file" | "link" }]. A missing folder lists nothing.
const LIST_SH = `for f in "$1"/* "$1"/.[!.]* "$1"/..?*; do
  if [ -L "$f" ]; then k=link; elif [ -d "$f" ]; then k=dir; elif [ -e "$f" ]; then k=file; else continue; fi
  printf '%s\\t%s\\n' "$k" "\${f##*/}"
done`;
// A link is unlinked, never followed; anything else goes with all it holds.
const REMOVE_SH = `for p in "$@"; do if [ -L "$p" ]; then rm -f -- "$p" || exit 1; else rm -rf -- "$p" || exit 1; fi; done`;
// Pairs of from and to; `to` must not exist yet (cp -R would put the folder inside it). Its parent
// is made first, as the Windows script does.
const COPY_SH = `while [ $# -gt 1 ]; do mkdir -p -- "$(dirname -- "$2")" && cp -R -- "$1" "$2" || exit 1; shift 2; done`;

export function fileOps(exec, windows) {
  const check = (what, r) => {
    if (r.code !== 0) throw new Error(`${what}: ${String(r.stderr || r.stdout || `exit ${r.code}`).trim()}`);
    return r.stdout ?? "";
  };
  const ps = async (what, script) => check(what, await exec("powershell", powershellArgs(script), { timeout: 120000 }));
  const sh = async (what, script, args) => check(what, await exec("sh", ["-c", script, "sh", ...args], { timeout: 120000 }));
  const parse = (out) => out.split(/\r?\n/).filter(Boolean).map((l) => {
    const [kind, ...name] = l.split("\t");
    return { kind, name: name.join("\t") };
  });
  return {
    async list(dir) {
      return parse(windows() ? await ps(`list ${dir}`, windowsScripts.list(dir)) : await sh(`list ${dir}`, LIST_SH, [dir]));
    },
    async makeDirs(paths) {
      if (!paths.length) return;
      if (windows()) await ps("make folders", windowsScripts.makeDirs(paths));
      else check("mkdir", await exec("mkdir", ["-p", "--", ...paths]));
    },
    async remove(paths) {
      if (!paths.length) return;
      if (windows()) await ps("remove", windowsScripts.remove(paths));
      else await sh("remove", REMOVE_SH, paths);
    },
    // [[from, to], ...]: a folder with everything in it, or a file.
    async copy(pairs) {
      if (!pairs.length) return;
      if (windows()) await ps("copy", windowsScripts.copy(pairs));
      else await sh("copy", COPY_SH, pairs.flat());
    },
    // What a panel closed in the middle of a download left behind.
    async removeOlderThan(dir, minutes) {
      if (windows()) await ps("clean up", windowsScripts.removeOlderThan(dir, minutes));
      else check("clean up", await exec("find", [dir, "-mindepth", "1", "-maxdepth", "1", "-mmin", `+${Number(minutes)}`, "-exec", "rm", "-rf", "{}", "+"]));
    },
  };
}
