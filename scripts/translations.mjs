// Source is authoritative. Inspect TS syntax only, never execute application code.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import ts from "typescript";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const neutralJsx = new Set(["DeltaPane", "BLAKE3", "BLAKE3 ·", "B", "L"]);
const neutralTitle = /^(?:Shift\+)?(?:F\d+|Page (?:Up|Down)|Enter|Esc)$/;
const countSlots = (text) => Array.from(text.matchAll(/\{n\}/g)).length;
const zh = "zh-CN",
  han = /\p{Script=Han}/u;
const catalog = [],
  dynamic = [],
  problems = [],
  spans = new Map();
const check = process.argv[2] === "--check";
const patch = process.argv[2] === "--apply";
if (process.argv[2] && !check && !patch)
  throw Error(
    "Usage: node scripts/translations.mjs [--check | --apply edits.json]",
  );
const literal = (n) => ts.isStringLiteralLike(n) || ts.isJsxText(n);
for (const path of readdirSync("src", { recursive: true })
  .filter((p) => /\.tsx?$/.test(p))
  .sort()) {
  const file = "src/" + path.replaceAll("\\", "/");
  const body = readFileSync(file, "utf8"),
    sf = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true);
  if (sf.parseDiagnostics.length)
    throw Error(file + " contains invalid TypeScript");
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const covered = new Set(),
    strings = [];
  // For review, show every branch without exporting JS source as translation text.
  function patterns(n) {
    if (literal(n)) {
      covered.add(n);
      return [n.text];
    }
    if (ts.isParenthesizedExpression(n)) return patterns(n.expression);
    if (ts.isConditionalExpression(n))
      return [...patterns(n.whenTrue), ...patterns(n.whenFalse)];
    if (ts.isTemplateExpression(n)) {
      covered.add(n.head);
      for (const s of n.templateSpans) covered.add(s.literal);
      return [
        n.head.text +
          n.templateSpans.map((s) => "{…}" + s.literal.text).join(""),
      ];
    }
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      const a = patterns(n.left),
        b = patterns(n.right);
      if (a.length === 1 && b.length === 1 && a[0] === "{…}" && b[0] === "{…}")
        return a;
      return a.flatMap((x) => b.map((y) => x + y));
    }
    return ["{…}"];
  }
  function add(node, kind, a, b) {
    const left = patterns(a),
      right = patterns(b);
    const fixed = literal(a) && literal(b);
    const entry = {
      file,
      line: line(node),
      kind,
      [zh]: fixed ? a.text : left,
      en: fixed ? b.text : right,
    };
    if ([...left, ...right].some((s) => !s.trim()))
      problems.push([file, line(node), "empty translation"]);
    if (fixed && countSlots(a.text) !== countSlots(b.text))
      problems.push([file, line(node), "missing {n}"]);
    const id = createHash("sha256")
      .update(JSON.stringify([file, kind, entry[zh], entry.en]))
      .digest("hex")
      .slice(0, 14);
    if (!spans.has(id)) {
      const record = { id, ...entry };
      (fixed ? catalog : dynamic).push(record);
      spans.set(id, { record, rows: [] });
    } else {
      const record = spans.get(id).record;
      (record.alsoAt ??= []).push(entry.line);
    }
    spans.get(id).rows.push({ file, a, b, sf, body, fixed, kind });
  }
  function flatten(n, p = "", out = {}) {
    if (ts.isObjectLiteralExpression(n))
      for (const f of n.properties) {
        if (ts.isPropertyAssignment(f))
          flatten(f.initializer, p ? p + "." + f.name.text : f.name.text, out);
      }
    else out[p] = n;
    return out;
  }
  function visit(n) {
    if (
      ts.isJsxText(n) &&
      /[A-Za-z]/.test(n.text) &&
      !neutralJsx.has(n.text.trim())
    )
      problems.push([
        file,
        line(n),
        "unlocalized JSX text",
        n.text.trim().slice(0, 80),
      ]);
    if (
      ts.isJsxAttribute(n) &&
      [
        "title",
        "placeholder",
        "alt",
        "aria-label",
        "aria-description",
      ].includes(n.name.getText(sf)) &&
      n.initializer &&
      ts.isStringLiteral(n.initializer) &&
      /[A-Za-z]/.test(n.initializer.text) &&
      !neutralTitle.test(n.initializer.text) &&
      !han.test(n.initializer.text)
    )
      problems.push([
        file,
        line(n),
        "unlocalized JSX attribute",
        n.initializer.text,
      ]);

    if ((literal(n) || ts.isTemplateLiteralToken(n)) && han.test(n.text))
      strings.push(n);
    if (
      file === "src/Workbench.tsx" &&
      literal(n) &&
      n.text === "关闭 / Close"
    ) {
      covered.add(n);
      dynamic.push({
        file,
        line: line(n),
        kind: "bilingual-aria",
        [zh]: ["关闭"],
        en: ["Close"],
      });
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === "replace" &&
      n.arguments.length === 2 &&
      literal(n.arguments[1]) &&
      han.test(n.arguments[1].text)
    )
      add(n.arguments[1], "parser-error", n.arguments[1], n.arguments[0]);
    if (
      ts.isVariableDeclaration(n) &&
      n.name.getText(sf) === "messages" &&
      path === "locale.ts"
    ) {
      const values = flatten(n.initializer);
      for (const key of Object.keys(values).filter((s) =>
        s.startsWith(zh + "."),
      ))
        if (!values["en." + key.slice(zh.length + 1)])
          problems.push([file, key, "missing en"]);
      for (const key of Object.keys(values).filter((s) =>
        s.startsWith("en."),
      )) {
        const name = key.slice(3),
          a =
            values[zh + "." + name] ??
            values[zh + "." + name.replace(/\.one$/, ".other")];
        if (!a) problems.push([file, key, "missing zh"]);
        else add(a, "messages." + name, a, values[key]);
      }
    }
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "t"
    ) {
      if (n.arguments.length === 2) add(n, "t", ...n.arguments);
      else problems.push([file, line(n), "expected two t arguments"]);
    }
    if (
      ts.isArrayLiteralExpression(n) &&
      n.elements.length === 2 &&
      literal(n.elements[0]) &&
      han.test(n.elements[0].text) &&
      literal(n.elements[1])
    )
      add(n, "pair", ...n.elements);
    if (
      ts.isConditionalExpression(n) &&
      /^(?:\w+\.)?zh$/.test(n.condition.getText(sf)) &&
      han.test(n.getText(sf))
    )
      add(n, "conditional", n.whenTrue, n.whenFalse);
    ts.forEachChild(n, visit);
  }
  visit(sf);
  for (const n of strings)
    if (!covered.has(n)) problems.push([file, line(n), n.text.slice(0, 120)]);
}
if (problems.length) {
  console.error(problems);
  process.exit(1);
}
if (patch) {
  // Validate all IDs and shared plural slots before touching any files.
  const edits = JSON.parse(readFileSync(process.argv[3], "utf8")),
    files = new Map();
  const isObject = (value) =>
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0;
  if (!isObject(edits))
    throw Error("Expected non-empty translation edits by ID");
  for (const [id, pair] of Object.entries(edits)) {
    if (!isObject(pair)) throw Error("Expected translated values for " + id);
    const rows = spans.get(id)?.rows;
    if (!rows?.[0].fixed) throw Error("Unknown or dynamic translation " + id);
    for (const { file, a, b, sf, body, kind } of rows)
      for (const [key, text] of Object.entries(pair)) {
        const n = key === zh ? a : key === "en" ? b : null;
        if (
          (kind === "parser-error" && key === "en") ||
          !n ||
          typeof text !== "string" ||
          !text.trim() ||
          countSlots(text) !== countSlots(n.text) ||
          !ts.isStringLiteralLike(n)
        )
          throw Error("Invalid translation " + id);
        if (
          key === zh &&
          (kind === "pair" ||
            kind === "conditional" ||
            kind === "parser-error") &&
          !han.test(text)
        )
          throw Error("Use a Chinese literal for " + id);
        if (!files.has(file)) files.set(file, { body, changes: new Map() });
        const changes = files.get(file).changes,
          pos = n.getStart(sf);
        if (changes.has(pos) && changes.get(pos).text !== text)
          throw Error("Conflicting translation " + id);
        changes.set(pos, { text, end: n.end });
      }
  }
  for (const [file, { body, changes }] of files) {
    let output = body;
    for (const [pos, { text, end }] of [...changes].sort(([x], [y]) => y - x))
      output = output.slice(0, pos) + JSON.stringify(text) + output.slice(end);
    writeFileSync(file, output);
  }
  console.log("Updated", files.size, "source files. Regenerate the catalog.");
} else {
  if (!check) mkdirSync("locales", { recursive: true });
  for (const [name, data] of Object.entries({ catalog, dynamic })) {
    const file = "locales/" + name + ".json",
      bytes = JSON.stringify(data, null, 2) + "\n";
    if (check) {
      if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== bytes)
        throw Error(file + " is stale. Run node scripts/translations.mjs");
    } else writeFileSync(file, bytes);
  }
  console.log(
    "translations:",
    catalog.length,
    "literal pairs,",
    dynamic.length,
    "dynamic pairs",
  );
}
