export type Pair<T> = [T, T];
export type FormatKind = "table" | "zip" | "image";
export type Cell = { value: string; type: string; formula?: string };
type Sheet = Map<string, Cell>;
export type Book = {
  sheets: Map<string, Sheet>;
  encoding: string;
  csv: boolean;
};
export type TextInput = { text: string; encoding: string };
export type ArchiveEntry = { name: string; size: number; hash: string };
export type Archive = { entries: ArchiveEntry[]; hash: string };
export type Item = ArchiveEntry | Cell;
export type Change = {
  name: string;
  sheet?: string;
  key: string;
  left?: Item;
  right?: Item;
  axis?: "row" | "column" | "cell";
  leftAt?: string;
  rightAt?: string;
  state: "moved" | "modified" | "leftOnly" | "rightOnly" | "same";
};
const maxCells = 150000;
function limit(n: number) {
  if (n > maxCells) throw Error("FORMAT_CELLS");
}
function columnName(i: number) {
  let out = "";
  for (++i; i > 0; i = Math.floor((i - 1) / 26))
    out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
  return out;
}
function addressOrder(a: string) {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(a);
  if (!match) throw Error("FORMAT_XLSX");
  let col = 0;
  for (const c of match[1]) col = col * 26 + c.charCodeAt(0) - 64;
  const row = Number(match[2]);
  if (col > 16384 || row > 1048576) throw Error("FORMAT_XLSX");
  return row * 16384 + col;
}

// A quoted field may contain delimiters, embedded newlines, and doubled quotes.
// Empty cells and missing cells are intentionally different.
export function delimited(text: string, separator: string): Sheet {
  const sheet: Sheet = new Map();
  let pos = 0,
    row = 1,
    column = 0;
  while (pos < text.length) {
    let value = "";
    if (text[pos] === '"') {
      let start = ++pos;
      for (;;) {
        pos = text.indexOf('"', start);
        if (pos < 0) throw Error("FORMAT_CSV");
        value += text.slice(start, pos++);
        if (text[pos] !== '"') break;
        value += '"';
        start = ++pos;
      }
    } else {
      const start = pos;
      while (
        pos < text.length &&
        text[pos] !== separator &&
        text[pos] !== "\r" &&
        text[pos] !== "\n"
      ) {
        if (text[pos] === '"') throw Error("FORMAT_CSV");
        pos++;
      }
      value = text.slice(start, pos);
    }
    if (column >= 16384) throw Error("FORMAT_CELLS");
    sheet.set(columnName(column) + row, { value, type: "text" });
    limit(sheet.size);
    if (pos === text.length) break;
    const token = text[pos++];
    if (token === separator) {
      if (++column >= 16384) throw Error("FORMAT_CELLS");
      if (pos === text.length) {
        sheet.set(columnName(column) + row, { value: "", type: "text" });
        limit(sheet.size);
      }
    } else if (token === "\r" || token === "\n") {
      if (token === "\r" && text[pos] === "\n") pos++;
      row++;
      column = 0;
    } else throw Error("FORMAT_CSV");
  }
  return sheet;
}

function xml(text: string | undefined) {
  if (!text || /<!DOCTYPE|<!ENTITY/.test(text)) throw Error("FORMAT_XLSX");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length)
    throw Error("FORMAT_XLSX");
  return doc.documentElement;
}
const children = (el: Element, tag: string) =>
  Array.from(el.children).filter((e) => e.localName === tag);
const first = (el: Element, tag: string) => children(el, tag)[0];
function rich(el: Element) {
  return Array.from(el.children)
    .map((c) =>
      c.localName === "t"
        ? c.textContent
        : c.localName === "r"
          ? first(c, "t")?.textContent
          : "",
    )
    .join("");
}
function valueOf(cell: Element, shared: string[]): Cell {
  const type = cell.getAttribute("t") || "n";
  const formula = first(cell, "f");
  const raw = first(cell, "v")?.textContent ?? "";
  const result: Cell = { type, value: raw };
  if (type === "s") {
    if (!/^\d+$/.test(raw) || shared[Number(raw)] === undefined)
      throw Error("FORMAT_XLSX");
    result.value = shared[Number(raw)];
    result.type = "text";
  } else if (type === "inlineStr") {
    const inline = first(cell, "is");
    result.value = inline ? rich(inline) : "";
    result.type = "text";
  } else if (type === "str") result.type = "text";
  else if (type === "b") result.value = raw === "1" ? "TRUE" : "FALSE";
  if (formula) {
    if (formula.getAttribute("t") === "shared" && !formula.textContent)
      throw Error("FORMAT_FORMULA");
    result.formula = "=" + formula.textContent;
  }
  return result;
}

export function workbook(parts: Record<string, string>): Book {
  const book = xml(parts["xl/workbook.xml"]);
  const rels = xml(parts["xl/_rels/workbook.xml.rels"]);
  const links = new Map<string, string>();
  for (const r of children(rels, "Relationship")) {
    if (
      !r.getAttribute("Type")?.endsWith("/worksheet") ||
      r.getAttribute("TargetMode") === "External"
    )
      continue;
    const target = r.getAttribute("Target");
    const id = r.getAttribute("Id");
    if (!target || !id || links.has(id)) throw Error("FORMAT_XLSX");
    // This is only a key in the bounded XML dictionary returned by Rust.
    const path = target.startsWith("/")
      ? target.slice(1)
      : "xl/" + target.replace(/^\.\//, "");
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) throw Error("FORMAT_XLSX");
    links.set(id, path);
  }
  const shared = parts["xl/sharedStrings.xml"]
    ? children(xml(parts["xl/sharedStrings.xml"]), "si").map(rich)
    : [];
  limit(shared.length);
  const sheets = new Map<string, Sheet>();
  const group = first(book, "sheets");
  if (!group) throw Error("FORMAT_XLSX");
  const used = new Set<string>();
  let count = 0,
    valueUnits = 0;
  for (const sh of children(group, "sheet")) {
    const name = sh.getAttribute("name");
    const id = Array.from(sh.attributes).find(
      (a) => a.localName === "id",
    )?.value;
    const key = id && links.get(id);
    if (!name || name.length > 255 || !key || sheets.has(name) || used.has(key))
      throw Error("FORMAT_XLSX");
    used.add(key);
    const data = first(xml(parts[key]), "sheetData");
    if (!data) throw Error("FORMAT_XLSX");
    const result: Sheet = new Map();
    let row = 0;
    for (const r of children(data, "row")) {
      row = Number(r.getAttribute("r") ?? row + 1);
      let col = 0;
      for (const c of children(r, "c")) {
        const address = c.getAttribute("r") ?? columnName(col) + row;
        const order = addressOrder(address);
        if (Math.floor((order - 1) / 16384) !== row || result.has(address))
          throw Error("FORMAT_XLSX");
        col = ((order - 1) % 16384) + 1;
        limit(++count);
        // Cells carrying only a style do not represent values.
        if (!first(c, "v") && !first(c, "is") && !first(c, "f")) continue;
        const cell = valueOf(c, shared);
        valueUnits += cell.value.length + (cell.formula?.length ?? 0);
        if (valueUnits > 16 * 1024 * 1024) throw Error("FORMAT_LIMIT");
        result.set(address, cell);
      }
    }
    sheets.set(name, result);
  }
  if (!sheets.size) throw Error("FORMAT_XLSX");
  return { sheets, encoding: "XLSX", csv: false };
}
export function parseBook(
  raw: TextInput | { xml: Record<string, string> },
  separator: string,
): Book {
  return "xml" in raw
    ? workbook(raw.xml)
    : {
        sheets: new Map([["", delimited(raw.text, separator)]]),
        encoding: raw.encoding,
        csv: true,
      };
}

export function row(
  name: string,
  left?: Item,
  right?: Item,
  sheet?: string,
): Change {
  const same =
    left &&
    right &&
    ("hash" in left
      ? "hash" in right && left.hash === right.hash
      : "value" in right &&
        left.type === right.type &&
        left.value === right.value &&
        left.formula === right.formula);
  const state = !left
    ? "rightOnly"
    : !right
      ? "leftOnly"
      : same
        ? "same"
        : "modified";
  return {
    name,
    key: JSON.stringify([sheet, name]),
    left,
    right,
    state,
    sheet,
  };
}
export function tableRows([a, b]: Pair<Book>): Change[] {
  const result: Change[] = [];
  const csv = a.csv || b.csv;
  if (csv && (a.sheets.size !== 1 || b.sheets.size !== 1))
    throw Error("FORMAT_SHEETS");
  const names = csv
    ? [""]
    : Array.from(new Set([...a.sheets.keys(), ...b.sheets.keys()]));
  for (const sheet of names) {
    const left = csv ? [...a.sheets.values()][0] : a.sheets.get(sheet);
    const right = csv ? [...b.sheets.values()][0] : b.sheets.get(sheet);
    const addresses = Array.from(
      new Set([...(left?.keys() ?? []), ...(right?.keys() ?? [])]),
    );
    if (!addresses.length)
      result.push(
        row(
          "",
          left ? { type: "sheet", value: sheet } : undefined,
          right ? { type: "sheet", value: sheet } : undefined,
          sheet,
        ),
      );
    addresses.sort((a, b) => addressOrder(a) - addressOrder(b));
    for (const address of addresses) {
      const l = left?.get(address),
        r = right?.get(address);
      result.push(
        row(
          address,
          csv && l ? { ...l, type: "text" } : l,
          csv && r ? { ...r, type: "text" } : r,
          sheet,
        ),
      );
    }
  }
  return result;
}
export function zipRows([a, b]: Pair<Archive>) {
  const l = new Map(a.entries.map((x) => [x.name, x])),
    r = new Map(b.entries.map((x) => [x.name, x]));
  return Array.from(new Set([...l.keys(), ...r.keys()]))
    .sort()
    .map((n) => row(n, l.get(n), r.get(n)));
}
export type Pixels = { width: number; height: number; data: Uint8ClampedArray };
export const maxPixels = 8 * 1024 * 1024;
export function pixelDelta(a: Pixels, b: Pixels, tolerance: number) {
  const width = Math.max(a.width, b.width),
    height = Math.max(a.height, b.height);
  if (width * height > maxPixels) throw Error("FORMAT_LIMIT");
  const data = new Uint8ClampedArray(width * height * 4);
  let changed = 0,
    points = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hasA = x < a.width && y < a.height,
        hasB = x < b.width && y < b.height;
      if (!hasA && !hasB) continue;
      points++;
      const i = (y * a.width + x) * 4,
        j = (y * b.width + x) * 4,
        k = (y * width + x) * 4;
      let different = hasA !== hasB;
      if (!different)
        for (let channel = 0; channel < 4; channel++) {
          if (Math.abs(a.data[i + channel] - b.data[j + channel]) > tolerance) {
            different = true;
            break;
          }
        }
      if (different) {
        changed++;
        data[k] = hasA ? 239 : 13;
        data[k + 1] = hasA ? 67 : 159;
        data[k + 2] = hasA ? 82 : 112;
        data[k + 3] = 255;
      } else {
        const gray =
          a.data[i] * 0.21 + a.data[i + 1] * 0.72 + a.data[i + 2] * 0.07;
        data[k] = data[k + 1] = data[k + 2] = gray;
        data[k + 3] = a.data[i + 3] * 0.23;
      }
    }
  }
  return { width, height, data, changed, points };
}
