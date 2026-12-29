import test from "node:test";
import assert from "node:assert/strict";
import {
  delimited,
  parseBook,
  pixelDelta,
  tableRows,
  zipRows,
  type Archive,
  type Pixels,
} from "../src/formats.ts";

test("CSV quotes, CRLF, present empty values and missing columns stay distinct", () => {
  const sheet = delimited('a,"b""c","一\r\n二"\r\n,,""\r\n,', ",");
  assert.equal(sheet.size, 8);
  assert.equal(sheet.get("B1")?.value, 'b"c');
  assert.equal(sheet.get("C1")?.value, "一\r\n二");
  assert.equal(sheet.get("A2")?.value, "");
  assert.equal(sheet.get("C2")?.value, "");
  assert.equal(sheet.get("B3")?.value, "");
  assert.equal(sheet.has("C3"), false);
  assert.equal(delimited("", ",").size, 0);
  assert.equal(delimited("a\tb\nc\td", "\t").get("B2")?.value, "d");
  assert.equal(delimited("x;y;z", ";").get("C1")?.value, "z");
});
test("malformed delimiters and excessive columns fail closed", () => {
  for (const value of ['"unfinished', '"quoted"x', 'x"abc'])
    assert.throws(() => delimited(value, ","), /FORMAT_CSV/);
  assert.throws(() => delimited(",".repeat(16384), ","), /FORMAT_CELLS/);
});
test("cell diff orders columns naturally and preserves lexical numbers and formulas", () => {
  const csv = (text: string) => parseBook({ text, encoding: "UTF-8" }, ",");
  const source = csv("001,2\n" + Array(28).fill("x").join(","));
  const result = csv("1,2,\n" + Array(26).fill("x").join(","));
  assert.deepEqual(
    tableRows([source, result])
      .filter((x) => x.state !== "same")
      .map((x) => [x.name, x.state]),
    [
      ["A1", "modified"],
      ["C1", "rightOnly"],
      ["AA2", "leftOnly"],
      ["AB2", "leftOnly"],
    ],
  );
  const a = csv("2"),
    b = csv("2");
  a.sheets.get("")!.get("A1")!.formula = "=1+1";
  assert.equal(tableRows([a, b])[0].state, "modified");
});
test("archive membership compares uncompressed hash and exact names", () => {
  const file = (name: string, hash: string) => ({ name, size: 5, hash });
  const a: Archive = {
    entries: [file("x", "a"), file("dir/a", "same"), file("dir/b", "left")],
    hash: "z1",
  };
  const b: Archive = {
    entries: [file("X", "a"), file("dir/a", "same"), file("dir/b", "right")],
    hash: "z2",
  };
  assert.deepEqual(
    zipRows([a, b]).map((row) => row.state),
    ["rightOnly", "same", "modified", "leftOnly"],
  );
});
test("RGBA includes alpha, threshold boundaries and unequal extents", () => {
  const black = (width: number, height: number): Pixels => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const a = black(2, 1),
    b = black(1, 2);
  b.data[3] = 4;
  const d = pixelDelta(a, b, 3);
  assert.equal(d.points, 3);
  assert.equal(d.changed, 3);
  assert.equal(pixelDelta(a, b, 4).changed, 2);
  assert.equal(pixelDelta(a, b, 255).changed, 2);
  assert.equal(pixelDelta(b, b, 0).changed, 0);
  assert.throws(
    () => pixelDelta(black(8192, 1), black(1, 8192), 0),
    /FORMAT_LIMIT/,
  );
});

import { keyOptions, keyedRows, KeyError } from "../src/formatsKeys.ts";
const textBook = (text: string) => parseBook({ text, encoding: "UTF-8" }, ",");
const pairKeys = (left: string, right: string, key = "id") =>
  keyedRows(keyOptions([textBook(left), textBook(right)], ""), key);

test("primary key matches independent row and column edits, with physical addresses", () => {
  const rows = pairKeys(
    "id,区域,端口,旧项\n001,上海,80,x\n002,杭州,81,y\n003,北京,82,z\n004,深圳,83,v",
    "id,端口,区域,新项\n003,82,北京,n\n001,80,上海,n\n005,88,成都,n\n002,8081,杭州,n",
  );
  const changes = rows.filter((r) => r.state !== "same");
  assert.equal(rows.length, 15);
  assert.equal(changes.length, 7);
  for (const axis of ["row", "column"]) {
    for (const state of ["moved", "leftOnly", "rightOnly"])
      assert.equal(
        changes.filter((r) => r.axis === axis && r.state === state).length,
        1,
      );
  }
  const change = changes.find((r) => r.state === "modified")!;
  assert.deepEqual(
    [change.name, change.leftAt, change.rightAt],
    ["002 / 端口", "C3", "B5"],
  );
  assert.equal(changes.find((r) => r.name === "003")?.state, "moved");
  assert.match(
    JSON.stringify(changes.find((r) => r.name === "新项")?.right),
    /D5/,
  );
  assert.match(
    JSON.stringify(changes.find((r) => r.name === "004")?.left),
    /深圳/,
  );
});

test("inserting and removing before a retained row or column never marks it moved", () => {
  const changes = pairKeys(
    "id,a,b\n001,x,y\n1,s,t",
    "c,id,b\nnew,8,z\no,001,y\np,1,t",
  ).filter((r) => r.state !== "same");
  assert.deepEqual(changes.map((r) => r.name).sort(), ["8", "a", "c"]);
  assert.ok(changes.every((r) => r.state !== "moved"));
  const reverse = pairKeys("id\n1\n2\n3", "id\n3\n2\n1");
  assert.deepEqual(
    reverse.filter((r) => r.state === "moved").map((r) => r.name),
    ["1", "3"],
  );
});

test("keyed comparison refuses ambiguous sheets, blank or duplicate keys and unlabelled data", () => {
  for (const [input, code] of [
    ["id,\n1,a", "FORMAT_HEAD"],
    ["id,id\n1,a", "FORMAT_HEAD"],
    ["id\n1,a", "FORMAT_HEAD"],
    ["id,a\n,1", "FORMAT_KEY_EMPTY"],
    ["id,a\n \t,2", "FORMAT_KEY_EMPTY"],
    ["id,a\n1,a\n1,b", "FORMAT_KEY_DUP"],
    ["name\na", "FORMAT_KEY_COLUMN"],
    ["id\n" + "x".repeat(257), "FORMAT_KEY_SIZE"],
  ]) {
    assert.throws(() => pairKeys("id\n1", input), new RegExp(code));
  }
  const sheet = textBook("id,v\n1,2");
  sheet.sheets.get("")!.get("A2")!.formula = "=1";
  assert.throws(
    () => keyedRows(keyOptions([sheet, sheet], ""), "id"),
    (e: unknown) => e instanceof KeyError && e.at === "A2" && e.side === 0,
  );
  sheet.csv = false;
  sheet.sheets.set("s2", new Map());
  assert.throws(() => keyOptions([sheet, sheet], ""), /FORMAT_SELECT_SHEET/);
});

test("sparse key comparison preserves typed values, formulas and empty versus missing", () => {
  const a = textBook("id,qty,remark\n1,2,"),
    b = textBook("qty,id,remark\n2,1");
  a.csv = b.csv = false;
  a.sheets.get("")!.get("B2")!.formula = "=1+1";
  b.sheets.get("")!.get("A2")!.type = "n";
  for (const [ref, cell] of Array.from(b.sheets.get("")!.entries())) {
    if (ref.endsWith("2")) {
      b.sheets.get("")!.delete(ref);
      b.sheets.get("")!.set(ref[0] + "1048576", cell);
    }
  }
  const rows = keyedRows(keyOptions([a, b], ""), "id");
  assert.equal(rows.find((r) => r.name === "1 / qty")?.rightAt, "A1048576");
  assert.equal(rows.find((r) => r.name === "1 / qty")?.state, "modified");
  assert.equal(rows.find((r) => r.name === "1 / remark")?.state, "leftOnly");
  assert.equal(
    rows.some((r) => r.axis === "row"),
    false,
  );
});
