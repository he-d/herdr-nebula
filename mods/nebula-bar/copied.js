// After selecting text in a terminal with the mouse: "Copied to clipboard" and the highlight goes,
// as in the herdr TUI. Herdr's `copy_on_select` puts a mouse selection on the clipboard when the
// button goes up, but leaves it highlighted and says nothing. The bar (main.js, `copied`) shows
// each change of the focused terminal's selection and each left drag and release in the window to a
// SelectionWatch, which tells which release just finished a selection. No imports, tested.

// A selection that changed this shortly before the release was made by that press: a double click
// selects a word and a triple click a line, without a drag.
export const QUICK = 500;
// How long after the release the highlight goes. After a drag at once (the wait lets Herdr copy
// first); after a click long enough for the next click of a triple click, which selects the line.
export const AFTER_DRAG = 50;
export const AFTER_CLICK = 400;

// The focused terminal's selection as one string, or null.
export function selectionKey(f) {
  const s = f?.selection;
  if (!f?.terminal || !s) return null;
  return `${f.terminal} ${s.start.row}:${s.start.col} ${s.end.row}:${s.end.col}`;
}

export class SelectionWatch {
  constructor() {
    this.key = null;
    this.changedAt = -Infinity;
    this.dragAt = null;
  }

  // Each render of the bar (focused() redraws it when the selection changes) and each release.
  see(f, now) {
    const key = selectionKey(f);
    if (key !== this.key) {
      this.key = key;
      this.changedAt = now;
    }
    return key;
  }

  // Each move in the window. The left button held: a drag (selecting, or a splitter, a tab). A move
  // without it ends a drag whose release never came (it ended outside the window).
  move(left, now) {
    if (!left) this.dragAt = null;
    else if (this.dragAt === null) this.dragAt = now;
  }

  // The left button went up. The selection this press made, as { terminal, key, wait } (wait: ms
  // before the highlight goes), or null. Only one that changed during the drag or just now counts:
  // one made before (select all, a copy mode) stays when a click lands on a tab or a button. One
  // cell is what a click without a drag can leave: not a selection.
  release(f, now) {
    const key = this.see(f, now);
    const drag = this.dragAt;
    this.dragAt = null;
    if (!key || this.changedAt < Math.min(drag ?? Infinity, now - QUICK)) return null;
    const { start, end } = f.selection;
    if (start.row === end.row && start.col === end.col) return null;
    return { terminal: f.terminal, key, wait: drag === null ? AFTER_CLICK : AFTER_DRAG };
  }
}
