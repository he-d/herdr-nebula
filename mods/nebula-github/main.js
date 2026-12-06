// Your open GitHub issues and pull requests in the repository the focused folder belongs to
// (its github.com remote), or in every repository with All switched on, most recently updated
// first. Click one (or move with j/k) and it shows below the list: its text and comments.
// Signs in through the GitHub CLI (`gh auth login`).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, theme, layout, window, checking } from "herdr";
import { takeFocus, leave, fade, step } from "./section.js";
import { here, hereKey, findNode, openUrl, chip, split, detailPane, allSwitch, loadAll, saveAll } from "./worklist.js";
import { ago } from "./text.js";
import { DAYS, LIMIT, parseRemote, searchQuery, allQuery, mineUrl, ALL_URL, toItems, kindName, toComments } from "./gh.js";

const I = (name) => `mods/nebula-github/${name}.svg`;
const ICONS = { external: I("external"), close: I("close") };
// A list younger than this shows as is; the panel fetches again when it's older.
const FRESH = 60 * 1000, POLL = 3 * 60 * 1000;

export default class GitHub extends View {
  init(_props, cx) {
    this.items = []; this.target = null; this.error = null; this.loading = false;
    this.selected = null; this.at = 0; this.context = null;
    this.all = loadAll();       // the All switch: every repository instead of this one
    this.cache = new Map();     // "owner/repo" (or "*" for All) -> { items, at }
    this.details = new Map();   // item key "owner/repo#number" -> { comments, changed, loading, error }: memory only
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    // The copy stays alive while the panel is hidden or shows another view: fetch only when seen.
    cx.timer.every(60000, (cx) => { if (this.shown() && Date.now() - this.at > POLL) this.refresh(cx); });
  }

  shown() {
    if (window()?.visible === false) return false;
    const root = layout(), body = findNode(root, "panel-body");
    if (!body || !findNode(body, "github")) return true;
    return !findNode(root, "panel")?.hidden && body.active === "github";
  }

  // gh signs the call in with its own account; the panel never sees a token.
  async gh(args, repo) {
    const r = await exec("gh", args, { timeout: 60000 }).catch((e) => ({ code: -1, stdout: "", stderr: String(e) }));
    if (r.code !== 0) {
      const why = (r.stderr || r.stdout).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
      if (/gh auth login|not logged in|authentication|HTTP 401/i.test(why)) throw new Error("Not signed in to GitHub: run gh auth login in a terminal, then refresh.");
      if (r.code === -1 || /not recognized|not found|no such file|cannot find/i.test(why)) throw new Error("GitHub CLI (gh) not found: install it and run gh auth login.");
      if (/HTTP 40[34]|HTTP 422/i.test(why)) throw new Error(`No access to ${repo} with your gh account.`);
      throw new Error(`GitHub CLI: ${why || "no answer"}`);
    }
    return JSON.parse(r.stdout || "null");
  }

  // The repository's github.com remote (origin first) names the owner and the repository.
  async resolve(cwd, on) {
    const r = await exec("git", ["remote", "-v"], { cwd, on }).catch(() => null);
    const remotes = (r?.code === 0 ? r.stdout : "").split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p[1]);
    for (const [, url] of [...remotes.filter((p) => p[0] === "origin"), ...remotes]) {
      const hit = parseRemote(url);
      if (hit) return hit;
    }
    return null;
  }

  // target null: All, the search over every repository.
  async load(target) {
    const q = target ? searchQuery(target.owner, target.repo) : allQuery();
    const json = await this.gh(["api", "-X", "GET", "search/issues", "-f", `q=${q}`,
      "-f", "sort=updated", "-f", "order=desc", "-f", `per_page=${LIMIT}`], target ? `${target.owner}/${target.repo}` : "GitHub");
    return toItems(json);
  }

  // What the list is for: All, or the focused folder.
  scope() {
    return this.all ? "all" : hereKey();
  }

  toggleAll(cx) {
    this.all = !this.all;
    saveAll(this.all);
    this.items = [];
    this.refresh(cx);
  }

  refresh(cx, force = false) {
    if (this.loading || checking()) return;
    const all = this.all, { cwd, on } = here(), context = this.scope();
    if (context !== this.context) { this.context = context; this.error = null; this.selected = null; }
    this.at = Date.now();
    if (!all && !cwd) { this.target = null; this.items = []; return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const target = all ? null : await this.resolve(cwd, on);
        if (this.scope() !== context) return;
        this.target = target;
        if (!all && !target) { this.items = []; this.error = null; return; }
        const id = all ? "*" : `${target.owner}/${target.repo}`, cached = this.cache.get(id);
        if (cached) { this.items = cached.items; cx.notify(); }
        if (cached && !force && Date.now() - cached.at < FRESH) return;
        const items = await this.load(target);
        this.cache.set(id, { items, at: Date.now() });
        if (this.scope() !== context) return;
        this.items = items; this.error = null;
      } catch (e) {
        if (this.scope() === context) this.error = e?.message ?? String(e);
      } finally { this.loading = false; cx.notify(); }
    });
  }

  // Rows are selected by key: with All, two repositories can have the same number.
  select(key, cx) {
    this.selected = key;
    const at = this.items.findIndex((i) => i.key === key);
    if (at >= 0) this.scroll.scroll_to_item(at);
    this.loadDetail(cx);
  }

  // The item's repository: from the search, else the folder's.
  repoOf(item) {
    return item.repo || (this.target ? `${this.target.owner}/${this.target.repo}` : "");
  }

  // The selected item's comments (its text came with the list). Kept until the list says it changed.
  loadDetail(cx, force = false) {
    const key = this.selected, item = this.items.find((i) => i.key === key), repo = item ? this.repoOf(item) : "";
    if (!item || !repo || checking()) return;
    const k = key, have = this.details.get(k);
    if (have?.loading || (!force && have && have.changed === item.changed)) return;
    this.details.set(k, { ...(have ?? {}), loading: true, error: null, changed: item.changed });
    cx.spawn(async (cx) => {
      // Moving through the list with j/k: only the item it stops on loads.
      if (!have?.comments) await cx.sleep(150);
      if (this.selected !== key) {
        if (have?.comments) this.details.set(k, { ...have, loading: false }); else this.details.delete(k);
        return;
      }
      try {
        const list = await this.gh(["api", `repos/${repo}/issues/${item.id}/comments?per_page=100`], repo);
        this.details.set(k, { comments: toComments(list), changed: item.changed, loading: false, error: null });
      } catch (e) {
        this.details.set(k, { ...(this.details.get(k) ?? {}), loading: false, error: e?.message ?? String(e) });
      } finally { cx.notify(); }
    });
  }

  onKey(e, cx) {
    const keys = this.items.map((i) => i.key), k = e.keystroke;
    const next = step(e, keys, this.selected);
    if (next !== null) this.select(next, cx);
    else if (k === "enter") { const item = this.items.find((i) => i.key === this.selected); if (item) openUrl(item.url); }
    else if (k === "x" && this.selected !== null) this.selected = null;
    else if (k === "o" && (this.all || this.target)) openUrl(this.all ? ALL_URL : mineUrl(this.target.owner, this.target.repo));
    else if (k === "a") this.toggleAll(cx);
    else if (k === "r") { this.refresh(cx, true); this.loadDetail(cx, true); }
    else if (k === "escape") leave();
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  color(t, item) {
    return item.kind === "pr" ? (item.draft ? t.dim : t.ansi5) : t.ansi2;
  }

  row(item, t) {
    const on = this.selected === item.key, color = this.color(t, item);
    const where = this.all ? item.repo.split("/").pop() : "";
    return h_flex().id(`gh-${item.key}`).h(46).flex_none().pr(10).gap(9).items_center().rounded(6).cursor_pointer()
      .when(on, (e) => e.bg(t.foreground + "2e")).hover((s) => s.bg(on ? t.foreground + "2e" : t.foreground + "14"))
      .tooltip(`${kindName(item)} ${this.all ? item.repo : ""}#${item.id}\n${item.title}\nDouble-click: open on GitHub`)
      .on_click((e, cx) => {
        if (e.click_count >= 2) openUrl(item.url);
        else this.select(item.key, cx);
        this.handle.focus();
        cx.notify();
      })
      .child(div().w(3).h(30).flex_none().rounded(2).bg(color))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().min_w(0).gap(6).items_center()
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${item.id}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(item.title)))
        .child(h_flex().min_w(0).gap(6).items_center().text_size(11).text_color(t.muted)
          .child(div().size(7).flex_none().rounded(4).bg(color))
          .child(div().flex_none().child(kindName(item)))
          .when(Boolean(where), (e) => e.child(div().flex_none().text_color(t.dim).child("·")).child(div().flex_none().text_color(t.foreground).child(where)))
          .when(item.labels.length > 0, (e) => e.child(div().flex_none().text_color(t.dim).child("·")))
          .child(div().flex_1().min_w(0).truncate().child(item.labels.map((l) => l.name).join(", ")))
          .child(div().flex_none().text_color(t.dim).child(ago(item.changed)))));
  }

  detail(t, item) {
    const entry = this.details.get(item.key) ?? {};
    if (!entry.loading && entry.changed !== item.changed) this.pendingDetail = true;
    return detailPane(t, ICONS, {
      id: "github-detail", key: `${item.key}-${entry.changed ?? ""}`,
      kicker: `${kindName(item)} ${this.all ? item.repo : ""}#${item.id}`, stripe: this.color(t, item), title: item.title,
      meta: [{ text: item.author ? `by ${item.author}` : "" }, { text: item.labels.map((l) => l.name).join(", ") }],
      url: item.url, openTip: "Open on GitHub (Enter)",
      onClose: (cx) => { this.selected = null; cx.notify(); },
      loading: entry.loading, error: entry.error,
      sections: [{ title: "Description", text: item.body, format: "markdown" }],
      comments: entry.comments ?? null,
    });
  }

  // Shown instead of the list: what's missing.
  notice(t) {
    const folder = String(here().cwd ?? "").split(/[\\/]+/).filter(Boolean).pop() ?? "";
    const text = this.error ? this.error
      : this.loading && !this.items.length ? "Loading issues and pull requests…"
      : this.all ? (this.items.length ? null : `No open issues or pull requests assigned to you in any repository updated in the last ${DAYS} days`)
      : !here().cwd ? "No folder. Switch on All to see yours from every repository."
      : !this.target ? `${folder} isn't in a repository with a GitHub remote. Switch on All to see yours from every repository.`
      : !this.items.length ? `No open issues or pull requests assigned to you updated in the last ${DAYS} days`
      : null;
    if (!text) return null;
    return div().p(14).text_size(12).line_height("18px").text_color(this.error ? t.ansi1 : t.dim).child(text);
  }

  render(cx) {
    const visible = this.shown();
    if (visible && (this.scope() !== this.context || (!this.wasShown && Date.now() - this.at > FRESH))) this.refresh(cx);
    this.wasShown = visible;
    takeFocus(this, "github", cx, () => this.handle.focus());
    const t = theme(), target = this.all ? null : this.target, listed = this.all || Boolean(target);
    const notice = this.notice(t);
    const item = listed ? this.items.find((i) => i.key === this.selected) : null;
    const folder = String(here().cwd ?? "").split(/[\\/]+/).filter(Boolean).pop() ?? "";
    this.pendingDetail = false;
    const list = v_flex().id("github-list").flex_1().min_h(0).p(6).overflow_y_scrollbar().track_scroll(this.scroll)
      .children(this.items.map((i) => this.row(i, t)));
    const view = fade(v_flex().id("github").track_focus(this.handle))
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(11).text_color(t.muted).child("ISSUES & PULL REQUESTS"))
        .when(this.items.length > 0, (e) => e.child(div().px(5).py(1).rounded(6).text_size(10).text_color(t.muted).child(String(this.items.length))))
        .when(this.loading, (e) => e.child(svg(I("spinner")).size(12).text_color(t.working).spin(900)))
        .child(div().flex_1())
        .child(chip(t, "github-refresh", null, I("refresh"), (cx) => { this.refresh(cx, true); this.loadDetail(cx, true); }, "Refresh (r)"))
        .when(this.all, (e) => e.child(chip(t, "github-open", "Open", I("external"), () => openUrl(ALL_URL), "Assigned to you on GitHub (o)")))
        .when(Boolean(target), (e) => e.child(chip(t, "github-open", "Open", I("external"), () => openUrl(mineUrl(target.owner, target.repo)), "Your open issues on GitHub (o)"))))
      // The scope line: this repository, or every one (the All switch).
      .child(h_flex().id("github-repo").h(30).flex_none().px(14).gap(6).items_center().border_b(1).border_color(t.border).text_size(11)
        .tooltip(`${this.all ? "Every repository" : target ? `${target.owner}/${target.repo} (from the git remote)` : "The focused folder's repository"}\nAssigned to you (gh auth login)\nOpen issues and pull requests\nUpdated in the last ${DAYS} days`)
        .child(svg(I("github")).size(12).flex_none().text_color(t.muted))
        .when(this.all, (e) => e.child(div().min_w(0).truncate().text_color(t.foreground).child("All repositories")))
        .when(Boolean(target), (e) => e
          .child(div().min_w(0).truncate().text_color(t.foreground).child(target.repo))
          .child(div().flex_none().text_color(t.dim).child(`@${target.owner}`)))
        .when(!this.all && !target, (e) => e.child(div().min_w(0).truncate().text_color(t.dim).child(folder || "No folder")))
        .child(div().flex_1())
        .child(div().flex_none().text_color(t.dim).child(`Mine · ${DAYS} days`))
        .child(allSwitch(t, "github-all", this.all, (cx) => this.toggleAll(cx), "All: yours from every repository (a)")))
      .when(Boolean(notice), (e) => e.child(notice))
      .when(listed && this.items.length > 0, (e) => e.child(split(this, t, "github", list, item ? this.detail(t, item) : null)));
    // The list changed under the shown item (or its comments never loaded): fetch them again.
    if (this.pendingDetail && visible) this.loadDetail(cx);
    return view;
  }
}
