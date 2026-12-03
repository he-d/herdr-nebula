// The Changes view's diff, with no imports so node can test it.

// Numbers each unified-diff line once, so a frame only draws the rows on screen. A removed line
// carries its old number, an added one its new number, a context line both (`old`, `number`).
export function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; return { kind: "@", text: line }; }
    const kind = line[0];
    if (kind === "-") return { kind, number: old++, text: line.slice(1) || " " };
    if (kind === "+") return { kind, number: next++, text: line.slice(1) || " " };
    if (kind === " ") return { kind, old: old++, number: next++, text: line.slice(1) || " " };
    return { kind: "", text: line };
  });
}

// Side by side: the rows as pairs { left, right }, each side { kind, number, text } or null for a
// blank. Context stands on both sides; a run of removed lines and the added lines right after it
// pair up line by line, the shorter side padded with blanks. Hunk headers and git's notes
// ("\ No newline at end of file") stay one row across both sides: { kind, text }.
export function splitRows(rows) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    if (row.kind === " ") {
      out.push({ left: { kind: " ", number: row.old, text: row.text }, right: { kind: " ", number: row.number, text: row.text } });
      i++;
    } else if (row.kind === "-" || row.kind === "+") {
      const removed = [], added = [];
      while (i < rows.length && rows[i].kind === "-") removed.push(rows[i++]);
      while (i < rows.length && rows[i].kind === "+") added.push(rows[i++]);
      for (let k = 0; k < Math.max(removed.length, added.length); k++) out.push({ left: removed[k] ?? null, right: added[k] ?? null });
    } else {
      out.push({ kind: row.kind, text: row.text });
      i++;
    }
  }
  return out;
}

// The diff area's width (px at zoom 1) from which Split shows two sides: about 45 characters each.
export const SPLIT_MIN = 760;
