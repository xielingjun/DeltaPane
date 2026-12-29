import test from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { BlockType, type EditorView } from "@codemirror/view";
import { measureLinks, moveRows, sameLinks } from "../src/linkGeometry.ts";
import type { Diff, Hunk } from "../src/types.ts";

function hunk(
  leftStart: number,
  leftLen: number,
  rightStart: number,
  rightLen: number,
): Hunk {
  return { leftStart, leftLen, rightStart, rightLen, inline: [] };
}
function snapshot(hunks: Hunk[]): Diff {
  return { leftLines: 12, rightLines: 12, hunks, inlineTruncated: false };
}

// One line may have a gap above it, exactly as it does when CodeMirror
// splits a line block into a widget and editable text.
function pane({
  count = 12,
  row = 26,
  scroll = 0,
  gap = -1,
  first = 1,
  last = count,
  height = 360,
} = {}) {
  const doc = count ? Text.of(Array(count).fill("x")) : Text.empty;
  const origin = 93;
  const view = {
    state: { doc },
    viewport: { from: doc.line(first).from, to: doc.line(last || 1).to },
    scrollDOM: {
      clientHeight: height,
      getBoundingClientRect: () => ({ top: origin }),
    },
    contentDOM: {
      querySelectorAll: () =>
        gap < 0
          ? []
          : [
              {
                dataset: { hunk: "0" },
                getBoundingClientRect: () => ({
                  top: origin + 5 - scroll + gap * row,
                }),
              },
            ],
    },
    documentTop: origin + 5 - scroll,
    lineBlockAt(pos: number) {
      const i = doc.lineAt(pos).number - 1;
      const top = i * row;
      const text = {
        top,
        bottom: top + row,
        type: BlockType.Text,
        from: pos,
        to: pos + 1,
      };
      if (gap < 0 || gap > i) return text;
      const moved = { ...text, top: top + row, bottom: top + 2 * row };
      if (gap < i) return moved;
      return {
        top,
        bottom: moved.bottom,
        type: [{ type: BlockType.WidgetBefore }, moved],
      };
    },
  };
  return view as unknown as EditorView;
}

test("links follow measured row heights, correct sides of spacers and independent scroll", () => {
  const diff = snapshot([hunk(1, 0, 1, 1), hunk(1, 2, 2, 1), hunk(5, 1, 5, 0)]);
  const pair: [EditorView, EditorView] = [
    pane({ gap: 1, row: 30 }),
    pane({ scroll: 15, row: 30 }),
  ];
  const links = measureLinks(pair, diff);
  assert.deepEqual(
    links.map((x) => x.kind),
    ["add", "edit", "remove"],
  );
  assert.match(links[0].path, /^M0 35 .*48 20 V50 .*0 35 Z$/);
  assert.match(links[1].path, /^M0 65 .*48 50 V80 .*0 125 Z$/);
  assert.match(links[2].path, /^M0 185 .*48 140 V140 .*0 215 Z$/);
  assert.ok(sameLinks(links, measureLinks(pair, diff)));
  assert.ok(!sameLinks(links, measureLinks([pair[0], pane()], diff)));
  assert.deepEqual(measureLinks(pair, null), []);
});

test("an empty pane and an insertion at EOF use the insertion boundary", () => {
  const added = snapshot([hunk(0, 0, 0, 3)]);
  const empty = pane({ count: 0, gap: 1 });
  const text = pane({ count: 3 });
  assert.match(
    measureLinks([empty, text], added)[0].path,
    /^M0 5 .*48 5 V83 .*0 5 Z$/,
  );
  const tail = snapshot([hunk(2, 0, 2, 1)]);
  assert.match(
    measureLinks([pane({ count: 2, gap: 2 }), text], tail)[0].path,
    /^M0 57 .*48 57 V83 .*0 57 Z$/,
  );
});

test("out-of-order moves use the visible endpoint on either pane", () => {
  const diff = snapshot([hunk(0, 2, 0, 2), hunk(8, 2, 8, 2)]);
  diff.moves = [
    { leftStart: 8, rightStart: 0, len: 2 },
    { leftStart: 0, rightStart: 8, len: 2 },
  ];
  assert.deepEqual(
    moveRows(diff, 0).map((m) => m.index),
    [1, 0],
  );
  assert.deepEqual(
    moveRows(diff, 1).map((m) => m.index),
    [0, 1],
  );
  assert.equal(moveRows(diff, 0), moveRows(diff, 0));
  const view = pane({ last: 3, height: 78 });
  const links = measureLinks([view, view], diff);
  assert.deepEqual(
    links.map((x) => [x.kind, x.index]),
    [
      ["edit", 0],
      ["move", 1],
      ["move", 0],
    ],
  );
  assert.match(links[1].path, /^M0 31 /);
  assert.match(links[2].path, /47 31 /);
  const middle = pane({ first: 4, last: 6, scroll: 83, height: 78 });
  assert.deepEqual(measureLinks([middle, middle], diff), []);
});

test("large files examine nearby hunks only and clear old connections", () => {
  const count = 100_000;
  const item = hunk(50_000, 1, 50_000, 1);
  let reads = 0;
  const rows = new Proxy(Array<Hunk>(count), {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) {
        reads++;
        return key === "50000" ? item : hunk(Number(key), 1, Number(key), 1);
      }
      return Reflect.get(target, key, receiver);
    },
  });
  const view = pane({
    count,
    first: 50_001,
    last: 50_004,
    scroll: 50_000 * 26 + 5,
    height: 100,
  });
  const links = measureLinks([view, view], snapshot(rows));
  assert.equal(links[0].index, 50_000);
  assert.ok(reads < 100, "do not scan every hunk on scroll");
  assert.deepEqual(measureLinks([view, view], snapshot([])), []);
});
