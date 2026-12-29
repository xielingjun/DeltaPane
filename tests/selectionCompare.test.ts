import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { buffer, edit, step } from "../src/model.ts";
import {
  selectedFragment,
  selectionMerge,
  selectionRows,
} from "../src/selectionText.ts";
import type { Diff } from "../src/types.ts";

test("handles every CodeMirror range over mixed separators, UTF-16 and a final newline", () => {
  const raw = "序\r\n😀x\r中\n\r\n尾\n";
  const doc = EditorState.create({ doc: raw }).doc;
  const text = doc.toString();
  for (let from = 0; from <= doc.length; from++) {
    for (let to = from; to <= doc.length; to++) {
      if ([from, to].some((pos) => text.codePointAt(pos - 1)! > 0xffff)) {
        assert.throws(() => selectedFragment(raw, { from, to }), /RANGE/);
        continue;
      }
      const { a, b, text: selected } = selectedFragment(raw, { from, to });
      assert.equal(selected.replace(/\r\n?/g, "\n"), text.slice(from, to));
      assert.equal(a.line, doc.lineAt(from).number);
      assert.equal(b.line, doc.lineAt(to).number);
      assert.equal(a.col, from - doc.lineAt(from).from + 1);
      assert.equal(b.col, to - doc.lineAt(to).from + 1);
    }
  }
  for (const [from, to] of [
    [-1, 1],
    [5, 3],
    [0, doc.length + 1],
    [0.5, 1],
  ])
    assert.throws(() => selectedFragment(raw, { from, to }), /RANGE/);
});

test("merges exact partial lines, preserving both documents outside the selection and undo/redo", () => {
  const left = "p\r\nadd(🦊,\r\n\t2);\n// l";
  const right = "q\rtest(42);\r\n// r";
  const a = selectedFragment(left, { from: 6, to: 12 });
  const b = selectedFragment(right, { from: 7, to: 9 });
  assert.equal(a.text, "🦊,\r\n\t2");
  assert.equal(b.text, "42");
  const rightPlan = selectionMerge(right, b, a.text);
  const leftPlan = selectionMerge(left, a, b.text);
  assert.equal(rightPlan.before, "test(42);\r\n");
  assert.equal(rightPlan.after, "test(🦊,\r\n\t2);\r\n");
  assert.equal(rightPlan.result, "q\rtest(🦊,\r\n\t2);\r\n// r");
  assert.equal(leftPlan.result, "p\r\nadd(42);\n// l");
  for (const [raw, target] of [
    [left, leftPlan.result],
    [right, rightPlan.result],
  ]) {
    const merged = edit(buffer({ ...buffer().file, text: raw }), target);
    assert.equal(merged.undo.length, 1);
    const original = step(merged, "undo");
    assert.equal(original.text, raw);
    assert.equal(step(original, "redo").text, target);
  }
});

test("inserts at a cursor including true EOF, cannot delete from an empty source, refuses stale input", () => {
  const raw = "a\r\nb\r";
  const eof = selectedFragment(raw, { from: 4, to: 4 });
  assert.equal(selectionMerge(raw, eof, "c").result, raw + "c");
  const caret = selectedFragment(raw, { from: 2, to: 2 });
  const insert = selectionMerge(raw, caret, "ab");
  assert.deepEqual(insert, {
    result: "a\r\nabb\r",
    before: "b\r",
    after: "abb\r",
  });
  const slice = selectedFragment(raw, { from: 2, to: 3 });
  assert.throws(() => selectionMerge(raw, slice, ""), /RANGE/);
  assert.throws(() => selectionMerge("a\r\nc\r", slice, "x"), /RANGE/);
  assert.equal(
    selectionMerge("", selectedFragment("", { from: 0, to: 0 }), "z").result,
    "z",
  );
});

test("keeps logical line breaks at CR+LF boundaries, enforces the desktop row limit", () => {
  const raw = "a\rX\nb";
  const span = selectedFragment(raw, { from: 2, to: 3 });
  const plan = selectionMerge(raw, span, "\nnew\r");
  assert.equal(plan.result, "a\r\r\nnew\r\r\nb");
  assert.equal(plan.after, "\r\nnew\r\r\n");
  assert.throws(
    () => selectionMerge(raw, span, "\n".repeat(2_000_001)),
    /FILE_LARGE/,
  );
});

test("selection grid respects filtered physical rows, hunk pads, inline spans and EOL changes", () => {
  const diff: Diff = {
    leftLines: 4,
    rightLines: 5,
    inlineTruncated: false,
    spaces: [[1, 1, 1]],
    hunks: [
      {
        leftStart: 2,
        leftLen: 1,
        rightStart: 1,
        rightLen: 2,
        inline: [
          {
            row: 0,
            left: [[0, 2]],
            right: [[0, 1]],
            leftEol: "\r\n",
            rightEol: "\n",
          },
        ],
      },
      { leftStart: 4, leftLen: 0, rightStart: 4, rightLen: 1, inline: [] },
    ],
  };
  const a = selectionRows("A\n\r🦊\r\nZ\n", 0, diff),
    b = selectionRows("A\na\nb\nZ\nend", 1, diff);
  assert.equal(a.count, 6);
  assert.equal(b.count, a.count);
  assert.deepEqual(a.starts, [2]);
  assert.deepEqual(b.starts, [2, 5]);
  assert.equal(a.read(1)?.body, "");
  assert.equal(b.read(1), undefined);
  assert.deepEqual(a.read(2), {
    i: 2,
    changed: true,
    body: "🦊",
    spans: [[0, 2]],
    ending: "CRLF",
    markedEnding: true,
  });
  assert.equal(b.read(2)?.ending, "LF");
  assert.equal(a.read(3), undefined);
  assert.equal(b.read(3)?.body, "b");
  assert.equal(a.read(4)?.changed, false);
  assert.equal(b.read(4)?.body, "Z");
  assert.equal(a.read(5), undefined);
  assert.equal(b.read(5)?.body, "end");
});
