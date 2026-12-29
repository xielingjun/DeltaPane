import {
  row,
  type Book,
  type Cell,
  type Change,
  type Pair,
} from "./formats.ts";

type Sheet = Map<string, Cell>;
type Line = Map<string, Cell>;
type Table = {
  headers: Map<string, string>;
  data: Map<number, Line>;
};
type Indexed = Map<string, { position: string; values: Line }>;

export class KeyError extends Error {
  constructor(code: string, side?: number, at?: string) {
    super(code);
    this.side = side;
    this.at = at;
  }
  side?: number;
  at?: string;
}

// Never expand a sparse worksheet into a rectangle. Both rows and columns are
// ordered by physical address, independently of the order of XML elements.
function readTable(sheet: Sheet, side: number, asText: boolean): Table {
  const columns = new Set<string>();
  const data = new Map<number, Line>();
  for (const [at, cell] of sheet) {
    const [, col, n] = /^([A-Z]+)(\d+)$/.exec(at)!;
    const r = Number(n);
    columns.add(col);
    if (!data.has(r)) data.set(r, new Map());
    data
      .get(r)!
      .set(
        col,
        asText && cell.type !== "text" ? { ...cell, type: "text" } : cell,
      );
  }
  const headers = new Map<string, string>();
  for (const col of Array.from(columns).sort(
    (a, b) => a.length - b.length || (a < b ? -1 : 1),
  )) {
    const header = data.get(1)?.get(col);
    if (!header?.value.trim() || header.formula || headers.has(header.value))
      throw new KeyError("FORMAT_HEAD", side, col + "1");
    if (header.value.length > 256)
      throw new KeyError("FORMAT_KEY_SIZE", side, col + "1");
    headers.set(header.value, col);
  }
  if (!headers.size) throw new KeyError("FORMAT_HEAD", side, "A1");
  return { headers, data };
}

export function keyOptions(books: Pair<Book>, sheet: string) {
  const csv = books[0].csv || books[1].csv;
  if (!sheet && books.some((b) => b.sheets.size !== 1))
    throw new KeyError("FORMAT_SELECT_SHEET");
  const selected = sheet || books[0].sheets.keys().next().value || "";
  const tables = books.map((b, i) => {
    const cells = csv ? b.sheets.values().next().value : b.sheets.get(selected);
    if (!cells) throw new KeyError("FORMAT_KEY_SHEET");
    return readTable(cells, i, csv);
  }) as Pair<Table>;
  const options = [...tables[0].headers.keys()].filter((h) =>
    tables[1].headers.has(h),
  );
  if (!options.length) throw new KeyError("FORMAT_KEY_COLUMN");
  return { tables, options, sheet: csv ? "" : selected };
}

function index(t: Table, key: string, side: number): Indexed {
  const at = t.headers.get(key);
  if (!at) throw new KeyError("FORMAT_KEY_COLUMN");
  const rows: Indexed = new Map();
  for (const n of Array.from(t.data.keys()).sort((a, b) => a - b)) {
    if (n === 1) continue;
    const values = t.data.get(n)!;
    const id = values.get(at);
    if (!id?.value.trim() || id.formula)
      throw new KeyError("FORMAT_KEY_EMPTY", side, at + n);
    if (id.value.length > 256)
      throw new KeyError("FORMAT_KEY_SIZE", side, at + n);
    if (rows.has(id.value)) throw new KeyError("FORMAT_KEY_DUP", side, at + n);
    rows.set(id.value, { position: String(n), values });
  }
  return rows;
}

// The longest increasing subsequence of destinations is a stable spine.
// Aligning only shared IDs prevents insertions or deletions shifting the rest
// into false moves. Keep unchanged physical positions as explicit anchors.
function moved(a: Map<string, string>, b: Map<string, string>) {
  const destinations = new Map([...b.keys()].map((k, i) => [k, i]));
  const shared = [...a.keys()].filter((k) => b.has(k));
  const out = new Set(shared);
  const indices = shared.map((k) => destinations.get(k)!);
  const tails: number[] = [],
    previous: number[] = [];
  let min = -1;
  function commit(max: number) {
    let end = tails.length - 1;
    while (end >= 0 && indices[tails[end]] >= max) end--;
    for (let j = tails[end]; j >= 0; j = previous[j]) out.delete(shared[j]);
    tails.length = 0;
    min = max;
  }
  shared.forEach((key, i) => {
    const dest = indices[i];
    if (a.get(key) === b.get(key)) {
      commit(dest);
      out.delete(key);
    } else if (dest > min) {
      let lo = 0,
        hi = tails.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (indices[tails[m]] < dest) lo = m + 1;
        else hi = m;
      }
      previous[i] = lo > 0 ? tails[lo - 1] : -1;
      tails[lo] = i;
    }
  });
  commit(Infinity);
  return out;
}
function detail(address: string, cell: Cell) {
  return (
    address +
    " [" +
    cell.type +
    "] " +
    (cell.formula ? cell.formula + " → " : "") +
    JSON.stringify(cell.value)
  );
}

export function keyedRows(
  { tables: [a, b], sheet }: ReturnType<typeof keyOptions>,
  key: string,
): Change[] {
  const l = index(a, key, 0),
    r = index(b, key, 1);
  const changes: Change[] = [];
  const positions = (m: Indexed) =>
    new Map([...m].map(([id, line]) => [id, line.position]));
  // Build column details in one pass, including sparse rows and empty values.
  const columns = (t: Table, other: Table, lines: Indexed) => {
    const details = new Map<string, string[]>();
    for (const [h, c] of t.headers)
      if (!other.headers.has(h)) details.set(c, []);
    for (const { values, position } of lines.values())
      for (const [c, cell] of values)
        details.get(c)?.push(detail(c + position, cell));
    return details;
  };
  const leftCols = columns(a, b, l),
    rightCols = columns(b, a, r);
  const rowBody = (item?: { position: string; values: Line }) =>
    item ? [...item.values].map(([c, v]) => detail(c + item.position, v)) : [];
  function structure(
    axis: "row" | "column",
    left: Map<string, string>,
    right: Map<string, string>,
  ) {
    const moves = moved(left, right);
    for (const name of new Set([...left.keys(), ...right.keys()])) {
      const x = left.get(name),
        y = right.get(name);
      if (x && y && !moves.has(name)) continue;
      const field = (
        pos: string | undefined,
        lines: Indexed,
        cols: Map<string, string[]>,
      ) => {
        if (!pos) return;
        const body =
          x && y
            ? []
            : axis === "column"
              ? (cols.get(pos) ?? [])
              : rowBody(lines.get(name));
        return { type: axis, value: [pos, ...body].join("\n") };
      };
      const change = row(
        name,
        field(x, l, leftCols),
        field(y, r, rightCols),
        sheet,
      );
      changes.push({
        ...change,
        axis,
        key: axis + ":" + name,
        state: x && y ? "moved" : change.state,
      });
    }
  }
  structure("column", a.headers, b.headers);
  structure("row", positions(l), positions(r));
  const fromCol = (t: Table) => new Map([...t.headers].map(([h, c]) => [c, h]));
  const aNames = fromCol(a),
    bNames = fromCol(b);
  function cell(id: string, header: string, x: string, y: string) {
    const lc = a.headers.get(header),
      rc = b.headers.get(header);
    if (!lc || !rc) return;
    const left = a.data.get(Number(x))?.get(lc),
      right = b.data.get(Number(y))?.get(rc);
    const change = row(id ? id + " / " + header : header, left, right, sheet);
    if (!id && change.state === "same") return;
    changes.push({
      ...change,
      key: "cell:" + changes.length,
      axis: "cell",
      leftAt: lc + x,
      rightAt: rc + y,
    });
  }
  for (const h of a.headers.keys()) cell("", h, "1", "1");
  for (const [id, x] of l) {
    const y = r.get(id);
    if (!y) continue;
    const headers = new Set([...x.values.keys()].map((c) => aNames.get(c)!));
    for (const c of y.values.keys()) headers.add(bNames.get(c)!);
    for (const h of headers) cell(id, h, x.position, y.position);
  }
  return changes;
}
