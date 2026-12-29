import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTree,
  visibleTree,
  retainPlan,
  canPlan,
  physicalName,
  type Entry,
  type Plan,
} from "../src/FolderModel.ts";

const file = (path: string, overrides: Partial<Entry> = {}): Entry => ({
  path,
  kind: "file",
  status: "modified",
  leftHash: "a",
  rightHash: "b",
  leftMode: 420,
  rightMode: 420,
  rightPath: null,
  leftSize: 15,
  rightSize: 16,
  error: null,
  reused: 0,
  ...overrides,
});
const dir = (path: string) =>
  file(path, {
    kind: "directory",
    status: "same",
    leftHash: null,
    rightHash: null,
    leftMode: null,
    rightMode: null,
    leftSize: null,
    rightSize: null,
  });

test("tree retains filtered ancestors, independent branches and empty folders", () => {
  const item = file("开发/x/x.txt");
  const pair = [
    dir("开发"),
    dir("开发/x"),
    item,
    dir("开发/y"),
    file("开发/y/z.txt"),
  ];
  const filtered = buildTree(pair, [item]);
  const rows = visibleTree(filtered.roots, new Set());
  assert.deepEqual(
    rows.map((r) => [r.path, r.depth, r.changed]),
    [
      ["开发", 1, true],
      ["开发/x", 2, true],
      [item.path, 3, true],
    ],
  );
  assert.deepEqual(
    visibleTree(filtered.roots, new Set(["开发/x"])).map((r) => r.path),
    ["开发", "开发/x"],
  );
  const full = buildTree([dir("empty"), ...pair], [dir("empty"), ...pair]);
  assert.deepEqual(
    visibleTree(full.roots, new Set(["开发/x"])).map((r) => r.path),
    ["empty", "开发", "开发/x", "开发/y", "开发/y/z.txt"],
  );
});

test("a moved file appears under both real parents with one selectable identity", () => {
  const moved = file("原/old.txt", {
    rightPath: "新/new.txt",
    rightHash: "a",
    status: "renamed",
  });
  const items = [dir("原"), dir("新"), moved];
  const rows = visibleTree(buildTree(items, [moved]).roots, new Set()).filter(
    (r) => r.item === moved,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.side === "right")?.path, "新/new.txt");
  assert.equal(rows.find((r) => r.side === "left")?.path, "原/old.txt");
  assert.equal(physicalName(moved, "right"), "新/new.txt");
  assert.equal(physicalName(file("one", { status: "rightOnly" }), "left"), "");
  const renamed = file("old.txt", {
    rightPath: "new.txt",
    rightHash: "a",
    status: "renamed",
  });
  assert.equal(buildTree([renamed], [renamed]).roots.length, 1);
});

test("missing sources, links, errors and non-opted-in modes are excluded", () => {
  const one = file("only", { status: "leftOnly", rightHash: null });
  assert.ok(!canPlan(one, "left", true));
  assert.ok(canPlan(one, "right", false));
  assert.ok(!canPlan(file("link", { kind: "symlink" }), "right", true));
  for (const status of ["error", "same", "typeChanged"] as const)
    assert.ok(!canPlan(file("bad", { status }), "right", true));
  const modes = file("script", {
    status: "permissions",
    rightHash: "a",
    rightMode: 448,
  });
  assert.ok(!canPlan(modes, "left", false));
  assert.ok(canPlan(modes, "left", true));
});

test("only an unchanged pending batch survives the other direction's fresh scan", () => {
  const original = [
    file("done"),
    file("keep"),
    file("changed"),
    file("mode"),
    file("gone"),
    file("renamed"),
  ];
  const plan: Plan = new Map(
    original.map((row) => [row.path, row.path === "done" ? "right" : "left"]),
  );
  const after = [
    file("done"),
    file("keep"),
    file("changed", { rightHash: "new" }),
    file("mode", { leftMode: 448 }),
    file("renamed", { rightPath: "elsewhere" }),
    file("new"),
  ];
  assert.deepEqual(
    [...retainPlan(original, after, plan, "right")],
    [["keep", "left"]],
  );
});
