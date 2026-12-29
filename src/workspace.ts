import type { Mode } from "./locale.ts";
import type { Options } from "./types.ts";

export type Special = "image" | "table" | "zip";
export type DocumentMode = Mode | Special;
export type Paths = [string, string];
export type InputCopy = { name: string; text: string };
export type SavedTab = {
  mode: DocumentMode;
  paths: Paths;
  base?: string;
  options?: Options;
  rules?: string;
};
export type Seed = SavedTab & {
  sample?: "text" | "three";
  copies?: [InputCopy, InputCopy];
  ancestor?: InputCopy;
};
export type TabInfo = {
  saved: SavedTab;
  sample?: Seed["sample"];
  dirty: boolean;
  busy: boolean;
  initializing?: boolean;
  originalGit?: boolean;
  title: string;
  gitPath: string;
  canPark: boolean;
  transferable: boolean;
  bytes: number;
};
export const maxTabs = 8;
export const blank = (mode: DocumentMode = "text"): SavedTab => ({
  mode,
  paths: ["", ""],
});
export function special(mode: string): mode is Special {
  return ["image", "table", "zip"].includes(mode);
}
export function detectFormat(files: string[]): Special | undefined {
  if (!files.length || files.length > 2) return;
  if (files.every((x) => /\.(png|jpe?g|webp|bmp)$/i.test(x))) return "image";
  if (files.every((x) => /\.(csv|tsv|xlsx)$/i.test(x))) return "table";
  if (files.every((x) => /\.zip$/i.test(x))) return "zip";
}
export function incoming(files: string[], directories: boolean[]): SavedTab {
  if (!files.length || files.length > 3 || files.length !== directories.length)
    throw Error("INPUT_COUNT");
  if (directories.some(Boolean)) {
    if (files.length > 2 || !directories.every(Boolean)) throw Error("MIXED");
    return { mode: "directory", paths: [files[0], files[1] || ""] };
  }
  if (files.length === 3)
    return { mode: "three", base: files[0], paths: [files[1], files[2]] };
  return {
    mode: detectFormat(files) ?? "text",
    paths: [files[0], files[1] || ""],
  };
}
function isMode(mode: unknown): mode is DocumentMode {
  return (
    typeof mode === "string" &&
    [
      "text",
      "json",
      "three",
      "directory",
      "session",
      "image",
      "table",
      "zip",
    ].includes(mode)
  );
}
// Never include file contents, history blobs, search expressions or merge drafts.
export function persistable(value: unknown): SavedTab | null {
  if (!value || typeof value !== "object") return null;
  const s = value as SavedTab;
  if (!isMode(s.mode)) return null;
  const path = (v: unknown) =>
    typeof v === "string" &&
    v.length < 32768 &&
    !v.includes("\0") &&
    (!v || /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(v));
  if (
    !Array.isArray(s.paths) ||
    s.paths.length !== 2 ||
    !s.paths.every(path) ||
    !s.paths.some(Boolean)
  )
    return null;
  if (
    s.mode === "three" &&
    (!path(s.base) || !s.base || !s.paths.every(Boolean))
  )
    return null;
  if (s.mode === "directory" && !s.paths.every(Boolean)) return null;
  const copy: SavedTab = { mode: s.mode, paths: [s.paths[0], s.paths[1]] };
  if (s.mode === "three") copy.base = s.base;
  if (s.mode === "directory" && typeof s.rules === "string")
    copy.rules = s.rules.slice(0, 8192);
  if (s.options && ["text", "json"].includes(s.mode))
    copy.options = {
      ignoreWhitespace: s.options.ignoreWhitespace === true,
      ignoreEol: s.options.ignoreEol === true,
      ...(s.options.ignoreBlank === true ? { ignoreBlank: true } : {}),
      ...(s.options.ignoreCase === true ? { ignoreCase: true } : {}),
      ...(s.options.ignoreComments === true ? { ignoreComments: true } : {}),
      ...(["slash", "sql", "hash", "xml"].includes(s.options.commentStyle ?? "")
        ? { commentStyle: s.options.commentStyle }
        : {}),
      ...(typeof s.options.ignorePattern === "string" &&
      s.options.ignorePattern.length <= 1024 &&
      s.options.ignorePattern
        ? { ignorePattern: s.options.ignorePattern }
        : {}),
    };
  return copy;
}
export function readList(raw: string | null, limit: number): SavedTab[] {
  try {
    const a = JSON.parse(raw || "[]");
    return Array.isArray(a)
      ? a
          .slice(0, limit)
          .map(persistable)
          .filter((x): x is SavedTab => !!x)
      : [];
  } catch {
    return [];
  }
}
export function remember(previous: SavedTab[], value: SavedTab) {
  const next = persistable(value);
  if (!next) return previous;
  const same = (t: SavedTab) =>
    t.mode === next.mode &&
    t.paths[0] === next.paths[0] &&
    t.paths[1] === next.paths[1] &&
    t.base === next.base;
  return [next, ...previous.filter((x) => !same(x))].slice(0, 16);
}

// Estimates retained UTF-16 source, not renderer RSS. An unsaved comparison is
// always pinned, even if the per-window target can no longer be met.
export const softLimit = 4,
  textLimit = 64 * 1024 * 1024;
export function toRelease(
  tabs: { id: number; parked?: boolean }[],
  details: Record<number, TabInfo>,
  current: number,
  usage: Map<number, number>,
  all = false,
) {
  const live = tabs.filter((x) => !x.parked || x.id === current);
  let count = live.length,
    bytes = live.reduce((n, x) => n + (details[x.id]?.bytes ?? 0), 0);
  const order = live
    .filter(
      ({ id }) =>
        id !== current &&
        details[id]?.canPark &&
        !details[id].busy &&
        !details[id].dirty,
    )
    .sort((a, b) => (usage.get(a.id) ?? 0) - (usage.get(b.id) ?? 0));
  const release = new Set<number>();
  for (const { id } of order) {
    if (!all && count <= softLimit && bytes <= textLimit) break;
    release.add(id);
    count--;
    bytes -= details[id].bytes;
  }
  return release;
}

export const resumeKey = "deltapane.resume.1";
export const restoreKey = "deltapane.autoRestore.1";
type ResumeTab = Seed & { empty?: true };
export type Workspace = { tabs: ResumeTab[]; selected: number };

export function resumable(info: TabInfo): ResumeTab | null {
  const file = persistable(info.saved);
  if (file) return file;
  const { mode, paths } = info.saved;
  if (info.originalGit || paths.some(Boolean) || info.saved.base) return null;
  if (info.sample && ["text", "json", "three"].includes(mode))
    return { ...blank(mode), sample: info.sample };
  if (!info.bytes && !info.dirty) return { ...blank(mode), empty: true };
  return null;
}
function readResumeTab(item: unknown): ResumeTab | null {
  const file = persistable(item);
  if (file || !item || typeof item !== "object") return file;
  const { mode, paths, sample, empty } = item as ResumeTab;
  if (
    !Array.isArray(paths) ||
    paths.length !== 2 ||
    paths[0] !== "" ||
    paths[1] !== ""
  )
    return null;
  if (
    (sample === "three" || sample === "text") &&
    ["text", "json", "three"].includes(mode)
  )
    return { ...blank(mode), sample };
  if (empty === true && isMode(mode)) return { ...blank(mode), empty: true };
  return null;
}

// Keep the selected file (or nearest surviving neighbour) when a tab is
// excluded. In particular, auto-save must never serialize the whole seed.
export function workspaceSnapshot(
  items: unknown[],
  selected: number,
): Workspace {
  const tabs: ResumeTab[] = [];
  let index = 0;
  items.slice(0, maxTabs).forEach((item, i) => {
    const tab = readResumeTab(item);
    if (!tab) return;
    if (i < selected) index++;
    tabs.push(tab);
  });
  return { tabs, selected: Math.max(0, Math.min(index, tabs.length - 1)) };
}
export function readWorkspace(raw: string | null): Workspace {
  try {
    const obj = JSON.parse(raw || "null");
    if (Array.isArray(obj?.tabs))
      return workspaceSnapshot(
        obj.tabs,
        Number.isSafeInteger(obj.selected) &&
          obj.selected >= 0 &&
          obj.selected < obj.tabs.length
          ? obj.selected
          : 0,
      );
  } catch {
    /* Ignore corrupt or incompatible snapshots. */
  }
  return { tabs: [], selected: 0 };
}
export function reorder<T>(items: T[], from: number, to: number) {
  if (
    from < 0 ||
    from >= items.length ||
    to < 0 ||
    to >= items.length ||
    from === to
  )
    return items;
  const result = items.slice();
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
