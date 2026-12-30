#!/usr/bin/env node
// A Claude Code hook that lets Nebula see Claude's own sub-agents. Herdr knows the sub-agents an
// agent starts with `hc run` (terminals of their own); the ones Claude's Agent tool starts run
// inside Claude, where Herdr can't see them. So this labels Claude's terminal (HC_TERMINAL_ID):
// SubagentStart sets `nebula.sub.<agent id>=<start ms>:<agent type>`, SubagentStop takes it off.
// A new, resumed or cleared session (SessionStart) drops any left over, and Stop drops those past
// what Claude still lists as running in the background (an interrupted turn may not stop them all).
// The agents' universe (mods/nebula-agents) draws each label as a planet round Claude's star.
// Outside a Herdr terminal (no HC_TERMINAL_ID) it does nothing. It never prints.
//
//   node hooks/claude-subagents.mjs install     copy it to ~/.claude/hooks and add it to ~/.claude/settings.json
//   node hooks/claude-subagents.mjs uninstall   take it out again
//
// Only Node; the functions it exports are tested in tests/claude-subagents.test.mjs.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIX = "nebula.sub.";
export const INSTALLED_NAME = "nebula-claude-subagents.mjs";
export const EVENTS = ["SubagentStart", "SubagentStop", "SessionStart", "Stop"];
// SessionStart's sources that begin anew; "compact" happens in the middle of a turn.
const FRESH = ["startup", "resume", "clear", "fork"];

const safe = (s, n) => String(s ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, n);
export const validTerminal = (t) => /^[A-Za-z0-9_.-]{1,64}$/.test(String(t ?? ""));
const started = (value) => Number(String(value ?? "").split(":")[0]) || 0;

// Whether an event needs the terminal's labels first (to drop what is left over).
export const needsLabels = (event) =>
  (event?.hook_event_name === "SessionStart" && FRESH.includes(event.source)) ||
  (event?.hook_event_name === "Stop" && Array.isArray(event.background_tasks));

// The `hc label` arguments (key=value, key= removes) for one event, given the terminal's labels
// when needsLabels says so. [] when there is nothing to do.
export function labelChanges(event, labels = {}, now = Date.now()) {
  const name = event?.hook_event_name;
  const id = safe(event?.agent_id, 48);
  const ours = Object.keys(labels ?? {}).filter((k) => k.startsWith(PREFIX));
  if (name === "SubagentStart" && id) return [`${PREFIX}${id}=${now}:${safe(event.agent_type, 40) || "agent"}`];
  if (name === "SubagentStop" && id) return [`${PREFIX}${id}=`];
  if (name === "SessionStart" && FRESH.includes(event.source)) return ours.map((k) => `${k}=`);
  if (name === "Stop" && Array.isArray(event.background_tasks)) {
    const running = event.background_tasks.filter((t) => t?.type === "subagent" || t?.type === "teammate").length;
    // The oldest go first: the newest are the likeliest to be the ones still running.
    const oldest = [...ours].sort((a, b) => started(labels[a]) - started(labels[b]));
    return oldest.slice(0, Math.max(0, ours.length - running)).map((k) => `${k}=`);
  }
  return [];
}

const run = (args) => new Promise((done, fail) =>
  execFile("hc", args, { windowsHide: true, timeout: 8000 }, (e, stdout) => (e ? fail(e) : done(stdout))));

// Does what the event asks on the terminal. `hc`: runs hc with arguments, resolves with its output.
export async function apply(event, env = process.env, hc = run) {
  const terminal = env.HC_TERMINAL_ID;
  if (!validTerminal(terminal)) return "no-terminal";
  if (!EVENTS.includes(event?.hook_event_name)) return "skipped";
  const labels = needsLabels(event) ? JSON.parse(await hc(["get", terminal, "--json"])).labels ?? {} : {};
  const changes = labelChanges(event, labels);
  if (!changes.length) return "nothing";
  await hc(["label", terminal, ...changes]);
  return `labelled ${changes.length}`;
}

// ~/.claude/settings.json with this hook on each of EVENTS once (an older entry of it replaced).
const mine = (h) => String(h?.command ?? "").includes(INSTALLED_NAME);
export function withoutHook(settings) {
  const out = structuredClone(settings ?? {});
  for (const event of EVENTS) {
    const list = out.hooks?.[event];
    if (!Array.isArray(list)) continue;
    const kept = list.map((m) => ({ ...m, hooks: (m.hooks ?? []).filter((h) => !mine(h)) })).filter((m) => m.hooks.length);
    if (kept.length) out.hooks[event] = kept;
    else delete out.hooks[event];
  }
  if (out.hooks && !Object.keys(out.hooks).length) delete out.hooks;
  return out;
}
export function withHook(settings, command) {
  const out = withoutHook(settings);
  out.hooks ??= {};
  for (const event of EVENTS) out.hooks[event] = [...(out.hooks[event] ?? []), { hooks: [{ type: "command", command, timeout: 10 }] }];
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
  console.log(`Copied to ${target}; added to ${EVENTS.join(", ")} in ${file}. Claude sessions started from now on show their sub-agents.`);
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
    // As the hook: the event's JSON on stdin. Whatever goes wrong, Claude goes on as usual.
    let result;
    try { result = await apply(JSON.parse(readFileSync(0, "utf8") || "{}")); } catch (e) { result = `error: ${e?.message ?? e}`; }
    if (process.env.NEBULA_SUBAGENTS_DEBUG) process.stderr.write(`claude-subagents: ${result}\n`);
  }
}
