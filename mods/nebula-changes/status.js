// `git status --porcelain=v2 --branch --show-stash -z` in one read, with no imports so node can
// test it. One git call instead of five matters: every process start is slow on some machines
// (on Windows with a virus scanner, a second and more).
//
// { head: commit id or null before the first commit, branch: name or null when detached,
//   upstream: true when the branch tracks one it can compare with, ahead, behind, stashes,
//   entries: [{ path, xy }] } with v1's XY letters (" " for unchanged, "??" for untracked).
export function parseStatus(text) {
  const out = { head: null, branch: null, upstream: false, ahead: 0, behind: 0, stashes: 0, entries: [] };
  const fields = text.split("\0");
  const fileAt = (field, n) => field.split(" ").slice(n).join(" ");
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    if (f.startsWith("# ")) {
      const [, key, ...rest] = f.split(" "), value = rest.join(" ");
      if (key === "branch.oid") out.head = value === "(initial)" ? null : value;
      else if (key === "branch.head") out.branch = value === "(detached)" ? null : value;
      else if (key === "branch.ab") {
        const m = /^\+(\d+) -(\d+)$/.exec(value);
        if (m) { out.upstream = true; out.ahead = +m[1]; out.behind = +m[2]; }
      }
      else if (key === "stash") out.stashes = Number(value) || 0;
    }
    // 1 XY sub mH mI mW hH hI path
    else if (f[0] === "1") out.entries.push({ xy: f.slice(2, 4).replace(/\./g, " "), path: fileAt(f, 8) });
    // 2 XY sub mH mI mW hH hI Xscore path, then the old path as its own field
    else if (f[0] === "2") { out.entries.push({ xy: f.slice(2, 4).replace(/\./g, " "), path: fileAt(f, 9) }); i++; }
    // u XY sub m1 m2 m3 mW h1 h2 h3 path
    else if (f[0] === "u") out.entries.push({ xy: f.slice(2, 4), path: fileAt(f, 10) });
    else if (f[0] === "?") out.entries.push({ xy: "??", path: f.slice(2) });
  }
  return out;
}
