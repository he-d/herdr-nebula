// Where a pull request for a branch is created, from the remote's URL, with no imports so node
// can test it: GitHub's and Azure DevOps' own "create" pages with the branch filled in. The
// person finishes there (title, reviewers, linked work items, the repository's template).

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const strip = (repo) => repo.replace(/\.git$/i, "");

// { host: "github", owner, repo } | { host: "azure", org, project, repo } | null (any other host).
export function prTarget(remote) {
  const u = String(remote ?? "").trim();
  let m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(u);
  if (m) return { host: "github", owner: m[1], repo: m[2] };
  // git@ssh.dev.azure.com:v3/org/project/repo, org@vs-ssh.visualstudio.com:v3/org/project/repo
  m = /^(?:ssh:\/\/)?[^@/\s]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)[:/]v3\/([^/]+)\/([^/]+)\/([^/]+?)\/?$/i.exec(u);
  if (m) return { host: "azure", org: decode(m[1]), project: decode(m[2]), repo: decode(strip(m[3])) };
  // https://[user@]dev.azure.com/org/[project/]_git/repo, https://org.visualstudio.com/[DefaultCollection/][project/]_git/repo
  let org, rest;
  if ((m = /^https?:\/\/(?:[^@/]+@)?dev\.azure\.com\/([^/]+)\/(.+)$/i.exec(u))) [, org, rest] = m;
  else if ((m = /^https?:\/\/(?:[^@/]+@)?([^./]+)\.visualstudio\.com\/(.+)$/i.exec(u))) { org = m[1]; rest = m[2].replace(/^DefaultCollection\//i, ""); }
  else return null;
  const parts = rest.split("/").filter(Boolean), git = parts.indexOf("_git");
  if (git < 0 || !parts[git + 1]) return null;
  const repo = strip(parts[git + 1]);
  // Without a project in the URL the project is named like the repository.
  return { host: "azure", org: decode(org), project: decode(git === 0 ? repo : parts[git - 1]), repo: decode(repo) };
}

// The page that creates a pull request from `branch`, or null when the host isn't one of the two.
export function prUrl(remote, branch) {
  const t = prTarget(remote), e = encodeURIComponent;
  if (!t || !branch) return null;
  if (t.host === "github") return `https://github.com/${t.owner}/${t.repo}/pull/new/${branch.split("/").map(e).join("/")}`;
  return `https://dev.azure.com/${e(t.org)}/${e(t.project)}/_git/${e(t.repo)}/pullrequestcreate?sourceRef=${e(branch)}`;
}
