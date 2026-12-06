// Azure DevOps without Herdr: which project a repository belongs to, the query and the rows.
// No imports, so the tests can load it in Node.

// Azure DevOps' resource id in Microsoft Entra ID, for `az account get-access-token`.
export const RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
export const DAYS = 30;
export const LIMIT = 200;
export const FIELDS = ["System.Id", "System.TeamProject", "System.WorkItemType", "System.Title", "System.State", "System.ChangedDate"];
// The states the list shows: work that is still open. Change this list to show others; a
// state a project's process doesn't have simply matches nothing.
export const STATES = ["New", "Active", "Waiting", "Reopen", "Specify / Estimate"];
const quote = (s) => `'${s.replace(/'/g, "''")}'`;
// The signed-in person's work items (@me: whoever ran `az login`) in those states, changed
// lately, without the types Azure DevOps hides from its boards (test plans and suites,
// code reviews, feedback, shared steps).
export const WIQL = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @me AND [System.WorkItemType] NOT IN GROUP 'Microsoft.HiddenCategory' AND [System.State] IN (${STATES.map(quote).join(", ")}) AND [System.ChangedDate] >= @today - ${DAYS} ORDER BY [System.ChangedDate] DESC`;
// The same in every project of an organization (the panel's All switch). Without a project
// there is no category to name, so the hidden types are listed by name.
export const HIDDEN_TYPES = ["Code Review Request", "Code Review Response", "Feedback Request", "Feedback Response", "Shared Steps", "Shared Parameter", "Test Plan", "Test Suite"];
export const WIQL_ALL = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @me AND [System.WorkItemType] NOT IN (${HIDDEN_TYPES.map(quote).join(", ")}) AND [System.State] IN (${STATES.map(quote).join(", ")}) AND [System.ChangedDate] >= @today - ${DAYS} ORDER BY [System.ChangedDate] DESC`;

// The organizations the signed-in account belongs to (the accounts call) -> their names, sorted.
export function orgNames(json) {
  return [...new Set((json?.value ?? []).map((a) => a?.accountName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// An Azure Repos remote URL -> { org, project }, else null. Covers
// https://[user@]dev.azure.com/{org}/{project}/_git/{repo} (also /{org}/_git/{repo},
// where the repo is named like its project), https://{org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo}
// and the SSH forms {user}@ssh.dev.azure.com:v3/{org}/{project}/{repo}.
export function parseRemote(url) {
  const u = String(url ?? "").trim();
  let m = /^(?:ssh:\/\/)?[^@/\s]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)[:/]v3\/([^/]+)\/([^/]+)\/[^/]+$/i.exec(u);
  if (m) return { org: decode(m[1]), project: decode(m[2]) };
  let org, rest;
  if ((m = /^https?:\/\/(?:[^@/]+@)?dev\.azure\.com\/([^/]+)\/(.+)$/i.exec(u))) [, org, rest] = m;
  else if ((m = /^https?:\/\/(?:[^@/]+@)?([^./]+)\.visualstudio\.com\/(.+)$/i.exec(u))) { org = m[1]; rest = m[2].replace(/^DefaultCollection\//i, ""); }
  else return null;
  const parts = rest.split("/").filter(Boolean), git = parts.indexOf("_git");
  if (git < 0 || !parts[git + 1]) return null;
  const project = git === 0 ? parts[git + 1].replace(/\.git$/i, "") : parts[git - 1];
  return { org: decode(org), project: decode(project) };
}

const base = (org, project) => `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}`;
export const recentUrl = (org, project) => `${base(org, project)}/_workitems/recentlyupdated/`;
export const itemUrl = (org, project, id) => `${base(org, project)}/_workitems/edit/${id}`;
// The organization's home: its projects and "My work items".
export const orgUrl = (org) => `https://dev.azure.com/${encodeURIComponent(org)}`;

// Newest change first, then the higher id.
export const byChange = (a, b) => (Date.parse(b.changed) || 0) - (Date.parse(a.changed) || 0) || b.id - a.id;

// Work items from the REST API -> rows, newest change first (the batch call returns them by id).
// Each row knows its organization and project; `key` tells rows of different organizations apart.
export function toItems(values, org = "") {
  return (values ?? []).filter((v) => v?.fields).map((v) => ({
    id: v.id,
    key: `${org}/${v.id}`,
    org,
    project: v.fields["System.TeamProject"] ?? "",
    type: v.fields["System.WorkItemType"] ?? "",
    title: v.fields["System.Title"] ?? "",
    state: v.fields["System.State"] ?? "",
    changed: v.fields["System.ChangedDate"] ?? "",
  })).sort(byChange);
}

const hex = (c) => (/^[0-9a-f]{6}$/i.test(c ?? "") ? `#${c}` : null);

// The project's work item types -> { [type]: { color, states: { [state]: { color, category } } } }.
export function typeInfo(json) {
  const info = {};
  for (const t of json?.value ?? []) {
    const states = {};
    for (const s of t.states ?? []) states[s.name] = { color: hex(s.color), category: s.category };
    info[t.name] = { color: hex(t.color), states };
  }
  return info;
}

// The rich text fields a work item shows, in this order; any custom field holding rich text
// (a process's own "Concept details") follows, named after its reference name.
const SECTIONS = [
  ["System.Description", "Description"],
  ["Microsoft.VSTS.TCM.ReproSteps", "Repro steps"],
  ["Microsoft.VSTS.Common.AcceptanceCriteria", "Acceptance criteria"],
  ["Microsoft.VSTS.TCM.SystemInfo", "System info"],
];
const words = (ref) => ref.replace(/^Custom\./, "").replace(/[_.]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();

// One work item and its comments (newest first, as the comments call returns them) -> what
// the detail shows. Each text says whether it's "markdown" or "html".
export function toDetail(item, comments) {
  const f = item?.fields ?? {}, formats = item?.multilineFieldsFormat ?? {};
  const format = (ref) => (formats[ref] === "markdown" ? "markdown" : "html");
  const known = SECTIONS.filter(([ref]) => typeof f[ref] === "string").map(([ref, title]) => ({ title, text: f[ref], format: format(ref) }));
  const custom = Object.keys(f).filter((ref) => ref.startsWith("Custom.") && typeof f[ref] === "string" && (formats[ref] || /<\/?[a-z][^>]*>/i.test(f[ref])))
    .sort().map((ref) => ({ title: words(ref), text: f[ref], format: format(ref) }));
  const iteration = String(f["System.IterationPath"] ?? "");
  return {
    id: item?.id,
    iteration: iteration.includes("\\") ? iteration.split("\\").pop() : "",
    tags: String(f["System.Tags"] ?? "").split(";").map((s) => s.trim()).filter(Boolean),
    sections: [...known, ...custom],
    comments: (comments?.comments ?? []).filter((c) => c && !c.isDeleted).map((c) => ({
      by: c.createdBy?.displayName ?? "", at: c.createdDate ?? "", text: c.text ?? "", format: c.format === "markdown" ? "markdown" : "html",
    })),
  };
}

// Markdown mentions are "@<identity id>"; the identities call names them.
const MENTION = /@<([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi;
const texts = (d) => [...d.sections, ...d.comments].filter((x) => x.format === "markdown").map((x) => x.text);
export function mentionIds(detail) {
  return [...new Set(texts(detail).flatMap((t) => [...t.matchAll(MENTION)].map((m) => m[1].toLowerCase())))];
}
export function nameMentions(detail, names) {
  const named = (x) => (x.format === "markdown" ? { ...x, text: x.text.replace(MENTION, (_m, id) => `**@${names[id.toLowerCase()] || "someone"}**`) } : x);
  return { ...detail, sections: detail.sections.map(named), comments: detail.comments.map(named) };
}
