// Your open Azure DevOps work items in the project the focused folder's repository belongs to
// (its Azure Repos remote), or in every project of every organization you belong to with All
// switched on, most recently changed first. Click one (or move with j/k) and it shows below the
// list: its text and comments. Signs in through the Azure CLI (`az login`).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, theme, layout, window, checking } from "herdr";
import { takeFocus, leave, fade, step } from "./section.js";
import { here, hereKey, findNode, platform, openUrl, chip, split, detailPane, allSwitch, loadAll, saveAll } from "./worklist.js";
import { ago } from "./text.js";
import { RESOURCE, DAYS, LIMIT, FIELDS, STATES, WIQL, WIQL_ALL, parseRemote, recentUrl, itemUrl, orgUrl, orgNames, byChange, toItems, typeInfo, toDetail, mentionIds, nameMentions } from "./ado.js";

const I = (name) => `mods/nebula-devops/${name}.svg`;
const ICONS = { external: I("external"), close: I("close") };
// A list younger than this shows as is; the panel fetches again when it's older.
const FRESH = 60 * 1000, POLL = 3 * 60 * 1000, TYPES_TTL = 24 * 60 * 60 * 1000, ORGS_TTL = 60 * 60 * 1000;
// The account's profile and organizations (All).
const VSSPS = "https://app.vssps.visualstudio.com/_apis";

export default class DevOps extends View {
  init(_props, cx) {
    this.items = []; this.target = null; this.error = null; this.loading = false;
    this.selected = null; this.at = 0; this.context = null;
    this.all = loadAll();       // the All switch: every organization and project instead of this one
    this.orgs = null;           // { names, at }: the organizations All goes through
    this.auth = null;           // { token, until }: memory only, never written anywhere
    this.types = {};            // "org/project" -> type colors and states
    this.cache = new Map();     // "org/project" (or "*" for All) -> { items, at }
    this.details = new Map();   // item key "org/id" -> { detail, changed, loading, error }: memory only
    this.people = {};           // identity id -> display name, for mentions
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    // The copy stays alive while the panel is hidden or shows another view: fetch only when seen.
    cx.timer.every(60000, (cx) => { if (this.shown() && Date.now() - this.at > POLL) this.refresh(cx); });
  }

  shown() {
    if (window()?.visible === false) return false;
    const root = layout(), body = findNode(root, "panel-body");
    if (!body || !findNode(body, "devops")) return true;
    return !findNode(root, "panel")?.hidden && body.active === "devops";
  }

  async token() {
    if (this.auth && this.auth.until > Date.now()) return this.auth.token;
    const args = ["account", "get-access-token", "--resource", RESOURCE, "-o", "json"];
    // az is a .cmd script on Windows, which only cmd.exe starts.
    const r = await (platform() === "windows" ? exec("cmd.exe", ["/d", "/c", "az", ...args], { timeout: 60000 }) : exec("az", args, { timeout: 60000 }))
      .catch((e) => ({ code: -1, stdout: "", stderr: String(e) }));
    if (r.code !== 0) {
      const why = (r.stderr || r.stdout).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
      if (/az login|login|expired|refresh token/i.test(why)) throw new Error("Not signed in to Azure: run az login in a terminal, then refresh.");
      if (/not recognized|not found|no such file|cannot find/i.test(why)) throw new Error("Azure CLI (az) not found: install it and run az login.");
      throw new Error(`Azure CLI: ${why || "no token"}`);
    }
    const j = JSON.parse(r.stdout);
    const expires = Number(j.expires_on) * 1000 || Date.parse(j.expiresOn) || Date.now() + 30 * 60000;
    this.auth = { token: j.accessToken, until: expires - 5 * 60000 };
    return j.accessToken;
  }

  // `denied`: what a rejected token means for this call.
  async call(url, body, denied) {
    const token = await this.token();
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const options = body ? { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers };
    const res = await fetch(url, options);
    // A rejected token answers 401, or 203 with a sign-in page.
    if (res.status === 401 || res.status === 203) { this.auth = null; throw new Error(denied); }
    if (!res.ok) {
      let message = "";
      try { message = (await res.json())?.message ?? ""; } catch {}
      throw new Error(`Azure DevOps ${res.status}${message ? `: ${message}` : ""}`);
    }
    return res.json();
  }

  api(org, path, body, host = "dev.azure.com") {
    return this.call(`https://${host}/${encodeURIComponent(org)}/${path}`, body, `No access to the organization ${org} with your az login account.`);
  }

  // Every organization the az login account belongs to, asked at most once an hour.
  async organizations() {
    if (this.orgs && Date.now() - this.orgs.at < ORGS_TTL) return this.orgs.names;
    const denied = "Azure DevOps doesn't know your az login account.";
    const me = await this.call(`${VSSPS}/profile/profiles/me?api-version=7.1`, null, denied);
    const list = await this.call(`${VSSPS}/accounts?memberId=${encodeURIComponent(me.publicAlias || me.id)}&api-version=7.1`, null, denied);
    this.orgs = { names: orgNames(list), at: Date.now() };
    return this.orgs.names;
  }

  // The repository's Azure Repos remote (origin first) names the organization and the project.
  async resolve(cwd, on) {
    const r = await exec("git", ["remote", "-v"], { cwd, on }).catch(() => null);
    const remotes = (r?.code === 0 ? r.stdout : "").split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p[1]);
    for (const [, url] of [...remotes.filter((p) => p[0] === "origin"), ...remotes]) {
      const hit = parseRemote(url);
      if (hit) return hit;
    }
    return null;
  }

  async typesOf(org, project) {
    const id = `${org}/${project}`;
    if (this.types[id]) return this.types[id];
    try {
      const saved = JSON.parse(localStorage.getItem(`types:${id}`) ?? "null");
      if (saved && Date.now() - saved.at < TYPES_TTL) return (this.types[id] = saved.info);
    } catch {}
    try {
      const info = typeInfo(await this.api(org, `${encodeURIComponent(project)}/_apis/wit/workitemtypes?api-version=7.1`));
      localStorage.setItem(`types:${id}`, JSON.stringify({ at: Date.now(), info }));
      return (this.types[id] = info);
    } catch { return {}; }
  }

  // One project's work items, or with project null every project's in the organization.
  async load(org, project) {
    const p = project ? `${encodeURIComponent(project)}/` : "";
    const q = await this.api(org, `${p}_apis/wit/wiql?$top=${LIMIT}&api-version=7.1`, { query: project ? WIQL : WIQL_ALL });
    const ids = (q.workItems ?? []).map((w) => w.id).slice(0, LIMIT);
    if (!ids.length) return [];
    const w = await this.api(org, `${p}_apis/wit/workitems?ids=${ids.join(",")}&fields=${FIELDS.join(",")}&errorPolicy=omit&api-version=7.1`);
    const items = toItems(w.value, org);
    // The type and state colors of every project in the list.
    await Promise.all([...new Set(items.map((i) => i.project || project).filter(Boolean))].map((name) => this.typesOf(org, name)));
    return items;
  }

  // All: every organization's, merged. An organization that refuses is left out; if all do, its error shows.
  async loadEverywhere() {
    const orgs = await this.organizations();
    const results = await Promise.all(orgs.map((org) => this.load(org, null).then((items) => ({ items }), (e) => ({ error: e }))));
    const ok = results.filter((r) => r.items);
    if (orgs.length && !ok.length) throw results[0].error;
    return ok.flatMap((r) => r.items).sort(byChange).slice(0, LIMIT);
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
        const id = all ? "*" : `${target.org}/${target.project}`, cached = this.cache.get(id);
        if (cached) { this.items = cached.items; cx.notify(); }
        if (cached && !force && Date.now() - cached.at < FRESH) return;
        if (all && force) this.orgs = null;
        const items = all ? await this.loadEverywhere() : await this.load(target.org, target.project);
        this.cache.set(id, { items, at: Date.now() });
        if (this.scope() !== context) return;
        this.items = items; this.error = null;
      } catch (e) {
        if (this.scope() === context) this.error = e?.message ?? String(e);
      } finally { this.loading = false; cx.notify(); }
    });
  }

  // Rows are selected by key: with All, two organizations can have the same id.
  select(key, cx) {
    this.selected = key;
    const at = this.items.findIndex((i) => i.key === key);
    if (at >= 0) this.scroll.scroll_to_item(at);
    this.loadDetail(cx);
  }

  // Where an item lives: its own organization and project, else the folder's.
  where(item) {
    return { org: item.org || this.target?.org, project: item.project || this.target?.project };
  }

  // The selected item's fields and comments. Kept per item until the list says it changed.
  loadDetail(cx, force = false) {
    const key = this.selected, item = this.items.find((i) => i.key === key);
    if (!item || checking()) return;
    const { org, project } = this.where(item);
    if (!org || !project) return;
    const k = key, have = this.details.get(k), id = item.id;
    if (have?.loading || (!force && have && have.changed === item.changed)) return;
    this.details.set(k, { ...(have ?? {}), loading: true, error: null, changed: item.changed });
    cx.spawn(async (cx) => {
      // Moving through the list with j/k: only the item it stops on loads.
      if (!have?.detail) await cx.sleep(150);
      if (this.selected !== key) {
        if (have?.detail) this.details.set(k, { ...have, loading: false }); else this.details.delete(k);
        return;
      }
      try {
        const p = encodeURIComponent(project);
        const [w, c] = await Promise.all([
          this.api(org, `${p}/_apis/wit/workitems/${id}?api-version=7.1`),
          this.api(org, `${p}/_apis/wit/workItems/${id}/comments?$top=50&order=desc&api-version=7.1-preview.4`).catch(() => null),
        ]);
        let detail = toDetail(w, c);
        const unknown = mentionIds(detail).filter((g) => !(g in this.people));
        if (unknown.length) {
          const r = await this.api(org, `_apis/identities?identityIds=${unknown.join(",")}&api-version=7.1`, null, "vssps.dev.azure.com").catch(() => null);
          for (const g of unknown) this.people[g] = "";
          for (const person of r?.value ?? []) this.people[String(person.id).toLowerCase()] = person.providerDisplayName || person.customDisplayName || "";
        }
        detail = nameMentions(detail, this.people);
        this.details.set(k, { detail, changed: item.changed, loading: false, error: null });
      } catch (e) {
        this.details.set(k, { ...(this.details.get(k) ?? {}), loading: false, error: e?.message ?? String(e) });
      } finally { cx.notify(); }
    });
  }

  // The list in the browser: the project's Recently updated, or with All the organization's home
  // (of the selected item, else the first one).
  listUrl() {
    if (!this.all) return this.target ? recentUrl(this.target.org, this.target.project) : null;
    const org = (this.items.find((i) => i.key === this.selected) ?? this.items[0])?.org ?? this.orgs?.names?.[0];
    return org ? orgUrl(org) : null;
  }

  onKey(e, cx) {
    const keys = this.items.map((i) => i.key), k = e.keystroke;
    const next = step(e, keys, this.selected);
    if (next !== null) this.select(next, cx);
    else if (k === "enter") {
      const item = this.items.find((i) => i.key === this.selected), at = item ? this.where(item) : null;
      if (at?.org && at.project) openUrl(itemUrl(at.org, at.project, item.id));
    }
    else if (k === "x" && this.selected !== null) this.selected = null;
    else if (k === "o" && this.listUrl()) openUrl(this.listUrl());
    else if (k === "a") this.toggleAll(cx);
    else if (k === "r") { this.refresh(cx, true); this.loadDetail(cx, true); }
    else if (k === "escape") leave();
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(item, t) {
    const { org, project } = this.where(item);
    const type = this.types[`${org}/${project}`]?.[item.type], state = type?.states?.[item.state], on = this.selected === item.key;
    return h_flex().id(`wi-${item.key}`).h(46).flex_none().pr(10).gap(9).items_center().rounded(6).cursor_pointer()
      .when(on, (e) => e.bg(t.foreground + "2e")).hover((s) => s.bg(on ? t.foreground + "2e" : t.foreground + "14"))
      .tooltip(`${item.type} ${item.id}${this.all ? ` · ${project} @${org}` : ""}\n${item.title}\nDouble-click: open in Azure DevOps`)
      .on_click((e, cx) => {
        if (e.click_count >= 2) openUrl(itemUrl(org, project, item.id));
        else this.select(item.key, cx);
        this.handle.focus();
        cx.notify();
      })
      .child(div().w(3).h(30).flex_none().rounded(2).bg(type?.color ?? t.dim))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().min_w(0).gap(6).items_center()
          .child(div().flex_none().text_size(11).text_color(t.dim).child(String(item.id)))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(item.title)))
        .child(h_flex().min_w(0).gap(6).items_center().text_size(11).text_color(t.muted)
          .child(div().size(7).flex_none().rounded(4).bg(state?.color ?? t.dim))
          .child(div().flex_none().child(item.state))
          .child(div().flex_none().text_color(t.dim).child("·"))
          // With All, the project follows the type and takes what room is left.
          .child(this.all ? div().flex_none().child(item.type) : div().flex_1().min_w(0).truncate().child(item.type))
          .when(this.all, (e) => e.child(div().flex_none().text_color(t.dim).child("·"))
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(project ?? "")))
          .child(div().flex_none().text_color(t.dim).child(ago(item.changed)))));
  }

  detail(t, item) {
    const { org, project } = this.where(item), entry = this.details.get(item.key) ?? {};
    const d = entry.detail, type = this.types[`${org}/${project}`]?.[item.type], state = type?.states?.[item.state];
    if (!entry.loading && entry.changed !== item.changed) this.pendingDetail = true;
    return detailPane(t, ICONS, {
      id: "devops-detail", key: `${item.key}-${entry.changed ?? ""}`,
      kicker: `${item.type} ${item.id}`, stripe: type?.color ?? t.dim, title: item.title,
      meta: [{ text: item.state, dot: state?.color ?? t.dim }, { text: this.all ? project : null }, { text: d?.iteration }, { text: d?.tags?.join(", ") }],
      url: itemUrl(org, project, item.id), openTip: "Open in Azure DevOps (Enter)",
      onClose: (cx) => { this.selected = null; cx.notify(); },
      loading: entry.loading, error: entry.error,
      sections: d?.sections, comments: d ? d.comments : null,
    });
  }

  // Shown instead of the list: what's missing.
  notice(t) {
    const folder = String(here().cwd ?? "").split(/[\\/]+/).filter(Boolean).pop() ?? "";
    const text = this.error ? this.error
      : this.loading && !this.items.length ? "Loading work items…"
      : this.all ? (this.items.length ? null
        : this.orgs && !this.orgs.names.length ? "Your az login account belongs to no Azure DevOps organization."
        : `No open work items assigned to you changed in the last ${DAYS} days, in any project`)
      : !here().cwd ? "No folder. Switch on All to see yours from every project."
      : !this.target ? `${folder} isn't in a repository with an Azure Repos remote. Switch on All to see yours from every project.`
      : !this.items.length ? `No open work items assigned to you changed in the last ${DAYS} days`
      : null;
    if (!text) return null;
    return div().p(14).text_size(12).line_height("18px").text_color(this.error ? t.ansi1 : t.dim).child(text);
  }

  // The scope line under the header: this project, or every one (the All switch).
  scopeLine(t, target) {
    const orgs = this.orgs?.names ?? [];
    const folder = String(here().cwd ?? "").split(/[\\/]+/).filter(Boolean).pop() ?? "";
    const about = this.all ? `Every project of ${orgs.length ? orgs.join(", ") : "your organizations"}`
      : target ? `${target.org} / ${target.project} (from the git remote)` : "The focused folder's project";
    return h_flex().id("devops-project").h(30).flex_none().px(14).gap(6).items_center().border_b(1).border_color(t.border).text_size(11)
      .tooltip(`${about}\nAssigned to you (az login)\nStates: ${STATES.join(", ")}\nChanged in the last ${DAYS} days`)
      .child(svg(I("devops")).size(12).flex_none().text_color(t.muted))
      .when(this.all, (e) => e.child(div().min_w(0).truncate().text_color(t.foreground).child("All projects"))
        .when(orgs.length === 1, (e) => e.child(div().flex_none().text_color(t.dim).child(`@${orgs[0]}`)))
        .when(orgs.length > 1, (e) => e.child(div().flex_none().text_color(t.dim).child(`${orgs.length} organizations`))))
      .when(Boolean(target), (e) => e
        .child(div().min_w(0).truncate().text_color(t.foreground).child(target.project))
        .child(div().flex_none().text_color(t.dim).child(`@${target.org}`)))
      .when(!this.all && !target, (e) => e.child(div().min_w(0).truncate().text_color(t.dim).child(folder || "No folder")))
      .child(div().flex_1())
      .child(div().flex_none().text_color(t.dim).child(`Mine · ${DAYS} days`))
      .child(allSwitch(t, "devops-all", this.all, (cx) => this.toggleAll(cx), "All: yours from every project of your organizations (a)"));
  }

  render(cx) {
    const visible = this.shown();
    if (visible && (this.scope() !== this.context || (!this.wasShown && Date.now() - this.at > FRESH))) this.refresh(cx);
    this.wasShown = visible;
    takeFocus(this, "devops", cx, () => this.handle.focus());
    const t = theme(), target = this.all ? null : this.target, listed = this.all || Boolean(target);
    const notice = this.notice(t), open = this.listUrl();
    const item = listed ? this.items.find((i) => i.key === this.selected) : null;
    this.pendingDetail = false;
    const list = v_flex().id("devops-list").flex_1().min_h(0).p(6).overflow_y_scrollbar().track_scroll(this.scroll)
      .children(this.items.map((i) => this.row(i, t)));
    const view = fade(v_flex().id("devops").track_focus(this.handle))
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(11).text_color(t.muted).child("WORK ITEMS"))
        .when(this.items.length > 0, (e) => e.child(div().px(5).py(1).rounded(6).text_size(10).text_color(t.muted).child(String(this.items.length))))
        .when(this.loading, (e) => e.child(svg(I("spinner")).size(12).text_color(t.working).spin(900)))
        .child(div().flex_1())
        .child(chip(t, "devops-refresh", null, I("refresh"), (cx) => { this.refresh(cx, true); this.loadDetail(cx, true); }, "Refresh (r)"))
        .when(Boolean(open), (e) => e.child(chip(t, "devops-open", "Open", I("external"), () => openUrl(open),
          this.all ? "The organization in Azure DevOps: My work items (o)" : "Recently updated in Azure DevOps (o)"))))
      .child(this.scopeLine(t, target))
      .when(Boolean(notice), (e) => e.child(notice))
      .when(listed && this.items.length > 0, (e) => e.child(split(this, t, "devops", list, item ? this.detail(t, item) : null)));
    // The list changed under the shown item (or it was never loaded): fetch it again.
    if (this.pendingDetail && visible) this.loadDetail(cx);
    return view;
  }
}
