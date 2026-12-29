import test from "node:test";
import assert from "node:assert/strict";
import {
  resultText,
  nextConflict,
  physicalRows,
  restoreEol,
  type Block,
  type Plan,
  type Choice,
} from "../src/threeModel.ts";

const c: Block = {
  prefix: "before\r\n",
  base: "a\r\n",
  left: "b\r\n",
  right: "c\r\n",
  lines: [2, 2, 2],
  kind: "conflict",
};
const p: Plan = {
  blocks: [
    c,
    { ...c, kind: "right", prefix: "" },
    { ...c, kind: "both", right: c.left, prefix: "" },
  ],
  tail: "end",
};
test("refuse unresolved results, keep empty decisions and exact line endings", () => {
  const choices = new Map<number, Choice>();
  assert.equal(resultText(p, choices), null);
  choices.set(0, { version: "manual", value: "" });
  assert.equal(resultText(p, choices), "before\r\nc\r\nb\r\nend");
  choices.set(0, { version: "base", value: c.base });
  assert.equal(resultText(p, choices), "before\r\na\r\nc\r\nb\r\nend");
});
test("conflict navigation wraps and skips automatic or resolved blocks", () => {
  const items = [...p.blocks, c];
  const choices = new Map<number, Choice>();
  assert.equal(nextConflict(items, choices, 0, 1), 3);
  assert.equal(nextConflict(items, choices, 0, -1), 3);
  assert.equal(nextConflict(items, choices, 3, 1), 0);
  choices.set(0, { version: "left", value: c.left });
  assert.equal(nextConflict(items, choices, 3, 1), 3);
  choices.set(3, { version: "right", value: c.right });
  assert.equal(nextConflict(items, choices, 0, -1), -1);
});
test("manual input normalizes selected EOL and shows actual physical rows", () => {
  assert.deepEqual(physicalRows("a\r\nb\r\n\nc"), [
    "a\r\n",
    "b\r\n",
    "\n",
    "c",
  ]);
  assert.deepEqual(physicalRows(""), []);
  assert.equal(restoreEol("b\nc\n", c.base), "b\r\nc\r\n");
});
