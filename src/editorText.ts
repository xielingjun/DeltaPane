import type { ViewUpdate } from "@codemirror/view";
import type { EditHint } from "./model.ts";

// CodeMirror positions count each line break as one UTF-16 code unit.
// Keep the original separators outside the editor and splice only edits.
export class EditorText {
  raw = "";
  extra: number[] = [];
  eol = "\n";
  private change?: EditHint;

  constructor(raw: string) {
    this.reset(raw);
  }

  reset(raw: string) {
    this.change = undefined;
    this.raw = raw;
    this.eol = /\r\n?|\n/.exec(raw)?.[0] ?? "\n";
    this.extra = [];
    if (!raw.includes("\r\n")) return;
    let n = 0;
    this.extra.push(0);
    const breaks = /\r\n?|\n/g;
    for (let found; (found = breaks.exec(raw));) {
      if (found[0] === "\r\n") n++;
      this.extra.push(n);
    }
  }

  get length() {
    return this.raw.length - (this.extra.at(-1) ?? 0);
  }

  takeChange() {
    const hint = this.change;
    this.change = undefined;
    return hint;
  }

  apply(update: Pick<ViewUpdate, "changes" | "startState">, pasted?: string) {
    const source = this.raw;
    const before = update.startState.doc;
    const offset = (pos: number) =>
      pos + (this.extra[before.lineAt(pos).number - 1] ?? 0);
    let prefix: number | undefined;
    let next = "",
      cursor = 0,
      changedLines = false;
    function append(part: string) {
      // Deleting the last character between a bare CR and a bare LF must
      // keep two logical breaks, not collapse them into one CRLF.
      if (part.startsWith("\n") && next.endsWith("\r")) {
        next += "\r";
        changedLines = true;
      }
      next += part;
    }
    update.changes.iterChanges((from, to, _start, _end, insert) => {
      const at = offset(from);
      prefix ??= at;
      append(source.slice(cursor, at));
      append(pasted ?? insert.sliceString(0, insert.length, this.eol));
      cursor = offset(to);
      changedLines ||=
        insert.lines > 1 ||
        before.lineAt(from).number !== before.lineAt(to).number;
    });
    append(source.slice(cursor));
    if (changedLines) this.reset(next);
    else this.raw = next;
    // The first prefix and final suffix are copied verbatim. Any CR added
    // at a splice boundary lies inside this range, even for disjoint edits.
    this.change =
      prefix === undefined
        ? undefined
        : { source, result: next, prefix, suffix: source.length - cursor };
    return this.raw;
  }
}
