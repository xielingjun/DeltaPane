import { test } from "node:test";
import assert from "node:assert/strict";
import {
  incoming,
  workspaceSnapshot,
  readWorkspace,
  reorder,
  persistable,
  readList,
  remember,
  type SavedTab,
} from "../src/workspace.ts";
test("route Finder paths to the right viewer without losing order", () => {
  assert.deepEqual(incoming(["B", "L", "R"], [false, false, false]), {
    mode: "three",
    base: "B",
    paths: ["L", "R"],
  });
  assert.equal(incoming(["a.XLSX", "b.csv"], [false, false]).mode, "table");
  assert.equal(incoming(["a.png", "b.WebP"], [false, false]).mode, "image");
  assert.equal(incoming(["a.zip", "b.zip"], [true, true]).mode, "directory");
  assert.equal(incoming(["a.zip", "b.ZIP"], [false, false]).mode, "zip");
  assert.throws(() => incoming(["x", "y"], [true, false]));
  assert.throws(() =>
    incoming(["x", "y", "z", "a"], [false, false, false, false]),
  );
});
test("workspace list only keeps valid local paths and recognized preferences", () => {
  const p = {
    mode: "three",
    base: "/base",
    paths: ["/a", "/b"],
    copies: [{ text: "unsaved" }],
    body: "untitled",
    options: { content: "bad" },
  };
  assert.deepEqual(persistable(p), {
    mode: "three",
    base: "/base",
    paths: ["/a", "/b"],
  });
  assert.deepEqual(readList("[{}]", 8), []);
  for (const invalid of [
    { ...p, base: "" },
    { ...p, base: "https://example.invalid" },
    { mode: "text", paths: ["", ""] },
    { mode: "table", paths: ["relative", ""] },
    { mode: "invalid", paths: ["/abc", ""] },
  ])
    assert.equal(persistable(invalid), null);
  assert.equal(readList("null", 8).length, 0);
  assert.equal(readList("malformed", 8).length, 0);
});
test("history preserves side order, deduplicates and bounds records", () => {
  let list: SavedTab[] = [];
  for (let i = 0; i < 24; i++)
    list = remember(list, { mode: "json", paths: ["/x", "/" + i] });
  assert.equal(list.length, 16);
  list = remember(list, list[4]);
  assert.equal(list.length, 16);
  assert.equal(list[0].paths[1], "/19");
  assert.equal(readList(JSON.stringify(list), 8).length, 8);
});

test("reorder retains tab identity, never mutates the input, and rejects invalid indexes", () => {
  const items = [{ id: 8 }, { id: 3 }, { id: 11 }];
  const result = reorder(items, 0, 2);
  assert.deepEqual(result, [items[1], items[2], items[0]]);
  assert.equal(result[2], items[0]);
  assert.equal(reorder(items, 2, 2), items);
  assert.equal(reorder(items, 0, -1), items);
  assert.equal(reorder(items, 5, 0), items);
});
test("rolling snapshots select the same surviving tab and strip private payloads", () => {
  const a = { mode: "text", paths: ["/v1", "/v2"] };
  const b = { mode: "three", base: "/base", paths: ["/left", "/right"] };
  const example = { mode: "json", paths: ["", ""], sample: "text" };
  const empty = { mode: "zip", paths: ["", ""], empty: true };
  const state = workspaceSnapshot(
    [
      a,
      null,
      { mode: "text", paths: ["relative", ""] },
      { ...b, ancestor: { text: "SECRET" } },
      { ...example, copies: ["SECRET"] },
      { ...empty, options: { ignorePattern: "SECRET" } },
    ],
    3,
  );
  assert.deepEqual(state, { tabs: [a, b, example, empty], selected: 1 });
  assert.deepEqual(readWorkspace(JSON.stringify(state)), state);
  assert.equal(workspaceSnapshot([a, null, b], 1).selected, 1);
  assert.equal(workspaceSnapshot([a, b, null], 2).selected, 1);
  assert.equal(
    readWorkspace(JSON.stringify({ tabs: Array(19).fill(a), selected: -2 }))
      .tabs.length,
    8,
  );
  for (const input of [
    null,
    "not json",
    "{}",
    '{"tabs":[{"mode":"invalid","empty":true,"paths":["",""]}]}',
  ])
    assert.deepEqual(readWorkspace(input), { tabs: [], selected: 0 });
});
