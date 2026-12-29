import test from "node:test";
import assert from "node:assert/strict";
import {
  rowSources,
  initialRows,
  rowChoice,
  checkSyntax,
  syntaxPreview,
  languageOf,
  restoreEol,
  parseSession,
  createSession,
  restoreDecisions,
  validateSession,
  resultText,
  type Block,
  type Plan,
  type Choice,
  type ThreeSession,
} from "../src/threeModel.ts";

const block: Block = {
  prefix: "// 你好\r\n",
  kind: "conflict",
  lines: [2, 2, 2],
  base: "a\r\nb\n",
  left: "甲\r\n\r\n第三行\r\n",
  right: "乙\n",
};
const tail: Block = {
  prefix: "\n",
  kind: "conflict",
  lines: [5, 6, 4],
  base: "tail",
  left: "尾",
  right: "结束",
};
const plan: Plan = { blocks: [block, tail], tail: "" };
const rows = rowSources(block);
const combined = rowChoice(block, rows, ["right", "left", { text: "🎉\r\n" }]);
function session() {
  const file = (v: "left" | "right" | "base") => ({
    name: "/private/" + v + ".ts",
    path: "/private/secret",
    text: block.prefix + block[v] + tail.prefix + tail[v],
  });
  return createSession(
    { base: file("base"), left: file("left"), right: file("right") },
    plan,
    1,
    0,
    new Map([[1, { version: "manual", value: "" }]]),
    new Map([[0, combined]]),
  );
}
const parse = (s: ThreeSession) => parseSession(JSON.stringify(s));

test("row choices keep empty, mixed-EOL and missing lines distinct", () => {
  assert.deepEqual(initialRows(rows), ["base", "base", "delete"]);
  assert.deepEqual(
    initialRows(rows, { version: "right", value: block.right }),
    ["right", "delete", "delete"],
  );
  assert.equal(combined.value, "乙\n\r\n🎉\r\n");
  assert.deepEqual(initialRows(rows, combined), combined.rows);
  assert.equal(
    rowChoice(block, rows, ["delete", "base", "left"]).value,
    "b\n第三行\r\n",
  );
  assert.throws(
    () => rowChoice(block, rows, ["left", "right", "delete"]),
    /SESSION_STALE/,
  );
  const empty = rowSources({ ...block, base: "", right: "" });
  assert.deepEqual(initialRows(empty), ["delete", "delete", "delete"]);
  assert.equal(rowChoice(block, empty, initialRows(empty)).value, "");
});
test("EOF is preserved unless another row must follow and CR + LF cannot swallow a blank", () => {
  const unusual = {
    ...block,
    base: "one",
    left: "1\r\n2\r\n3",
    right: "other\n\nend",
  };
  const src = rowSources(unusual);
  assert.equal(
    rowChoice(unusual, src, ["base", "right", "left"]).value,
    "one\r\n\n3",
  );
  assert.equal(
    rowChoice(unusual, src, [{ text: "a\r" }, "right", "delete"]).value,
    "a\r\n\n",
  );
  assert.equal(
    rowChoice(unusual, src, ["base", "delete", "delete"]).value,
    "one",
  );
  assert.equal(restoreEol("A\nB\nC\n", "a\rb\nc\r\n"), "A\rB\nC\r\n");
});
test("sessions preserve drafts, strip paths and require all confirmations again", () => {
  const saved = parse(session());
  assert.deepEqual(
    saved.decisions.map((d) => d.confirmed),
    [true, false],
  );
  assert.equal(JSON.stringify(saved).includes("/private/"), false);
  assert.equal(saved.current, 1);
  assert.equal(saved.target, 0);
  const pending = restoreDecisions(saved, plan);
  const confirmed = new Map<number, Choice>();
  assert.equal(pending.get(0)?.value, combined.value);
  assert.equal(pending.get(1)?.value, "");
  assert.equal(resultText(plan, confirmed), null);
  assert.equal(
    syntaxPreview(plan, pending).text,
    block.prefix + combined.value + tail.prefix,
  );
  assert.equal(
    syntaxPreview(plan, new Map()).text,
    block.prefix + block.base + tail.prefix + tail.base,
  );
});
test("invalid or reordered sessions fail before application", () => {
  assert.throws(() => parseSession("x"), /SESSION_INVALID/);
  assert.throws(() => parseSession('{"format":"other"}'), /SESSION_VERSION/);
  for (const alter of [
    (s: ThreeSession) => s.decisions.reverse(),
    (s: ThreeSession) => s.decisions.push(s.decisions[1]),
    (s: ThreeSession) => (s.inputs.left.name = "../left.ts"),
    (s: ThreeSession) => (s.decisions[0].choice.rows = [{ text: "x\ny" }]),
    (s: ThreeSession) => (s.inputs.right.text = "\0"),
  ]) {
    const s = parse(session());
    alter(s);
    assert.throws(() => parse(s), /SESSION_INVALID/);
  }
  for (const alter of [
    (s: ThreeSession) => (s.inputs.base.text += "\n"),
    (s: ThreeSession) =>
      ([s.inputs.left, s.inputs.right] = [s.inputs.right, s.inputs.left]),
    (s: ThreeSession) => (s.current = 999),
    (s: ThreeSession) => (s.decisions[1].lines = [1, 2, 3]),
    (s: ThreeSession) => (s.decisions[0].source[0] = "a\nb\n"),
    (s: ThreeSession) => (s.decisions[0].choice.value = "injected"),
    (s: ThreeSession) =>
      (s.decisions[0].choice = { version: "left", value: "injected" }),
  ]) {
    const s = parse(session());
    alter(s);
    assert.throws(() => validateSession(s, plan), /SESSION_STALE/);
  }
});
test("check syntax without evaluation, parse TS, JSX and strict JSON; report positions", () => {
  assert.equal(languageOf("file.MTS"), "TS");
  assert.equal(languageOf("a.cjs"), "JS");
  assert.equal(languageOf("scratch.ts *"), "TS");
  assert.equal(languageOf("a.md"), undefined);
  assert.equal(
    checkSyntax("throw new Error('never run')", "JS").issues.length,
    0,
  );
  assert.equal(checkSyntax("const x: number = 4;", "TS").issues.length, 0);
  assert.equal(
    checkSyntax("const x = <span>甲</span>;", "JSX").issues.length,
    0,
  );
  assert.equal(checkSyntax('{"甲":"🎉"}', "JSON").issues.length, 0);
  assert.ok(checkSyntax('{"x":2,}', "JSON").issues.length);
  assert.ok(checkSyntax("", "JSON").issues.length);
  const first = checkSyntax("// 内容\r\nconst foo = ;", "TS").issues[0];
  assert.equal(first.line, 2);
  assert.equal(first.column, 13);
  assert.ok(checkSyntax("const = ;", "JS").issues.length);
  assert.equal(checkSyntax("a".repeat(1024 * 1024 + 1), "JSON").skipped, true);
});

test("legacy session metadata upgrades without changing decisions", () => {
  const current = session();
  assert.equal(current.format, "DeltaPane/three/1");
  const legacy = { ...current, format: "DiffForge/three/1" };
  assert.deepEqual(parseSession(JSON.stringify(legacy)), current);
});
