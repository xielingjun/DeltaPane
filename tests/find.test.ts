import { scan } from "../src/findEngine.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("literal punctuation, Unicode, case and one undo-sized replacement", () => {
  const options = {
    input: "A.[] 甲\r\na.[] 乙",
    query: "a.[]",
    regex: false,
    respectCase: false,
  };
  const result = scan({ ...options, replace: { index: 1, value: "$1\\n" } });
  assert.equal(result.output, "A.[] 甲\r\n$1\\n 乙");
  assert.deepEqual(
    result.matches.map((m) => [m.line, m.col, m.start, m.end]),
    [
      [1, 1, 0, 4],
      [2, 1, 7, 11],
    ],
  );
  assert.equal(scan({ ...options, respectCase: true }).matches.length, 1);
});
test("preserve captured endings and Chinese group data, support tabs and literal dollar", () => {
  const input = "上海=1\r\n测试=2\n例=3\r";
  const result = scan({
    input,
    regex: true,
    respectCase: true,
    query: "^(?<site>.+?)=(\\d+)(\\r\\n|\\r|\\n)",
    replace: { index: "all", value: "$<site>\\t$$$2$3" },
  });
  assert.equal(result.output, "上海\t$1\r\n测试\t$2\n例\t$3\r");
  assert.deepEqual(
    result.matches.map((x) => x.line),
    [1, 2, 3],
  );
});
test("zero-width expressions step over astral characters, CRLF and EOF", () => {
  const spec = {
    input: "🌐\r\n中",
    regex: true,
    respectCase: false,
    query: "(?=)",
  };
  const result = scan({ ...spec, replace: { index: "all", value: "|" } });
  assert.equal(result.output, "|🌐|\r\n|中|");
  assert.deepEqual(
    result.matches.map((m) => m.start),
    [0, 2, 3, 4],
  );
  assert.equal(
    scan({ ...spec, query: "^", replace: { index: "all", value: "\\nX" } })
      .output,
    "\r\nX🌐\r\n\r\nX中",
  );
  assert.deepEqual(
    scan({ ...spec, query: "[\\r\\n]" }).matches.map((m) => [
      m.start,
      m.end,
      m.line,
    ]),
    [
      [2, 3, 1],
      [2, 3, 1],
    ],
  );
});
test("reject incomplete and over-limit replacement plans without partial results", () => {
  const spec = { input: "abc", query: "(", regex: true, respectCase: true };
  assert.throws(() => scan(spec), /PATTERN/);
  assert.throws(
    () => scan({ ...spec, query: "a", input: "a".repeat(25001) }),
    /MATCHES/,
  );
  assert.throws(
    () =>
      scan({
        ...spec,
        query: "a",
        input: "a".repeat(10000),
        replace: { index: "all", value: "x".repeat(4000) },
      }),
    /RESULT/,
  );
  assert.equal(
    scan({ ...spec, query: "a", replace: { index: "all", value: "$&" } })
      .output,
    undefined,
  );
});
