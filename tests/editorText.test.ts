import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { EditorText } from "../src/editorText.ts";
import { buffer, edit, step } from "../src/model.ts";

function fixture(raw: string) {
  const source = new EditorText(raw);
  let state = EditorState.create({ doc: raw });
  let history = buffer({ ...buffer().file, text: raw });
  return (changes: ChangeSpec, pasted?: string) => {
    const tr = state.update({ changes });
    const next = source.apply(tr, pasted);
    const hint = source.takeChange();
    assert.ok(hint);
    assert.equal(source.takeChange(), undefined);
    const updated = edit(history, next, hint);
    const undone = step(updated, "undo");
    assert.equal(undone.text, history.text);
    assert.equal(step(undone, "redo").text, next);
    history = updated;
    state = tr.state;
    assert.equal(source.length, state.doc.length);
    assert.equal(next.replace(/\r\n?|\n/g, "\n"), state.doc.toString());
    return next;
  };
}

test("preserves mixed line terminators and UTF-16 positions across disjoint changes", () => {
  const edit = fixture("首\r\n😀\r尾\n");
  assert.equal(
    edit([
      { from: 0, to: 1, insert: "新" },
      { from: 4, insert: "a" },
      { from: 5, to: 6, insert: "b" },
    ]),
    "新\r\n😀a\rb\n",
  );
  assert.equal(edit({ from: 5, insert: "\n" }), "新\r\n😀a\r\n\rb\n");
  assert.equal(edit({ from: 1, to: 6, insert: "x" }), "新x\rb\n");
});

test("keeps pasted separators, including an unterminated final line", () => {
  const edit = fixture("a\nb");
  const paste = "甲\r\n乙\r丙";
  assert.equal(edit({ from: 2, insert: paste }, paste), "a\n甲\r\n乙\r丙b");
  assert.equal(edit({ from: 6, to: 8, insert: "丁" }), "a\n甲\r\n乙\r丁");
});

test("editing a line between CR and LF cannot collapse two rows", () => {
  const edit = fixture("a\rX\nb");
  assert.equal(edit({ from: 2, to: 3 }), "a\r\r\nb");
  assert.equal(edit({ from: 3, insert: "文" }), "a\r\r\n文b");
});

test("records the raw offset of a local edit even in a run of equal characters", () => {
  const raw = "a\r\n😀" + "x".repeat(10000);
  const source = new EditorText(raw);
  const cm = EditorState.create({ doc: raw });
  const next = source.apply(cm.update({ changes: { from: 4, insert: "x" } }));
  const state = edit(
    buffer({ ...buffer().file, text: raw }),
    next,
    source.takeChange(),
  );
  assert.deepEqual(state.undo, [{ at: 5, before: "", after: "x" }]);
  assert.equal(step(state, "undo").text, raw);
});

test("paste preserves both boundaries when CR and LF meet on either side", () => {
  const paste = "\nnew\r";
  const apply = fixture("a\rX\nb");
  assert.equal(
    apply({ from: 2, to: 3, insert: paste }, paste),
    "a\r\r\nnew\r\r\nb",
  );
});

test("external resets discard pending edit hints", () => {
  const source = new EditorText("a");
  const cm = EditorState.create({ doc: "a" });
  source.apply(cm.update({ changes: { from: 1, insert: "b" } }));
  source.reset("new");
  assert.equal(source.takeChange(), undefined);
});
