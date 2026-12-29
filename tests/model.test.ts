import test from "node:test";
import assert from "node:assert/strict";
import {
  buffer,
  edit,
  step,
  previewLines,
  eolName,
  hasInput,
} from "../src/model.ts";
test("unused panes wait, empty files and confirmed missing counterparts compare", () => {
  const blank = buffer();
  assert.equal(hasInput(blank), false);
  const pasted = edit(blank, " ");
  assert.equal(hasInput(pasted), true);
  assert.equal(hasInput(step(pasted, "undo")), false);
  assert.equal(hasInput(buffer(null)), true);
  assert.equal(hasInput(buffer({ ...blank.file, path: "/empty" })), true);
  assert.equal(hasInput(buffer({ ...blank.file })), true);
  assert.equal(
    hasInput(edit(buffer({ ...blank.file, text: "old" }), "")),
    true,
  );
});
test("line endings and unicode survive undo redo", () => {
  const old = "界\r\na🐙b\r\n末行";
  const next = "界\r\na🐠b\n末行";
  const state = edit(edit(buffer(), old), next);
  assert.equal(step(state, "undo").text, old);
  assert.equal(step(step(state, "undo"), "redo").text, next);
  assert.equal(edit(step(state, "undo"), "other").redo.length, 0);
});
test("mixed EOL and empty input", () => {
  assert.deepEqual(
    ["", "a\r", "a\r\nb\r\n", "a\r\nb\n", "a\nb\r", "a\nb"].map(eolName),
    ["—", "CR", "CRLF", "Mixed", "Mixed", "LF"],
  );
});
test("preview shows entire rows and actual separators", () => {
  assert.deepEqual(previewLines("a\nx=12\nb", "a\nx=17\nb", 1, 1), [
    "x=12\n",
    "x=17\n",
  ]);
  assert.deepEqual(previewLines("a\nb", "a\nx\nb", 1, 0), ["", "x\n"]);
  assert.deepEqual(previewLines("a\nx\nb", "a\nb", 1, 1), ["x\n", ""]);
  assert.deepEqual(previewLines("a", "a\nb", 1, 0), ["a", "a\nb"]);
  assert.deepEqual(previewLines("a\r\nb", "a\nb", 0, 1), ["a\r\n", "a\n"]);
});
test("undo is independent of saved snapshot", () => {
  const state = edit(buffer(), "changed");
  const saved = { ...state, file: { ...state.file, text: state.text } };
  assert.equal(step(saved, "undo").text, "");
  assert.equal(step(saved, "undo").file.text, "changed");
});
test("a stale editor hint cannot corrupt undo or redo", () => {
  const hint = { source: "abc", result: "axc", prefix: 1, suffix: 1 };
  for (const [source, result] of [
    ["abc", "bxy"],
    ["zby", "axc"],
    ["longer input", "short"],
  ]) {
    const initial = buffer({ ...buffer().file, text: source });
    const updated = edit(initial, result, hint);
    assert.deepEqual(updated, edit(initial, result));
    const undone = step(updated, "undo");
    assert.equal(undone.text, source);
    assert.equal(step(undone, "redo").text, result);
  }
});
