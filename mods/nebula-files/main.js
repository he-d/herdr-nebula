// A lazy file browser for the focused pane's folder: bounded previews, and editing for local files.
import { View, div, svg, image } from "gpui-kit";
import { fileAppearance, folderAppearance, gitStatus, statusColor } from "./appearance.js";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, writeTextFile, watchFolder, theme, settings, window, nextCommand, props } from "herdr";
import { takeFocus, leave, fade, step } from "./section.js";
import { copySelection } from "./ui-actions.js";
import { windowsListing } from "./listing.js";
import { lookForEditors, openButton, openDefault, openMenu, initMenu, renderMenu } from "./open.js";

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;
// readTextFile reads up to 1 MiB; bigger files are previewed cut short and never edited.
const PREVIEW_LIMIT = 400000;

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

export default class Files extends View {
  init(_props, cx) {
    // Opened as Open ▾'s menu (open.js): only that.
    if (props()?.openWith) return initMenu(this, cx);
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    // The keyboard: alt-f (keys.json) asks for it, and again closes the panel. j/k move, Enter or l opens, h closes a folder,
    // e edits the file, Esc steps back (editor → preview → tree → terminal).
    this.handle = cx.focus_handle();
    this.cursor = null; this.visible = [];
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
      try { while (this.watched === root) { await watchFolder(root); if (this.watched === root) this.refresh(cx); } }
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
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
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
        this.code = this.editor(path, text.length > PREVIEW_LIMIT ? text.slice(0, PREVIEW_LIMIT) + "\n… (file truncated)" : text, true);
        then?.(cx);
      } catch { if (this.file === path && key() === context) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  editor(path, value, readonly) {
    const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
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
      const entry = this.visible.find(v => v.path === this.cursor);
      if (entry && !entry.dir) this.show(entry.path, cx, cx => this.edit(cx));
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

  key(e, cx) {
    const k = e.keystroke;
    if (k === "ctrl-s" || k === "cmd-s") { this.save(cx); cx.stop_propagation(); return; }
    if (this.editing) {
      if (k === "escape") { this.stopEditing(cx, this.discardArmed); cx.stop_propagation(); }
      return;
    }
    if (k === "o") { openDefault(this.target()); cx.stop_propagation(); return; }
    if (k === "shift-o") { openMenu(this.target(), false); cx.stop_propagation(); return; }
    if (this.file) {
      if (k === "e") this.edit(cx);
      else if (k === "escape" || k === "h" || k === "left" || k === "backspace") { this.show(null); this.handle.focus(); }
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

  button(t, id, label, onClick, strong = false) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(6).border(1).cursor_pointer().text_size(11.5)
      .when(strong, el => el.bg(t.accent).border_color(t.accent).text_color(t.accent_foreground))
      .when(!strong, el => el.border_color(t.border).text_color(t.muted).hover(s => s.bg(t.foreground + "14").text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(label);
  }

  header(t) {
    const name = this.file ?? this.root?.split(/[\\/]/).pop() ?? "";
    return h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted)
        .on_click((_e, cx) => { this.editing ? this.stopEditing(cx) : this.show(null); cx.notify(); }).child("←")))
      .child(div().text_size(11).text_color(t.muted).child(this.editing ? "EDIT" : "FILES"))
      .when(this.dirty, el => el.child(div().size(7).flex_none().rounded(4).bg(t.working ?? t.accent)))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(name))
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
    }, () => this.handle.is_focused() || this.editorFocused);
    const t = theme();
    this.visible = [];
    const tree = this.file ? null : this.rows("", 0, [], t);
    if (!this.file && this.cursor === null && this.visible.length) this.cursor = this.visible[0].path;
    return fade(v_flex().id("files").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)), this.editorFocused)
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(this.header(t))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(tree)
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code ? this.codeView() : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")))
      .when(Boolean(this.file) && (this.editing || Boolean(this.notice)), el => el.child(this.status(t)));
  }
}
