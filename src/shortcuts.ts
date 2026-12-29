import { useMemo, useSyncExternalStore } from "react";

export const macShortcuts =
  typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);

export function defaultShortcuts(mac = macShortcuts) {
  return {
    newTab: "Mod+T",
    closeTab: "Mod+W",
    reopenTab: "Mod+Shift+T",
    nextTab: "Ctrl+Tab",
    prevTab: "Ctrl+Shift+Tab",
    newWindow: "Mod+Shift+N",
    detach: "Mod+Shift+M",
    recent: "Mod+Shift+O",
    shortcuts: "Mod+,",
    open: "Mod+O",
    save: "Mod+S",
    saveAs: "Mod+Shift+S",
    find: "Mod+F",
    replace: mac ? "Mod+Alt+F" : "Ctrl+H",
    undo: "Mod+Z",
    redo: "Mod+Shift+Z",
    nextDiff: "F7",
    prevDiff: "Shift+F7",
    mergeLeft: "Alt+ArrowLeft",
    mergeRight: "Alt+ArrowRight",
    text: "Mod+1",
    directory: "Mod+2",
    json: "Mod+3",
    three: "Mod+4",
    session: "Mod+5",
    nextRegion: "F6",
    prevRegion: "Shift+F6",
    confirmConflict: "Mod+Enter",
    fold: "",
    align: "",
    selection: "",
    editorSettings: "",
    sync: "",
    theme: "",
    language: "",
    git: "",
    more: "",
    moveTabLeft: "",
    moveTabRight: "",
  };
}
export type CommandId = keyof ReturnType<typeof defaultShortcuts>;
export type Bindings = Record<CommandId, string>;
export const commands = Object.keys(defaultShortcuts()) as CommandId[];

const punctuation: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
};
const arrows: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};
const symbols: Record<string, string> = {
  Mod: "⌘",
  Ctrl: "⌃",
  Shift: "⇧",
  Alt: "⌥",
};
const namedKeys = new Set([
  ...Object.keys(arrows),
  ...Object.values(punctuation),
  "Tab",
  "Enter",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Insert",
  "Delete",
  "Backspace",
  "Space",
]);
const functionKey = /^F(?:[1-9]|1\d|2[0-4])$/;
const keyAllowed = (key: string) =>
  /^[A-Z0-9]$/.test(key) || functionKey.test(key) || namedKeys.has(key);

export function formatShortcut(value: string, mac = macShortcuts) {
  const parts = value.split("+");
  // AppKit orders modifiers Control, Option, Shift, Command.
  if (mac && parts[0] === "Mod") {
    parts.shift();
    parts.splice(-1, 0, "Mod");
  }
  return parts
    .map((key) => {
      if (mac && Object.hasOwn(symbols, key)) return symbols[key];
      if (key === "Mod") return "Ctrl";
      return Object.hasOwn(arrows, key) ? arrows[key] : key;
    })
    .join(mac ? "" : "+");
}

type KeyStroke = Pick<
  KeyboardEvent,
  | "key"
  | "code"
  | "metaKey"
  | "ctrlKey"
  | "altKey"
  | "shiftKey"
  | "isComposing"
  | "defaultPrevented"
> &
  Partial<Pick<KeyboardEvent, "getModifierState" | "keyCode">>;

// Capture and dispatch share one normalization path. Use the typed key on
// other layouts, but fall back to its physical position for shifted digits,
// Option-generated symbols (e.g. ⌘⌥F) and non-Latin input sources.
export function recordedShortcut(e: KeyStroke, mac = macShortcuts) {
  if (
    e.isComposing ||
    e.keyCode === 229 ||
    (e.metaKey && e.ctrlKey) ||
    (!mac && e.getModifierState?.("AltGraph"))
  )
    return;
  let key = e.key;
  if (/^[a-zA-Z0-9]$/.test(key)) key = key.toUpperCase();
  else if (key === " ") key = "Space";
  else if (/^Key[A-Z]$|^Digit[0-9]$/.test(e.code)) key = e.code.slice(-1);
  else if (Object.hasOwn(punctuation, e.code)) key = punctuation[e.code];
  if (!keyAllowed(key)) return;
  const control =
    e.ctrlKey &&
    (mac || key === "Tab" || (key === "H" && !e.shiftKey && !e.altKey));
  const prefix = control ? "Ctrl+" : e.metaKey || e.ctrlKey ? "Mod+" : "";
  return prefix + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + key;
}

// Historical secondary keys apply only to the default assignment. Rebinding
// or clearing a command frees its aliases too.
export function alternateShortcut(
  id: CommandId,
  value: string,
  mac = macShortcuts,
) {
  if (id === "redo" && value === "Mod+Shift+Z") return "Mod+Y";
  if (id === "replace" && value === (mac ? "Mod+Alt+F" : "Ctrl+H"))
    return mac ? "Ctrl+H" : "Mod+Alt+F";
  return "";
}

function normalized(value: string) {
  return value.replace(/^Ctrl\+/, "Mod+");
}

export function matchShortcut(
  e: KeyboardEvent,
  bindings: Bindings,
  mac = macShortcuts,
): CommandId | undefined {
  if (
    e.defaultPrevented ||
    (!e.metaKey && !e.ctrlKey && !e.altKey && !functionKey.test(e.key))
  )
    return;
  const key = recordedShortcut(e, mac);
  if (!key) return;
  const withMod = normalized(key);
  const withCtrl = e.ctrlKey ? withMod.replace(/^Mod\+/, "Ctrl+") : key;
  for (const id of commands) {
    const assigned = bindings[id];
    if (!assigned) continue;
    if (assigned === withCtrl || assigned === withMod) return id;
    const alt = alternateShortcut(id, assigned, mac);
    if (alt === withCtrl || alt === withMod) return id;
  }
}

const system = new Set([
  "Alt+Tab",
  "Alt+Shift+Tab",
  "Alt+F4",
  "Alt+Space",
  "Mod+Space",
  "Mod+Shift+Space",
  "Mod+Alt+Delete",
  "Mod+Insert",
  "Mod+A",
  "Mod+C",
  "Mod+V",
  "Mod+X",
  "Mod+Shift+V",
]);
const macSystem = new Set([
  "Mod+Q",
  "Mod+H",
  "Mod+Alt+H",
  "Mod+M",
  "Mod+Shift+W",
  "Mod+Tab",
  "Mod+Shift+Tab",
  "Mod+`",
  "Mod+Shift+`",
  "Mod+Alt+Q",
  "Mod+Shift+Q",
  "Mod+Alt+Shift+Q",
  "Mod+Shift+3",
  "Mod+Shift+4",
  "Mod+Shift+5",
  "Mod+Shift+6",
]);
type Issue = "invalid" | "modifier" | "reserved";
export function shortcutIssue(
  value: string,
  mac = macShortcuts,
): Issue | undefined {
  if (!value) return;
  const parts = value.split("+");
  const key = parts.pop()!;
  if (
    !keyAllowed(key) ||
    !/^(?:(?:Mod|Ctrl)\+)?(?:Alt\+)?(?:Shift\+)?$/.test(
      value.slice(0, -key.length),
    )
  )
    return "invalid";
  if (!functionKey.test(key) && (!parts.length || parts.join() === "Shift"))
    return "modifier";
  if (
    system.has(normalized(value)) ||
    (mac && macSystem.has(value)) ||
    (key === "Tab" && value !== "Ctrl+Tab" && value !== "Ctrl+Shift+Tab")
  )
    return "reserved";
}

export function shortcutConflict(
  bindings: Bindings,
  id: CommandId,
  value: string,
  mac = macShortcuts,
): CommandId | undefined {
  if (!value) return;
  const proposed = [value, alternateShortcut(id, value, mac)]
    .filter(Boolean)
    .map(normalized);
  return commands.find((other) => {
    if (other === id) return false;
    const key = bindings[other];
    return (
      key &&
      (proposed.includes(normalized(key)) ||
        proposed.includes(normalized(alternateShortcut(other, key, mac))))
    );
  });
}

export const shortcutStorage = "deltapane.shortcuts.1";
const localUpdate = "deltapane-shortcuts";
export function parseShortcuts(
  raw: string | null,
  mac = macShortcuts,
): Bindings {
  const defaults = defaultShortcuts(mac);
  if (!raw) return defaults;
  try {
    const values: unknown = JSON.parse(raw);
    if (!values || typeof values !== "object" || Array.isArray(values))
      return defaults;
    const result = { ...defaults };
    for (const id of commands) {
      if (!Object.hasOwn(values, id)) continue;
      const value = (values as Record<string, unknown>)[id];
      if (typeof value !== "string" || shortcutIssue(value, mac))
        return defaults;
      result[id] = value;
    }
    // Check the final set, so two valid swapped keys can be restored together.
    if (commands.some((id) => shortcutConflict(result, id, result[id], mac)))
      return defaults;
    return result;
  } catch {
    return defaults;
  }
}

function read() {
  try {
    return localStorage.getItem(shortcutStorage);
  } catch {
    return null;
  }
}
function subscribe(refresh: () => void) {
  const storage = (e: StorageEvent) => {
    if (e.key === shortcutStorage || e.key === null) refresh();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(localUpdate, refresh);
  window.addEventListener("focus", refresh);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(localUpdate, refresh);
    window.removeEventListener("focus", refresh);
  };
}
export function useShortcuts(): Bindings {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => parseShortcuts(raw), [raw]);
}
export function sameShortcuts(a: Bindings, b: Bindings) {
  return commands.every((id) => a[id] === b[id]);
}
export function saveShortcuts(bindings: Bindings, previous: Bindings) {
  if (!sameShortcuts(parseShortcuts(read()), previous)) return "changed";
  const defaults = defaultShortcuts();
  const custom = commands.filter((id) => bindings[id] !== defaults[id]);
  try {
    if (custom.length) {
      const raw = JSON.stringify(
        Object.fromEntries(custom.map((id) => [id, bindings[id]])),
      );
      if (!sameShortcuts(parseShortcuts(raw), bindings)) return "invalid";
      localStorage.setItem(shortcutStorage, raw);
    } else localStorage.removeItem(shortcutStorage);
    window.dispatchEvent(new Event(localUpdate));
  } catch {
    return "storage";
  }
}
