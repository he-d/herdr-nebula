#!/usr/bin/env node
// A Claude Code hook (SessionStart) that tells the terminal how to bring this Claude session back
// after the terminal is lost (a reboot, a crash): `claude --resume <session id>`, in the session's
// folder. It speaks OSC 7577, the Program Resume Protocol, which herdr-core keeps for its kept
// terminals (Herdr's terminals). The report names Claude's pid, so a normal quit takes it back
// (the terminal drops a report once its process has ended); a lost terminal keeps it.
// In a terminal without OSC7577_TOKEN it does nothing. It never prints: what a SessionStart hook
// prints lands in Claude's context.
//
//   node hooks/claude-resume.mjs install     copy it to ~/.claude/hooks and add it to ~/.claude/settings.json
//   node hooks/claude-resume.mjs uninstall   take it out again
//
// Only Node; the functions it exports are tested in tests/claude-resume.test.mjs.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, openSync, writeSync, closeSync, mkdirSync, copyFileSync, rmSync, readlinkSync, constants } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { homedir } from "node:os";
import { join, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TOKEN_ENV = "OSC7577_TOKEN";
export const INSTALLED_NAME = "nebula-claude-resume.mjs";

export const validToken = (t) => /^[A-Za-z0-9_-]{22,64}$/.test(String(t ?? ""));

const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64");

// One OSC 7577 report: ESC ] 7577 ; pid=…:time=…:argv=…[:cwd=…]:mac=<sha256(body ":" token)> ESC \
// The mac is a plain SHA-256 with the token at the end (the protocol's, not an HMAC); time is in
// seconds; argv (one element per argument) and cwd are base64. `clear: true` takes it back.
export function sequence({ pid, time, argv, cwd, clear }, token) {
  const pairs = [`pid=${pid}`, `time=${time}`];
  if (clear) pairs.push("clear=1");
  else {
    pairs.push(`argv=${argv.map(b64).join(",")}`);
    if (cwd) pairs.push(`cwd=${b64(cwd)}`);
  }
  const body = pairs.join(":");
  return `\x1b]7577;${body}:mac=${createHash("sha256").update(`${body}:${token}`, "utf8").digest("hex")}\x1b\\`;
}

// What brings the session back, or null for a session id that isn't one.
export function resumeArgv(sessionId) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(String(sessionId ?? "")) ? ["claude", "--resume", sessionId] : null;
}
// The protocol's absolute folders: /…, C:\… (or C:/…), \\server\share…; no control characters.
export const absolute = (p) => typeof p === "string" && !/[\u0000-\u001f\u007f-\u009f]/.test(p)
  && (/^\//.test(p) || /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p));

// Claude runs hooks through a shell (sh -c, bash, Git Bash, cmd), so the program to name is the
// first ancestor that isn't one: Claude itself. `chain` starts at the hook's parent.
const SHELLS = new Set(["sh", "bash", "dash", "zsh", "fish", "ksh", "mksh", "ash", "busybox", "cmd", "powershell", "pwsh", "env", "timeout"]);
const shell = (name) => SHELLS.has(basename(String(name ?? "")).toLowerCase().replace(/\.exe$/, ""));
export const claudeOf = (chain) => chain.find((p) => p && !shell(p.name)) ?? null;
// `claude -p` answers once and ends: nothing to resume.
export const printMode = (args) => (args ?? []).some((a) => a === "-p" || a === "--print");

// [{ pid, name, args }] from the hook's parent up, on Linux (/proc) or macOS (ps).
function ancestorsUnix(limit = 8) {
  const chain = [];
  for (let pid = process.ppid; chain.length < limit && pid > 1;) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const name = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      chain.push({ pid, name, args: readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean) });
      pid = ppid;
    } catch {
      const [ppid, ...args] = execFileSync("ps", ["-o", "ppid=", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).trim().split(/\s+/);
      if (!args.length) break;
      chain.push({ pid, name: basename(args[0]), args });
      pid = Number(ppid);
    }
  }
  return chain;
}

// Claude's terminal: the pty its output goes to (/proc/<pid>/fd, or ps on macOS), else ours.
function terminalOf(pid) {
  for (const fd of [1, 2, 0]) {
    try { const link = readlinkSync(`/proc/${pid}/fd/${fd}`); if (/^\/dev\/(pts\/|tty)/.test(link)) return link; } catch {}
  }
  try {
    const tty = execFileSync("ps", ["-o", "tty=", "-p", String(pid)], { encoding: "utf8" }).trim();
    if (/^[\w/]+$/.test(tty) && !/^\?+$/.test(tty)) return tty.startsWith("/") ? tty : `/dev/${tty}`;
  } catch {}
  return "/dev/tty";
}

function reportUnix(make) {
  const claude = claudeOf(ancestorsUnix());
  const text = claude && make(claude);
  if (!text) return claude ? "skipped" : "no-claude";
  const fd = openSync(terminalOf(claude.pid), constants.O_WRONLY | (constants.O_NOCTTY ?? 0));
  try { writeSync(fd, text); } finally { closeSync(fd); }
  return "reported";
}

// On Windows Claude starts hooks in a hidden console of their own, so writing to CONOUT$ reaches
// nothing. One PowerShell run lists the hook's ancestors (Node can't see past its parent), takes
// the report back, attaches to Claude's console and writes it there.
const ATTACH = `Add-Type -Namespace NebulaResume -Name Console -MemberDefinition @'
[DllImport("kernel32.dll")] static extern bool FreeConsole();
[DllImport("kernel32.dll")] static extern bool AttachConsole(int pid);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);
[DllImport("kernel32.dll")] static extern bool WriteFile(IntPtr h, byte[] b, int n, out int written, IntPtr o);
[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
public static bool Write(int pid, string text) {
  FreeConsole();
  if (!AttachConsole(pid)) return false;
  IntPtr h = CreateFileW("CONOUT$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
  int n; byte[] b = System.Text.Encoding.UTF8.GetBytes(text);
  bool ok = h != new IntPtr(-1) && WriteFile(h, b, b.Length, out n, IntPtr.Zero);
  CloseHandle(h); FreeConsole();
  return ok;
}
'@`;
export function windowsScript(start) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$t = @{}; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine | ForEach-Object { $t[[int]$_.ProcessId] = $_ }",
    `$id = ${Number(start)}`,
    "for ($i = 0; $i -lt 8 -and $t.ContainsKey($id); $i++) { $p = $t[$id]; [Console]::Out.WriteLine(\"$($p.ProcessId)`t$($p.Name)`t$($p.CommandLine)\"); $id = [int]$p.ParentProcessId }",
    "[Console]::Out.WriteLine('--'); [Console]::Out.Flush()",
    "$line = [Console]::In.ReadLine()",
    "if ($line) { $target, $text = $line.Split(\"`t\", 2); " + ATTACH + "\n  if ([NebulaResume.Console]::Write([int]$target, $text)) { exit 0 } else { exit 3 } }",
  ].join("\n");
}

function reportWindows(make) {
  return new Promise((done) => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand",
      Buffer.from(windowsScript(process.ppid), "utf16le").toString("base64")], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const timer = setTimeout(() => ps.kill(), 12000);
    ps.stdin.on("error", () => {});
    let out = "", answered = false, result = "no-claude";
    ps.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
      if (answered || !/^--\r?$/m.test(out)) return;
      answered = true;
      const chain = out.split(/\r?\n/).slice(0, out.split(/\r?\n/).findIndex((l) => l === "--")).map((l) => {
        const [pid, name, line = ""] = l.split("\t");
        return { pid: Number(pid), name, args: line.split(/\s+/).filter(Boolean) };
      });
      const claude = claudeOf(chain);
      const text = claude && make(claude);
      result = text ? "reported" : claude ? "skipped" : "no-claude";
      ps.stdin.end(text ? `${claude.pid}\t${text}\n` : "\n");
    });
    ps.on("error", () => { result = "no-powershell"; });
    ps.on("close", (code) => { clearTimeout(timer); done(result === "reported" && code !== 0 ? `failed (${code})` : result); });
  });
}

export async function report(input, env = process.env) {
  const token = env[TOKEN_ENV];
  if (!validToken(token)) return "no-token";
  const argv = resumeArgv(input?.session_id);
  if (!argv) return "no-session";
  const cwd = absolute(input?.cwd) ? input.cwd : undefined;
  const make = (claude) => (printMode(claude.args) ? null : sequence({ pid: claude.pid, time: Math.floor(Date.now() / 1000), argv, cwd }, token));
  return process.platform === "win32" ? reportWindows(make) : reportUnix(make);
}

// ~/.claude/settings.json with this hook on SessionStart once (an older entry of it replaced).
const mine = (h) => String(h?.command ?? "").includes(INSTALLED_NAME);
export function withoutHook(settings) {
  const out = structuredClone(settings ?? {});
  const start = out.hooks?.SessionStart;
  if (Array.isArray(start)) {
    const kept = start.map((m) => ({ ...m, hooks: (m.hooks ?? []).filter((h) => !mine(h)) })).filter((m) => m.hooks.length);
    if (kept.length) out.hooks.SessionStart = kept;
    else delete out.hooks.SessionStart;
    if (!Object.keys(out.hooks).length) delete out.hooks;
  }
  return out;
}
export function withHook(settings, command) {
  const out = withoutHook(settings);
  out.hooks ??= {};
  out.hooks.SessionStart = [...(out.hooks.SessionStart ?? []), { hooks: [{ type: "command", command, timeout: 20 }] }];
  return out;
}

const claudeDir = (home) => process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");
function readSettings(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
}

function install(home = homedir()) {
  const target = join(claudeDir(home), "hooks", INSTALLED_NAME);
  mkdirSync(join(claudeDir(home), "hooks"), { recursive: true });
  copyFileSync(fileURLToPath(import.meta.url), target);
  const file = join(claudeDir(home), "settings.json");
  // Forward slashes: the same command runs in sh, Git Bash, cmd and PowerShell.
  writeFileSync(file, `${JSON.stringify(withHook(readSettings(file), `node "${target.replace(/\\/g, "/")}"`), null, 2)}\n`);
  console.log(`Copied to ${target}; SessionStart hook added to ${file}. New Claude sessions report themselves.`);
}

function uninstall(home = homedir()) {
  const file = join(claudeDir(home), "settings.json");
  writeFileSync(file, `${JSON.stringify(withoutHook(readSettings(file)), null, 2)}\n`);
  rmSync(join(claudeDir(home), "hooks", INSTALLED_NAME), { force: true });
  console.log(`Removed from ${file}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const what = process.argv[2];
  if (what === "install") install();
  else if (what === "uninstall") uninstall();
  else {
    // As the hook: the session's JSON on stdin. Whatever goes wrong, Claude starts as usual.
    let result;
    try { result = await report(JSON.parse(readFileSync(0, "utf8") || "{}")); } catch (e) { result = `error: ${e?.message ?? e}`; }
    if (process.env.NEBULA_RESUME_DEBUG) process.stderr.write(`claude-resume: ${result}\n`);
  }
}
