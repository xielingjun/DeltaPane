// Run exclusively in a disposable worker. Never evaluate a user expression on
// the UI thread. All offsets refer to UTF-16 code units in the unmodified text.
export type FindSpec = {
  input: string;
  query: string;
  regex: boolean;
  respectCase: boolean;
  replace?: { value: string; index: number | "all" };
};
export type Match = {
  from: number;
  to: number;
  line: number;
  col: number;
  start: number;
  end: number;
};
export type Edit = Match & { insert: string };
export type Outcome = { matches: Match[]; edits: Edit[]; output?: string };
const MAX_MATCHES = 25000;
const MAX_RESULT = 32 * 1024 * 1024;
const LIMIT = 4096;
function compile(query: string, regex: boolean, respectCase: boolean) {
  if (!query || query.length > LIMIT) throw Error("QUERY");
  let pattern: RegExp;
  try {
    pattern = new RegExp(
      regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      respectCase ? "gmu" : "gmui",
    );
  } catch {
    throw Error("PATTERN");
  }
  return pattern;
}

// The replacement language intentionally excludes $' and $` (entire suffix
// and prefix) so a short formula cannot duplicate the whole file per match.
function expand(
  value: string,
  result: RegExpExecArray,
  eol: string,
  remaining: number,
) {
  let next = "",
    last = 0;
  for (const m of value.matchAll(/\$(\$|&|[1-9]\d?|<[^>]+>)|\\([nt\\])/g)) {
    const [token, key, escape] = m;
    const captured = escape
      ? escape === "n"
        ? eol
        : escape === "t"
          ? "\t"
          : "\\"
      : key === "$"
        ? "$"
        : key === "&"
          ? result[0]
          : key.startsWith("<")
            ? result.groups && Object.hasOwn(result.groups, key.slice(1, -1))
              ? (result.groups[key.slice(1, -1)] ?? "")
              : token
            : Number(key) < result.length
              ? (result[Number(key)] ?? "")
              : token;
    if (next.length + captured.length > remaining) throw Error("RESULT");
    next += value.slice(last, m.index) + captured;
    last = m.index! + token.length;
  }
  return next + value.slice(last);
}

export function scan({
  input,
  query,
  regex,
  respectCase,
  replace,
}: FindSpec): Outcome {
  const re = compile(query, regex, respectCase);
  if (input.length > MAX_RESULT) throw Error("INPUT");
  if (replace && replace.value.length > LIMIT) throw Error("QUERY");
  const matches: Match[] = [],
    edits: Edit[] = [],
    parts: string[] = [];
  const eol = input.match(/\r\n|\r|\n/)?.[0] ?? "\n";
  let offset = 0,
    line = 1,
    start = 0,
    crlf = 0,
    cursor = 0,
    added = 0;
  const inside = (n: number) => input[n - 1] === "\r" && input[n] === "\n";
  function seek(pos: number) {
    while (offset < pos) {
      const code = input.charCodeAt(offset++);
      if (code === 13 || code === 10) {
        if (code === 13 && input[offset] === "\n") {
          crlf++;
          continue;
        }
        line++;
        start = offset;
      }
    }
    return pos - crlf;
  }
  for (let found; (found = re.exec(input));) {
    const from = found.index,
      to = from + found[0].length;
    if (from === to) {
      // AdvanceStringIndex in Unicode mode, including the empty EOF match.
      re.lastIndex = to + ((input.codePointAt(to) ?? 0) > 0xffff ? 2 : 1);
      if (inside(from)) continue;
    }
    if (matches.length >= MAX_MATCHES) throw Error("MATCHES");
    const a = seek(from);
    const match = {
      from,
      to,
      line,
      col: from - start + 1,
      start: a,
      end: seek(to) + Number(inside(to)),
    };
    matches.push(match);
    if (
      !replace ||
      !(replace.index === "all" || replace.index === matches.length - 1)
    )
      continue;
    const insert = regex
      ? expand(replace.value, found, eol, MAX_RESULT - added)
      : replace.value;
    if (insert === found[0]) continue;
    added += insert.length;
    if (added > MAX_RESULT) throw Error("RESULT");
    edits.push({ ...match, insert });
    parts.push(input.slice(cursor, from), insert);
    cursor = to;
  }
  if (!replace || !edits.length) return { matches, edits };
  parts.push(input.slice(cursor));
  if (parts.reduce((n, s) => n + s.length, 0) > MAX_RESULT)
    throw Error("RESULT");
  const output = parts.join("");
  let lines = 0;
  for (const _ of output.matchAll(/\r\n|\r|\n/g))
    if (++lines > 2_000_000) throw Error("RESULT");
  return { matches, edits, output };
}
