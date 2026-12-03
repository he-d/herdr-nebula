import { View, div, image, svg } from "gpui-kit";
import { fileAppearance, gitStatus, stageState, statusColor } from "./appearance.js";
import { diffRows, splitRows, SPLIT_MIN } from "./diff.js";
import { parseStatus } from "./status.js";
import { prUrl } from "./pr.js";
import GitGraph from "./graph/main.js";
import { perform } from "./graph/act.js";
import { discardDetail } from "./graph/git.js";
import { takeFocus, leave, fade, step } from "./section.js";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, props, run, shared, setShared, layout, window, openOverlay, nextCommand } from "herdr";

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const DISCARD = "nebula-changes.discard";
// Kanagawa's surimiOrange for Fetch: the theme has no orange of its own (no ANSI slot).
const ORANGE = "#ffa066";
// A web page in the default browser; only http(s).
function openUrl(url) {
  if (!/^https?:\/\//i.test(url)) return;
  const p = window()?.platform;
  (p === "windows" ? exec("rundll32.exe", ["url.dll,FileProtocolHandler", url]) : p === "macos" ? exec("open", [url]) : exec("xdg-open", [url])).catch(() => {});
}
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;

export default class Changes extends View {
  init(_props, cx) {
    // One mod, two views: props {view: "graph"} is the commit graph (graph/), and the
    // graph's menus and dialogs come back here with props.role.
    if (props()?.view === "graph" || props()?.role) { this.graph = new GitGraph(); this.graph.init(_props, cx); return; }
    this.files = []; this.rows = []; this.diffWidth = 0; this.message = ""; this.handle = cx.focus_handle();
    this.listScroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Commit message (c)" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.branchInput = InputState.new({ placeholder: "New branch name" });
    // The file list's height, dragged by the edge above the diff; null fits the files.
    this.listH = shared("nebula-changes.list") ?? null;
    this.branchInput.on("submit", (_e, cx) => this.createBranch(cx));
    this.branchInput.on("focus", (_e, cx) => { this.branchTyping = true; cx.notify(); });
    this.branchInput.on("blur", (_e, cx) => { this.branchTyping = false; cx.notify(); });
    this.refresh(cx);
    // Changes on disk come through the folder watch at once; this catches what it misses. Hidden,
    // nothing is read until the view shows again.
    cx.timer.every(5000, (cx) => this.poll(cx));
    // The discard confirm (nebula-dialog) answers with `nebula-changes.discard`.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "discard") await this.discardConfirmed();
        cx.notify();
      }
    });
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched === root) this.poll(cx);
        }
      } catch { this.watched = null; }
    });
  }

  // Whether this view is on screen: the window is visible and the side panel is open on Changes
  // (not on the graph). Outside this layout's panel it counts as shown.
  shown() {
    if (window()?.visible === false) return false;
    const node = (n, id) => n?.id === id ? n : (n?.children ?? []).reduce((hit, c) => hit ?? node(c, id), null);
    const root = layout(), panel = node(root, "panel");
    if (!panel) return true;
    return !panel.hidden && node(root, "panel-body")?.active === "changes" && node(root, "changes")?.active !== "git-graph";
  }

  // The timer and the folder watch: a refresh now while shown, else one when the view shows again.
  poll(cx) {
    if (this.shown()) this.refresh(cx);
    else this.stale = true;
  }

  // One look at the repository. Every git call is a process start, and on some machines (Windows
  // with a virus scanner) each takes from a fifth of a second to over a second, so a refresh is
  // three calls side by side, and the repository's root is only asked for again when the folder
  // changes. A refresh asked for while one runs follows right
  // after it; one that read the repository before a stage, unstage or discard finished is thrown
  // away for a fresh one, so it can't undo what the boxes already show.
  refresh(cx) {
    if (this.busy) return; // the action refreshes when it is done
    if (this.loading) { this.again = true; return; }
    const { cwd, on } = location(), context = key();
    if (context !== this.context) {
      this.context = context; this.root = null; this.files = []; this.open = null; this.sync = null;
      this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.watched = null; this.closed = false; this.limited = false; this.branches = null;
    }
    if (!cwd) return;
    this.loading = true; this.again = false;
    const acted = this.acted ?? 0;
    cx.spawn(async (cx) => {
      try {
        let root = this.root;
        if (!root) {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
          if (key() !== context) return;
          if (top.code !== 0) { this.root = null; this.files = []; this.sync = null; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
          root = top.stdout.trim();
        }
        const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        // Three processes side by side: the status with branch, upstream and stashes (status.js),
        // the line counts, and the shown file's diff, as the file was a moment ago.
        const shown = this.open && this.root === root && this.files.find((f) => f.path === this.open);
        const early = shown && !shown.fresh && this.hasHead ? this.diffOf(shown.path, root, on, true).catch(() => null) : null;
        const [result, numstat] = await Promise.all([
          git(["status", "--porcelain=v2", "--branch", "--show-stash", "-z", "--no-renames", "--untracked-files=all"]),
          git(["diff", "HEAD", "--numstat", "-z", "--no-renames"]),
        ]);
        if (result.code !== 0) throw new Error(result.stderr);
        const st = parseStatus(result.stdout), hasHead = st.head !== null;
        const stats = {};
        // Before the first commit there is no HEAD to diff against: staged and unstaged apart.
        const results = hasHead ? [numstat] : await Promise.all([git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), git(["diff", "--numstat", "-z", "--no-renames"])]);
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const sync = { branch: st.branch ?? "detached HEAD", upstream: st.upstream, behind: st.behind, ahead: st.ahead, stashes: st.stashes };
        const files = [];
        for (const { xy, path } of st.entries.slice(0, 1000)) {
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, xy, status: gitStatus(xy), fresh: xy === "??", ...stageState(xy), ...stat });
        }
        if (key() !== context) return;
        if ((this.acted ?? 0) !== acted) { this.again = true; return; }
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files;
        // What a discard dialog checks is still so when it runs (graph/execute.js).
        this.head = st.head; this.current = st.branch; this.sync = sync; this.limited = st.entries.length > 1000; this.error = null;
        this.watch(root, cx);
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); }
        // The first file's diff shows until you pick another.
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          // The diff read alongside the status is used when it is for the same file and still fits.
          const fits = early && shown.path === this.open && hasHead && !files.find((f) => f.path === this.open)?.fresh;
          try { await this.load(this.open, context, fits ? early : null); }
          catch { if (key() === context) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (key() === context) this.error = String(e); }
      finally {
        this.loading = false;
        if (this.again) this.refresh(cx);
        cx.notify();
      }
    });
  }

  // One file's diff against HEAD (or the index before the first commit); the path is literal.
  diffOf(path, root, on, hasHead) {
    return exec("git", ["--literal-pathspecs", ...READ, "diff", ...(hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path], { cwd: root, on });
  }

  // `early`: that diff, already asked for alongside the status.
  async load(path, context, early = null) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        file.add = countLines(text);
        lines = [`@@ -0,0 +1,${file.add} @@`, ...text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500).map(l => `+${l}`)];
      }
    } else {
      const r = (early ? await early : null) ?? await this.diffOf(path, root, on, this.hasHead);
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (key() === context && this.open === path) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    this.diffWidth = Math.max(300, ...lines.map(line => line.length * 7 + 50));
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path; this.setLines([]); this.note = null;
    this.closed = !this.open;
    const context = this.context;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, context); }
      catch (e) { if (key() === context && this.open === path) this.note = `Cannot preview this diff (too large or unreadable): ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  // Esc leaves the commit message, then the panel. Unless a field (commit message, new branch)
  // has the keys: j/k, arrows, g/G move through the files; on the shown file, space stages or
  // unstages it and r discards its changes (after the confirm); c goes to the commit message.
  onKey(e, cx) {
    const k = e.keystroke, file = this.files.find((f) => f.path === this.open);
    if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.notify(); }
    else if (e.key === "escape") leave();
    else if (this.typing || this.branchTyping) return;
    else if (k === "space" && file) this.toggleStage(file, cx);
    else if (k === "r" && file) this.discard(file);
    // After the key is done, or its "c" would land in the field.
    else if (k === "c" && this.root) cx.spawn(async (cx) => { await cx.sleep(30); this.input.focus(); cx.notify(); });
    else {
      const next = step(e, this.files.map((f) => f.path), this.open);
      if (next === null) return;
      this.select(next, cx);
    }
    cx.stop_propagation();
  }

  // The file whose diff shows; the list scrolls to keep it in view.
  select(path, cx) {
    if (path !== this.open) this.pick(path, cx);
    const at = this.files.findIndex((f) => f.path === path);
    if (at >= 0) this.listScroll?.scroll_to_item(at);
  }

  // The staged files, as git commits them; with nothing staged, every change.
  commit(cx) {
    if (!this.message.trim()) return;
    const message = this.message.trim();
    const steps = this.files.some((f) => f.staged) ? [["commit", "-m", message]] : [["add", "-A"], ["commit", "-m", message]];
    this.git(cx, "Commit", steps, () => { this.message = ""; this.input.set_value(""); });
  }

  // One file's box: stages what is left of it, or unstages it once it is fully staged. Before the
  // first commit there is no HEAD to restore the index from, so unstaging takes it out of the index.
  // Paths are literal: a file named like a pathspec (":x", "*.js") is only that file.
  // The box shows the new state at once; the refresh after git confirms it (or corrects it).
  toggleStage(file, cx) {
    if (!this.root || this.context !== key()) return;
    const path = file.path, stage = file.unstaged;
    Object.assign(file, stage ? { staged: true, unstaged: false, conflict: false } : { staged: false, unstaged: true });
    if (stage) this.git(cx, "Stage", [["--literal-pathspecs", "add", "-A", "--", path]], null, { queue: true });
    else this.git(cx, "Unstage", [this.hasHead ? ["--literal-pathspecs", "restore", "--staged", "--", path] : ["--literal-pathspecs", "rm", "--cached", "-q", "--", path]], null, { queue: true });
  }

  // Every change to one file, staged or not, after a red confirm. The confirm is nebula-dialog, a
  // mod of its own: a dialog of this same mod over the panel never got the keyboard. It underlines
  // D and C (d discards, c or Esc cancels, Enter discards), gives the keyboard back here, and
  // answers with `nebula-changes.discard`; what to discard waits in shared state until then.
  // Conflicts are resolved, not discarded.
  discard(file) {
    if (!this.root || this.busy || file.conflict) return;
    const action = { type: "discard", path: file.path, xy: file.xy, hasHead: this.hasHead };
    setShared(DISCARD, { action, ctx: { root: this.root, on: this.on, head: this.head, current: this.current } });
    openOverlay({ mod: "nebula-dialog", kind: "dialog", frame: "none", width: 440, height: 190, props: {
      mode: "confirm", title: "Discard changes", detail: discardDetail(action), confirm: "Discard", danger: true,
      keys: { confirm: "d", cancel: "c" }, returnTo: "changes", command: { name: "nebula-changes.discard", args: {} } } });
  }

  // The confirm said yes: git runs it (graph/execute.js: refuses if HEAD or the branch moved since),
  // a toast says how it went, and the list refreshes (nebula-changes.graph.changed).
  async discardConfirmed() {
    const job = shared(DISCARD);
    setShared(DISCARD, null);
    if (job?.action?.type === "discard") await perform(job.action, {}, job.ctx);
  }

  stageAll(cx) {
    if (!this.root || this.context !== key()) return;
    for (const f of this.files) Object.assign(f, { staged: true, unstaged: false, conflict: false });
    this.git(cx, "Stage all", [["add", "-A"]], null, { queue: true });
  }

  unstageAll(cx) {
    if (!this.root || this.context !== key()) return;
    for (const f of this.files) if (f.staged) Object.assign(f, { staged: false, unstaged: true });
    this.git(cx, "Unstage all", [this.hasHead ? ["restore", "--staged", "--", "."] : ["rm", "--cached", "-r", "-q", "--", "."]], null, { queue: true });
  }

  // Runs git commands in order for one button; the first failure stops the rest and shows in the
  // note. Staging (`queue`) waits its turn behind what runs, so space, j, space in quick
  // succession all count; any other button is ignored while something runs. Each action makes
  // a refresh that is still reading the repository throw its result away (`acted`).
  git(cx, name, steps, done, { queue = false } = {}) {
    if (!this.root || this.context !== key() || (this.busy && !queue)) return;
    const root = this.root, on = this.on, context = this.context, previous = this.queue ?? Promise.resolve();
    let release;
    const mine = this.queue = new Promise((resolve) => { release = resolve; });
    this.busy = name; this.note = null; this.acted = (this.acted ?? 0) + 1;
    cx.spawn(async (cx) => {
      await previous;
      this.busy = name;
      try {
        for (const args of steps) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (key() === context) done?.();
      } catch (e) { if (key() === context) this.note = `${name} failed: ${e.message ?? e}`; }
      finally {
        this.acted = (this.acted ?? 0) + 1;
        release();
        if (this.queue === mine) { this.queue = null; this.busy = false; this.refresh(cx); }
        cx.notify();
      }
    });
    cx.notify();
  }

  push(cx) {
    const s = this.sync;
    this.git(cx, "Push", [s?.upstream ? ["push"] : ["push", "-u", "origin", "HEAD"]]);
  }

  // Create PR: pushes what isn't pushed yet (setting the upstream when there is none), then opens
  // the "create pull request" page of origin's host (GitHub or Azure DevOps, pr.js) for this
  // branch, where title, reviewers and work items are filled in. Not from the default branch.
  createPr(cx) {
    const branch = this.current, s = this.sync;
    if (!this.root || !branch || this.busy) return;
    const root = this.root, on = this.on, context = this.context;
    cx.spawn(async (cx) => {
      const git = (args) => exec("git", args, { cwd: root, on }).catch(() => null);
      const [remote, head] = await Promise.all([git(["remote", "get-url", "origin"]), git(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"])]);
      if (key() !== context) return;
      const url = remote?.code === 0 ? prUrl(remote.stdout.trim(), branch) : null;
      const main = head?.code === 0 ? head.stdout.trim().replace(/^origin\//, "") : null;
      if (!url) this.note = "Create PR needs an origin on GitHub or Azure DevOps";
      else if (branch === main) this.note = `You are on ${main}, the default branch: make a branch for the pull request first`;
      else if (s?.upstream && !s.ahead) openUrl(url);
      else this.git(cx, "PR", [s?.upstream ? ["push"] : ["push", "-u", "origin", "HEAD"]], () => openUrl(url));
      cx.notify();
    });
  }

  // Local branches, then remote-only ones by short name (`git switch` creates the tracking branch).
  toggleBranches(cx) {
    if (this.branches) { this.branches = null; this.naming = false; cx.notify(); return; }
    if (!this.root) return;
    const root = this.root, on = this.on, context = this.context;
    this.branches = [];
    cx.spawn(async (cx) => {
      const r = await exec("git", [...READ, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes"], { cwd: root, on });
      if (key() !== context || !this.branches) return;
      const names = [];
      for (const ref of r.stdout.split("\n").filter(Boolean)) {
        const name = ref.startsWith("refs/heads/") ? ref.slice(11) : ref.split("/").slice(3).join("/");
        if (name && name !== "HEAD" && !names.includes(name)) names.push(name);
      }
      this.branches = names.length ? names : null;
      if (r.code !== 0) this.note = `Branches failed: ${r.stderr.trim()}`;
      cx.notify();
    });
    cx.notify();
  }

  // Branches from HEAD and switches to it; uncommitted changes come along.
  createBranch(cx) {
    const name = this.branchInput.value().trim();
    if (!name) return;
    if (/\s/.test(name) || name.startsWith("-")) { this.note = "Branch name can't have spaces or start with -"; cx.notify(); return; }
    this.branches = null; this.naming = false;
    this.git(cx, "Branch", [["switch", "-c", name]], () => this.branchInput.set_value(""));
  }

  switchTo(name, cx) {
    this.branches = null;
    this.git(cx, "Switch", [["switch", name]], () => { this.open = null; this.closed = false; this.setLines([]); });
  }

  branchList(t) {
    const current = this.sync?.branch;
    return v_flex().id("branch-list").flex_none().max_h(220).overflow_y_scrollbar().py(4).border_b(1).border_color(t.border).bg(t.chrome)
      .child(this.naming
        ? h_flex().h(30).flex_none().px(10).gap(6).items_center()
          .child(div().id("new-branch-name").flex_1().min_w(0).h(24).px(8).flex().items_center().border_1().border_color(t.accent).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.branchInput).h_full().text_size(12).text_color(t.foreground)))
          .child(div().id("new-branch-create").h(24).px(10).flex().items_center().bg(t.accent).text_color(t.background).text_size(12).cursor_pointer().on_click((_e, cx) => this.createBranch(cx)).child("Create"))
        : h_flex().id("new-branch").h(26).flex_none().px(12).gap(8).items_center().text_size(12).text_color(t.accent).cursor_pointer()
          .hover((s) => s.bg(t.foreground + "14")).on_click((_e, cx) => { this.naming = true; this.branchInput.focus(); cx.notify(); })
          .child(div().w(10).flex_none().child("+")).child("New branch…"))
      .when(!this.branches.length, (e) => e.child(div().px(12).py(4).text_size(12).text_color(t.dim).child("Loading branches…")))
      .children(this.branches.map((name) => h_flex().id(`branch-${name}`).h(26).flex_none().px(12).gap(8).items_center().text_size(12)
        .text_color(name === current ? t.accent : t.foreground)
        .when(name !== current && !this.busy, (e) => e.cursor_pointer().hover((s) => s.bg(t.foreground + "14")).on_click((_e, cx) => this.switchTo(name, cx)))
        .child(div().w(10).flex_none().child(name === current ? "•" : ""))
        .child(div().flex_1().min_w(0).truncate().child(name))));
  }

  // A sync row button: its icon in its own Kanagawa colour (`tint`), dimmed while it can't run; a
  // count (behind/ahead) tints the button too. Hover tints it lightly.
  syncButton(t, name, icon, tip, onClick, { enabled = true, count = 0, arrow = "", tint = t.foreground } = {}) {
    const on = enabled && Boolean(this.root) && !this.busy;
    return h_flex().id(`git-${name}`).h(28).px(7).gap(4).items_center().flex_none().rounded(6).border_1().border_color(t.background)
      .bg(count > 0 ? tint + "1f" : t.foreground + "0a")
      .tooltip(tip).accessibility_label(count > 0 ? `${tip}, ${count} ${arrow === "↓" ? "behind" : "ahead"}` : tip)
      .when(on, (e) => e.cursor_pointer().hover((s) => s.bg(tint + "24").border_color(tint + "66")).on_click((_e, cx) => onClick(cx)))
      .when(!on, (e) => e.opacity(0.45))
      .child(svg(`mods/nebula-changes/${icon}.svg`).size(14).text_color(tint))
      .when(count > 0, (e) => e.child(div().text_size(11).font_semibold().text_color(tint).child(`${arrow}${count}`)))
      .when(this.busy === name, (e) => e.child(div().text_size(11).text_color(t.muted).child("…")));
  }

  syncRow(t) {
    const s = this.sync;
    return h_flex().h(40).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border)
      .child(h_flex().id("git-branch").flex_1().min_w(0).h(28).gap(6).items_center().cursor_pointer().tooltip("Switch branch")
        .text_color(this.branches ? t.foreground : t.muted).hover((st) => st.text_color(t.foreground))
        .when(!this.busy, (e) => e.on_click((_e, cx) => this.toggleBranches(cx)))
        .child(svg("mods/nebula-changes/branch.svg").size(14).flex_none().text_color(t.muted))
        .child(div().min_w(0).truncate().text_size(12).child(s ? `${s.branch}${s.upstream ? "" : " · no upstream"}` : ""))
        .child(svg("mods/nebula-changes/chevron-down.svg").size(12).flex_none().text_color(t.muted)))
      .child(this.syncButton(t, "Fetch", "fetch", "Fetch from remote", (cx) => this.git(cx, "Fetch", [["fetch", "--prune"]]), { tint: ORANGE }))
      .child(this.syncButton(t, "Pull", "pull", "Pull (fast-forward only)", (cx) => this.git(cx, "Pull", [["pull", "--ff-only"]]), { enabled: Boolean(s?.upstream), count: s?.behind, arrow: "↓", tint: t.ansi4 }))
      .child(this.syncButton(t, "Push", "push", s?.upstream ? "Push commits" : "Push and set upstream to origin", (cx) => this.push(cx), { enabled: s?.branch !== "detached HEAD", count: s?.ahead, arrow: "↑", tint: t.ansi10 }))
      .child(this.syncButton(t, "PR", "pr", "Create pull request: pushes first, then opens the form on GitHub or Azure DevOps", (cx) => this.createPr(cx), { enabled: Boolean(this.current), tint: t.ansi5 }))
      .child(this.syncButton(t, "Stage all", "stage", "Stage all changes", (cx) => this.stageAll(cx), { enabled: this.files.some((f) => f.unstaged), tint: t.ansi14 }))
      .child(this.syncButton(t, "Unstage all", "unstage", "Unstage all", (cx) => this.unstageAll(cx), { enabled: this.files.some((f) => f.staged), tint: t.ansi14 }))
      .child(this.syncButton(t, "Stash", "stash", "Stash all changes", (cx) => this.git(cx, "Stash", [["stash", "push", "-u"]]), { enabled: this.files.length > 0, tint: t.ansi11 }))
      .child(this.syncButton(t, "Pop", "unstash", s?.stashes ? `Pop latest stash (${s.stashes} saved)` : "Pop stash (none saved)", (cx) => this.git(cx, "Pop", [["stash", "pop"]]), { enabled: Boolean(s?.stashes), tint: t.ansi11 }));
  }

  // A file's stage box, in Stage all's aqua: empty (not staged), a dash (partly staged), a check (staged). It takes its
  // own press, so clicking it doesn't also open the file's diff.
  stageBox(f, t) {
    const mark = f.staged ? (f.unstaged ? "partial" : "staged") : null, on = Boolean(this.root);
    const tip = (f.conflict ? "Mark as resolved (stage)" : !f.unstaged ? "Unstage" : f.staged ? "Stage the rest (partly staged)" : "Stage") + " · space";
    return div().id(`stage-${f.path}`).size(16).flex_none().flex().items_center().justify_center().rounded(4).border_1()
      .border_color(mark ? t.ansi14 : t.foreground + "40").text_color(t.ansi14).tooltip(tip).accessibility_label(tip)
      .when(Boolean(mark), (e) => e.bg(t.ansi14 + "26").child(svg(`mods/nebula-changes/${mark}.svg`).size(12)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .when(on, (e) => e.cursor_pointer().hover((s) => s.border_color(t.ansi14)).on_click((_e, cx) => { cx.stop_propagation(); this.toggleStage(f, cx); }))
      .when(!on, (e) => e.opacity(0.45));
  }

  // The row's last 20px: a discard button while the row is hovered or open, so the numbers don't move.
  discardSlot(f, t) {
    const shown = !f.conflict && (this.overRow === f.path || this.open === f.path) && Boolean(this.root) && !this.busy;
    return div().w(20).h(20).flex_none().flex().items_center().justify_center()
      .when(shown, (e) => e.child(div().id(`discard-${f.path}`).p(3).rounded(4).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.ansi1).bg(t.foreground + "14")).tooltip(f.xy === "??" ? "Delete this untracked file · r" : "Discard changes · r")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.discard(f); })
        .child(svg("mods/nebula-changes/graph/icons/revert.svg").size(14))));
  }

  // Wrapped rows grow to fit their text; unwrapped ones stay one 20px line.
  diffRow({ kind, number, text }, t, wrap) {
    const line = (el) => wrap ? el.min_h(20).whitespace_normal() : el.h(20).truncate();
    if (kind === "@") return line(div().w_full().px(12).flex_none().bg(t.raised).text_color(t.dim)).child(text);
    return h_flex().w_full().when(wrap, (e) => e.min_h(20).items_start()).when(!wrap, (e) => e.h(20)).flex_none().gap(10).when(kind === "+", (e) => e.bg(t.ansi2 + "18")).when(kind === "-", (e) => e.bg(t.ansi1 + "18"))
      .child(div().w(30).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(line(div().flex_1().min_w(0)).text_color(kind === "+" ? t.ansi2 : kind === "-" ? t.ansi1 : t.foreground).child(text));
  }

  // Side by side: removed lines on the left, added ones on the right, context on both, a blank side
  // faintly shaded. Unwrapped, each side cuts its own long lines; wrapped, the taller side sets the
  // row's height. Hunk headers and git's notes span both sides.
  splitRow(pair, t, wrap) {
    if (!("left" in pair)) return this.diffRow(pair, t, wrap);
    const line = (el) => wrap ? el.min_h(20).whitespace_normal() : el.h(20).truncate();
    const side = (cell) => h_flex().flex_1().min_w(0).gap(8).when(wrap, (e) => e.items_start()).when(!wrap, (e) => e.h(20))
      .when(cell?.kind === "+", (e) => e.bg(t.ansi2 + "18")).when(cell?.kind === "-", (e) => e.bg(t.ansi1 + "18")).when(!cell, (e) => e.bg(t.foreground + "06"))
      .child(div().w(30).flex_none().text_right().text_color(t.dim).child(cell ? String(cell.number) : ""))
      .child(line(div().flex_1().min_w(0)).text_color(cell?.kind === "+" ? t.ansi2 : cell?.kind === "-" ? t.ansi1 : t.foreground).child(cell?.text ?? ""));
    return h_flex().w_full().flex_none().items_stretch().when(wrap, (e) => e.min_h(20)).when(!wrap, (e) => e.h(20))
      .child(side(pair.left)).child(div().w(1).flex_none().bg(t.border)).child(side(pair.right));
  }

  // Pointer moves come in window units; element sizes are units times the zoom.
  moveDrag(e, cx) {
    const d = this.drag;
    if (!d) return;
    // Leaves the diff at least 120 of the body's height.
    this.listH = Math.max(44, Math.min((this.bodyH ?? 800) - 120, d.from + (e.position.y - d.y) / (settings().zoom ?? 1)));
    d.moved = true;
    cx.notify();
  }

  endDrag(cx) {
    if (!this.drag) return;
    if (this.drag.moved) setShared("nebula-changes.list", this.listH);
    this.drag = null;
    cx.notify();
  }

  render(cx) {
    if (this.graph) return this.graph.render(cx);
    if (key() !== this.context) this.refresh(cx);
    if (this.stale && this.shown()) { this.stale = false; this.refresh(cx); }
    // The graph's dialogs (a discard) say when they changed the repository.
    const changed = shared("nebula-changes.graph.changed") ?? null;
    if (changed !== (this.graphChanged ?? null)) { this.graphChanged = changed; this.refresh(cx); }
    // alt-g (keys.json) asks for the keyboard, and again closes the panel; Esc gives it back to the terminal.
    takeFocus(this, "changes", cx, () => this.handle.focus(), () => this.handle.is_focused() || this.typing || this.branchTyping);
    const t = theme(), add =this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const enabled = Boolean(this.message.trim() && this.root && !this.busy);
    const wrap = shared("nebula-changes.wrap") === true, graph = props()?.graph;
    // Split asks for two sides; they show only while the diff area is wide enough (this.wide, from
    // its size), else the diff stays in one column until the panel is dragged wider.
    const split = shared("nebula-changes.split") === true, sideBySide = split && this.wide === true;
    if (sideBySide && this.pairsOf !== this.rows) { this.pairs = splitRows(this.rows); this.pairsOf = this.rows; }
    const splitTip = !split ? `Show the diff side by side (when it is at least ${SPLIT_MIN}px wide)`
      : sideBySide ? "Side by side; click for one column"
      : `Side by side needs the diff ${SPLIT_MIN}px wide: drag the panel wider. One column until then.`;
    const listH = this.listH ?? Math.min(200, Math.max(44, this.files.length * 28 + 12));
    const headButton = (id, label, on, onClick, icon, tip) => h_flex().id(id).h(22).px(7).gap(5).flex_none().items_center().border_1().cursor_pointer().text_size(11)
      .border_color(on ? t.accent : t.border).text_color(on ? t.accent : t.muted).hover((s) => s.text_color(t.foreground)).on_click(onClick)
      .when(Boolean(tip), (e) => e.tooltip(tip))
      .when(Boolean(icon), (e) => e.child(svg(icon).size(12))).child(label);
    return fade(v_flex().id("changes").track_focus(this.handle), this.typing || this.branchTyping)
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_mouse_move((e, cx) => this.moveDrag(e, cx))
      .on_mouse_up("left", (_e, cx) => this.endDrag(cx))
      .on_hover((hovered, cx) => { if (!hovered) this.endDrag(cx); })
      .on_key_down((e, cx) => this.onKey(e, cx))
      // Graph sits where the graph's back button does, so the two toggle in place.
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(graph), (e) => e.child(headButton("changes-graph", "Graph", false, () => run("layout.select", { stack: "changes", child: graph }), "mods/nebula-changes/graph.svg", "Show the commit graph")))
        .child(headButton("changes-wrap", "Wrap", wrap, () => setShared("nebula-changes.wrap", !wrap), null, wrap ? "Long diff lines wrap; click to keep them on one line" : "Wrap long diff lines instead of cutting them off"))
        .child(headButton("changes-split-view", "Split", split, () => setShared("nebula-changes.split", !split), null, splitTip))
        .child(div().text_size(11).text_color(t.muted).child("CHANGES"))
        .child(div().px(5).py(1).rounded(6).text_size(10).text_color(t.muted).child(`${this.files.length} files`))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.ansi2).child(`+${add}`)).child(div().text_size(11).text_color(t.ansi1).child(`−${del}`)))
      .when(Boolean(this.root), (e) => e.child(this.syncRow(t)))
      .when(Boolean(this.root && this.branches), (e) => e.child(this.branchList(t)))
      .child(v_flex().id("changes-body").flex_1().min_h(0).p(8).on_size_change((size) => { this.bodyH = size.height / (settings().zoom ?? 1); })
        .child(v_flex().id("changes-list").flex_none().h(listH).overflow_y_scrollbar().track_scroll(this.listScroll).p(6).rounded(6).bg(t.chrome).children(this.files.map((f) => {
          const parts = f.path.split("/"), name = parts.pop();
          return h_flex().id(`change-${f.path}`).h(28).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer().relative().when(this.open === f.path, (e) => e.bg(t.foreground + "2e")).hover((s) => s.bg(this.open === f.path ? t.foreground + "2e" : t.foreground + "14")).on_click((_e, cx) => this.pick(f.path, cx))
            .when(this.open === f.path, (e) => e.child(div().absolute().left_0().top_0().bottom_0().w(2).bg(t.accent)))
            .child(this.stageBox(f, t))
            .child(div().w(14).text_size(11).text_color(statusColor(f.status, t)).child(f.status))
            .child(image(`mods/nebula-changes/icons/${fileAppearance(name).icon}.svg`).size(16).flex_none())
            .child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(parts.length ? parts.join("/") + "/" : "")).child(div().max_w(260).min_w(0).truncate().text_color(statusColor(f.status, t)).child(name)))
            .when(f.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${f.add}`))).when(f.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${f.del}`)))
            .on_hover((hovered, cx) => { const was = this.overRow; this.overRow = hovered ? f.path : was === f.path ? null : was; if (was !== this.overRow) cx.notify(); })
            .child(this.discardSlot(f, t));
        })).when(!this.files.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder")))))
        .when(this.limited, el => el.child(div().px(12).py(4).text_size(11).text_color(t.dim).child("Showing the first 1,000 changed files")))
        // The gap between list and diff is the drag handle; a double-click fits the list to its files again.
        .child(div().id("changes-split").h(8).flex_none().flex().items_center().cursor_row_resize()
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            if (e.click_count > 1) { this.listH = null; setShared("nebula-changes.list", null); cx.notify(); return; }
            this.drag = { y: e.position.y, from: listH };
          })
          .child(div().w_full().h(1).when(Boolean(this.drag), (e) => e.bg(t.accent)))
          .hover((s) => s.bg(t.border)))
        .child(div().id("changes-diff-container").flex_1().min_h(0).relative().rounded(6).overflow_hidden().font_family(settings().font_family ?? "JetBrains Mono").text_size(11)
          .on_size_change((size, cx) => {
            const wide = size.width / (settings().zoom ?? 1) >= SPLIT_MIN;
            if (wide !== this.wide) { this.wide = wide; cx.notify(); }
          })
          .when(wrap && sideBySide, (e) => e.child(v_flex().id("changes-diff-wrap-split").size_full().overflow_y_scrollbar().children(this.pairs.map((pair) => this.splitRow(pair, t, true)))))
          .when(!wrap && sideBySide, (e) => e.child(div().id("changes-diff-split-box").size_full()
            .child(this.pairs.length ? v_virtual_list("changes-diff-split", this.pairs.length, 20, (i) => String(i),
              (range) => this.pairs.slice(range.start, range.end).map((pair) => this.splitRow(pair, t, false))).size_full() : div()))
            .when(this.pairs.length > 0, (el) => el.child(Scrollbar.vertical("changes-diff-split").viewport_from_layout().absolute().inset_0())))
          .when(wrap && !sideBySide, (e) => e.child(v_flex().id("changes-diff-wrap").size_full().overflow_y_scrollbar().children(this.rows.map((row) => this.diffRow(row, t, true)))))
          .when(!wrap && !sideBySide, (e) => e.child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
            .child(div().w_full().min_w(this.diffWidth).h_full().child(this.rows.length ? v_virtual_list("changes-diff", this.rows.length, 20, (i) => String(i),
              (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, false))).size_full() : div())))
            .when(this.rows.length > 0, el => el.child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0())))
          .when(!this.open && this.files.length > 0, (e) => e.child(div().absolute().top(6).px(12).text_color(t.dim).child("Select a file to view its changes"))))
      )
      .when(Boolean(this.note), (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.ansi1).child(this.note)))
      .child(h_flex().flex_none().p(10).gap(8)
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(6).border_1().border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("commit").h(32).px(14).flex().items_center().rounded(6).bg(enabled ? t.accent : t.foreground + "0a").text_color(enabled ? t.background : t.dim).text_size(12).when(enabled, (e) => e.cursor_pointer()).tooltip(this.files.some((f) => f.staged) ? "Commit the staged files" : "Commit all changes").on_click((_e, cx) => this.commit(cx)).child(this.busy === "Commit" ? "Committing…" : "Commit")));
  }
}
