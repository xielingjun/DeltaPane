import type { FileDoc, Hunk, Side } from "./types.ts";

type Patch = { at: number; before: string; after: string };
// Only valid for the exact pair of snapshots used by the editor transaction.
// The history stores just the resulting Patch, never the snapshots.
export type EditHint = Readonly<{
  source: string;
  result: string;
  prefix: number;
  suffix: number;
}>;
export type BufferState = {
  file: FileDoc;
  hasSource: boolean;
  text: string;
  undo: Patch[];
  redo: Patch[];
};
// An omitted source is an unused pane. A folder scan can explicitly supply
// null for a file it confirmed is absent on this side.
export function buffer(file?: FileDoc | null): BufferState {
  const empty = {
    path: "",
    encoding: "UTF-8",
    text: "",
    size: 0,
    binary: false,
    hash: "",
  };
  return {
    file: file ?? empty,
    hasSource: file !== undefined,
    text: file?.text ?? "",
    undo: [],
    redo: [],
  };
}
export function hasInput(state: BufferState) {
  return state.hasSource || state.text.length > 0;
}
export function difference(old: string, next: string, hint?: EditHint): Patch {
  const known = hint?.source === old && hint.result === next;
  const suffix = known ? hint.suffix : 0;
  let start = known ? hint.prefix : 0,
    a = old.length - suffix,
    b = next.length - suffix;
  while (
    start < a &&
    start < b &&
    old.charCodeAt(start) === next.charCodeAt(start)
  )
    start++;
  while (
    a > start &&
    b > start &&
    old.charCodeAt(a - 1) === next.charCodeAt(b - 1)
  ) {
    a--;
    b--;
  }
  return {
    at: start,
    before: old.slice(start, a),
    after: next.slice(start, b),
  };
}
export function edit(
  state: BufferState,
  text: string,
  hint?: EditHint,
): BufferState {
  if (state.file.binary || text === state.text) return state;
  const patch = difference(state.text, text, hint);
  const undo = [...state.undo.slice(-199), patch];
  let total = 0;
  for (let i = undo.length - 1; i >= 0; i--) {
    total += undo[i].before.length + undo[i].after.length;
    if (total > 16_777_216) {
      undo.splice(0, Math.min(i + 1, undo.length - 1));
      break;
    }
  }
  return { ...state, text, undo, redo: [] };
}
export function step(state: BufferState, op: "undo" | "redo"): BufferState {
  const change = state[op].at(-1);
  if (!change) return state;
  const { at, before, after } = change;
  const undo = op === "undo";
  const text =
    state.text.slice(0, at) +
    (undo ? before : after) +
    state.text.slice(at + (undo ? after : before).length);
  const opposite = undo ? "redo" : "undo";
  return {
    ...state,
    text,
    [op]: state[op].slice(0, -1),
    [opposite]: [...state[opposite], change],
  };
}
export function range(h: Hunk, side: Side): [number, number] {
  return side === 0 ? [h.leftStart, h.leftLen] : [h.rightStart, h.rightLen];
}
export function eolName(raw: string) {
  const first = raw.match(/\r\n|\r|\n/)?.[0];
  if (!first) return "—";
  if (first === "\r\n")
    return /\r(?!\n)|(?:^|[^\r])\n/.test(raw) ? "Mixed" : "CRLF";
  return first === "\r"
    ? raw.includes("\n")
      ? "Mixed"
      : "CR"
    : raw.includes("\r")
      ? "Mixed"
      : "LF";
}
export function previewLines(
  old: string,
  next: string,
  start: number,
  length: number,
) {
  // Show complete changed lines including any extra boundary separator added
  // by the Rust merge, even if the two displayed lines look identical.
  const { at, before, after } = difference(old, next);
  let begin = 0,
    count = 0;
  for (const match of old.matchAll(/\r\n|\r|\n/g)) {
    const end = match.index! + match[0].length;
    if (count >= start || end > at) break;
    begin = end;
    count++;
  }
  let stop = begin;
  const matcher = /\r\n|\r|\n/g;
  matcher.lastIndex = begin;
  for (; count < start + length; count++) {
    if (!matcher.exec(old)) {
      stop = old.length;
      break;
    }
    stop = matcher.lastIndex;
  }
  stop = Math.max(stop, at + before.length);
  return [
    old.slice(begin, stop),
    next.slice(begin, stop - before.length + after.length),
  ] as const;
}
export const basename = (s: string) => s.split(/[\\/]/).pop() || s;
export function prettyBytes(size: number) {
  if (size < 1024) return size + " B";
  if (size < 1048576) return (size / 1024).toFixed(1) + " KiB";
  return (size / 1048576).toFixed(2) + " MiB";
}
