import type { Snapshot } from "./FolderActions";

export type Status =
  | "leftOnly"
  | "rightOnly"
  | "modified"
  | "permissions"
  | "renamed"
  | "typeChanged"
  | "same"
  | "error";
export type Entry = Snapshot & {
  reused: number;
  kind: "file" | "directory" | "symlink" | "unknown";
  status: Status;
  error: string | null;
  leftSize: number | null;
  rightSize: number | null;
};

export type Direction = "left" | "right";
export type Plan = Map<string, Direction>;
export type Branch = {
  path: string;
  item: Entry;
  children: Branch[];
  depth: number;
  changed: boolean;
  side?: Direction;
};

export const parentPath = (name: string) =>
  name.slice(0, Math.max(0, name.lastIndexOf("/")));
export const leafName = (name: string) => name.slice(name.lastIndexOf("/") + 1);

// Keep both physical locations for moves. Both rows share the original entry,
// so an item is never scheduled or exported twice. No links are traversed.
export function buildTree(entries: Entry[], matching: Entry[]) {
  const all = new Map(entries.map((item) => [item.path, item]));
  const nodes = new Map<string, Branch>();
  const roots: Branch[] = [];
  const branches = new Set<string>();
  function add(path: string, item: Entry, side?: Direction): Branch {
    const old = nodes.get(path);
    if (old) return old;
    const parent = parentPath(path);
    const ancestor = all.get(parent);
    const owner = ancestor && add(parent, ancestor);
    const node: Branch = {
      path,
      item,
      depth: owner ? owner.depth + 1 : 1,
      side,
      children: [],
      changed: item.status !== "same",
    };
    nodes.set(path, node);
    if (owner) {
      owner.children.push(node);
      branches.add(parent);
    } else roots.push(node);
    return node;
  }
  for (const item of matching) {
    if (
      item.rightPath &&
      parentPath(item.path) !== parentPath(item.rightPath)
    ) {
      add(item.path, item, "left");
      add(item.rightPath, item, "right");
    } else add(item.path, item);
  }
  const sort = (a: Branch, b: Branch) =>
    Number(b.item.kind === "directory" || !!b.children.length) -
      Number(a.item.kind === "directory" || !!a.children.length) ||
    (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  // Parents are always inserted first, including inferred context for filters.
  for (const node of Array.from(nodes.values()).reverse()) {
    if (node.children.length) {
      node.children.sort(sort);
      node.changed ||= node.children.some((child) => child.changed);
    }
  }
  return { roots: roots.sort(sort), branches };
}

export function visibleTree(roots: Branch[], collapsed: Set<string>) {
  const out: Branch[] = [];
  function walk(nodes: Branch[]) {
    for (const node of nodes) {
      out.push(node);
      if (node.children.length && !collapsed.has(node.path))
        walk(node.children);
    }
  }
  walk(roots);
  return out;
}

export function canPlan(row: Entry, to: Direction, modes: boolean) {
  return (
    row.kind === "file" &&
    row.status !== "same" &&
    row.status !== "error" &&
    row.status !== "typeChanged" &&
    (modes || row.status !== "permissions") &&
    !!(to === "right" ? row.leftHash : row.rightHash)
  );
}

// Re-use only unexecuted selections whose entire comparison snapshot is intact.
// Neither a stale path nor an updated file should silently inherit a direction.
export function retainPlan(
  before: Entry[],
  after: Entry[],
  plan: Plan,
  completed: Direction,
) {
  const previous = new Map(
    before.filter((row) => plan.has(row.path)).map((row) => [row.path, row]),
  );
  const next: Plan = new Map();
  for (const row of after) {
    const to = plan.get(row.path);
    const old = previous.get(row.path);
    if (
      old &&
      to &&
      to !== completed &&
      canPlan(row, to, true) &&
      row.status === old.status &&
      row.rightPath === old.rightPath &&
      row.leftMode === old.leftMode &&
      row.rightMode === old.rightMode &&
      row.leftHash === old.leftHash &&
      row.rightHash === old.rightHash
    )
      next.set(row.path, to);
  }
  return next;
}

export function physicalName(item: Entry, side: Direction) {
  if (side === "left") return item.status === "rightOnly" ? "" : item.path;
  return item.status === "leftOnly" ? "" : (item.rightPath ?? item.path);
}
