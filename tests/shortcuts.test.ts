import assert from "node:assert/strict";
import test from "node:test";
import {
  commands,
  defaultShortcuts,
  formatShortcut,
  matchShortcut,
  parseShortcuts,
  recordedShortcut,
  saveShortcuts,
  shortcutConflict,
  shortcutIssue,
  shortcutStorage,
} from "../src/shortcuts.ts";

function stroke(key: string, partial: Partial<KeyboardEvent> = {}) {
  return {
    key,
    code: "",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    isComposing: false,
    ...partial,
  } as KeyboardEvent;
}

for (const mac of [true, false]) {
  const os = mac ? "macOS" : "Windows/Linux";
  const keys = defaultShortcuts(mac);
  const mod = mac ? { metaKey: true } : { ctrlKey: true };
  test(os + " defaults are unique, legal and reachable", () => {
    for (const id of commands) {
      const key = keys[id];
      assert.equal(shortcutIssue(key, mac), undefined, id);
      assert.equal(shortcutConflict(keys, id, key, mac), undefined, id);
      if (!key) continue;
      const pieces = key.split("+");
      const event = stroke(pieces.pop()!, {
        ...(pieces.includes("Mod") ? mod : {}),
        ...(pieces.includes("Ctrl") ? { ctrlKey: true } : {}),
        shiftKey: pieces.includes("Shift"),
        altKey: pieces.includes("Alt"),
      });
      assert.equal(recordedShortcut(event, mac), key, id);
      assert.equal(matchShortcut(event, keys, mac), id);
    }
    assert.deepEqual(parseShortcuts(JSON.stringify(keys), mac), keys);
  });
  test(
    os +
      " matches modifier sets exactly, keeps tab order and focus keys distinct",
    () => {
      const match = (key: string, fields: Partial<KeyboardEvent> = {}) =>
        matchShortcut(stroke(key, fields), keys, mac);
      assert.equal(match("Tab", { ctrlKey: true }), "nextTab");
      assert.equal(match("Tab", { ctrlKey: true, shiftKey: true }), "prevTab");
      assert.equal(match("Tab", { metaKey: true }), undefined);
      assert.equal(match("Tab", { shiftKey: true }), undefined);
      assert.equal(match("w", { ...mod, shiftKey: true }), undefined);
      assert.equal(match("F7", { altKey: true }), undefined);
      assert.equal(match("F7", { shiftKey: true }), "prevDiff");
      assert.equal(match("F6"), "nextRegion");
      assert.equal(match("F6", { shiftKey: true }), "prevRegion");
      assert.equal(match("t", mod), "newTab");
      assert.equal(match("T", { ...mod, shiftKey: true }), "reopenTab");
      assert.equal(match("ArrowLeft", { altKey: true }), "mergeLeft");
      assert.equal(match("ArrowRight", { altKey: true }), "mergeRight");
      assert.equal(match("s", { ctrlKey: true }), "save");
      assert.equal(match("s", { ctrlKey: true, shiftKey: true }), "saveAs");
      assert.equal(match("s", { ...mod, defaultPrevented: true }), undefined);
      assert.equal(match("s", { ...mod, isComposing: true }), undefined);
      assert.equal(match("s", { ...mod, keyCode: 229 }), undefined);
      assert.equal(match("h", { metaKey: true }), undefined);
      assert.equal(match("h", { ctrlKey: true }), "replace");
      assert.equal(
        match("ƒ", { ...mod, altKey: true, code: "KeyF" }),
        "replace",
      );
      assert.equal(match("，", { ...mod, code: "Comma" }), "shortcuts");
      assert.equal(match("y", { ctrlKey: true }), "redo");
      assert.equal(match("Y", { metaKey: true }), "redo");
    },
  );
  test(
    os + " releases all aliases when disabling or reassigning a command",
    () => {
      assert.equal(shortcutConflict(keys, "fold", "Ctrl+Y", mac), "redo");
      assert.equal(shortcutConflict(keys, "fold", "Mod+Alt+F", mac), "replace");
      assert.equal(shortcutConflict(keys, "fold", "Ctrl+H", mac), "replace");
      const custom = { ...keys, redo: "F9", replace: "" };
      assert.equal(shortcutConflict(custom, "fold", "Ctrl+Y", mac), undefined);
      assert.equal(
        shortcutConflict({ ...custom, fold: "Ctrl+Y" }, "redo", keys.redo, mac),
        "fold",
      );
      assert.equal(matchShortcut(stroke("F9"), custom, mac), "redo");
      assert.equal(
        matchShortcut(stroke("y", { ctrlKey: true }), custom, mac),
        undefined,
      );
      assert.equal(
        matchShortcut(stroke("h", { ctrlKey: true }), custom, mac),
        undefined,
      );
      const swapped = parseShortcuts(
        '{"nextDiff":"Shift+F7","prevDiff":"F7","replace":""}',
        mac,
      );
      assert.equal(swapped.nextDiff, "Shift+F7");
      assert.equal(swapped.prevDiff, "F7");
      assert.equal(swapped.replace, "");
    },
  );
}

test("recognizes punctuation and non-Latin layouts without taking AltGr text", () => {
  assert.equal(
    recordedShortcut(
      stroke("!", { metaKey: true, shiftKey: true, code: "Digit1" }),
      true,
    ),
    "Mod+Shift+1",
  );
  assert.equal(
    recordedShortcut(stroke("О", { ctrlKey: true, code: "KeyJ" }), true),
    "Ctrl+J",
  );
  assert.equal(
    recordedShortcut(
      stroke("@", {
        ctrlKey: true,
        altKey: true,
        code: "KeyQ",
        getModifierState: (key) => key === "AltGraph",
      }),
      false,
    ),
    undefined,
  );
  assert.equal(formatShortcut("Mod+Alt+Shift+K", true), "⌥⇧⌘K");
  assert.equal(formatShortcut("Alt+ArrowLeft", false), "Alt+←");
  assert.equal(formatShortcut("Ctrl+Shift+Tab", false), "Ctrl+Shift+Tab");
  assert.equal(formatShortcut("", true), "");
});

test("reserves editing, OS and native menu combinations and rejects malformed storage", () => {
  for (const value of [
    "Mod+Shift+W",
    "Mod+Q",
    "Mod+H",
    "Mod+Space",
    "Mod+Tab",
    "Alt+Tab",
    "Alt+F4",
    "Mod+C",
    "Ctrl+V",
    "Mod+X",
  ])
    assert.equal(shortcutIssue(value, true), "reserved", value);
  for (const value of ["Q", "1", "Shift+K", "Shift+Tab", "Space", "Enter"])
    assert.equal(shortcutIssue(value, true), "modifier");
  for (const value of [
    "Mod+Alt+",
    "Ctrl+Mod+K",
    "F25",
    "Cmd+K",
    "Mod+Shift+Shift+X",
    "toString",
    "__proto__",
  ])
    assert.equal(shortcutIssue(value, true), "invalid", value);
  for (const raw of [
    '{"open":42}',
    '{"open":"Mod+Q"}',
    '{"open":"Ctrl+S"}',
    '{"open":"Mod+Y"}',
    "[]",
    "null",
    "{",
  ])
    assert.deepEqual(parseShortcuts(raw, true), defaultShortcuts(true), raw);
  assert.deepEqual(parseShortcuts('{"other":"F9","open":"F8"}', true), {
    ...defaultShortcuts(true),
    open: "F8",
  });
});

test("persists only overrides, detects stale writes, restores defaults and reports local storage failures", () => {
  const storage = new Map<string, string>();
  const bus = new EventTarget();
  let changes = 0;
  bus.addEventListener("deltapane-shortcuts", () => changes++);
  const original = ["localStorage", "window"].map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key),
  );
  try {
    Object.defineProperties(globalThis, {
      window: { value: bus, configurable: true },
      localStorage: {
        value: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => storage.set(k, v),
          removeItem: (k: string) => storage.delete(k),
        },
        configurable: true,
      },
    });
    const defaults = defaultShortcuts();
    const custom = { ...defaults, fold: "F9", prevDiff: "" };
    assert.equal(saveShortcuts(custom, defaults), undefined);
    assert.deepEqual(JSON.parse(storage.get(shortcutStorage)!), {
      fold: "F9",
      prevDiff: "",
    });
    assert.equal(
      saveShortcuts({ ...custom, align: "F8" }, defaults),
      "changed",
    );
    assert.equal(saveShortcuts({ ...custom, align: "F9" }, custom), "invalid");
    assert.equal(saveShortcuts(defaults, custom), undefined);
    assert.equal(storage.has(shortcutStorage), false);
    assert.equal(changes, 2);
    Object.defineProperty(globalThis, "localStorage", {
      get: () => {
        throw Error("blocked");
      },
      configurable: true,
    });
    assert.equal(saveShortcuts(custom, defaults), "storage");
  } finally {
    ["localStorage", "window"].forEach((key, i) => {
      if (original[i]) Object.defineProperty(globalThis, key, original[i]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
