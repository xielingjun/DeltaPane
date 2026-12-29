import type { Anchor, Diff, Side } from "./types.ts";
import type { BufferState } from "./model.ts";

export type Fold = { leftStart: number; rightStart: number; len: number };
export const foldKey = (f: Fold) =>
  f.leftStart + "/" + f.rightStart + "/" + f.len;
export const firstRow = (f: Fold, s: Side) => (s ? f.rightStart : f.leftStart);

// Physical rows are zero-based here. Exclude gaps and preserve the context
// on the side of a change, including pure insertions at either boundary.
export function foldPlan(
  diff: Diff,
  context: number,
  anchors: Anchor[],
): Fold[] {
  const result: Fold[] = [];
  const pads = diff.spaces ?? [];
  let l = 0,
    r = 0,
    p = 0,
    a = 0;
  function span(n: number, before: boolean, after: boolean) {
    if (!n) return;
    let start = before ? context : 0;
    function add(end: number) {
      if (end - start > (context ? 1 : 0))
        result.push({
          leftStart: l + start,
          rightStart: r + start,
          len: end - start,
        });
    }
    // A manually aligned row is a landmark, even when the code matches.
    while (a < anchors.length && anchors[a][0] <= l + n) {
      const row = anchors[a++][0] - 1 - l;
      if (row < 0) continue;
      add(row - context);
      start = row + 1 + context;
    }
    add(n - (after ? context : 0));
    l += n;
    r += n;
  }
  for (let i = 0; i <= diff.hunks.length; i++) {
    const h = diff.hunks[i];
    const x = h?.leftStart ?? diff.leftLines,
      y = h?.rightStart ?? diff.rightLines;
    let before = i > 0;
    // Ignored rows may create physical padding on either side. Don't fold
    // through those spacers, even if the two runs have equal total length.
    while (p < pads.length) {
      const [side, at, rows] = pads[p];
      const offset = side ? at - r : at - l;
      if (offset < 0) {
        p++;
        continue;
      }
      if (
        l + offset + (side ? rows : 0) > x ||
        r + offset + (side ? 0 : rows) > y
      )
        break;
      span(offset, before, true);
      if (side) l += rows;
      else r += rows;
      before = true;
      p++;
    }
    if (x - l === y - r) span(x - l, before, !!h);
    if (h) {
      l = x + h.leftLen;
      r = y + h.rightLen;
    }
  }
  return result;
}

export function addAnchor(
  existing: Anchor[],
  point: Anchor,
  limits: Anchor,
): Anchor[] | null {
  if (point.some((n, i) => !Number.isInteger(n) || n < 1 || n > limits[i]))
    return null;
  const next = [...existing, point].sort((a, b) => a[0] - b[0]);
  return next.every(
    ([l, r], i) => !i || (l > next[i - 1][0] && r > next[i - 1][1]),
  )
    ? next
    : null;
}

function breaks(text: string) {
  let count = 0;
  const re = /\r\n?|\n/g;
  while (re.exec(text)) count++;
  return count;
}

// Track anchors across edits using the exact changed interval. An anchor on
// deleted text is dropped instead of being silently moved to unrelated code.
export function remapAnchors(
  anchors: Anchor[],
  side: Side,
  previous: BufferState,
  current: BufferState,
) {
  const old = previous.text,
    next = current.text;
  if (!anchors.length || old === next) return anchors;
  if (!next) return [];
  // Reuse the edit history's exact range. A new diff between the two texts
  // could incorrectly shift an insertion past identical neighbouring rows.
  const undo = previous.undo.at(-1);
  const reversed = undo && undo === current.redo.at(-1);
  const patch = reversed ? undo : current.undo.at(-1);
  if (!patch) return [];
  let { at, before, after } = patch;
  if (reversed) [before, after] = [after, before];
  if (old[at - 1] === "\r" && (old[at] === "\n" || next[at] === "\n")) {
    at--;
    before = "\r" + before;
    after = "\r" + after;
  }
  if (
    old[at + before.length] === "\n" &&
    (before.endsWith("\r") || after.endsWith("\r"))
  ) {
    before += "\n";
    after += "\n";
  }
  const removed = breaks(before),
    added = breaks(after);
  const atEnd = at + before.length === old.length;
  if (removed === added && !atEnd) return anchors;
  const start = breaks(old.slice(0, at)) + 1;
  const whole = at === 0 || /[\r\n]/.test(old[at - 1]);
  const limit = atEnd ? start + added - Number(/[\r\n]$/.test(next)) : Infinity;
  const result: Anchor[] = [];
  for (const anchor of anchors) {
    const n = anchor[side];
    let row = n;
    const firstAffected = whole ? start : start + 1;
    if (n >= firstAffected + removed) row += added - removed;
    else if (n >= firstAffected + added) continue;
    if (
      row > limit ||
      (result.length && row <= result[result.length - 1][side])
    )
      continue;
    result.push(side ? [anchor[0], row] : [row, anchor[1]]);
  }
  return result;
}

export type EditorSettings = {
  font: string;
  size: number;
  tab: number;
  context: number;
  links: boolean;
};
export const defaults: EditorSettings = {
  font: "",
  size: 15,
  tab: 4,
  context: 3,
  links: true,
};
export const lineHeight = (size: number) =>
  Math.max(24, Math.round(size * 1.7));
export const fontStack = (font: string) =>
  font ? '"' + font + '", var(--mono)' : "var(--mono)";
export const validFont = (font: string) =>
  font.length <= 100 && !/["\\;{}\x00-\x1f]/u.test(font);
export function settingsFrom(raw: string | null): EditorSettings {
  try {
    const data = JSON.parse(raw ?? "{}");
    function value(key: "size" | "tab" | "context", min: number, max: number) {
      const n = data[key];
      return Number.isInteger(n) && n >= min && n <= max ? n : defaults[key];
    }
    return {
      font:
        typeof data.font === "string" && validFont(data.font)
          ? data.font.trim()
          : "",
      size: value("size", 10, 32),
      tab: value("tab", 1, 16),
      context: value("context", 0, 50),
      links: data.links !== false,
    };
  } catch {
    return defaults;
  }
}
