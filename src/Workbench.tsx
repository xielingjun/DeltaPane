import {
  ActivePage,
  useCommands,
  useDesktopCommands,
  useHints,
} from "./commands";
import { ShortcutDialog } from "./ShortcutDialog";
import { useTabDrag } from "./useTabDrag";
import { open } from "@tauri-apps/plugin-dialog";
import { Modal } from "./Modal";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  PanelLeft,
  Clock3,
  AppWindow,
  PanelsTopLeft,
  Moon,
  FileArchive,
  FileCode2,
  Folder,
  GitBranch,
  GitCompareArrows,
  Image as ImageIcon,
  ListRestart,
  Plus,
  Save,
  Sheet,
  Trash2,
  X,
  type LucideIcon,
  Braces,
  FileDigit,
} from "lucide-react";
import App from "./App";
import { HistoryDialog } from "./HistoryDialog";
import { basename } from "./model";
import {
  blank,
  resumable,
  readWorkspace,
  workspaceSnapshot,
  resumeKey,
  restoreKey,
  reorder,
  incoming,
  maxTabs,
  toRelease,
  softLimit,
  textLimit,
  persistable,
  readList,
  remember,
  type DocumentMode,
  type SavedTab,
  type Seed,
  type TabInfo,
} from "./workspace";
import { messages } from "./locale";
import "./workbench.css";

type Tab = { id: number; seed: Seed; parked?: boolean };
export type TabProps = {
  seed: Seed;
  selectedTab: boolean;
  tabId: number;
  zh: boolean;
  language: (v: boolean) => void;
  dark: boolean;
  theme: (v: boolean) => void;
  strip: ReactNode;
  onShortcuts: () => void;
  onInfo: (id: number, info: TabInfo) => void;
  addTab: (seed: Seed) => void;
};
const symbols: Record<DocumentMode, LucideIcon> = {
  text: FileCode2,
  directory: Folder,
  json: Braces,
  three: GitCompareArrows,
  session: FileDigit,
  image: ImageIcon,
  table: Sheet,
  zip: FileArchive,
};
const recentKey = "deltapane.recent.1",
  workspaceKey = "deltapane.workspace.1";
const mac = /Mac/.test(navigator.userAgent);
const mainWindow = !isTauri() || getCurrentWebview().label === "main";
type ClosedTab = { seed: Seed; label: string; position: number };
const autoEnabled = () =>
  (localStorage.getItem(restoreKey) ?? localStorage.getItem("remember")) !==
  "no";
const tabName = (tab: SavedTab) =>
  tab.paths.filter(Boolean).map(basename).join("  ↔  ");
function Prompt({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.show();
    return () => el.close();
  }, []);
  return (
    <Modal
      ref={ref}
      aria-label={title}
      className="work-modal"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button className="icon" onClick={close} aria-label="关闭 / Close">
          <X />
        </button>
      </div>
      {children}
    </Modal>
  );
}
export default function Workbench() {
  const [zh, language] = useState(localStorage.getItem("lang") !== "en");
  const [dark, theme] = useState(() =>
    localStorage.getItem("theme")
      ? localStorage.getItem("theme") === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [tabs, setTabs] = useState<Tab[]>([]),
    seq = useRef(0);
  const [current, setCurrent] = useState(0);
  const [details, setDetails] = useState<Record<number, TabInfo>>({});
  const [dialog, setDialog] = useState<
    "recent" | "git" | "close" | "exit" | "more" | "keys" | null
  >(null);
  const [moving, setMoving] = useState(false);
  const hint = useHints();
  const [closed, setClosed] = useState<ClosedTab[]>([]);
  const [showClosed, setShowClosed] = useState(false);
  const [auto, setAuto] = useState(autoEnabled);
  const [overflow, setOverflow] = useState(false);
  const [finderLeft, setFinderLeft] = useState<string | null>(null);
  const placeholder = useRef<number | null>(null);
  const usage = useRef(new Map<number, number>());
  const tick = useRef(0);
  const [closing, setClosing] = useState(0);
  const [notice, say] = useState("");
  const [enabled, setEnabled] = useState(
    localStorage.getItem("remember") !== "no",
  );
  const [recent, setRecent] = useState(() =>
    readList(localStorage.getItem(recentKey), 16),
  );
  const [pinned, setPinned] = useState(() =>
    readList(localStorage.getItem(workspaceKey), maxTabs),
  );
  const [report, setReport] = useState("");
  const t = (cn: string, en: string) => (zh ? cn : en);
  const labels: Record<DocumentMode, string> = {
    ...messages[zh ? "zh-CN" : "en"].nav,
    image: t("图片", "Images"),
    zip: "ZIP",
    table: t("表格", "Tables"),
  };
  const busy = tabs.some((x) => details[x.id]?.busy);
  const changed = tabs.filter((x) => details[x.id]?.dirty);
  const title = (id: number) =>
    details[id]?.title || t("新建比较", "New comparison");
  const info = details[current];
  const warnLimit = () =>
    say(
      t(
        "最多同时打开 8 个标签。请先关闭不用的比较。",
        "Up to 8 tabs. Close a comparison first.",
      ),
    );
  const listRef = useRef<HTMLDivElement>(null);
  const focusTab = useRef(false);
  const page = (seed: Seed): Tab => ({ id: ++seq.current, seed });
  const dismiss = () => {
    setDialog(null);
    setReport("");
    setShowClosed(false);
  };
  const onInfo = useCallback((id: number, next: TabInfo) => {
    setDetails((old) => ({ ...old, [id]: next }));
  }, []);
  const recentStamp = useRef("");
  useEffect(() => {
    const storage = (e: StorageEvent) => {
      if (e.key === restoreKey) setAuto(autoEnabled());
      if (e.key === recentKey) setRecent(readList(e.newValue, 16));
      if (e.key === workspaceKey) setPinned(readList(e.newValue, maxTabs));
      if (e.key === "remember") setEnabled(e.newValue !== "no");
    };
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, []);
  // Only the main window owns the rolling snapshot. Manual saves use a
  // different key and remain intact when automatic restore is switched off.
  useEffect(() => {
    if (
      !mainWindow ||
      !auto ||
      busy ||
      !tabs.length ||
      tabs.some((tab) => !details[tab.id] || details[tab.id].initializing)
    )
      return;
    const snapshot = workspaceSnapshot(
      tabs.map((tab) => resumable(details[tab.id])),
      tabs.findIndex((tab) => tab.id === current),
    );
    try {
      if (!autoEnabled()) return;
      if (
        !snapshot.tabs.length ||
        (snapshot.tabs.length === 1 &&
          snapshot.tabs[0].empty &&
          snapshot.tabs[0].mode === "text")
      )
        localStorage.removeItem(resumeKey);
      else {
        const data = JSON.stringify(snapshot);
        if (localStorage.getItem(resumeKey) !== data)
          localStorage.setItem(resumeKey, data);
      }
    } catch {
      say(t("无法自动保存工作区。", "Cannot save workspace automatically."));
    }
  }, [auto, busy, current, tabs, details]);
  async function restoreLast() {
    const saved = readWorkspace(
      autoEnabled() ? localStorage.getItem(resumeKey) : null,
    );
    const checked = await Promise.all(
      saved.tabs.map(async (tab) => {
        if (tab.sample || tab.empty) return tab;
        const paths = [tab.base, ...tab.paths].filter((p): p is string => !!p);
        const ok = await invoke<boolean>("check_workspace_paths", {
          paths,
          folders: tab.mode === "directory",
        }).catch(() => false);
        return ok ? tab : null;
      }),
    );
    const snapshot = workspaceSnapshot(checked, saved.selected);
    const skipped = checked.length - snapshot.tabs.length;
    if (skipped)
      say(
        t(
          "已跳过 " + skipped + " 个路径失效的标签。",
          "Skipped " + skipped + " tabs with missing paths.",
        ),
      );
    if (!snapshot.tabs.length) {
      addTab();
      return;
    }
    const batch = snapshot.tabs.map(page);
    setTabs(batch);
    setCurrent(batch[snapshot.selected].id);
  }
  function toggleAuto(next: boolean) {
    try {
      localStorage.setItem(restoreKey, next ? "yes" : "no");
      if (!next) localStorage.removeItem(resumeKey);
      setAuto(next);
    } catch {
      setReport(t("无法保存设置。", "Could not save the setting."));
    }
  }
  // Preserve a pre-upgrade privacy opt-out without tying the two switches together.
  useEffect(() => {
    try {
      if (localStorage.getItem(restoreKey) === null)
        localStorage.setItem(restoreKey, auto ? "yes" : "no");
    } catch {
      say(t("无法保存设置。", "Could not save the setting."));
    }
  }, [auto]);
  const sleeping = tabs.filter((x) => x.parked && x.id !== current).length;
  const sourceBytes = tabs.reduce(
    (n, x) => n + (x.parked ? 0 : (details[x.id]?.bytes ?? 0)),
    0,
  );
  const available = toRelease(tabs, details, current, usage.current, true);
  function release(ids: Set<number>) {
    if (!ids.size) return;
    setTabs((prev) =>
      prev.map((x) =>
        ids.has(x.id) && details[x.id]?.canPark
          ? { ...x, parked: true, seed: details[x.id].saved }
          : x,
      ),
    );
  }
  useLayoutEffect(() => {
    usage.current.set(current, ++tick.current);
    setTabs((prev) =>
      prev.some((x) => x.id === current && x.parked)
        ? prev.map((x) => (x.id === current ? { ...x, parked: false } : x))
        : prev,
    );
  }, [current]);
  useEffect(() => {
    if (!moving && !dialog && !document.querySelector("dialog[open]"))
      release(toRelease(tabs, details, current, usage.current));
  }, [current, tabs, details, moving, dialog]);
  useEffect(() => {
    const v = info && !info.busy && persistable(info.saved);
    if (!enabled || !v) return;
    const stamp = current + "-" + JSON.stringify(v);
    if (recentStamp.current === stamp) return;
    recentStamp.current = stamp;
    try {
      if (localStorage.getItem("remember") === "no") return;
      const updated = remember(
        readList(localStorage.getItem(recentKey), 16),
        v,
      );
      localStorage.setItem(recentKey, JSON.stringify(updated));
      setRecent(updated);
    } catch {
      say(t("无法保存最近记录。", "Could not save recent items."));
    }
  }, [current, info, enabled]);
  function clearRecent() {
    localStorage.removeItem(recentKey);
    setRecent([]);
  }
  const dirty = !!changed.length || busy;
  useEffect(() => {
    if (isTauri())
      void invoke("set_dirty", { dirty }).catch((e) => say(String(e)));
  }, [dirty]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(""), 4600);
    return () => clearTimeout(timer);
  }, [notice]);
  useLayoutEffect(() => {
    const selected = listRef.current?.querySelector<HTMLElement>(
      "[aria-selected=true]",
    );
    selected?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focusTab.current) {
      selected?.focus({ preventScroll: true });
      focusTab.current = false;
    }
  }, [current, tabs, overflow, info?.title]);
  useLayoutEffect(() => {
    const row = listRef.current;
    if (!row) return;
    const observer = new ResizeObserver(() => {
      const size = Array.from(row.children).reduce(
        (n, c) => n + c.getBoundingClientRect().width,
        0,
      );
      setOverflow(size > row.parentElement!.clientWidth + 0.5);
    });
    observer.observe(row.parentElement!);
    for (const item of row.children) observer.observe(item);
    const wheel = (event: WheelEvent) => {
      if (event.deltaX || !event.deltaY || row.scrollWidth <= row.clientWidth)
        return;
      row.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 18 : 1);
      event.preventDefault();
    };
    row.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      row.removeEventListener("wheel", wheel);
    };
  }, [current, tabs]);
  function addTab(seed: Seed = blank()) {
    if (tabs.length >= maxTabs) {
      dismiss();
      warnLimit();
      return;
    }
    const tab = page(seed);
    setTabs((all) => [...all, tab]);
    setCurrent(tab.id);
    dismiss();
  }
  function remove(id: number, rememberClose = true) {
    // The strip is hosted by the current tab, so removing it remounts the
    // remaining tab buttons. Restore keyboard focus after the new strip exists.
    if (id === current) focusTab.current = true;
    usage.current.delete(id);
    const index = tabs.findIndex((tab) => tab.id === id);
    const next = tabs.filter((tab) => tab.id !== id);
    const meta = details[id];
    if (rememberClose && meta && index >= 0) {
      // Only immutable Git input copies can be reused, never an edited buffer.
      // Keep these solely in the current window, with a separate memory cap.
      const seed: Seed = meta.originalGit
        ? { ...tabs[index].seed, mode: meta.saved.mode }
        : (resumable(meta) ?? blank(meta.saved.mode));
      const label =
        seed.paths.some(Boolean) || seed.sample || seed.copies
          ? title(id)
          : labels[seed.mode];
      setClosed((list) => {
        let remaining = textLimit;
        return [{ seed, label, position: index }, ...list]
          .slice(0, 16)
          .filter(({ seed }) => {
            if (!seed.copies) return true;
            const bytes =
              2 *
              (seed.copies[0].text.length +
                seed.copies[1].text.length +
                (seed.ancestor?.text.length ?? 0));
            if (bytes > remaining) return false;
            remaining -= bytes;
            return true;
          });
      });
    }
    if (!next.length) {
      const empty = page(blank());
      placeholder.current = empty.id;
      next.push(empty);
    }
    setTabs(next);
    if (id === current) setCurrent(next[Math.min(index, next.length - 1)].id);
    setDetails((old) => {
      const copy = { ...old };
      delete copy[id];
      return copy;
    });
    dismiss();
  }
  const replacePlaceholder =
    tabs.length === 1 &&
    placeholder.current === current &&
    !dirty &&
    !info?.title &&
    !info?.bytes &&
    !info?.saved.paths.some(Boolean);
  function reopen(index = 0) {
    const entry = closed[index];
    if (!entry) return;
    if (tabs.length >= maxTabs) {
      dismiss();
      warnLimit();
      return;
    }
    const batch = replacePlaceholder ? [] : tabs.slice();
    const tab = page(entry.seed);
    batch.splice(Math.min(entry.position, batch.length), 0, tab);
    setTabs(batch);
    setCurrent(tab.id);
    setClosed((list) => list.filter((item) => item !== entry));
    focusTab.current = true;
    dismiss();
  }
  function closeTab(id: number) {
    if (details[id]?.busy || document.querySelector("dialog[open]")) return;
    if (details[id]?.dirty) {
      setClosing(id);
      setDialog("close");
    } else remove(id);
  }
  const live = useRef({ tabs, details, current });
  live.current = { tabs, details, current };
  async function newWindow(id?: number) {
    if (moving || busy) return;
    const meta = id ? details[id] : null;
    const seed = id ? meta?.transferable && persistable(meta.saved) : blank();
    if (!seed) {
      say(
        t(
          "仅可分离能从磁盘恢复且无编辑历史的标签。",
          "Move requires disk paths without unsaved edits or undo history.",
        ),
      );
      return;
    }
    setMoving(true);
    try {
      await invoke("open_window", { seed });
      if (
        id &&
        live.current.details[id] === meta &&
        live.current.tabs === tabs &&
        live.current.current === current
      )
        remove(id, false);
      else if (id)
        say(
          t(
            "标签已变化，保留原标签。",
            "Tab changed. The original stays open.",
          ),
        );
    } catch (e) {
      say(t("无法新建窗口", "Could not open window") + " · " + String(e));
    } finally {
      setMoving(false);
    }
  }
  function moveTab(from: number, to: number) {
    focusTab.current = true;
    setTabs((list) => reorder(list, from, to));
  }
  const drag = useTabDrag(listRef, moveTab, (id) => void newWindow(id));
  const at = tabs.findIndex((tab) => tab.id === current);
  function selectOffset(offset: number) {
    focusTab.current = true;
    setCurrent(tabs[(at + offset + tabs.length) % tabs.length].id);
  }
  useCommands({
    newTab: tabs.length < maxTabs && (() => addTab()),
    closeTab: !!info && (() => closeTab(current)),
    reopenTab: !!closed.length && tabs.length < maxTabs && (() => reopen()),
    nextTab: tabs.length > 1 && (() => selectOffset(1)),
    prevTab: tabs.length > 1 && (() => selectOffset(-1)),
    moveTabLeft: at > 0 && (() => moveTab(at, at - 1)),
    moveTabRight:
      at >= 0 && at < tabs.length - 1 && (() => moveTab(at, at + 1)),
    newWindow: () => void newWindow(),
    detach: !!info?.transferable && (() => void newWindow(current)),
    recent: () => setDialog("recent"),
    shortcuts: () => setDialog("keys"),
    more: tabs.length < maxTabs && (() => setDialog("more")),
    git: () => setDialog("git"),
    theme: () => theme(!dark),
    language: () => language(!zh),
  });
  useDesktopCommands(zh, busy || moving || !tabs.length, say);
  function saveGroup() {
    const group = tabs
      .map((x) => persistable(details[x.id]?.saved))
      .filter((x): x is SavedTab => !!x);
    if (!group.length) {
      setReport(t("当前没有可恢复的文件路径。", "No local paths to save."));
      return;
    }
    try {
      localStorage.setItem(workspaceKey, JSON.stringify(group));
      setPinned(group);
      setReport(
        t(
          "已记录 " + group.length + " 个标签的路径和设置。",
          "Saved paths and settings for " + group.length + " tabs.",
        ),
      );
    } catch {
      setReport(t("无法保存工作区。", "Cannot save workspace."));
    }
  }
  function restoreGroup() {
    const clear =
      tabs.length === 1 &&
      !dirty &&
      !info?.title &&
      !info?.saved.paths.some(Boolean);
    if ((clear ? 0 : tabs.length) + pinned.length > maxTabs) {
      setReport(
        t(
          "请先关闭部分标签，恢复后最多共 8 个。",
          "Close tabs before restoring. Limit 8.",
        ),
      );
      return;
    }
    const batch = pinned.map(page);
    setTabs(clear ? batch : [...tabs, ...batch]);
    setCurrent(batch[0].id);
    dismiss();
  }
  const queue = useRef<Seed[]>([]);
  const operations = useRef({
    files: (_paths: string[], _start = false, _side?: 0 | 1) => {},
    quit: () => {},

    receive: () => {},
    drain: () => {},
    accept: (_seed: Seed, _paths: string[], _side?: 0 | 1) => {},
  });
  const receiving = useRef(false),
    again = useRef(false);
  async function fetchRequests() {
    const groups = await invoke<string[][]>("finder_requests");
    const seeds = await Promise.allSettled(
      groups.map(async (paths) => {
        if (!paths.length || paths.length > 3) throw Error("INPUT_COUNT");
        return incoming(
          paths,
          await invoke<boolean[]>("path_types", { paths }),
        );
      }),
    );
    if (seeds.some((r) => r.status === "rejected"))
      say(
        t(
          "部分请求无效，请分别选择文件或目录。",
          "Invalid request. Select files or folders separately.",
        ),
      );
    return seeds.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  }
  async function clearLeft(path: string) {
    try {
      setFinderLeft(await invoke<string | null>("clear_finder_left", { path }));
    } catch (e) {
      say(String(e));
    }
  }
  async function chooseRight(path: string) {
    try {
      const [directory] = await invoke<boolean[]>("path_types", {
        paths: [path],
      });
      const right = await open({
        directory,
        multiple: false,
        title: t("选择右侧", "Choose right side"),
      });
      if (!right) return;
      await invoke("compare_finder_right", { path, right, zh });
    } catch (e) {
      say(String(e));
    }
  }
  const newFiles = async (paths: string[], start = false, side?: 0 | 1) => {
    if (!paths.length) {
      if (start) addTab();
      return;
    }
    try {
      if (paths.length > 3) throw Error("INPUT_COUNT");
      const folders = await invoke<boolean[]>("path_types", { paths });
      const seed = incoming(paths, folders);
      operations.current.accept(seed, paths, side);
    } catch (e) {
      if (start) addTab();
      say(
        String(e).includes("MIXED")
          ? t(
              "文件与文件夹需要分别比较。",
              "Compare files and folders separately.",
            )
          : t(
              "请选择最多三份文件或两个文件夹。",
              "Choose up to three files or two folders.",
            ),
      );
    }
  };
  operations.current = {
    files: (paths, start = false, side) => void newFiles(paths, start, side),
    drain,
    accept: (seed, paths, side) => {
      if (document.querySelector("dialog[open]") || busy) {
        queue.current.push(seed);
        return;
      }
      const mode = info?.saved.mode;
      if (side !== undefined && mode && paths.length <= 2) {
        if (
          mode === "directory" &&
          seed.mode === "directory" &&
          paths.length === 1
        ) {
          window.dispatchEvent(
            new CustomEvent("df-directory-drop", { detail: { paths, side } }),
          );
          return;
        }
        if (
          seed.mode !== "directory" &&
          (mode === "session" ||
            mode === seed.mode ||
            (seed.mode === "text" && (mode === "json" || mode === "three")))
        ) {
          window.dispatchEvent(
            new CustomEvent("df-drop", { detail: { paths, side } }),
          );
          return;
        }
        if (
          paths.length === 1 &&
          side === 1 &&
          seed.mode !== "three" &&
          !/\.(?:dpane|dforge)$/i.test(paths[0])
        )
          seed.paths = ["", paths[0]];
      }
      addTab(seed);
    },
    quit: () => {
      if (!busy && !document.querySelector("dialog[open]")) {
        if (changed.length) setDialog("exit");
        else void invoke("close_confirmed");
      }
    },
    receive: () => {
      if (receiving.current) {
        again.current = true;
        return;
      }
      if (busy || !tabs.length || document.querySelector("dialog[open]"))
        return;
      receiving.current = true;
      void fetchRequests()
        .then((seeds) => queue.current.push(...seeds))
        .catch((e) => say(String(e)))
        .finally(() => {
          receiving.current = false;
          operations.current.drain();
          if (again.current) {
            again.current = false;
            operations.current.receive();
          }
        });
    },
  };
  function drain() {
    if (busy || document.querySelector("dialog[open]") || !queue.current.length)
      return;
    if (tabs.length >= maxTabs) {
      warnLimit();
      return;
    }
    const next = queue.current.shift();
    if (!next) return;
    if (
      tabs.length === 1 &&
      !dirty &&
      !info?.title &&
      !info?.bytes &&
      !info?.saved.paths.some(Boolean)
    ) {
      const tab = page(next);
      setTabs([tab]);
      setCurrent(tab.id);
    } else addTab(next);
  }
  useEffect(() => {
    if (!isTauri()) {
      addTab();
      return;
    }
    const label = getCurrentWebview().label;
    const initial =
      label !== "main"
        ? invoke<Seed | null>("take_window_seed")
            .then((data) => addTab(persistable(data) ?? blank()))
            .catch((e) => {
              addTab();
              say(String(e));
            })
        : (async () => {
            const paths = await invoke<string[]>("startup_paths").catch(
              () => [],
            );
            if (paths.length) return operations.current.files(paths, true);
            const pending = await fetchRequests().catch(() => []);
            if (pending.length) {
              queue.current.push(...pending.slice(1));
              return addTab(pending[0]);
            }
            await restoreLast();
          })().catch((e) => {
            addTab();
            say(String(e));
          });
    const unlisten = [
      ...(mac
        ? [
            listen<string | null>("finder-left", (e) =>
              setFinderLeft(e.payload),
            ).then(async (stop) => {
              await invoke<string | null>("finder_left")
                .then(setFinderLeft)
                .catch((e) => say(String(e)));
              return stop;
            }),
          ]
        : []),
      listen<string>("request-discard", (event) => {
        if (event.payload === label) operations.current.quit();
      }),
      listen("finder-open", () => operations.current.receive()),
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === "drop")
          operations.current.files(
            e.payload.paths,
            false,
            e.payload.position.x / devicePixelRatio < innerWidth / 2 ? 0 : 1,
          );
      }),
    ];
    void Promise.all([initial, ...unlisten]).catch((e) => say(String(e)));
    return () => {
      unlisten.forEach((p) => void p.then((f) => f()).catch(() => {}));
    };
  }, []);
  useEffect(() => {
    if (!isTauri() || !tabs.length || busy || dialog) return;
    operations.current.receive();
    const finished = () => operations.current.receive();
    document.addEventListener("close", finished, true);
    return () => document.removeEventListener("close", finished, true);
  }, [busy, dialog, tabs.length, current]);
  const tabBar = (
    <>
      <div className="tab-bar">
        {drag.peel && (
          <div role="status" className="shell-notice">
            {t("松开以在新窗口中比较", "Release to open in a new window")}
          </div>
        )}
        <div className="tab-strip">
          {overflow && (
            <button
              data-testid="tabs-back"
              className="icon"
              onClick={() => selectOffset(-1)}
              aria-label={t("上一个标签", "Previous tab")}
              title={hint("prevTab", t("上一个标签", "Previous tab"))}
            >
              <ChevronLeft />
            </button>
          )}
          <div
            ref={listRef}
            className="tab-wrap"
            role="tablist"
            aria-label={t("比较标签", "Comparisons")}
            onKeyDown={(e) => {
              const at = tabs.findIndex((x) => x.id === current);
              if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key))
                return;
              e.preventDefault();
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? tabs.length - 1
                    : (at + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                      tabs.length;
              if (next !== at) {
                focusTab.current = true;
                setCurrent(tabs[next].id);
              }
            }}
          >
            {tabs.map((tab, index) => {
              const meta = details[tab.id],
                mode = meta?.saved.mode ?? tab.seed.mode,
                Icon = symbols[mode];
              const label = title(tab.id);
              return (
                <div
                  key={tab.id}
                  role="presentation"
                  className={
                    "tab-item" +
                    (current === tab.id ? " chosen" : "") +
                    drag.marker(index)
                  }
                >
                  <button
                    role="tab"
                    aria-keyshortcuts="Delete"
                    {...drag.handlers(tab.id, index)}
                    aria-label={
                      label +
                      (tab.parked ? t("，已休眠", ", suspended") : "") +
                      (meta?.dirty ? t("，未保存", ", unsaved") : "")
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Delete") {
                        e.preventDefault();
                        closeTab(tab.id);
                      }
                    }}
                    data-testid={"tab-" + tab.id}
                    aria-selected={current === tab.id}
                    tabIndex={current === tab.id ? 0 : -1}
                    aria-controls={"view-" + tab.id}
                    title={
                      meta?.saved.paths.filter(Boolean).join("\n") || label
                    }
                    onClick={(event) => {
                      if (
                        !moving &&
                        (!event.detail || !drag.ignoreClick(tab.id))
                      )
                        setCurrent(tab.id);
                    }}
                  >
                    {tab.parked ? (
                      <Moon data-testid={"sleep-" + tab.id} />
                    ) : (
                      <Icon />
                    )}
                    <bdi>{label}</bdi>
                    {meta?.dirty && (
                      <span
                        className="dot-unsaved"
                        aria-label={t("未保存", "Unsaved")}
                      >
                        ●
                      </span>
                    )}
                    <span
                      className="tab-close"
                      aria-hidden="true"
                      data-testid={"close-tab-" + tab.id}
                      title={hint(
                        "closeTab",
                        t("关闭标签 ", "Close tab ") + label,
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                    >
                      <X />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          {overflow && (
            <button
              data-testid="tabs-forward"
              className="icon"
              onClick={() => selectOffset(1)}
              aria-label={t("下一个标签", "Next tab")}
              title={hint("nextTab", t("下一个标签", "Next tab"))}
            >
              <ChevronRight />
            </button>
          )}
        </div>
        <button
          className="icon"
          data-testid="tab-new"
          aria-label={t("新建比较标签", "New comparison tab")}
          title={hint("newTab", t("新建标签", "New tab"))}
          onClick={() => addTab()}
        >
          <Plus />
        </button>
        <button
          aria-label={t("更多比较", "More comparisons")}
          title={hint("more", t("更多比较", "More comparisons"))}
          data-testid="tab-more"
          onClick={() => setDialog("more")}
        >
          <span>{t("更多比较", "More comparisons")}</span>
          <ChevronDown />
        </button>
        <div className="tab-tools">
          <button
            className="icon"
            data-testid="reopen-tab"
            disabled={!closed.length || busy || tabs.length >= maxTabs}
            aria-label={t("恢复关闭的标签", "Reopen closed tab")}
            title={hint(
              "reopenTab",
              t("恢复关闭的标签", "Reopen closed tab") +
                (closed[0] ? " · " + closed[0].label : ""),
            )}
            onClick={() => reopen()}
          >
            <RotateCcw />
          </button>
          <button
            className="icon"
            data-testid="new-window"
            disabled={moving || busy}
            aria-label={t("新建窗口", "New window")}
            title={hint("newWindow", t("新建窗口", "New window"))}
            onClick={() => void newWindow()}
          >
            <AppWindow />
          </button>
          <button
            className="icon"
            data-testid="detach"
            disabled={moving || busy || !info?.transferable}
            aria-label={t("分离标签到新窗口", "Move tab to new window")}
            title={hint(
              "detach",
              t("分离标签到新窗口", "Move tab to new window"),
            )}
            onClick={() => void newWindow(current)}
          >
            <PanelsTopLeft />
          </button>
          <button
            aria-label={t("Git 历史", "Git history")}
            title={hint("git", t("Git 历史", "Git history"))}
            data-testid="git-history"
            onClick={() => setDialog("git")}
          >
            <GitBranch /> <span>{t("Git 历史", "Git history")}</span>
          </button>
          <button
            data-testid="recent"
            title={hint("recent", t("最近与工作区", "Recent & workspace"))}
            onClick={() => setDialog("recent")}
          >
            <Clock3 />
            {t("最近与工作区", "Recent & workspace")}
          </button>
        </div>
      </div>
      {finderLeft && (
        <div className="finder-pending" data-testid="finder-pending">
          <PanelLeft />
          <strong>{t("Finder 左侧", "Finder left")}</strong>
          <bdi title={finderLeft}>{basename(finderLeft)}</bdi>
          <span title={finderLeft}>
            {finderLeft.slice(0, finderLeft.lastIndexOf("/"))}
          </span>
          <button
            disabled={busy || tabs.length >= maxTabs}
            data-testid="finder-right"
            onClick={() => void chooseRight(finderLeft)}
          >
            {t("选择右侧…", "Choose right…")}
          </button>
          <button
            className="icon"
            data-testid="finder-clear"
            aria-label={t("清除左侧选择", "Clear left selection")}
            onClick={() => void clearLeft(finderLeft)}
          >
            <X />
          </button>
        </div>
      )}
    </>
  );
  return (
    <>
      {tabs.map((tab) => (
        <section
          id={"view-" + tab.id}
          aria-label={title(tab.id)}
          key={tab.id}
          className="tab-page"
          hidden={current !== tab.id}
        >
          {(!tab.parked || current === tab.id) && (
            <ActivePage.Provider value={current === tab.id}>
              <App
                onShortcuts={() => setDialog("keys")}
                seed={tab.seed}
                tabId={tab.id}
                selectedTab={current === tab.id}
                zh={zh}
                dark={dark}
                language={language}
                theme={theme}
                onInfo={onInfo}
                addTab={addTab}
                strip={current === tab.id ? tabBar : null}
              />
            </ActivePage.Provider>
          )}
        </section>
      ))}
      {notice && (
        <div className="shell-notice" role="status">
          {notice}
        </div>
      )}
      {dialog === "keys" && <ShortcutDialog zh={zh} onClose={dismiss} />}
      {dialog === "more" && (
        <Prompt title={t("新建比较", "New comparison")} close={dismiss}>
          <div className="tab-modes">
            {(Object.keys(symbols) as DocumentMode[]).map((m) => {
              const Icon = symbols[m];
              return (
                <button
                  key={m}
                  data-testid={"tab-" + m}
                  onClick={() => addTab(blank(m))}
                >
                  <Icon />
                  {labels[m]}
                  <small>
                    {m === "image"
                      ? "PNG · JPEG · WebP · BMP"
                      : m === "table"
                        ? "XLSX · CSV · TSV"
                        : m === "zip"
                          ? t("条目与内容", "Entries & contents")
                          : ""}
                  </small>
                </button>
              );
            })}
          </div>
        </Prompt>
      )}
      {dialog === "git" && (
        <HistoryDialog
          zh={zh}
          initialPath={info?.gitPath || ""}
          onClose={dismiss}
          onCompare={(a, b, ancestor?: import("./workspace").InputCopy) =>
            addTab({
              ...blank(ancestor ? "three" : "text"),
              copies: [a, b],
              ancestor,
            })
          }
        />
      )}
      {dialog === "recent" && (
        <Prompt title={t("最近与工作区", "Recent & workspace")} close={dismiss}>
          <div className="dialog-body work-body">
            <div className="auto-row">
              <label>
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="auto-restore"
                  checked={auto}
                  onChange={(e) => toggleAuto(e.target.checked)}
                />
                {t("启动时恢复上次工作区", "Restore workspace on startup")}
              </label>
              <small>{t("仅主窗口", "Main window")}</small>
            </div>
            <p>
              {t(
                "仅在本机记录路径和比较设置。恢复时重新读取磁盘，不含未保存的内容、Git 副本或合并草稿。",
                "Only paths and options are stored locally. Reopening reads disk files. Unsaved edits, Git copies and merge drafts are excluded.",
              )}
            </p>
            <div className="work-buttons tab-memory">
              <div data-testid="memory-usage">
                <strong>
                  {t("活动 ", "Loaded ")}
                  {tabs.length - sleeping}
                  {t(" · 休眠 ", " · Sleeping ")}
                  {sleeping}
                </strong>
                <small>
                  {t("文本估算 ", "Est. source ")}
                  {(sourceBytes / 1048576).toFixed(1)}
                  {" MiB · "}
                  {t("软预算 ", "Target ")}
                  {softLimit}
                  {t(" 个标签 或 ", " tabs or ")}
                  {textLimit / 1048576}
                  {" MiB"}
                </small>
              </div>
              <button
                className="outline push"
                disabled={!available.size}
                data-testid="release"
                onClick={() => release(available)}
              >
                <Moon />
                {t("释放后台标签", "Suspend inactive")} ({available.size})
              </button>
            </div>
            <div className="work-buttons">
              <button
                className="outline"
                data-testid="workspace-save"
                onClick={saveGroup}
              >
                <Save />
                {pinned.length
                  ? t("更新工作区", "Update workspace")
                  : t("保存工作区", "Save workspace")}
              </button>
              <button
                className="primary"
                disabled={!pinned.length}
                data-testid="workspace-restore"
                onClick={restoreGroup}
              >
                <ListRestart />
                {t("恢复工作区", "Restore workspace")} ({pinned.length})
              </button>
              {pinned.length > 0 && (
                <button
                  className="icon"
                  title={t("清除工作区记录", "Forget saved workspace")}
                  data-testid="workspace-forget"
                  onClick={() => {
                    setPinned([]);
                    localStorage.removeItem(workspaceKey);
                  }}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            {report && <p role="status">{report}</p>}
            <div className="work-buttons history-switch">
              <button
                aria-pressed={!showClosed}
                data-testid="show-recent"
                onClick={() => setShowClosed(false)}
              >
                {t("最近比较", "Recent comparisons")}
              </button>
              <button
                aria-pressed={showClosed}
                data-testid="show-closed"
                onClick={() => setShowClosed(true)}
              >
                {t("最近关闭", "Recently closed")} · {closed.length}
              </button>
              {showClosed ? (
                <button
                  className="push"
                  disabled={!closed.length}
                  data-testid="clear-closed"
                  onClick={() => setClosed([])}
                >
                  <Trash2 />
                  {t("清空记录", "Clear history")}
                </button>
              ) : (
                <>
                  <label className="push">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => {
                        setEnabled(e.target.checked);
                        localStorage.setItem(
                          "remember",
                          e.target.checked ? "yes" : "no",
                        );
                        if (!e.target.checked) clearRecent();
                      }}
                    />
                    {t("记录历史", "Remember")}
                  </label>
                  <button
                    disabled={!recent.length}
                    data-testid="recent-clear"
                    onClick={clearRecent}
                  >
                    <Trash2 />
                    {t("清空记录", "Clear recent")}
                  </button>
                </>
              )}
            </div>
            <div className="recent-items">
              {showClosed ? (
                closed.length ? (
                  closed.map(({ seed, label, position }, index) => {
                    const Icon = symbols[seed.mode];
                    return (
                      <button
                        key={index}
                        data-testid={"closed-" + index}
                        onClick={() => reopen(index)}
                      >
                        <Icon />
                        <span>
                          <strong>{label}</strong>
                          <small>
                            {[seed.base, ...seed.paths]
                              .filter(Boolean)
                              .join(" · ") || labels[seed.mode]}
                          </small>
                        </span>
                        <small>
                          {t("原位置 ", "Position ")}
                          {position + 1}
                        </small>
                      </button>
                    );
                  })
                ) : (
                  <p>
                    {t(
                      "本窗口还没有关闭过标签。",
                      "No tabs closed in this window.",
                    )}
                  </p>
                )
              ) : recent.length ? (
                recent.map((x, i) => {
                  const Icon = symbols[x.mode];
                  return (
                    <button
                      key={i}
                      data-testid={"recent-" + i}
                      onClick={() => addTab(x)}
                    >
                      <Icon />
                      <span>
                        <strong>{tabName(x)}</strong>
                        <small>
                          {[x.base, ...x.paths].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                      <small>{labels[x.mode]}</small>
                    </button>
                  );
                })
              ) : (
                <p>{t("没有最近比较记录。", "No recent comparisons.")}</p>
              )}
            </div>
          </div>
        </Prompt>
      )}
      {(dialog === "exit" || dialog === "close") && (
        <Prompt
          title={t("放弃未保存的修改？", "Discard unsaved changes?")}
          close={dismiss}
        >
          <div className="dialog-body">
            <p>
              {t(
                "这些标签包含未保存的编辑或三方合并决定。",
                "These tabs contain unsaved edits or merge decisions.",
              )}
            </p>
            {(dialog === "exit"
              ? changed
              : changed.filter((x) => x.id === closing)
            ).map((x) => (
              <p key={x.id}>{title(x.id)}</p>
            ))}
          </div>
          <div className="dialog-buttons">
            <button
              className="outline"
              data-testid="keep-tab"
              onClick={dismiss}
            >
              {t("取消", "Cancel")}
            </button>
            <button
              className="warn"
              data-testid="discard-tab"
              onClick={() =>
                dialog === "exit"
                  ? void invoke("close_confirmed")
                  : remove(closing)
              }
            >
              {t("放弃修改", "Discard changes")}
            </button>
          </div>
        </Prompt>
      )}
    </>
  );
}
