import { parser as jsParser } from "@lezer/javascript";
import { parser as jsonParser } from "@lezer/json";

export type Version = "base" | "left" | "right";
export type Block = {
  prefix: string;
  lines: [number, number, number];
  base: string;
  left: string;
  right: string;
  kind: "left" | "right" | "both" | "conflict";
};
export type Plan = { blocks: Block[]; tail: string };
export type RowPick = Version | "delete" | { text: string };
export type Choice = {
  version: Version | "manual";
  value: string;
  rows?: RowPick[];
};
export type Resolutions = ReadonlyMap<number, Choice>;
export function resultText(plan: Plan, choices: Resolutions) {
  const output: string[] = [];
  for (const [index, block] of plan.blocks.entries()) {
    const side = block.kind === "right" ? "right" : "left";
    const selected = choices.get(index);
    if (block.kind === "conflict" && !selected) return null;
    output.push(block.prefix, selected?.value ?? block[side]);
  }
  output.push(plan.tail);
  return output.join("");
}

export function nextConflict(
  blocks: Block[],
  decisions: Resolutions,
  current: number,
  direction: 1 | -1,
) {
  for (let step = 1; step <= blocks.length; step++) {
    const i = (current + direction * step + blocks.length) % blocks.length;
    if (blocks[i].kind === "conflict" && !decisions.has(i)) return i;
  }
  return -1;
}

export function physicalRows(text: string) {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
}

export function restoreEol(input: string, original: string) {
  const rows = physicalRows(original);
  const fallback = original.match(/\r\n|\r|\n/)?.[0] ?? "\n";
  return physicalRows(input)
    .map((row, i) =>
      row.replace(
        /(?:\r\n|\r|\n)$/,
        () => rows[i]?.match(/\r\n|\r|\n/)?.[0] ?? fallback,
      ),
    )
    .join("");
}

// In a conflict, row N always refers to offset N within the three original
// fragments. Keeping a slot for deleted rows prevents later choices shifting.
export function rowSources(block: Block) {
  return {
    base: physicalRows(block.base),
    left: physicalRows(block.left),
    right: physicalRows(block.right),
  };
}
type Sources = ReturnType<typeof rowSources>;
export function initialRows(sources: Sources, choice?: Choice): RowPick[] {
  if (choice?.rows) return choice.rows;
  const source = choice?.version ?? "base";
  const rows =
    source === "manual" ? physicalRows(choice!.value) : sources[source];
  const length = Math.max(
    rows.length,
    sources.base.length,
    sources.left.length,
    sources.right.length,
  );
  return Array.from({ length }, (_, i) =>
    i >= rows.length
      ? "delete"
      : source === "manual"
        ? { text: rows[i] }
        : source,
  );
}
export function pickedRow(sources: Sources, pick: RowPick, i: number) {
  if (typeof pick === "object") return pick.text;
  if (pick === "delete") return "";
  const value = sources[pick][i];
  if (value === undefined) throw Error("SESSION_STALE");
  return value;
}
export function rowChoice(
  block: Block,
  sources: Sources,
  rows: RowPick[],
): Choice {
  const parts: string[] = [];
  const eol =
    [block.base, block.left, block.right, block.prefix]
      .map((x) => x.match(/\r\n|\r|\n/)?.[0])
      .find(Boolean) ?? "\n";
  rows.forEach((pick, i) => {
    const text = pickedRow(sources, pick, i);
    if (!text) return;
    const prev = parts.at(-1);
    if (prev && !/[\r\n]$/.test(prev)) parts.push(eol);
    // A bare CR followed by a blank LF row would otherwise become one CRLF.
    if (prev?.endsWith("\r") && text === "\n") parts.push("\n");
    parts.push(text);
  });
  return { version: "manual", rows, value: parts.join("") };
}

const format = "DeltaPane/three/1";
const versions = ["base", "left", "right"] as const;
export type ThreeSession = {
  format: typeof format;
  inputs: Record<Version, { name: string; text: string }>;
  current: number;
  target: 0 | 1;
  decisions: Array<{
    index: number;
    confirmed: boolean;
    choice: Choice;
    source: [string, string, string];
    lines: Block["lines"];
  }>;
};
export function createSession(
  inputs: ThreeSession["inputs"],
  plan: Plan,
  current: number,
  target: 0 | 1,
  pending: Resolutions,
  confirmed: Resolutions,
): ThreeSession {
  const snapshot = (v: Version) => ({
    name:
      inputs[v].name
        .replace(/ \*$/, "")
        .replace(/[\r\n]/g, "_")
        .split(/[/\\]/)
        .pop() || v,
    text: inputs[v].text,
  });
  const decisions: ThreeSession["decisions"] = [];
  for (const [index, block] of plan.blocks.entries()) {
    const choice = pending.get(index) ?? confirmed.get(index);
    if (choice)
      decisions.push({
        index,
        confirmed: !pending.has(index),
        choice,
        source: [block.base, block.left, block.right],
        lines: block.lines,
      });
  }
  return {
    format,
    inputs: {
      base: snapshot("base"),
      left: snapshot("left"),
      right: snapshot("right"),
    },
    current,
    target,
    decisions,
  };
}

function guard(
  condition: unknown,
  code = "SESSION_INVALID",
): asserts condition {
  if (!condition) throw Error(code);
}
const integer = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const validText = (s: unknown) =>
  typeof s === "string" && !/\u0000|[\uD800-\uDFFF]/u.test(s);
function validPick(pick: RowPick) {
  return (
    pick === "delete" ||
    versions.includes(pick as Version) ||
    (typeof pick === "object" &&
      !!pick &&
      validText(pick.text) &&
      physicalRows(pick.text).length === 1)
  );
}
export function parseSession(raw: string): ThreeSession {
  let data: ThreeSession;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("SESSION_INVALID");
  }
  guard(data && typeof data === "object");
  if ((data.format as string) === "DiffForge/three/1") data.format = format;
  guard(data.format === format, "SESSION_VERSION");
  guard(
    integer(data.current) &&
      (data.target === 0 || data.target === 1) &&
      data.inputs &&
      Array.isArray(data.decisions),
  );
  guard(data.decisions.length <= 25000, "SESSION_LARGE");
  let total = 0;
  for (const v of versions) {
    const f = data.inputs[v];
    guard(
      f &&
        validText(f.name) &&
        f.name.length > 0 &&
        f.name.length <= 1024 &&
        !/[/\\\r\n]/.test(f.name) &&
        validText(f.text),
    );
    total += new TextEncoder().encode(f.text).byteLength;
  }
  guard(total <= 48 * 1024 * 1024, "SESSION_LARGE");
  let prev = -1;
  for (const d of data.decisions) {
    guard(
      d &&
        integer(d.index) &&
        d.index > prev &&
        typeof d.confirmed === "boolean",
    );
    prev = d.index;
    guard(
      Array.isArray(d.source) &&
        d.source.length === 3 &&
        d.source.every(validText),
    );
    guard(
      Array.isArray(d.lines) && d.lines.length === 3 && d.lines.every(integer),
    );
    const c = d.choice;
    guard(
      c &&
        validText(c.value) &&
        (c.version === "manual" || versions.includes(c.version)),
    );
    if (c.rows !== undefined) {
      guard(
        c.version === "manual" &&
          Array.isArray(c.rows) &&
          c.rows.length <= 500000 &&
          c.rows.every(validPick),
      );
    }
  }
  return data;
}

// The caller recomputes the plan from the snapshots, never from a saved plan.
// Keep the exact order and source fragments, including hidden line endings.
export function validateSession(session: ThreeSession, plan: Plan): void {
  guard(session.current < Math.max(1, plan.blocks.length), "SESSION_STALE");
  for (const v of versions) {
    let offset = 0;
    const text = session.inputs[v].text;
    for (const b of plan.blocks) {
      guard(
        text.startsWith(b.prefix, offset) &&
          text.startsWith(b[v], offset + b.prefix.length),
        "SESSION_STALE",
      );
      offset += b.prefix.length + b[v].length;
    }
    guard(text.slice(offset) === plan.tail, "SESSION_STALE");
  }
  let prev = -1;
  for (const { index, source, lines, choice } of session.decisions) {
    const b = plan.blocks[index];
    guard(
      index > prev &&
        b?.kind === "conflict" &&
        versions.every((v, i) => source[i] === b[v] && lines[i] === b.lines[i]),
      "SESSION_STALE",
    );
    prev = index;
    if (choice.version !== "manual")
      guard(choice.value === b[choice.version], "SESSION_STALE");
    if (choice.rows) {
      const src = rowSources(b);
      guard(
        choice.rows.length >=
          Math.max(src.left.length, src.base.length, src.right.length) &&
          rowChoice(b, src, choice.rows).value === choice.value,
        "SESSION_STALE",
      );
    }
  }
}
export function restoreDecisions(
  session: ThreeSession,
  plan: Plan,
): Map<number, Choice> {
  validateSession(session, plan);
  return new Map(session.decisions.map((d) => [d.index, d.choice]));
}

export type Language = "JSON" | "JS" | "TS" | "JSX" | "TSX";
export function languageOf(file: string): Language | undefined {
  const ext = file.replace(/ \*$/, "").split(".").pop()?.toLowerCase();
  if (ext && /^(?:[cm]?[jt]s|[jt]sx|json)$/.test(ext))
    return ext.replace(/^[cm]/, "").toUpperCase() as Language;
}
export type Issue = {
  line: number;
  column: number;
  offset: number;
  snippet: string;
};
export type SyntaxResult = {
  language: Language;
  issues: Issue[];
  skipped?: boolean;
};
export function checkSyntax(text: string, language: Language): SyntaxResult {
  const result: SyntaxResult = { language, issues: [] };
  // Limit synchronous parsing and diagnostic allocation on the webview thread.
  if (text.length > 1024 * 1024) return { ...result, skipped: true };
  let from = 0,
    line = 1,
    start = 0;
  function error(offset: number) {
    if (result.issues.at(-1)?.offset === offset || result.issues.length >= 25)
      return;
    for (; from < offset; from++) {
      const ch = text[from];
      if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[from + 1] === "\n") from++;
        line++;
        start = from + 1;
      }
    }
    const pos = Math.max(start, offset - 60);
    const snippet = text.slice(pos, offset + 65).split(/[\r\n]/, 1)[0];
    result.issues.push({ line, column: offset - start + 1, offset, snippet });
  }
  if (language === "JSON") {
    try {
      JSON.parse(text);
      return result;
    } catch {
      /* locate via the recoverable parser */
    }
  }
  const parser =
    language === "JSON"
      ? jsonParser
      : jsParser.configure({
          dialect: [
            language.startsWith("TS") ? "ts" : "",
            language.endsWith("X") ? "jsx" : "",
          ]
            .join(" ")
            .trim(),
        });
  try {
    parser.parse(text).iterate({
      enter(node) {
        if (node.type.isError) error(node.from);
      },
    });
    if (language === "JSON" && !result.issues.length) error(text.length);
  } catch {
    return { ...result, skipped: true };
  }
  return result;
}

// For a partial review, use the base for unresolved conflicts and include all
// drafts. Applying a merge still requires resultText(plan, confirmed).
export function syntaxPreview(plan: Plan, choices: Resolutions) {
  let offset = 0;
  const spans: { block: number; from: number; to: number }[] = [];
  const output: string[] = [];
  for (const [index, b] of plan.blocks.entries()) {
    const text =
      choices.get(index)?.value ??
      (b.kind === "conflict" ? b.base : b.kind === "right" ? b.right : b.left);
    output.push(b.prefix, text);
    offset += b.prefix.length;
    spans.push({ block: index, from: offset, to: offset + text.length });
    offset += text.length;
  }
  return { text: output.join("") + plan.tail, spans };
}
