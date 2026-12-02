// Your open Azure DevOps work items in the project the focused folder's repository belongs to
// (its Azure Repos remote), most recently changed first. Click one (or move with j/k) and it
// shows below the list: its text and comments. Signs in through the Azure CLI (`az login`).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, theme, layout, window, checking } from "herdr";
import { takeFocus, leave, fade, step } from "./section.js";
import { here, hereKey, findNode, platform, openUrl, chip, split, detailPane } from "./worklist.js";
import { ago } from "./text.js";
import { RESOURCE, DAYS, LIMIT, FIELDS, STATES, WIQL, parseRemote, recentUrl, itemUrl, toItems, typeInfo, toDetail, mentionIds, nameMentions } from "./ado.js";

const I = (name) => `mods/nebula-devops/${name}.svg`;
const ICONS = { external: I("external"), close: I("close") };
// A list younger than this shows as is; the panel fetches again when it's older.
const FRESH = 60 * 1000, POLL = 3 * 60 * 1000, TYPES_TTL = 24 * 60 * 60 * 1000;

export default class DevOps extends View {
  init(_props, cx) {
    this.items = []; this.target = null; this.error = null; this.loading = false;
    this.selected = null; this.at = 0; this.context = null;
    this.auth = null;           // { token, until }: memory only, never written anywhere
    this.types = {};            // "org/project" -> type colors and states
    this.cache = new Map();     // "org/project" -> { items, at }
    this.details = new Map();   // "org/project#id" -> { detail, changed, loading, error }: memory only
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

  async api(org, path, body, host = "dev.azure.com") {
    const token = await this.token();
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const options = body ? { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers };
    const res = await fetch(`https://${host}/${encodeURIComponent(org)}/${path}`, options);
    // A rejected token answers 401, or 203 with a sign-in page.
    if (res.status === 401 || res.status === 203) { this.auth = null; throw new Error(`No access to the organization ${org} with your az login account.`); }
    if (!res.ok) {
      let message = "";
      try { message = (await res.json())?.message ?? ""; } catch {}
      throw new Error(`Azure DevOps ${res.status}${message ? `: ${message}` : ""}`);
    }
    return res.json();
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

  async load({ org, project }) {
    const p = encodeURIComponent(project);
    const q = await this.api(org, `${p}/_apis/wit/wiql?$top=${LIMIT}&api-version=7.1`, { query: WIQL });
    const ids = (q.workItems ?? []).map((w) => w.id).slice(0, LIMIT);
    if (!ids.length) return [];
    const [w] = await Promise.all([
      this.api(org, `${p}/_apis/wit/workitems?ids=${ids.join(",")}&fields=${FIELDS.join(",")}&errorPolicy=omit&api-version=7.1`),
      this.typesOf(org, project),
    ]);
    return toItems(w.value);
  }

  refresh(cx, force = false) {
    if (this.loading || checking()) return;
    const { cwd, on } = here(), context = hereKey();
    if (context !== this.context) { this.context = context; this.error = null; this.selected = null; }
    this.at = Date.now();
    if (!cwd) { this.target = null; this.items = []; return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const target = await this.resolve(cwd, on);
        if (hereKey() !== context) return;
        this.target = target;
        if (!target) { this.items = []; this.error = null; return; }
        const id = `${target.org}/${target.project}`, cached = this.cache.get(id);
        if (cached) { this.items = cached.items; cx.notify(); }
        if (cached && !force && Date.now() - cached.at < FRESH) return;
        const items = await this.load(target);
        this.cache.set(id, { items, at: Date.now() });
        if (hereKey() !== context) return;
        this.items = items; this.error = null;
      } catch (e) {
        if (hereKey() === context) this.error = e?.message ?? String(e);
      } finally { this.loading = false; cx.notify(); }
    });
  }

  select(id, cx) {
    this.selected = id;
    const at = this.items.findIndex((i) => i.id === id);
    if (at >= 0) this.scroll.scroll_to_item(at);
    this.loadDetail(cx);
  }

  // The selected item's fields and comments. Kept per item until the list says it changed.
  loadDetail(cx, force = false) {
    const target = this.target, id = this.selected, item = this.items.find((i) => i.id === id);
    if (!target || !item || checking()) return;
    const k = `${target.org}/${target.project}#${id}`, have = this.details.get(k);
    if (have?.loading || (!force && have && have.changed === item.changed)) return;
    this.details.set(k, { ...(have ?? {}), loading: true, error: null, changed: item.changed });
    cx.spawn(async (cx) => {
      // Moving through the list with j/k: only the item it stops on loads.
      if (!have?.detail) await cx.sleep(150);
      if (this.selected !== id) {
        if (have?.detail) this.details.set(k, { ...have, loading: false }); else this.details.delete(k);
        return;
      }
      try {
        const p = encodeURIComponent(target.project);
        const [w, c] = await Promise.all([
          this.api(target.org, `${p}/_apis/wit/workitems/${id}?api-version=7.1`),
          this.api(target.org, `${p}/_apis/wit/workItems/${id}/comments?$top=50&order=desc&api-version=7.1-preview.4`).catch(() => null),
        ]);
        let detail = toDetail(w, c);
        const unknown = mentionIds(detail).filter((g) => !(g in this.people));
        if (unknown.length) {
          const r = await this.api(target.org, `_apis/identities?identityIds=${unknown.join(",")}&api-version=7.1`, null, "vssps.dev.azure.com").catch(() => null);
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

  onKey(e, cx) {
    const ids = this.items.map((i) => i.id), k = e.keystroke;
    const next = step(e, ids, this.selected);
    if (next !== null) this.select(next, cx);
    else if (k === "enter" && this.target) { if (ids.includes(this.selected)) openUrl(itemUrl(this.target.org, this.target.project, this.selected)); }
    else if (k === "x" && this.selected !== null) this.selected = null;
    else if (k === "o" && this.target) openUrl(recentUrl(this.target.org, this.target.project));
    else if (k === "r") { this.refresh(cx, true); this.loadDetail(cx, true); }
    else if (k === "escape") leave();
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(item, t, info) {
    const type = info?.[item.type], state = type?.states?.[item.state], on = this.selected === item.id;
    const { org, project } = this.target;
    return h_flex().id(`wi-${item.id}`).h(46).flex_none().pr(10).gap(9).items_center().rounded(6).cursor_pointer()
      .when(on, (e) => e.bg(t.foreground + "2e")).hover((s) => s.bg(on ? t.foreground + "2e" : t.foreground + "14"))
      .tooltip(`${item.type} ${item.id}\n${item.title}\nDouble-click: open in Azure DevOps`)
      .on_click((e, cx) => {
        if (e.click_count >= 2) openUrl(itemUrl(org, project, item.id));
        else this.select(item.id, cx);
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
          .child(div().flex_1().min_w(0).truncate().child(item.type))
          .child(div().flex_none().text_color(t.dim).child(ago(item.changed)))));
  }

  detail(t, info, item) {
    const { org, project } = this.target, entry = this.details.get(`${org}/${project}#${item.id}`) ?? {};
    const d = entry.detail, type = info?.[item.type], state = type?.states?.[item.state];
    if (!entry.loading && entry.changed !== item.changed) this.pendingDetail = true;
    return detailPane(t, ICONS, {
      id: "devops-detail", key: `${item.id}-${entry.changed ?? ""}`,
      kicker: `${item.type} ${item.id}`, stripe: type?.color ?? t.dim, title: item.title,
      meta: [{ text: item.state, dot: state?.color ?? t.dim }, { text: d?.iteration }, { text: d?.tags?.join(", ") }],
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
      : !here().cwd ? "No folder"
      : !this.target ? `${folder} isn't in a repository with an Azure Repos remote, so there is no project to show.`
      : !this.items.length ? `No open work items assigned to you changed in the last ${DAYS} days`
      : null;
    if (!text) return null;
    return div().p(14).text_size(12).line_height("18px").text_color(this.error ? t.ansi1 : t.dim).child(text);
  }

  render(cx) {
    const visible = this.shown();
    if (visible && (hereKey() !== this.context || (!this.wasShown && Date.now() - this.at > FRESH))) this.refresh(cx);
    this.wasShown = visible;
    takeFocus(this, "devops", cx, () => this.handle.focus());
    const t = theme(), target = this.target;
    const info = target ? this.types[`${target.org}/${target.project}`] : null;
    const notice = this.notice(t);
    const item = target ? this.items.find((i) => i.id === this.selected) : null;
    this.pendingDetail = false;
    const list = v_flex().id("devops-list").flex_1().min_h(0).p(6).overflow_y_scrollbar().track_scroll(this.scroll)
      .children(this.items.map((i) => this.row(i, t, info)));
    const view = fade(v_flex().id("devops").track_focus(this.handle))
      .size_full().min_h(0).rounded(8).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(11).text_color(t.muted).child("WORK ITEMS"))
        .when(this.items.length > 0, (e) => e.child(div().px(5).py(1).rounded(6).text_size(10).text_color(t.muted).child(String(this.items.length))))
        .when(this.loading, (e) => e.child(svg(I("spinner")).size(12).text_color(t.working).spin(900)))
        .child(div().flex_1())
        .child(chip(t, "devops-refresh", null, I("refresh"), (cx) => { this.refresh(cx, true); this.loadDetail(cx, true); }, "Refresh (r)"))
        .when(Boolean(target), (e) => e.child(chip(t, "devops-open", "Open", I("external"), () => openUrl(recentUrl(target.org, target.project)), "Recently updated in Azure DevOps (o)"))))
      .when(Boolean(target), (e) => e.child(h_flex().id("devops-project").h(30).flex_none().px(14).gap(6).items_center().border_b(1).border_color(t.border).text_size(11)
        .tooltip(`${target.org} / ${target.project} (from the git remote)\nAssigned to you (az login)\nStates: ${STATES.join(", ")}\nChanged in the last ${DAYS} days`)
        .child(svg(I("devops")).size(12).flex_none().text_color(t.muted))
        .child(div().min_w(0).truncate().text_color(t.foreground).child(target.project))
        .child(div().flex_none().text_color(t.dim).child(`@${target.org}`))
        .child(div().flex_1())
        .child(div().flex_none().text_color(t.dim).child(`Mine · ${DAYS} days`))))
      .when(Boolean(notice), (e) => e.child(notice))
      .when(Boolean(target) && this.items.length > 0, (e) => e.child(split(this, t, "devops", list, item ? this.detail(t, info, item) : null)));
    // The list changed under the shown item (or it was never loaded): fetch it again.
    if (this.pendingDetail && visible) this.loadDetail(cx);
    return view;
  }
}
