// A lazy file browser for the focused pane's folder: bounded previews (Markdown rendered or as its
// source), editing for local files, and a fuzzy search over every file below the folder.
import { View, div, svg, image } from "gpui-kit";
import { fileAppearance, folderAppearance, gitStatus, statusColor } from "./appearance.js";
import { v_flex, h_flex, Editor, EditorState, TextView, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, writeTextFile, watchFolder, theme, settings, window, nextCommand, props } from "herdr";
import { takeFocus, leave, fade, step } from "./section.js";
import { copySelection } from "./ui-actions.js";
import { windowsListing } from "./listing.js";
import { lookForEditors, openButton, openDefault, openMenu, openUrl, initMenu, renderMenu } from "./open.js";
import { isMarkdown, frontMatterAsCode, linkTarget } from "./markdown.js";
import { GIT_FILES, GIT_DELETED, SEARCH_LIMIT, windowsWalk, shWalk, parseListing, entries, normal, rank, runs } from "./search.js";

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", mdown: "md", mkd: "md" };
const PER_FOLDER = 500, TOTAL = 5000;
// readTextFile reads up to 1 MiB; bigger files are previewed cut short and never edited.
const PREVIEW_LIMIT = 400000;

// A Markdown file shows rendered (Preview) or as its source (Code). The last choice holds for
// every Markdown file and across restarts; localStorage is shared by this mod's copies.
const VIEW = "markdown-view";
function loadRendered() {
  try { return localStorage.getItem(VIEW) !== "code"; } catch { return true; }
}
function saveRendered(rendered) {
  try { localStorage.setItem(VIEW, rendered ? "preview" : "code"); } catch {}
}

async function directory(path, on) {
  if (!on && window()?.platform === "windows") {
    const r = await exec("powershell", windowsListing(path));
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  }
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ] && [ ! -L "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await exec("sh", ["-c", script, "files", path], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

// Every file below `root` for the search: Git's list in a repository, otherwise a bounded walk.
async function everyFile(root, on) {
  const inside = await exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, on }).catch(() => null);
  let files;
  if (inside?.code === 0 && inside.stdout.trim() === "true") {
    const [all, gone] = await Promise.all([exec("git", GIT_FILES, { cwd: root, on }), exec("git", GIT_DELETED, { cwd: root, on }).catch(() => null)]);
    if (all.code !== 0) throw new Error(all.stderr || "Cannot list this folder");
    files = parseListing(all.stdout, "\0", SEARCH_LIMIT, new Set(gone?.code === 0 ? parseListing(gone.stdout, "\0", Infinity) : []));
  } else {
    const r = !on && window()?.platform === "windows" ? await exec("powershell", windowsWalk(root)) : await exec("sh", [...shWalk(), root], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    files = parseListing(r.stdout, "\n");
  }
  return { list: entries(files), limited: files.length >= SEARCH_LIMIT };
}

export default class Files extends View {
  init(_props, cx) {
    // Opened as Open ▾'s menu (open.js): only that.
    if (props()?.openWith) return initMenu(this, cx);
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    // The keyboard: alt-f (keys.json) asks for it, and again closes the panel. j/k move, Enter or l opens, h closes a folder,
    // e edits the file, v switches a Markdown file between Preview and Code, Esc steps back
    // (editor → preview → tree → terminal).
    this.handle = cx.focus_handle();
    this.cursor = null; this.visible = [];
    // The search in the header: `/` (or a click) goes there; ↑/↓ choose, Enter opens, Esc clears it.
    // While it holds text the results take the tree's place; `hit` is the chosen one.
    this.query = ""; this.hit = null; this.index = null; this.found = null;
    this.search = InputState.new({ placeholder: "Search files" });
    this.search.on("change", (_e, cx) => {
      const query = this.search.value();
      if (normal(query) !== normal(this.query)) this.hit = null;
      this.query = query;
      if (normal(query)) this.loadIndex(cx);
      cx.notify();
    });
    this.search.on("submit", (_e, cx) => this.pick(this.visible.find(v => v.path === this.hit), cx));
    this.search.on("focus", (_e, cx) => { this.searchFocused = true; this.loadIndex(cx); cx.notify(); });
    this.search.on("blur", (_e, cx) => { this.searchFocused = false; cx.notify(); });
    this.resultsScroll = ScrollHandle.new();
    this.refresh(cx);
    cx.timer.every(10000, cx => this.refresh(cx));
    // ctrl-s (cmd-s on macOS) while editing: keys.json's "mod:nebula-files" section sends "save".
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "save") this.save(cx);
        if (command === "edit") this.edit(cx);
        if (command === "open") openDefault(this.target());
        if (command === "open-with") openMenu(this.target(), false);
        cx.notify();
      }
    });
    // The editors Open ▾ offers: looked for once per start, in the background.
    lookForEditors(cx);
  }

  // What Open ▾ opens: the folder shown, or the file open in it.
  target() {
    return { root: this.root ?? null, file: this.file ?? null, on: this.on ?? null };
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async cx => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched !== root) break;
          // The search's list is listed again when it is next used, or now while it shows.
          this.indexStale = true;
          this.refresh(cx);
          if (this.searching()) this.loadIndex(cx);
        }
      }
      catch { if (this.watched === root) this.watched = null; }
    });
  }

  async loadFolder(path, context) {
    const on = this.on, root = this.root;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (key() !== context || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    if (this.loading) return;
    const { cwd, on } = location(), context = key();
    if (context !== this.context) {
      // An open edit stays: the folder changed because another pane took focus, not because the file went away.
      if (this.editing) return;
      this.context = context; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set();
      this.pending = new Set(); this.marks = {}; this.show(null); this.watched = null; this.error = null; this.limited = false;
    }
    if (!cwd) return;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        for (const path of ["", ...this.folders]) await this.loadFolder(path, context);
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        const marks = {};
        if (top?.code === 0) {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would refresh again.
          const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=normal"], { cwd, on }).catch(() => null);
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${top.stdout.trim()}/${entry.slice(3)}`] = gitStatus(xy);
          }
        }
        if (key() !== context) return;
        this.marks = marks; this.error = null; this.watch(cwd, cx);
      } catch (e) { if (key() === context) this.error = String(e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx, open = !this.folders.has(path)) {
    if (!open) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else if (!this.folders.has(path)) {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (key() === context) this.error = String(e); }
          finally { this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Shows a file read-only (path null: back to the tree). `then` runs once its text is in.
  show(path, cx, then) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null; this.markdown = null; this.truncated = false;
    this.text = null; this.editing = false; this.dirty = false; this.notice = null; this.conflict = false; this.editorFocused = false;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || key() !== context) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        this.text = text;
        this.truncated = text.length > PREVIEW_LIMIT;
        const shown = this.truncated ? text.slice(0, PREVIEW_LIMIT) : text;
        this.code = this.editor(path, this.truncated ? shown + "\n… (file truncated)" : text, true);
        if (isMarkdown(path)) { this.markdown = frontMatterAsCode(shown); this.rendered = loadRendered(); }
        then?.(cx);
      } catch { if (this.file === path && key() === context) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  editor(path, value, readonly) {
    const t = theme(), ext = path.includes(".") ? path.split(".").pop().toLowerCase() : "txt";
    const state = EditorState.new({ language: LANG[ext] ?? ext, readonly, value,
      font_family: settings().font_family, font_size: 12,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    state.on("focus", (_e, cx) => { this.editorFocused = true; cx.notify(); });
    state.on("blur", (_e, cx) => { this.editorFocused = false; cx.notify(); });
    if (!readonly) state.on("change", (_e, cx) => {
      const dirty = state.value() !== this.text;
      if (dirty !== this.dirty) { this.dirty = dirty; this.notice = null; cx.notify(); }
    });
    return state;
  }

  // Why the open file can't be edited, or null when it can.
  locked() {
    if (this.on) return "Editing works for files on this computer";
    if (this.text === null || this.text === undefined) return "Loading file…";
    if (this.text.length > PREVIEW_LIMIT) return "Too large to edit here";
    return null;
  }

  edit(cx) {
    if (!this.file) {
      const entry = this.visible.find(v => v.path === (this.searching() ? this.hit : this.cursor));
      if (entry && !entry.dir) {
        if (this.searching()) this.reveal(entry.path, cx);
        this.show(entry.path, cx, cx => this.edit(cx));
      }
      return;
    }
    if (this.editing || this.locked()) { this.notice = this.locked(); cx.notify(); return; }
    this.code?.release();
    this.code = this.editor(this.file, this.text, false);
    this.editing = true; this.dirty = false; this.notice = null; this.conflict = false;
    this.code.focus();
    cx.notify();
  }

  // Back from editing to the preview; with unsaved changes only when `discard`.
  stopEditing(cx, discard = false) {
    if (this.dirty && !discard) { this.notice = "Unsaved changes: Save, or Esc again to discard"; this.discardArmed = true; cx.notify(); return; }
    this.discardArmed = false;
    const path = this.file;
    this.show(path, cx);
    this.handle.focus();
    cx.notify();
  }

  save(cx, overwrite = false) {
    if (!this.editing || this.saving || !this.code) return;
    if (!this.dirty && !overwrite) { this.notice = "No changes to save"; cx.notify(); return; }
    const text = this.code.value(), file = `${this.root}/${this.file}`, path = this.file;
    this.saving = true; this.notice = "Saving…"; cx.notify();
    cx.spawn(async cx => {
      try {
        // Saves only over the text it was opened with; a change on disk since then is a conflict.
        const expected = overwrite ? await readTextFile(file) : this.text;
        await writeTextFile(file, text, expected);
        if (this.file !== path) return;
        this.text = text; this.dirty = this.code.value() !== text; this.conflict = false; this.discardArmed = false;
        this.notice = `Saved ${path.split("/").pop()}`;
        this.refresh(cx);
      } catch (e) {
        if (this.file !== path) return;
        this.conflict = true;
        this.notice = "The file changed on disk since you opened it";
      } finally { this.saving = false; cx.notify(); }
    });
  }

  // Re-reads the file and keeps editing it, dropping unsaved changes.
  reload(cx) {
    const path = this.file;
    this.show(path, cx, cx => this.edit(cx));
  }

  // A Markdown file's text is in and not being edited: Preview and Code apply.
  markdownShown() {
    return this.markdown != null && !this.editing;
  }

  // Preview or Code, remembered. Files' own handle takes the keyboard: the view that may have had
  // it goes away, and v, e and Esc keep working.
  setRendered(rendered) {
    this.rendered = rendered;
    saveRendered(rendered);
    this.editorFocused = false;
    this.handle.focus();
  }

  // A link in the rendered Markdown. A web page opens in the browser; another file in the tree
  // shown opens here, as a click in the tree would, and a folder opens in the tree. Anything else
  // (an #anchor, mailto:, a path out of the tree) does nothing.
  follow(href, cx) {
    const target = linkTarget(href, this.file);
    if (target?.url) return openUrl(target.url);
    if (!target || target.path === this.file) return;
    const at = target.path.lastIndexOf("/");
    const listed = this.entries.get(target.path.slice(0, Math.max(at, 0)))?.find(e => e.name === target.path.slice(at + 1));
    if (target.path === "") this.show(null);
    else if (listed?.dir) { this.cursor = target.path; this.toggle(target.path, cx, true); this.show(null); }
    else if (!target.folder) {
      // Its folders open once it is read: they exist then, and going back finds it in the tree.
      this.show(target.path, cx, cx => {
        const parts = target.path.split("/");
        for (let i = 1; i < parts.length; i++) this.toggle(parts.slice(0, i).join("/"), cx, true);
        this.cursor = target.path;
      });
    } else return;
    this.handle.focus();
    cx.notify();
  }

  // The tree shows search results while the search holds text (and no file is open).
  searching() {
    return !this.file && normal(this.query) !== "";
  }

  // The search's list of every file, for the folder shown. Listed when a search starts or the
  // field takes the keyboard; again after a change in the folder or when older than 30 s.
  loadIndex(cx) {
    const context = this.context, root = this.root, on = this.on, index = this.index;
    if (!root) return;
    if (index?.context === context && (index.loading || (!this.indexStale && Date.now() - index.at < 30000))) return;
    this.indexStale = false;
    const kept = index?.context === context ? index : null;
    this.index = { context, loading: true, at: Date.now(), list: kept?.list ?? [], limited: kept?.limited ?? false, error: null };
    cx.spawn(async cx => {
      try {
        const { list, limited } = await everyFile(root, on);
        if (this.context === context) this.index = { context, loading: false, at: Date.now(), list, limited, error: null };
      } catch (e) {
        if (this.context === context) this.index = { ...this.index, loading: false, error: String(e?.message ?? e) };
      } finally { cx.notify(); }
    });
  }

  // The ranked results for what is typed, worked out again only when the query or the list changed.
  results() {
    const q = normal(this.query), index = this.index?.context === this.context ? this.index : null;
    const at = `${q}\n${index?.at ?? ""}\n${index?.list.length ?? 0}`;
    if (this.found?.at !== at) this.found = { at, list: rank(q, index?.list ?? []) };
    return this.found.list;
  }

  // Gives the search the keyboard. A moment later: the key that asked (`/`) would type itself into it.
  focusSearch(cx) {
    cx.spawn(async cx => { await cx.sleep(30); this.search.focus(); cx.notify(); });
  }

  clearSearch() {
    this.query = ""; this.hit = null;
    this.search.set_value("");
  }

  // Opens the folders down to `path` in the tree and puts the cursor on it.
  reveal(path, cx) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) this.toggle(parts.slice(0, i).join("/"), cx, true);
    this.cursor = path;
  }

  // A result chosen: a file opens (Esc goes back to the results), a folder opens in the tree.
  pick(entry, cx) {
    if (!entry) return;
    this.reveal(entry.path, cx);
    if (entry.dir) { this.clearSearch(); this.toggle(entry.path, cx, true); }
    else this.show(entry.path, cx);
    this.handle.focus();
    cx.notify();
  }

  // Keys while the search has the keyboard; the rest type.
  searchKey(e, cx) {
    const k = e.keystroke, ids = this.visible.map(v => v.path);
    if (k === "escape") { this.clearSearch(); this.handle.focus(); }
    else if ((k === "down" || k === "up") && ids.length) this.moveHit(ids, k === "down" ? 1 : -1);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  moveHit(ids, by, to) {
    const at = ids.indexOf(this.hit);
    const next = to ?? ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? 0 : at + by))];
    this.hit = next;
    this.resultsScroll.scroll_to_item(ids.indexOf(next));
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "ctrl-s" || k === "cmd-s") { this.save(cx); cx.stop_propagation(); return; }
    if (this.editing) {
      if (k === "escape") { this.stopEditing(cx, this.discardArmed); cx.stop_propagation(); }
      return;
    }
    if (this.searchFocused) return this.searchKey(e, cx);
    const slash = e.key_char === "/" || k === "/";
    if (k === "o") { openDefault(this.target()); cx.stop_propagation(); return; }
    if (k === "shift-o") { openMenu(this.target(), false); cx.stop_propagation(); return; }
    if (this.file) {
      if (k === "e") this.edit(cx);
      else if (k === "v" && this.markdownShown()) this.setRendered(!this.rendered);
      else if (k === "escape" || k === "h" || k === "left" || k === "backspace") { this.show(null); this.handle.focus(); }
      else return;
    } else if (this.searching()) {
      const ids = this.visible.map(v => v.path);
      const next = step(e, ids, this.hit);
      const entry = this.visible.find(v => v.path === this.hit);
      if (next) this.moveHit(ids, 0, next);
      else if ((k === "enter" || k === "l" || k === "right" || k === "space") && entry) this.pick(entry, cx);
      else if (k === "e" && entry && !entry.dir) this.edit(cx);
      else if (k === "escape") this.clearSearch();
      else if (slash) this.focusSearch(cx);
      else return;
    } else {
      const ids = this.visible.map(v => v.path);
      const next = step(e, ids, this.cursor);
      const entry = this.visible.find(v => v.path === this.cursor);
      if (next) this.cursor = next;
      else if ((k === "enter" || k === "l" || k === "right" || k === "space") && entry) entry.dir ? this.toggle(entry.path, cx, k === "enter" || k === "space" ? undefined : true) : this.show(entry.path, cx);
      else if ((k === "h" || k === "left") && entry) {
        if (entry.dir && this.folders.has(entry.path)) this.toggle(entry.path, cx, false);
        else if (entry.path.includes("/")) this.cursor = entry.path.slice(0, entry.path.lastIndexOf("/"));
      }
      else if (k === "e" && entry && !entry.dir) this.edit(cx);
      else if (slash) this.focusSearch(cx);
      else if (k === "escape") leave();
      else return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      this.visible.push({ path, dir: entry.dir });
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(6).border(1).cursor_pointer()
        .border_color(this.cursor === path && this.handle.is_focused() ? t.accent : t.foreground + "00")
        .hover(s => s.bg(t.foreground + "14"))
        .on_click((_e, cx) => { this.cursor = path; entry.dir ? this.toggle(path, cx) : this.show(path, cx); })
        .child(entry.dir ? svg(`mods/nebula-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(`mods/nebula-files/icons/${entry.dir ? folderAppearance(entry.name, open) : fileAppearance(entry.name).icon}.svg`).size(16).flex_none())
        .child(div().flex_1().min_w(0).truncate().text_color(statusColor(mark, t)).child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(statusColor(mark, t)).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  // The search's results, best first: the name with the matched letters lit, then its folder.
  resultsView(t) {
    const index = this.index?.context === this.context ? this.index : null, found = this.results();
    this.visible = found.map(r => ({ path: r.path, dir: r.dir }));
    if (!found.some(r => r.path === this.hit)) this.hit = found[0]?.path ?? null;
    const lit = this.handle.is_focused() || this.searchFocused;
    const rows = found.map(r => {
      const cut = r.path.lastIndexOf("/") + 1, name = r.path.slice(cut), mark = this.marks[`${this.root}/${r.path}`];
      const color = statusColor(mark, t);
      return h_flex().id(`found-${r.path}`).h(28).flex_none().px(8).gap(7).items_center().rounded(6).border(1).cursor_pointer().overflow_hidden()
        .border_color(this.hit === r.path && lit ? t.accent : t.foreground + "00")
        .hover(s => s.bg(t.foreground + "14"))
        .on_click((_e, cx) => { this.hit = r.path; this.pick(r, cx); })
        .child(image(`mods/nebula-files/icons/${r.dir ? folderAppearance(name, false) : fileAppearance(name).icon}.svg`).size(16).flex_none())
        .child(h_flex().flex_none().children(runs(name, r.hits, cut).map(([part, on]) => div().text_color(on ? t.accent : color).when(on, d => d.font_semibold()).child(part.replace(/ /g, "\u00a0")))))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.path.slice(0, Math.max(0, cut - 1))));
    });
    const note = index?.error ?? (!index || (index.loading && !index.list.length) ? "Listing files…" : found.length ? null : `No file matches "${this.query.trim()}"`);
    return v_flex().id("files-results").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.resultsScroll).p(6).children(rows)
      .when(Boolean(note), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(note)))
      .when(Boolean(index?.limited), el => el.child(div().p(8).text_size(11).text_color(t.dim).child(`Searched the first ${SEARCH_LIMIT.toLocaleString("en")} files`)));
  }

  // The search field next to the FILES label. Empty and without the keyboard, it names the folder.
  searchBox(t) {
    const folder = this.root?.split(/[\\/]/).filter(Boolean).pop() ?? "";
    return h_flex().id("files-search").flex_1().min_w(0).h(26).px(8).gap(6).items_center().rounded(6).border(1).cursor_text()
      .border_color(this.searchFocused ? t.accent : t.border)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .tooltip("Search files (/)")
      .child(svg("mods/nebula-files/search.svg").size(13).flex_none().text_color(t.dim))
      .child(Input.new(this.search).flex_1().min_w(24).h_full().text_size(12).text_color(t.foreground))
      .when(!this.query && !this.searchFocused && Boolean(folder), el => el.child(div().flex_shrink(1).min_w(0).max_w(140).truncate().text_size(11.5).text_color(t.dim).child(folder)))
      .when(Boolean(this.query), el => el.child(div().id("files-search-clear").flex_none().px(2).cursor_pointer().text_color(t.dim)
        .hover(s => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.clearSearch(); this.handle.focus(); cx.notify(); })
        .child("×")));
  }

  button(t, id, label, onClick, strong = false) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(6).border(1).cursor_pointer().text_size(11.5)
      .when(strong, el => el.bg(t.accent).border_color(t.accent).text_color(t.accent_foreground))
      .when(!strong, el => el.border_color(t.border).text_color(t.muted).hover(s => s.bg(t.foreground + "14").text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(label);
  }

  // Preview | Code for a Markdown file, as on GitHub. It takes the FILES label's place, as the
  // header is narrow, and can shrink, so the buttons after it stay in.
  viewSwitch(t) {
    const option = (id, label, rendered) => {
      const on = this.rendered === rendered;
      return div().id(id).h_full().min_w(0).px(7).flex().items_center()
        .tooltip(`${rendered ? "Rendered" : "The Markdown source"} (v)`)
        .when(on, el => el.bg(t.accent).text_color(t.accent_foreground))
        .when(!on, el => el.cursor_pointer().text_color(t.muted).hover(s => s.bg(t.foreground + "14").text_color(t.foreground))
          .on_click((_e, cx) => { this.setRendered(rendered); cx.notify(); }))
        .child(div().min_w(0).truncate().child(label));
    };
    return h_flex().id("files-view").min_w(0).h(24).rounded(6).border(1).border_color(t.border).overflow_hidden().text_size(11.5)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(option("files-view-preview", "Preview", true))
      .child(div().w(1).h_full().flex_none().bg(t.border))
      .child(option("files-view-code", "Code", false));
  }

  header(t) {
    const name = this.file ?? this.root?.split(/[\\/]/).pop() ?? "";
    return h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted)
        .on_click((_e, cx) => { this.editing ? this.stopEditing(cx) : this.show(null); cx.notify(); }).child("←")))
      .child(this.markdownShown() ? this.viewSwitch(t) : div().flex_none().text_size(11).text_color(t.muted).child(this.editing ? "EDIT" : "FILES"))
      .when(this.dirty, el => el.child(div().size(7).flex_none().rounded(4).bg(t.working ?? t.accent)))
      .child(this.file ? div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(name) : this.searchBox(t))
      .when(Boolean(this.file) && !this.editing && Boolean(this.code) && !this.locked(), el => el.child(this.button(t, "files-edit", "Edit", cx => this.edit(cx))))
      // Open ▾ (open.js); while editing, Done comes first, so nothing unsaved goes to another editor.
      .when(!this.editing && Boolean(this.root), el => el.child(openButton(t, this.target())))
      .when(this.editing, el => el
        .child(this.button(t, "files-done", "Done", cx => this.stopEditing(cx, this.discardArmed)))
        .child(this.button(t, "files-save", this.saving ? "Saving…" : "Save", cx => this.save(cx), true)));
  }

  status(t) {
    return h_flex().flex_none().min_h(26).px(14).py(4).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .child(div().flex_1().min_w(0).text_color(this.conflict ? t.blocked : t.dim).child(this.notice ?? ""))
      .when(this.conflict, el => el
        .child(this.button(t, "files-reload", "Reload", cx => this.reload(cx)))
        .child(this.button(t, "files-overwrite", "Overwrite", cx => this.save(cx, true))));
  }

  // The file's text. In the preview, what you select with the mouse is copied when you let go, as in
  // a terminal; not while editing, where a selection is often what a paste replaces. Only a press
  // that started in here counts: a release after selecting in a terminal must not copy this
  // view's old selection over what the terminal just copied.
  codeView() {
    const view = Editor.new(this.code).flex_1().min_h(0);
    if (this.editing) return view;
    return v_flex().id("files-preview").flex_1().min_h(0)
      .on_mouse_down_out(() => { this.pressedOutside = true; })
      .on_window_mouse_up("left", (_e, cx) => {
        const inside = !this.pressedOutside;
        this.pressedOutside = false;
        if (inside) cx.timer.after(16, (cx) => this.copyPreview(cx));
      })
      .child(view);
  }

  // The Markdown rendered. A selection is copied when it settles, as in a work item: the view
  // reports only selections made in it, so a press elsewhere (a terminal) never copies its text.
  // Pictures load only from http(s) addresses: Herdr's TextView refuses file paths.
  markdownView(t) {
    return v_flex().id(`files-markdown-${this.file}`).flex_1().min_h(0).overflow_y_scrollbar().px(18).pt(14).pb(18)
      .child(div().w_full().min_w(0).text_size(13).line_height("20px").text_color(t.foreground)
        .child(TextView.markdown(`files-md-${this.file}`, this.markdown).selectable(true)
          .on_link_click((url, cx) => this.follow(url, cx))
          .on_selection_change((s, cx) => s?.position && copySelection(s.text, cx))))
      .when(this.truncated, el => el.child(div().pt(14).text_size(11.5).text_color(t.dim).child("… (file truncated)")));
  }

  copyPreview(cx) {
    const code = this.code;
    if (!code || this.editing) return;
    const r = code.selected_range();
    const text = code.value().slice(Math.min(r.start, r.end), Math.max(r.start, r.end));
    if (text.trim()) copySelection(text, cx);
  }

  render(cx) {
    if (props()?.openWith) return renderMenu(this);
    if (key() !== this.context) this.refresh(cx);
    takeFocus(this, "files", cx, () => {
      if (this.editing && this.code) return this.code.focus();
      this.handle.focus();
    }, () => this.handle.is_focused() || this.editorFocused || this.searchFocused);
    const t = theme();
    this.visible = [];
    // A search kept while another pane's folder came in lists that folder.
    if (this.searching() && this.index?.context !== this.context) this.loadIndex(cx);
    const results = this.searching() ? this.resultsView(t) : null;
    const tree = this.file || results ? null : this.rows("", 0, [], t);
    if (tree && this.cursor === null && this.visible.length) this.cursor = this.visible[0].path;
    return fade(v_flex().id("files").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)), this.editorFocused || this.searchFocused)
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(this.header(t))
      .when(Boolean(results), el => el.child(results))
      .when(Boolean(tree), el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(tree)
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(!this.code ? div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")
        : this.markdownShown() && this.rendered ? this.markdownView(t) : this.codeView()))
      .when(Boolean(this.file) && (this.editing || Boolean(this.notice)), el => el.child(this.status(t)));
  }
}
