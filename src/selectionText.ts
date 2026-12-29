import type { Diff, Inline, Side } from "./types.ts";

export type SelectionRange = { from: number; to: number };

// CodeMirror uses UTF-16 offsets with a single unit per logical newline.
// Read each boundary from the original document without normalizing a copy.
export function selectedFragment(raw: string, { from, to }: SelectionRange) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from)
    throw Error("RANGE");
  const breaks = /\r\n?|\n/g;
  let next = breaks.exec(raw),
    line = 1,
    start = 0,
    extra = 0;
  function seek(pos: number) {
    while (next && next.index < pos + extra) {
      extra += next[0].length - 1;
      line++;
      start = breaks.lastIndex;
      next = breaks.exec(raw);
    }
    const at = pos + extra;
    if (at > raw.length || (at > 0 && raw.codePointAt(at - 1)! > 0xffff))
      throw Error("RANGE");
    return { at, line, col: at - start + 1 };
  }
  const a = seek(from),
    b = seek(to);
  return { a, b, text: raw.slice(a.at, b.at) };
}
export type Fragment = ReturnType<typeof selectedFragment>;

// Match the desktop editor's limits (UTF-8 bytes and physical lines).
function checkSize(text: string) {
  const limit = 128 * 1024 * 1024;
  if (
    text.length > limit ||
    (text.length > limit / 3 && new TextEncoder().encode(text).length > limit)
  )
    throw Error("FILE_LARGE");
  if (text.length <= 2_000_000) return;
  const breaks = /\r\n?|\n/g;
  let lines = /[\r\n]$/.test(text) ? 0 : 1;
  while (breaks.test(text)) if (++lines > 2_000_000) throw Error("FILE_LARGE");
}

export function selectionMerge(raw: string, target: Fragment, source: string) {
  const { a, b, text } = target;
  if (!source || raw.slice(a.at, b.at) !== text) throw Error("RANGE");
  const prefix = raw.slice(0, a.at),
    suffix = raw.slice(b.at);
  // As in EditorText.apply, keep two logical breaks when a bare CR and
  // bare LF meet at a paste boundary. Include that change in the preview.
  const insert =
    (prefix.endsWith("\r") && source.startsWith("\n") ? "\r" : "") +
    source +
    (source.endsWith("\r") && suffix.startsWith("\n") ? "\r" : "");
  const result = prefix + insert + suffix;
  checkSize(result);

  // Include the unchanged text beside each boundary on the target line.
  // Keep a long minified line from dwarfing a small change.
  const before = prefix.slice(-96).split(/\r|\n/).at(-1)!;
  const after = suffix.slice(0, 96).match(/^[^\r\n]*(?:\r\n?|\n)?/)![0];
  const left = before.replace(/^[\uDC00-\uDFFF]/, "");
  const right = after.replace(/[\uD800-\uDBFF]$/, "");
  return {
    result,
    before: left + text + right,
    after: left + insert + right,
  };
}

// Index aligned display rows without creating an object per physical line.
// A pad is zero. Positive and negative numbers denote equal and changed
// physical lines respectively, both one-based. Only a page is materialized.
export function selectionRows(text: string, side: Side, diff: Diff) {
  const lines = side ? diff.rightLines : diff.leftLines;
  const offsets = new Uint32Array(lines + 1);
  const breaks = /\r\n?|\n/g;
  for (let i = 1; i < lines && breaks.test(text); i++)
    offsets[i] = breaks.lastIndex;
  offsets[lines] = text.length;

  const pads = new Map<number, number>();
  const details = new Map<number, Inline>();
  const changed = new Uint8Array(lines);
  let count = lines;
  function pad(at: number, n: number) {
    if (!n) return;
    pads.set(at, (pads.get(at) ?? 0) + n);
    count += n;
  }
  for (const [s, at, n] of diff.spaces ?? []) if (s === side) pad(at, n);
  for (const h of diff.hunks) {
    const start = side ? h.rightStart : h.leftStart;
    const len = side ? h.rightLen : h.leftLen;
    changed.fill(1, start, start + len);
    pad(start + len, Math.max(h.leftLen, h.rightLen) - len);
    for (const item of h.inline) details.set(start + item.row, item);
  }
  const rows = new Int32Array(count);
  const starts: number[] = [];
  let k = 0,
    h = 0;
  for (let i = 0; i < lines; i++) {
    k += pads.get(i) ?? 0;
    while (h < diff.hunks.length) {
      const block = diff.hunks[h];
      if ((side ? block.rightStart : block.leftStart) > i) break;
      if (side ? block.rightLen : block.leftLen) starts[h] = k;
      h++;
    }
    rows[k++] = changed[i] ? -(i + 1) : i + 1;
  }
  return {
    count,
    starts,
    read(index: number) {
      const row = rows[index];
      if (!row) return;
      const i = Math.abs(row) - 1;
      const raw = text.slice(offsets[i], offsets[i + 1]);
      const end = raw.match(/\r\n?$|\n$/)?.[0] ?? "";
      const inline = details.get(i);
      return {
        i,
        changed: row < 0,
        body: raw.slice(0, raw.length - end.length),
        spans: (side ? inline?.right : inline?.left) ?? [],
        ending:
          end === "\r\n"
            ? "CRLF"
            : end === "\r"
              ? "CR"
              : end === "\n"
                ? "LF"
                : "",
        markedEnding: inline?.leftEol !== undefined,
      };
    },
  };
}
