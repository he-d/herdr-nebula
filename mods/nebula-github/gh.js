// GitHub without Herdr: which repository a folder belongs to, the search and the rows.
// No imports, so the tests can load it in Node.

export const DAYS = 30;
export const LIMIT = 100;

// A github.com remote URL -> { owner, repo }, else null. Covers https://[user@]github.com/{owner}/{repo}[.git],
// git@github.com:{owner}/{repo}[.git] and ssh://git@github.com/{owner}/{repo}[.git].
export function parseRemote(url) {
  const u = String(url ?? "").trim();
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(u);
  return m ? { owner: m[1], repo: m[2] } : null;
}

const day = (now, days) => new Date(now - days * 86400000).toISOString().slice(0, 10);
// The signed-in person's (@me: whoever ran `gh auth login`) open issues and pull requests in
// the repository, updated lately.
export const searchQuery = (owner, repo, now = Date.now()) => `repo:${owner}/${repo} ${allQuery(now)}`;
// The same in every repository (the panel's All switch).
export const allQuery = (now = Date.now()) => `is:open assignee:@me updated:>=${day(now, DAYS)}`;
export const repoUrl = (owner, repo) => `https://github.com/${owner}/${repo}`;
export const mineUrl = (owner, repo) => `${repoUrl(owner, repo)}/issues?q=${encodeURIComponent("is:open assignee:@me")}`;
// GitHub's own list of what's assigned to you, across repositories.
export const ALL_URL = "https://github.com/issues/assigned";

const hex = (c) => (/^[0-9a-f]{6}$/i.test(c ?? "") ? `#${c}` : null);
// "https://api.github.com/repos/{owner}/{repo}" -> "owner/repo".
const repoOf = (url) => /\/repos\/([^/]+\/[^/]+)\/?$/.exec(String(url ?? ""))?.[1] ?? "";

// The search's results -> rows, newest change first. `key` tells rows of different
// repositories apart (the All switch lists several).
export function toItems(json) {
  return (json?.items ?? []).filter((i) => i?.number).map((i) => ({
    id: i.number,
    repo: repoOf(i.repository_url),
    key: `${repoOf(i.repository_url)}#${i.number}`,
    kind: i.pull_request ? "pr" : "issue",
    draft: Boolean(i.draft),
    title: i.title ?? "",
    labels: (i.labels ?? []).map((l) => ({ name: l?.name ?? "", color: hex(l?.color) })).filter((l) => l.name),
    changed: i.updated_at ?? "",
    url: i.html_url ?? "",
    body: i.body ?? "",
    author: i.user?.login ?? "",
  })).sort((a, b) => (Date.parse(b.changed) || 0) - (Date.parse(a.changed) || 0) || b.id - a.id);
}

export const kindName = (item) => (item.kind === "pr" ? (item.draft ? "Draft pull request" : "Pull request") : "Issue");

// An issue's comments (oldest first, as GitHub lists them) -> the newest 50, newest first.
export function toComments(list) {
  return (Array.isArray(list) ? list : []).slice(-50).reverse().map((c) => ({
    by: c?.user?.login ?? "", at: c?.created_at ?? "", text: c?.body ?? "", format: "markdown",
  }));
}
