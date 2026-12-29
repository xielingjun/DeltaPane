import { BlockType, type BlockInfo, type EditorView } from "@codemirror/view";
import type { Diff, Hunk, Side } from "./types.ts";

export type DiffLink = {
  index: number;
  kind: "add" | "remove" | "edit" | "move";
  path: string;
};
type Move = NonNullable<Diff["moves"]>[number] & { index: number };
const ordered = new WeakMap<Diff, [Move[], Move[]]>();

// A move can reverse the order of any two blocks. Share both indexes with
// the line highlighter, and build them only when a snapshot changes.
export function moveRows(diff: Diff, side: Side): Move[] {
  let rows = ordered.get(diff);
  if (!rows) {
    const source = (diff.moves ?? []).map((m, index) => ({ ...m, index }));
    rows = [
      source.slice().sort((a, b) => a.leftStart - b.leftStart),
      source.sort((a, b) => a.rightStart - b.rightStart),
    ];
    ordered.set(diff, rows);
  }
  return rows[side];
}

type Span = [top: number, bottom: number];
function pane(view: EditorView) {
  const { doc } = view.state;
  const origin = view.scrollDOM.getBoundingClientRect().top;
  const offset = view.documentTop - origin;
  const height = view.scrollDOM.clientHeight;
  const gaps = new Map<number, number>();
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>(
    ".df-gap[data-hunk]",
  ))
    gaps.set(Number(el.dataset.hunk), el.getBoundingClientRect().top - origin);

  // A line can contain several blocks, e.g. a spacer followed by text.
  // Only the actual text contributes to the width of the change band.
  function line(row: number): BlockInfo {
    const pos = doc.line(Math.min(row + 1, doc.lines)).from;
    const block = view.lineBlockAt(pos);
    const parts = block.type;
    if (typeof parts === "number") return block;
    return (
      parts.find(
        (p) => p.type === BlockType.Text && p.from <= pos && p.to >= pos,
      ) ?? block
    );
  }
  function span(start: number, count: number, index: number): Span {
    if (!count) {
      // Empty documents still have a first editable line above the spacer.
      const point = !doc.length
        ? offset
        : (gaps.get(index) ??
          offset +
            (start < doc.lines ? line(start).top : line(doc.lines - 1).bottom));
      return [point, point];
    }
    return [offset + line(start).top, offset + line(start + count - 1).bottom];
  }
  return {
    height,
    first: doc.lineAt(view.viewport.from).number - 1,
    last: doc.lineAt(view.viewport.to).number - 1,
    span,
  };
}

// Read just the changes touching either CodeMirror viewport. The extra
// endpoint covers a zero-length insertion widget after the last text line.
function collect(
  rows: Hunk[] | Move[],
  side: Side,
  { first, last }: ReturnType<typeof pane>,
  indexes: Set<number>,
) {
  const start = (r: Hunk | Move) => (side ? r.rightStart : r.leftStart);
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const r = rows[mid];
    const count = "len" in r ? r.len : side ? r.rightLen : r.leftLen;
    if (start(r) + count < first) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < rows.length && start(rows[i]) <= last + 1; i++) {
    const row = rows[i];
    indexes.add("index" in row ? row.index : i);
  }
}

export function measureLinks(
  views: [EditorView, EditorView],
  diff: Diff | null,
): DiffLink[] {
  if (!diff?.hunks.length) return [];
  const panes = [pane(views[0]), pane(views[1])] as const;
  const changes = new Set<number>(),
    moves = new Set<number>();
  for (const side of [0, 1] as const) {
    collect(diff.hunks, side, panes[side], changes);
    collect(moveRows(diff, side), side, panes[side], moves);
  }
  const [left, right] = panes;
  const height = Math.min(left.height, right.height);
  const visible = ([top, bottom]: Span) => bottom > 0 && top < height;
  // Avoid enormous SVG coordinates when one pane is independently scrolled.
  const clip = (y: number) => Math.max(-height, Math.min(height * 2, y));
  const links: DiffLink[] = [];
  for (const index of changes) {
    const h = diff.hunks[index];
    const l = left.span(h.leftStart, h.leftLen, index);
    const r = right.span(h.rightStart, h.rightLen, index);
    if (!visible(l) && !visible(r)) continue;
    const [a, b] = l.map(clip),
      [c, d] = r.map(clip);
    links.push({
      index,
      kind: !h.leftLen ? "add" : !h.rightLen ? "remove" : "edit",
      path: `M0 ${a} C19 ${a} 29 ${c} 48 ${c} V${d} C29 ${d} 19 ${b} 0 ${b} Z`,
    });
  }
  for (const index of moves) {
    const m = diff.moves![index];
    const l = left.span(m.leftStart, m.len, index);
    const r = right.span(m.rightStart, m.len, index);
    if (!visible(l) && !visible(r)) continue;
    const center = ([a, b]: Span) =>
      clip((Math.max(0, a) + Math.min(height, b)) / 2);
    const a = center(l),
      b = center(r);
    links.push({
      index,
      kind: "move",
      path: `M0 ${a} C22 ${a} 26 ${b} 47 ${b} m-5 -4 l5 4 -5 4`,
    });
  }
  return links;
}

export function sameLinks(a: DiffLink[], b: DiffLink[]) {
  return (
    a.length === b.length &&
    a.every(
      (p, i) =>
        p.index === b[i].index && p.kind === b[i].kind && p.path === b[i].path,
    )
  );
}
