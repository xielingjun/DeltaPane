import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeftRight,
  FileSymlink,
  Star,
  List,
  ListTree,
  ChevronsUpDown,
  ChevronsDownUp,
  RefreshCw,
  ArrowRight,
  Check,
  CircleAlert,
  File,
  Files,
  Folder,
  FolderOpen,
  FolderSearch,
  Link2,
  LoaderCircle,
  Minus,
  Pencil,
  Plus,
  Search,
  Shield,
  Square,
  X,
} from "lucide-react";
import { FolderActions } from "./FolderActions";
import { FolderFavorites } from "./FolderFavorites";
import { FolderCells } from "./FolderTree";
import { ReportButton } from "./Report";
import {
  buildTree,
  canPlan,
  parentPath,
  physicalName,
  retainPlan,
  visibleTree,
  type Direction,
  type Entry,
  type Plan,
  type Status,
} from "./FolderModel";
import { mode } from "./FolderReview";
import "./directory.css";

const symbols = {
  leftOnly: Minus,
  rightOnly: Plus,
  modified: Pencil,
  permissions: Shield,
  renamed: FileSymlink,
  typeChanged: ArrowLeftRight,
  same: Check,
  error: CircleAlert,
};
type Filter = Status | "all" | "diff";
const rowHeight = 36;
const overscan = 8;
const rowAt = (top: number) => Math.max(0, Math.floor(top / rowHeight));

function fullPath(root: string, relative: string) {
  const windows =
    /^([a-z]:[\\/]|\\\\)/i.test(root) || navigator.platform.startsWith("Win");
  return windows
    ? root.replace(/[\\/]+$/, "") + "\\" + relative.replaceAll("/", "\\")
    : root.replace(/\/+$/, "") + "/" + relative;
}

function size(bytes: number | null) {
  if (bytes == null) return "—";
  if (bytes < 1024) return bytes + " B";
  const power = Math.min(Math.floor(Math.log2(bytes) / 10), 5);
  return (
    (bytes / 1024 ** power).toFixed(1) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB", "PiB"][power]
  );
}

function canOpen(row?: Entry) {
  return (
    row?.kind === "file" &&
    row.status !== "error" &&
    row.status !== "typeChanged"
  );
}

function revealFolder(input: HTMLInputElement | null) {
  if (input && input !== document.activeElement)
    input.scrollLeft = input.scrollWidth;
}

import type { SavedTab } from "./workspace";
// The native scan registry is shared by all WebViews.
let nextScan = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
export function Directory({
  initial,
  acceptingDrops,
  onCompared,
  zh,
  onOpen,
}: {
  initial: SavedTab;
  acceptingDrops: boolean;
  onCompared: (value: SavedTab) => void;
  zh: boolean;
  onOpen: (left: string | null, right: string | null) => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const labels: Record<Filter, string> = {
    all: t("全部", "All"),
    diff: t("有差异", "Differences"),
    leftOnly: t("仅左侧", "Left only"),
    rightOnly: t("仅右侧", "Right only"),
    permissions: t("仅权限变化", "Mode changed"),
    modified: t("已修改", "Modified"),
    renamed: t("已重命名", "Renamed"),
    typeChanged: t("类型变化", "Type changed"),
    same: t("相同", "Identical"),
    error: t("错误", "Errors"),
  };
  const excludeId = useId();
  const [paths, setPaths] = useState<string[]>(initial.paths);
  const [rules, setRules] = useState(initial.rules || "");
  const [favorites, showFavorites] = useState(false);
  const [tree, showTree] = useState(false);
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [plan, setPlan] = useState<Plan>(new Map());
  const [modes, setModes] = useState(false);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [notice, setNotice] = useState("");
  const [incremental, setIncremental] = useState(false);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<
    "ready" | "running" | "stopping" | "cancelled"
  >("ready");
  const [progress, setProgress] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState(0);
  const [topRow, setTopRow] = useState(0);
  const [height, setHeight] = useState(600);
  const table = useRef<HTMLDivElement>(null);
  const pathFields = useRef<HTMLDivElement>(null);

  const active = useRef<number | null>(null);
  const stopping = useRef(false);
  const busy = phase === "running" || phase === "stopping";
  const [hasLeft, hasRight] = paths.map((path) => path.trim().length > 0);
  const ready = hasLeft && hasRight;
  const waitingFor = hasLeft === hasRight ? null : hasLeft ? 1 : 0;
  const desktopOnly = t(
    "请在 DeltaPane 桌面应用中比较目录。",
    "Compare folders in the DeltaPane desktop app.",
  );

  useLayoutEffect(() => {
    const fields = pathFields.current!.querySelectorAll("input");
    const observer = new ResizeObserver(() => fields.forEach(revealFolder));
    fields.forEach((input) => observer.observe(input));
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    pathFields.current!.querySelectorAll("input").forEach(revealFolder);
  }, [paths]);

  useEffect(() => {
    const target = table.current!;
    const observer = new ResizeObserver(() => {
      if (target.clientHeight > 0) setHeight(target.clientHeight);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const subscription = listen<[number, number]>(
      "scan-progress",
      ({ payload: [id, count] }) => {
        if (id === active.current) setProgress(count);
      },
    );
    subscription.catch((reason) => setError(String(reason)));
    return () => {
      void subscription.then(
        (unlisten) => unlisten(),
        () => {},
      );
    };
  }, []);

  useEffect(() => {
    if (initial.paths.every(Boolean)) void scan();
    return () => {
      if (active.current !== null)
        void invoke("cancel_scan", { id: active.current }).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!acceptingDrops || busy || favorites) return;
    const accept = (event: Event) => {
      const { paths: folders, side } = (event as CustomEvent).detail;
      if (folders.length === 1) updatePath(side, folders[0]);
    };
    window.addEventListener("df-directory-drop", accept);
    return () => window.removeEventListener("df-directory-drop", accept);
  }, [acceptingDrops, busy, favorites]);

  function resetViewport() {
    setSelected(0);
    setTopRow(0);
    if (table.current) table.current.scrollTop = 0;
  }

  function clearResults() {
    setNotice("");
    setPlan(new Map());
    setModes(false);
    setCollapsed(new Set());
    setEntries(null);
    setError("");
    setPhase("ready");
    setFilter("all");
    setQuery("");
    resetViewport();
  }

  function updatePath(index: number, value: string) {
    clearResults();
    setPaths((current) =>
      current.map((path, i) => (i === index ? value : path)),
    );
  }

  function chooseLabel(index: number) {
    return index
      ? t("选择右侧目录", "Choose right folder")
      : t("选择左侧目录", "Choose left folder");
  }
  async function choose(index: number) {
    if (!isTauri()) return setError(desktopOnly);
    try {
      const directory = await open({
        directory: true,
        multiple: false,
        title: chooseLabel(index),
      });
      if (directory && active.current === null) updatePath(index, directory);
    } catch (reason) {
      setError(String(reason));
    }
  }

  async function scan(reuse = false, message = "", completed?: Direction) {
    if (!ready || active.current !== null) return;
    if (!isTauri()) return setError(desktopOnly);
    const id = ++nextScan;
    onCompared({ mode: "directory", paths: [paths[0], paths[1]], rules });
    active.current = id;
    stopping.current = false;
    setError("");
    setNotice(message);
    setPlan(new Map());
    setModes(false);
    setEntries(null);
    setIncremental(reuse);
    resetViewport();
    setProgress(0);
    setPhase("running");
    try {
      const rows = await invoke<Entry[]>("compare_directories", {
        id,
        incremental: reuse,
        left: paths[0],
        right: paths[1],
        exclude: rules
          .split(/[;；]/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      if (!stopping.current) {
        setEntries(rows);
        if (completed && entries) {
          const next = retainPlan(entries, rows, plan, completed);
          const remaining = [...plan.values()].filter(
            (to) => to !== completed,
          ).length;
          setPlan(next);
          setModes(modes && next.size > 0);
          if (remaining !== next.size)
            setNotice(
              message +
                t(
                  "。另一个方向有条目变动，已取消相应勾选，请重新核对。",
                  ". Changed items in the other batch were deselected. Review them again.",
                ),
            );
        }
      }
    } catch (reason) {
      if (String(reason) === "cancelled") stopping.current = true;
      else setError(String(reason));
    } finally {
      active.current = null;
      setPhase(stopping.current ? "cancelled" : "ready");
    }
  }

  async function cancel() {
    const id = active.current;
    if (id === null || stopping.current) return;
    stopping.current = true;
    setPhase("stopping");
    try {
      await invoke("cancel_scan", { id });
    } catch (reason) {
      if (active.current === id) {
        stopping.current = false;
        setPhase("running");
        setError(String(reason));
      }
    }
  }

  const counts = useMemo(() => {
    const total = {
      all: 0,
      reused: 0,
      renamed: 0,
      diff: 0,
      leftOnly: 0,
      rightOnly: 0,
      modified: 0,
      permissions: 0,
      typeChanged: 0,
      same: 0,
      error: 0,
    };
    for (const item of entries ?? []) {
      total.all++;
      total.reused += item.reused;
      total[item.status]++;
      if (item.status !== "same" && item.status !== "error") total.diff++;
    }
    return total;
  }, [entries]);

  const rows = useMemo(() => {
    const term = query.toLowerCase();
    return (entries ?? []).filter((item) => {
      if (
        filter === "diff"
          ? ["same", "error"].includes(item.status)
          : filter !== "all" && filter !== item.status
      )
        return false;
      return (
        !term ||
        item.path.toLowerCase().includes(term) ||
        item.rightPath?.toLowerCase().includes(term)
      );
    });
  }, [entries, filter, query]);

  const hierarchy = useMemo(
    () => (tree && entries ? buildTree(entries, rows) : null),
    [tree, entries, rows],
  );
  const visible = useMemo(
    () => hierarchy && visibleTree(hierarchy.roots, collapsed),
    [hierarchy, collapsed],
  );
  const displayed = useMemo(
    () => (visible ? visible.map((node) => node.item) : rows),
    [visible, rows],
  );
  const planned = useMemo(
    () =>
      plan.size
        ? (entries ?? []).filter((item) => {
            const side = plan.get(item.path);
            return side && canPlan(item, side, modes);
          })
        : [],
    [entries, plan, modes],
  );
  const shownPlanned = useMemo(
    () =>
      plan.size
        ? new Set(
            displayed
              .filter((item) => plan.has(item.path))
              .map((item) => item.path),
          ).size
        : 0,
    [displayed, plan],
  );
  function mark(item: Entry, to?: Direction) {
    if (to && !canPlan(item, to, modes)) return;
    setPlan((prev) => {
      const next = new Map(prev);
      if (to) next.set(item.path, to);
      else next.delete(item.path);
      return next;
    });
  }
  function toggle(index: number) {
    const branch = visible?.[index];
    if (!branch?.children.length) return;
    const next = new Set(collapsed);
    if (!next.delete(branch.path)) next.add(branch.path);
    setCollapsed(next);
    setSelected(index);
  }
  function switchView(enabled: boolean) {
    if (tree === enabled) return;
    showTree(enabled);
    if (!plan.size) setModes(false);
    resetViewport();
  }
  function changeModes(enabled: boolean) {
    setModes(enabled);
    if (!enabled && planned.length) {
      const next = new Map(plan);
      for (const row of planned)
        if (row.status === "permissions") next.delete(row.path);
      setPlan(next);
    }
  }
  const selective = tree || plan.size > 0;
  const directoryLabel = (item: Entry) =>
    item.kind === "directory" && item.status === "same"
      ? t("两侧均有", "Both present")
      : labels[item.status];
  function report(redact: boolean) {
    const kinds = {
      file: t("文件", "File"),
      directory: t("目录", "Folder"),
      symlink: t("符号链接", "Symbolic link"),
      unknown: t("未知", "Unknown"),
    };
    const path = (item: Entry, i: number, side: Direction) => {
      const name = physicalName(item, side);
      if (!name) return "—";
      return redact
        ? "#" + (i + 1) + (item.rightPath ? (side === "left" ? "a" : "b") : "")
        : name;
    };
    const info = (bytes: number | null, perm: number | null) =>
      (bytes == null ? "—" : String(bytes)) +
      (perm == null ? "" : " · " + mode(perm));
    return {
      title: t("目录比较", "Folder comparison"),
      paths,
      summary: t(
        "当前筛选结果，来自最近一次扫描，包含已折叠的条目。",
        "Filtered results from the last scan, including collapsed items.",
      ),
      columns: [
        t("左侧路径", "Left path"),
        t("右侧路径", "Right path"),
        t("类型", "Type"),
        t("状态", "Status"),
        t("左侧字节 · 权限", "Left bytes · Mode"),
        t("右侧字节 · 权限", "Right bytes · Mode"),
      ],
      rows: rows.map((item, i) => [
        path(item, i, "left"),
        path(item, i, "right"),
        item.status === "typeChanged" ? "—" : kinds[item.kind],
        directoryLabel(item),
        info(item.leftSize, item.leftMode),
        info(item.rightSize, item.rightMode),
      ]),
    };
  }
  const hasModes = useMemo(
    () => entries?.some((r) => r.leftMode != null || r.rightMode != null),
    [entries],
  );
  const files = useMemo(
    () =>
      rows
        .filter((row) => canOpen(row) && row.status !== "same")
        .map(
          ({ path, rightPath, leftHash, rightHash, leftMode, rightMode }) => ({
            path,
            rightPath,
            leftHash,
            rightHash,
            leftMode,
            rightMode,
          }),
        ),
    [rows],
  );
  const modeCandidates = selective ? entries : files;
  const offerModes = useMemo(
    () =>
      modeCandidates?.some(
        (f) =>
          f.leftMode != null &&
          f.rightMode != null &&
          f.leftMode !== f.rightMode &&
          !f.rightPath,
      ) ?? false,
    [modeCandidates],
  );

  function openRow(item?: Entry) {
    if (!item || !canOpen(item)) return;
    onOpen(
      item.status === "rightOnly" ? null : fullPath(paths[0], item.path),
      item.status === "leftOnly"
        ? null
        : fullPath(paths[1], item.rightPath ?? item.path),
    );
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!displayed.length) return;
    const page = Math.max(1, Math.floor(height / rowHeight) - 1);
    let next = selected;
    const node = visible?.[selected];
    if (
      node &&
      event.altKey &&
      (event.key === "ArrowLeft" || event.key === "ArrowRight")
    ) {
      event.preventDefault();
      mark(node.item, event.key === "ArrowLeft" ? "left" : "right");
      return;
    }
    switch (event.key) {
      case " ":
        if (!node) return;
        event.preventDefault();
        if (node.children.length) toggle(selected);
        else
          mark(
            node.item,
            plan.has(node.item.path)
              ? undefined
              : canPlan(node.item, "right", modes)
                ? "right"
                : "left",
          );
        return;
      case "ArrowLeft":
        if (!node) return;
        event.preventDefault();
        if (node.children.length && !collapsed.has(node.path))
          return toggle(selected);
        if (node.depth > 1)
          next = visible!.findIndex((n) => n.path === parentPath(node.path));
        break;
      case "ArrowRight":
        if (!node?.children.length) return;
        event.preventDefault();
        if (collapsed.has(node.path)) return toggle(selected);
        next++;
        break;
      case "Enter":
        event.preventDefault();
        if (node?.children.length) toggle(selected);
        else openRow(displayed[selected]);
        return;
      case "ArrowDown":
        next++;
        break;
      case "ArrowUp":
        next--;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = displayed.length - 1;
        break;
      case "PageDown":
        next += page;
        break;
      case "PageUp":
        next -= page;
        break;
      default:
        return;
    }
    event.preventDefault();
    next = Math.min(displayed.length - 1, Math.max(next, 0));
    setSelected(next);
    const y = next * rowHeight;
    const view = event.currentTarget;
    if (y < view.scrollTop) view.scrollTop = y;
    if (y + rowHeight > view.scrollTop + height)
      view.scrollTop = y + rowHeight - height;
    setTopRow(rowAt(view.scrollTop));
  }

  const first = Math.max(0, topRow - overscan);
  // Include the partially visible last row without tracking every scroll pixel.
  const end = topRow + Math.ceil(height / rowHeight) + 1 + overscan;
  const selection = displayed[selected];
  const hint = t(
    "双击文件或按 Enter 打开比较",
    "Double-click a file or press Enter to open",
  );
  const pathHint = t("输入路径或选择目录", "Enter a path or choose a folder");
  const swap = t("交换左右目录", "Swap folders");
  const setupTitle = ready
    ? t("点击“比较目录”开始扫描", "Click Compare folders to start scanning")
    : hasLeft
      ? t("已选择左侧目录", "Left folder selected")
      : hasRight
        ? t("已选择右侧目录", "Right folder selected")
        : t("选择两个目录开始比较", "Choose two folders to compare");
  const title = busy
    ? phase === "stopping"
      ? t("正在取消…", "Cancelling…")
      : t("正在扫描目录并比较内容…", "Scanning folders and comparing contents…")
    : phase === "cancelled"
      ? t("比较已取消", "Comparison cancelled")
      : error && !entries
        ? t("无法完成比较", "Comparison unavailable")
        : entries === null
          ? setupTitle
          : !entries.length
            ? t(
                "排除规则应用后没有可比较的条目",
                "No entries to compare after exclusions",
              )
            : t("没有符合条件的条目", "No entries match these filters");

  return (
    <div className="df-directory">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void scan(!!entries);
        }}
      >
        <div className="df-paths" ref={pathFields}>
          {paths.map((path, i) => {
            const side = i
              ? t("右侧目录", "Right folder")
              : t("左侧目录", "Left folder");
            return (
              <div key={i}>
                {i === 1 && (
                  <button
                    type="button"
                    title={swap}
                    aria-label={swap}
                    disabled={busy}
                    onClick={() => {
                      clearResults();
                      setPaths([paths[1], paths[0]]);
                    }}
                  >
                    <ArrowLeftRight size={17} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void choose(i)}
                  disabled={busy}
                >
                  <FolderOpen size={18} />
                  {side}
                </button>
                <input
                  value={path}
                  title={path}
                  onBlur={(event) => {
                    const input = event.currentTarget;
                    requestAnimationFrame(() => revealFolder(input));
                  }}
                  disabled={busy}
                  placeholder={pathHint}
                  aria-label={side}
                  spellCheck={false}
                  onChange={(e) => updatePath(i, e.target.value)}
                />
              </div>
            );
          })}
        </div>
        <div className="df-rules">
          <label htmlFor={excludeId}>{t("排除规则", "Exclude")}</label>
          <input
            id={excludeId}
            data-testid="df-exclude"
            value={rules}
            disabled={busy}
            spellCheck={false}
            placeholder={t(
              "用分号分隔，例如 .git/; node_modules/; *.tmp",
              "Separate patterns with semicolons, e.g. .git/; node_modules/; *.tmp",
            )}
            onChange={(e) => {
              clearResults();
              setRules(e.target.value);
            }}
          />
          <button
            type="button"
            data-testid="folder-favorites"
            disabled={busy}
            title={t("收藏的目录对", "Favorite folder pairs")}
            aria-label={t("收藏夹", "Favorites")}
            onClick={() => showFavorites(true)}
          >
            <Star size={17} />
            <span>{t("收藏夹", "Favorites")}</span>
          </button>
          <ReportButton
            zh={zh}
            build={report}
            disabled={!rows.length || busy}
          />
          {entries && (
            <button
              type="button"
              data-testid="folder-full"
              onClick={() => void scan(false)}
            >
              <FolderSearch size={17} />
              {t("完整比较", "Full scan")}
            </button>
          )}
          {busy ? (
            <button
              type="button"
              onClick={() => void cancel()}
              disabled={phase === "stopping"}
            >
              <Square size={14} />
              {t("取消扫描", "Cancel scan")}
            </button>
          ) : (
            <button className="primary" disabled={!ready} type="submit">
              {entries ? <RefreshCw size={17} /> : <FolderSearch size={17} />}
              {entries
                ? t("增量重扫", "Rescan changes")
                : t("比较目录", "Compare folders")}
            </button>
          )}
        </div>
      </form>
      {favorites && (
        <FolderFavorites
          zh={zh}
          paths={paths}
          rules={rules}
          close={() => showFavorites(false)}
          load={(item) => {
            clearResults();
            setPaths(item.paths);
            setRules(item.rules ?? "");
            showFavorites(false);
          }}
        />
      )}
      {notice && (
        <div className="df-dir-error df-dir-notice" role="status">
          <Check size={16} />
          <span>{notice}</span>
          <button
            aria-label={t("关闭", "Dismiss")}
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {error && (
        <div className="df-dir-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            aria-label={t("关闭", "Dismiss")}
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className="df-filters">
        <div className="df-view-switch">
          <button
            title={t("平铺列表", "List")}
            aria-label={t("平铺列表", "List")}
            aria-pressed={!tree}
            data-testid="folder-flat"
            onClick={() => switchView(false)}
          >
            <List />
            <span>{t("列表", "List")}</span>
          </button>
          <button
            title={t("目录树", "Folder tree")}
            aria-label={t("目录树", "Folder tree")}
            aria-pressed={tree}
            data-testid="folder-tree"
            onClick={() => switchView(true)}
          >
            <ListTree />
            <span>{t("目录树", "Tree")}</span>
          </button>
        </div>
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as Filter);
            setCollapsed(new Set());
            if (!selective) setModes(false);
            resetViewport();
          }}
          aria-label={t("按状态筛选", "Filter by status")}
          disabled={!entries}
        >
          {(Object.keys(labels) as Filter[]).map((key) => (
            <option key={key} value={key}>
              {labels[key]}
              {entries && " (" + counts[key] + ")"}
            </option>
          ))}
        </select>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label={t("筛选路径", "Filter paths")}
            placeholder={t("筛选路径", "Filter paths")}
            disabled={!entries}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCollapsed(new Set());
              if (!selective) setModes(false);
              resetViewport();
            }}
          />
        </label>
        {entries && (
          <span
            className="df-counts"
            title={
              counts.diff +
              t(" 处差异 · ", " different · ") +
              counts.same +
              t(" 相同 · ", " identical · ") +
              counts.error +
              t(" 错误", counts.error === 1 ? " error" : " errors")
            }
          >
            {counts.diff} {t("处差异", "different")} · {counts.same}{" "}
            {t("相同", "identical")} · {counts.error}{" "}
            {t("错误", counts.error === 1 ? "error" : "errors")}
          </span>
        )}
        <FolderActions
          zh={zh}
          paths={paths}
          files={files}
          plan={selective ? plan : undefined}
          planned={planned}
          offerModes={offerModes}
          syncModes={modes}
          changeModes={changeModes}
          disabled={!entries || busy}
          done={(message, rescan, completed) => {
            if (rescan) void scan(false, message, completed);
            else setNotice(message);
          }}
        />
        <button
          title={t("打开文件", "Open file")}
          aria-label={t("打开文件", "Open file")}
          disabled={!canOpen(selection)}
          onClick={() => openRow(selection)}
        >
          <Files size={16} />
          <span>{t("打开文件", "Open file")}</span>
        </button>
      </div>
      {!tree && plan.size > 0 && (
        <div className="df-tree-tools">
          <span role="status">
            {t(
              "仅同步目录树中勾选的 " + plan.size + " 项，包含筛选外的选择。",
              "Only the " +
                plan.size +
                " tree selections will sync, including hidden items.",
            )}
          </span>
          <button onClick={() => switchView(true)}>
            <ListTree />
            {t("查看勾选", "Review selection")}
          </button>
          <button
            data-testid="folder-clear"
            onClick={() => {
              setPlan(new Map());
              setModes(false);
            }}
          >
            <X />
            {t("清空选择", "Clear selection")}
          </button>
        </div>
      )}
      {tree ? (
        <>
          <div className="df-tree-tools">
            <button
              data-testid="folder-expand"
              onClick={() => {
                setCollapsed(new Set());
                resetViewport();
              }}
              disabled={!collapsed.size}
            >
              <ChevronsUpDown />
              {t("全部展开", "Expand all")}
            </button>
            <button
              data-testid="folder-collapse"
              onClick={() => {
                if (hierarchy) setCollapsed(hierarchy.branches);
                resetViewport();
              }}
              disabled={!hierarchy?.branches.size}
            >
              <ChevronsDownUp />
              {t("全部折叠", "Collapse all")}
            </button>
            <span role="status">
              {plan.size
                ? t("已选 " + plan.size + " 项", "Selected: " + plan.size) +
                  (shownPlanned < plan.size
                    ? t(
                        "，含隐藏 " + (plan.size - shownPlanned) + " 项",
                        " · Hidden: " + (plan.size - shownPlanned),
                      )
                    : "") +
                  t(
                    " · 两个方向分别确认",
                    " · Confirm each direction separately",
                  )
                : t(
                    "勾选文件或点击箭头指定方向，分批预览并确认。",
                    "Check files or choose arrows. Review each direction separately.",
                  )}
            </span>
            {plan.size > 0 && (
              <button
                data-testid="folder-clear"
                onClick={() => setPlan(new Map())}
              >
                <X />
                {t("清空选择", "Clear selection")}
              </button>
            )}
          </div>
          <div className="df-dir-header df-twin-grid">
            <span>{t("左侧目录", "Left folder")}</span>
            <span>{t("状态", "Status")}</span>
            <span>{t("同步方向", "Sync to")}</span>
            <span>{t("右侧目录", "Right folder")}</span>
          </div>
        </>
      ) : (
        <div className="df-dir-header df-dir-grid">
          <span>{t("相对路径", "Relative path")}</span>
          <span>{t("状态", "Status")}</span>
          <span>
            {hasModes
              ? t("左侧大小 · 权限", "Left size · Mode")
              : t("左侧大小", "Left size")}
          </span>
          <span>
            {hasModes
              ? t("右侧大小 · 权限", "Right size · Mode")
              : t("右侧大小", "Right size")}
          </span>
          <span />
        </div>
      )}
      <div
        className="df-dir-view"
        ref={table}
        role={
          !rows.length ? "region" : visible?.length ? "treegrid" : "listbox"
        }
        aria-rowcount={visible?.length || undefined}
        aria-description={
          tree
            ? t(
                "上下移动，左右展开或折叠，空格勾选，按住 Option 或 Alt 加左右箭头设置方向。",
                "Up or Down moves. Right expands. Left collapses. Space selects. Option or Alt plus Left or Right sets direction.",
              )
            : undefined
        }
        aria-label={t("目录比较结果", "Folder comparison results")}
        tabIndex={displayed.length ? 0 : -1}
        aria-activedescendant={
          selection && selected >= first && selected < end
            ? excludeId + "-df-dir-" + selected
            : undefined
        }
        onKeyDown={navigate}
        onScroll={(e) => setTopRow(rowAt(e.currentTarget.scrollTop))}
      >
        {!rows.length ? (
          <div className="df-dir-empty" role="status">
            {busy ? (
              <LoaderCircle className="df-spin" size={32} />
            ) : (
              <FolderSearch size={36} strokeWidth={1.5} />
            )}
            <strong>{title}</strong>
            {busy ? (
              <span>
                {progress > 0
                  ? t("已访问 ", "Visited ") +
                    progress +
                    t(" 个条目", " entries")
                  : t("正在检查目录…", "Checking folders…")}
              </span>
            ) : waitingFor !== null && !error ? (
              <button
                className="outline"
                onClick={() => void choose(waitingFor)}
              >
                {chooseLabel(waitingFor)}
              </button>
            ) : (
              !entries &&
              !error && (
                <span>
                  {t(
                    "递归比较文件内容和子目录，符号链接只比较目标路径。",
                    "Compare file contents recursively. Symbolic links are compared by target path.",
                  )}
                </span>
              )
            )}
            {!!entries?.length && (
              <button
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                  resetViewport();
                }}
              >
                {t("清除筛选", "Clear filters")}
              </button>
            )}
          </div>
        ) : (
          <div
            style={{
              height: displayed.length * rowHeight,
              position: "relative",
            }}
          >
            {displayed.slice(first, end).map((row, offset) => {
              const index = first + offset;
              const node = visible?.[index];
              if (node) {
                const expanded = !collapsed.has(node.path);
                const label =
                  row.status === "same" && node.changed
                    ? t("子项有差异", "Changes within")
                    : directoryLabel(row);
                return (
                  <div
                    key={index}
                    className={"df-dir-row df-twin-grid df-" + row.status}
                    role="row"
                    data-path={node.path}
                    aria-level={node.depth}
                    aria-expanded={node.children.length ? expanded : undefined}
                    aria-selected={index === selected}
                    aria-rowindex={index + 1}
                    id={excludeId + "-df-dir-" + index}
                    style={{ top: index * rowHeight, height: rowHeight }}
                    title={
                      row.error ??
                      (row.rightPath
                        ? row.path + " → " + row.rightPath
                        : row.path)
                    }
                    onClick={() => {
                      setSelected(index);
                      table.current?.focus({ preventScroll: true });
                    }}
                    onDoubleClick={() =>
                      node.children.length ? toggle(index) : openRow(row)
                    }
                  >
                    <FolderCells
                      node={node}
                      t={t}
                      size={size}
                      label={label}
                      direction={plan.get(row.path)}
                      modes={modes}
                      expanded={expanded}
                      toggle={() => toggle(index)}
                      mark={(to) => mark(row, to)}
                    />
                  </div>
                );
              }
              const Kind =
                row.kind === "directory"
                  ? Folder
                  : row.kind === "symlink"
                    ? Link2
                    : File;
              const Symbol = symbols[row.status];
              const name = row.path.lastIndexOf("/") + 1;
              return (
                <div
                  key={index}
                  id={excludeId + "-df-dir-" + index}
                  role="option"
                  aria-selected={index === selected}
                  aria-posinset={index + 1}
                  aria-setsize={rows.length}
                  className={"df-dir-row df-dir-grid df-" + row.status}
                  title={
                    row.error ??
                    (row.rightPath
                      ? row.path + " → " + row.rightPath
                      : row.path)
                  }
                  style={{ top: index * rowHeight, height: rowHeight }}
                  onClick={() => {
                    setSelected(index);
                    table.current?.focus({ preventScroll: true });
                  }}
                  onDoubleClick={() => openRow(row)}
                >
                  <span>
                    <Kind size={16} />
                    <span>
                      <span>{row.path.slice(0, name)}</span>
                      {row.path.slice(name)}
                      {row.rightPath && (
                        <>
                          <ArrowRight aria-hidden size={14} />
                          {row.rightPath}
                        </>
                      )}
                    </span>
                  </span>
                  <span>
                    <Symbol size={15} />
                    {row.kind === "directory" && row.status === "same"
                      ? t("两侧均有", "Both present")
                      : labels[row.status]}
                  </span>
                  <span
                    title={
                      row.leftSize == null ? undefined : row.leftSize + " B"
                    }
                  >
                    {size(row.leftSize)}
                    {row.leftMode != null && (
                      <code
                        className={
                          row.leftMode != null &&
                          row.rightMode != null &&
                          row.leftMode !== row.rightMode
                            ? "df-mode df-mode-diff"
                            : "df-mode"
                        }
                      >
                        {mode(row.leftMode)}
                      </code>
                    )}
                  </span>
                  <span
                    title={
                      row.rightSize == null ? undefined : row.rightSize + " B"
                    }
                  >
                    {size(row.rightSize)}
                    {row.rightMode != null && (
                      <code
                        className={
                          row.leftMode != null &&
                          row.rightMode != null &&
                          row.leftMode !== row.rightMode
                            ? "df-mode df-mode-diff"
                            : "df-mode"
                        }
                      >
                        {mode(row.rightMode)}
                      </code>
                    )}
                  </span>
                  {canOpen(row) && (
                    <span
                      aria-hidden="true"
                      title={t("打开文件", "Open file")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(index);
                        openRow(row);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <ArrowRight size={15} />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="df-dir-footer">
        <span>
          {entries
            ? rows.length +
              " / " +
              entries.length +
              t(" 条", entries.length === 1 ? " entry" : " entries")
            : t("递归比较", "Recursive comparison")}
        </span>
        {entries && incremental && (
          <span>
            {t(
              "复用 " + counts.reused + " 个哈希",
              counts.reused === 1
                ? "1 hash reused"
                : counts.reused + " hashes reused",
            )}
          </span>
        )}
        <span
          className="df-current"
          title={selection?.error ?? selection?.path}
        >
          {selection?.error ?? selection?.path}
          {selection?.rightPath && " → " + selection.rightPath}
        </span>
        <span>
          {tree
            ? t(
                "空格勾选 · Option / Alt + 方向键设定方向",
                "Space to select · Option / Alt + arrow to set direction",
              )
            : canOpen(selection)
              ? hint
              : "BLAKE3"}
        </span>
      </div>
    </div>
  );
}
