import assert from "node:assert/strict";
import test from "node:test";
import {
  addAnchor,
  defaults,
  foldPlan,
  lineHeight,
  remapAnchors,
  settingsFrom,
} from "../src/codeReview.ts";
import { buffer, edit, step } from "../src/model.ts";
import type { Anchor, Diff } from "../src/types.ts";

function empty(leftLines: number, rightLines = leftLines): Diff {
  return { leftLines, rightLines, hunks: [], inlineTruncated: false };
}
test("collapse common runs before, between and after changes without hiding insertions", () => {
  const diff = empty(35, 36);
  diff.hunks = [
    { leftStart: 10, rightStart: 10, leftLen: 0, rightLen: 2, inline: [] },
    { leftStart: 25, rightStart: 27, leftLen: 1, rightLen: 0, inline: [] },
  ];
  assert.deepEqual(foldPlan(diff, 3, []), [
    { leftStart: 0, rightStart: 0, len: 7 },
    { leftStart: 13, rightStart: 15, len: 9 },
    { leftStart: 29, rightStart: 30, len: 6 },
  ]);
  assert.deepEqual(foldPlan(diff, 10, []), []);
  assert.deepEqual(foldPlan(empty(0), 0, []), []);
  assert.deepEqual(foldPlan(empty(1), 0, []), [
    { leftStart: 0, rightStart: 0, len: 1 },
  ]);
});
test("fold planner respects manual alignment, filtered spacers and physical coordinates", () => {
  const diff = empty(40, 41);
  diff.spaces = [
    [0, 5, 3],
    [1, 18, 2],
  ];
  assert.deepEqual(foldPlan(diff, 1, [[29, 30]]), [
    { leftStart: 0, rightStart: 0, len: 4 },
    { leftStart: 6, rightStart: 9, len: 8 },
    { leftStart: 18, rightStart: 19, len: 9 },
    { leftStart: 30, rightStart: 31, len: 10 },
  ]);
  assert.deepEqual(foldPlan(empty(2_000_000), 3, []), [
    { leftStart: 0, rightStart: 0, len: 2_000_000 },
  ]);
});
test("insert sorted line pairs only when physical coordinates are unique and ordered", () => {
  const pairs: Anchor[] = [
    [2, 2],
    [6, 7],
  ];
  assert.deepEqual(addAnchor(pairs, [4, 3], [9, 9]), [
    [2, 2],
    [4, 3],
    [6, 7],
  ]);
  for (const point of [
    [1, 3],
    [2, 5],
    [3, 2],
    [10, 8],
    [0, 1],
    [1.5, 1],
    [5, NaN],
  ] as Anchor[])
    assert.equal(addAnchor(pairs, point, [9, 9]), null);
});
test("keep alignment through insert, delete, CRLF conversion, undo and redo", () => {
  const a = edit(buffer(), "abc\r\ndef\nghi");
  const b = edit(a, "more\r\nabc\r\ndef\nghi");
  const anchors: Anchor[] = [
    [1, 3],
    [2, 4],
    [3, 5],
  ];
  const mapped = remapAnchors(anchors, 0, a, b);
  assert.deepEqual(mapped, [
    [2, 3],
    [3, 4],
    [4, 5],
  ]);
  const undo = step(b, "undo");
  assert.deepEqual(remapAnchors(mapped, 0, b, undo), anchors);
  assert.deepEqual(remapAnchors(anchors, 0, undo, step(undo, "redo")), mapped);
  assert.deepEqual(remapAnchors(anchors, 0, a, edit(a, "abc\r\nghi")), [
    [1, 3],
    [2, 5],
  ]);
  assert.deepEqual(remapAnchors(anchors, 0, a, edit(a, "abc\r\ndef\n")), [
    [1, 3],
    [2, 4],
  ]);
  assert.deepEqual(
    remapAnchors(anchors, 0, a, edit(a, "abc\ndef\nghi")),
    anchors,
  );
  assert.deepEqual(remapAnchors(anchors, 0, a, edit(a, "")), []);
});
test("use precise local insertion hints between repeated lines", () => {
  const a = edit(buffer(), "A\nA\nA\n");
  const result = "A\n" + a.text;
  const b = edit(a, result, { source: a.text, result, prefix: 2, suffix: 4 });
  assert.deepEqual(
    remapAnchors(
      [
        [1, 1],
        [2, 2],
        [3, 3],
      ],
      1,
      a,
      b,
    ),
    [
      [1, 1],
      [2, 3],
      [3, 4],
    ],
  );
});
test("restore only valid local typography and display preferences", () => {
  assert.deepEqual(settingsFrom("not-json"), defaults);
  assert.deepEqual(
    settingsFrom('{"size":500,"tab":0,"context":-1,"font":"a;b"}'),
    defaults,
  );
  const settings = {
    font: "Monaco",
    size: 20,
    tab: 8,
    context: 0,
    links: false,
  };
  assert.deepEqual(settingsFrom(JSON.stringify(settings)), settings);
  assert.equal(lineHeight(15), 26);
  assert.equal(lineHeight(20), 34);
});
