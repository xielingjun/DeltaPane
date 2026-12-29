import assert from "node:assert/strict";
import test from "node:test";
import { directionFor, formatCount, messages, modes } from "../src/locale.ts";

test("all navigation labels and required plural forms exist in each shipped language", () => {
  for (const [language, catalog] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(catalog.nav).sort(), [...modes].sort());
    assert.ok(Object.values(catalog.nav).every((x) => x.trim()));
    for (const key of ["changes", "drafts"] as const) {
      for (const category of new Intl.PluralRules(language).resolvedOptions()
        .pluralCategories) {
        const value = catalog[key][category];
        assert.ok(value?.trim(), language + " " + key + " " + category);
        assert.equal(value.match(/\{n\}/g)?.length, 1);
      }
    }
  }
});
test("count messages follow locale rules, including fallback and zero", () => {
  assert.equal(formatCount("en", 1, messages.en.changes), "1 change");
  assert.equal(formatCount("en", 0, messages.en.changes), "0 changes");
  assert.equal(
    formatCount("zh-CN", 1234, messages["zh-CN"].drafts),
    "1,234 项草稿需要重新确认。",
  );
  const arabic = {
    zero: "zero",
    one: "one",
    two: "two",
    few: "few",
    many: "many",
    other: "other",
  };
  assert.deepEqual(
    [0, 1, 2, 7, 28, 100].map((n) => formatCount("ar", n, arabic)),
    Object.keys(arabic),
  );
  assert.equal(formatCount("ar", 2, { other: "fallback" }), "fallback");
});
test("writing direction respects scripts and locales", () => {
  for (const code of ["zh-CN", "en", "de", "az-Latn"])
    assert.equal(directionFor(code), "ltr");
  for (const code of ["ar", "he", "fa", "az-Arab"])
    assert.equal(directionFor(code), "rtl");
});
