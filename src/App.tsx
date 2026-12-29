import { useCommands, useHints } from "./commands";
import { DiskAlert } from "./DiskAlert";
import { ReportButton } from "./Report";
import { textAudit } from "./reportHtml";
import { Modal } from "./Modal";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import type { TabProps } from "./Workbench";
import {
  detectFormat,
  special,
  type DocumentMode,
  type Paths,
  type SavedTab,
} from "./workspace";
import { FormatsView } from "./FormatsView";

import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleCheck,
  CircleAlert,
  CircleMinus,
  CirclePlus,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Keyboard,
  Search,
  Languages,
  Link2,
  Link2Off,
  Moon,
  Pencil,
  Save,
  SaveAll,
  SlidersHorizontal,
  Sun,
  Undo2,
  Redo2,
  X,
  FileDigit,
  FlaskConical,
  type LucideIcon,
} from "lucide-react";
import {
  directionFor,
  messages,
  formatCount,
  modes,
  type Mode,
} from "./locale";
import mark from "./mark.svg";
import { Editors } from "./Editors";
import { Directory } from "./Directory";
import { ThreeView, type InputFile } from "./ThreeView";
import {
  parseSession,
  validateSession,
  type ThreeSession,
  type Plan,
  type Version,
} from "./threeModel";
import { SessionView, encodingChoices } from "./SessionView";
import ancestor from "../examples/three/base/service.ts?raw";
import local from "../examples/three/local/service.ts?raw";
import incoming from "../examples/three/incoming/service.ts?raw";
import { JsonView } from "./JsonView";
import {
  buffer,
  hasInput,
  edit,
  step,
  basename,
  previewLines,
  range,
  eolName,
  prettyBytes,
  type BufferState,
} from "./model";
import { remapAnchors } from "./codeReview";
import type { Side, FileDoc, Options, Diff, Anchor } from "./types";
import sampleL from "../examples/baseline/service.json?raw";
import sampleR from "../examples/release/service.json?raw";

type Pair = [BufferState, BufferState];
type Feedback =
  { kind: "merged" | "three" } | { kind: "saved" | "session"; file: string };

type Question = {
  title: string;
  body: ReactNode;
  action?: string;
  run?: () => void;
  warning?: boolean;
};
const sides = [0, 1] as const;
const native = "__TAURI_INTERNALS__" in window;

const fileErrors: Record<string, [string, string]> = {
  ANCHOR_INVALID: [
    "对齐行号不能重复、交叉或超出原文范围。请检查行对齐设置。",
    "Check for duplicate, crossing or out-of-range line pairs in Align lines.",
  ],
  ANCHOR_FILTERED: [
    "对齐行被当前规则忽略。请移除该对齐点或调整比较选项。",
    "An aligned line is filtered. Remove that pair or change the compare options.",
  ],
  RULE_PATTERN: [
    "忽略行的正则表达式无效或过于复杂",
    "Invalid or excessive ignore expression",
  ],
  RULE_LIMIT: [
    "忽略规则产生过多对齐区段，请简化规则",
    "Too many alignment ranges. Simplify the rules.",
  ],
  FILE_LARGE: [
    "超过每侧 128 MiB 或 200 万行的编辑限制。",
    "Editor limit exceeded (128 MiB or 2 million lines per side).",
  ],
  FILE_DECODE: [
    "无法按所选编码无损读取，请尝试其他编码或十六进制视图。",
    "Cannot decode losslessly. Try another encoding or Hex view.",
  ],
  FILE_TYPE: ["请选择普通文件。", "Choose a regular file."],
  FILE_PATH: ["文件路径无效。", "Invalid path."],
  FILE_MISSING: [
    "找不到文件，请重新打开。",
    "File missing. Reopen the document.",
  ],
  FILE_EXISTS: [
    "该文件已存在，已停止写入。",
    "File already exists. No data written.",
  ],
  FILE_CHANGED: [
    "磁盘文件已更改、被锁定或已移除。已停止覆盖，请另存或重新打开。",
    "File changed, locked or removed. Overwrite blocked. Save As or reopen.",
  ],
  FILE_READ_ONLY: [
    "文件只读，请另存为新文件。",
    "Read-only file. Choose Save As.",
  ],
  FILE_LINK: [
    "无法直接读写符号链接，请打开目标文件。",
    "Open the target file instead of its symbolic link.",
  ],
  FILE_ENCODING: [
    "当前编码无法无损保存这些字符，请另存为 UTF-8。",
    "Cannot encode losslessly. Save As UTF-8.",
  ],
  FILE_BINARY: [
    "含二进制控制字符，无法写入文本。",
    "Cannot write binary control characters as text.",
  ],
  FILE_IO: ["文件操作失败", "File operation failed"],
  SESSION_EXTENSION: [
    "会话文件需使用 .dpane 或 .dforge 扩展名。",
    "Use the .dpane or .dforge extension for sessions.",
  ],
  SESSION_INVALID: [
    "会话损坏或内容无效，当前工作区保持不变。",
    "The session is damaged or invalid. Your workspace is unchanged.",
  ],
  SESSION_VERSION: [
    "此会话的格式版本不受支持。",
    "Unsupported session format.",
  ],
  SESSION_STALE: [
    "决策与重新计算的差异不符，已停止恢复。",
    "Decisions do not match the recomputed changes. Restore cancelled.",
  ],
  SESSION_LARGE: [
    "会话超过 32 MiB 或决策数量超限。",
    "Session exceeds 32 MiB or the decision limit.",
  ],
  UNCONFIRMED: ["尚未确认写入。", "Write not confirmed."],
};
function explain(error: unknown, zh: boolean) {
  const raw = error instanceof Error ? error.message : String(error),
    [code, ...tail] = raw.split(": ");
  return fileErrors[code]
    ? [fileErrors[code][zh ? 0 : 1], ...tail].join(" · ")
    : raw;
}
function Dialog({
  q,
  zh,
  close,
}: {
  q: Question;
  zh: boolean;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.show();
    return () => d.close();
  }, []);
  return (
    <Modal
      ref={ref}
      aria-labelledby="dialog-title"
      aria-describedby={q.warning ? "dialog-details" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2 id="dialog-title">{q.title}</h2>
        <button
          className="icon"
          onClick={close}
          aria-label={zh ? "关闭" : "Close"}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body" id="dialog-details">
        {q.body}
      </div>
      <div className="dialog-buttons">
        <button className="outline" data-testid="cancel" onClick={close}>
          {q.action ? (zh ? "取消" : "Cancel") : zh ? "关闭" : "Close"}
        </button>
        {q.action && (
          <button
            data-testid="confirm"
            className={q.warning ? "warn" : "primary"}
            onClick={() => {
              close();
              q.run?.();
            }}
          >
            {q.action}
          </button>
        )}
      </div>
    </Modal>
  );
}
function Tool({
  id,
  icon: Icon,
  label,
  action,
  disabled = false,
  shortcut,
  iconOnly,
  pressed,
  expanded,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  action: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  shortcut?: string;
  iconOnly?: boolean;
  pressed?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      data-testid={id}
      type="button"
      className={iconOnly ? "icon" : "tool"}
      disabled={disabled}
      title={label + (shortcut ? "  " + shortcut : "")}
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={action}
    >
      <Icon size={18} aria-hidden />
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}
function showEol(text: string, empty: string) {
  return text
    ? text.replace(
        /\r\n|\r|\n/g,
        (v) =>
          "  ‹" + (v === "\r\n" ? "CRLF" : v === "\r" ? "CR" : "LF") + "›\n",
      )
    : empty;
}
function useCompare(pair: Pair, options: Options, enabled: boolean) {
  const [a, b] = pair;
  const left = a.text,
    right = b.text;
  const [result, set] = useState<{
    left: string;
    right: string;
    options: Options;
    data?: Diff;
    error?: string;
  }>();
  useEffect(() => {
    if (!enabled) {
      set(undefined);
      return;
    }
    let live = true;
    const timer = setTimeout(
      () =>
        invoke<Diff>("compare_text", { left, right, options })
          .then((data) => {
            if (live) set({ left, right, options, data });
          })
          .catch((err) => {
            if (live) set({ left, right, options, error: String(err) });
          }),
      120,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [left, right, options, enabled]);
  const valid =
    enabled &&
    result &&
    result.left === left &&
    result.right === right &&
    result.options === options;
  return {
    data: valid ? (result.data ?? null) : null,
    error: valid ? result.error : undefined,
  };
}
export default function App({
  seed,
  selectedTab,
  tabId,
  zh,
  dark,
  language,
  theme,
  strip,
  onInfo,
  onShortcuts,
  addTab,
}: TabProps) {
  const [mode, setMode] = useState<DocumentMode>(seed.mode);
  // Keep a visited tree mounted for the return trip, but avoid subscribing
  // to scans and sizing a hidden file list in every new text tab.
  const [directoryOpened, setDirectoryOpened] = useState(
    seed.mode === "directory",
  );
  const [formatPaths, setFormatPaths] = useState<Paths>(() =>
    special(seed.mode) ? seed.paths : ["", ""],
  );
  const [dirSaved, setDirSaved] = useState<SavedTab>({
    mode: "directory",
    paths: seed.mode === "directory" ? seed.paths : ["", ""],
    rules: seed.rules,
  });
  const [findRequest, setFindRequest] = useState<{ replace: boolean } | null>(
    null,
  );
  // Preserve a deliberate decoding choice for reloads. A later automatic
  // probe could interpret the same bytes differently after suspension.
  const explicitDecode = useRef(new WeakMap<FileDoc, string>());
  const [external, setExternal] = useState(false);
  const [sync, setSync] = useState(true);
  const [prefs, setPrefs] = useState(false);
  const prefsPanel = useRef<HTMLDivElement>(null);
  const prefsTrigger = useRef<HTMLButtonElement | null>(null);
  function showPrefs(e: React.MouseEvent<HTMLButtonElement>) {
    prefsTrigger.current = e.currentTarget;
    setPrefs(true);
  }
  function closePrefs() {
    setPrefs(false);
    prefsTrigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (prefs && selectedTab)
      prefsPanel.current?.querySelector("input")?.focus();
    if (!selectedTab) setPrefs(false);
  }, [prefs, selectedTab]);
  const [options, setOptions] = useState<Options>(
    seed.options ?? {
      ignoreWhitespace: false,
      ignoreEol: false,
    },
  );
  const [toolHost, setToolHost] = useState<HTMLDivElement | null>(null);
  const [{ pair, anchors }, setComparison] = useState<{
    pair: Pair;
    anchors: Anchor[];
  }>(() => {
    const copy = (text: string) =>
      buffer({
        ...buffer().file,
        text,
        size: new TextEncoder().encode(text).length,
      });
    return {
      anchors: [],
      pair: seed.copies
        ? [copy(seed.copies[0].text), copy(seed.copies[1].text)]
        : [buffer(), buffer()],
    };
  });
  function setPair(pair: Pair) {
    setComparison({ pair, anchors: [] });
  }
  const comparisonOptions = useMemo(
    () => (anchors.length ? { ...options, anchors } : options),
    [options, anchors],
  );
  const [base, setBase] = useState<InputFile | null>(
    seed.ancestor ? { ...seed.ancestor, path: "" } : null,
  );
  const [triDemo, setTriDemo] = useState(false);
  const [triDirty, setTriDirty] = useState(false);
  const [restored, setRestored] = useState<ThreeSession>();
  const [snapshotNames, setSnapshotNames] = useState<[string, string]>(
    seed.copies ? [seed.copies[0].name, seed.copies[1].name] : ["", ""],
  );
  const [sessionPaths, setSessionPaths] = useState<[string, string]>(
    seed.mode === "session" ? seed.paths : ["", ""],
  );
  const [side, focus] = useState<Side>(0);
  const [selected, select] = useState(0);
  const [jump, setJump] = useState(0);
  const [cursor, position] = useState<[number, number]>([1, 1]);
  const [question, ask] = useState<Question>();
  const [busy, lock] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, report] = useState("");
  const [feedback, notify] = useState<Feedback>();
  const [demo, setDemo] = useState(false);
  const [epoch, reset] = useState(0);
  const inFlight = useRef(false);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const status =
    feedback &&
    {
      merged: t(
        "已合并到编辑区，可撤销",
        "Merged into buffer. Undo available.",
      ),
      three: t(
        "三方合并已应用到编辑区，可撤销",
        "Three-way merge applied. Undo available.",
      ),
      saved: t("已保存", "Saved"),
      session: t("已保存会话", "Session saved"),
    }[feedback.kind] + ("file" in feedback ? " · " + feedback.file : "");
  const label = (s: Side) => (s === 0 ? t("左侧", "Left") : t("右侧", "Right"));
  const locale = zh ? "zh-CN" : "en";
  const modeLabel = messages[locale].nav;
  const fileName = (s: Side) =>
    basename(pair[s].file.path) ||
    snapshotNames[s] ||
    (triDemo
      ? (s ? "incoming" : "local") + "/service.ts"
      : demo
        ? (s ? "release" : "baseline") + "/service.json"
        : t("未命名", "Untitled"));
  const shortDirectory = (path: string) => {
    const parent = path.slice(0, -basename(path).length);
    const parts = parent.split(/[\\/]/).filter(Boolean);
    return parts.length > 3 ? "… / " + parts.slice(-2).join(" / ") : parent;
  };
  const routeLabel = (s: Side) => {
    const path = pair[s].file.path;
    return (
      label(s) +
      " · " +
      (path ? path.split(/[\\/]/).slice(-2).join("/") : fileName(s))
    );
  };
  const dirty = (s: Side) => pair[s].text !== pair[s].file.text;
  const changed = dirty(0) || dirty(1) || triDirty;
  const binary = pair.some((p) => p.file.binary);
  const active = pair[side];
  const missing = sides.filter((s) => !hasInput(pair[s]));
  const empty = missing.length === 2;
  const waitingFor = missing.length === 1 ? missing[0] : null;
  const openTarget = waitingFor ?? side;
  const textMode = mode === "text";
  const { data: diff, error: diffErr } = useCompare(
    pair,
    comparisonOptions,
    native && !binary && textMode && !missing.length,
  );
  const count = diff?.hunks.length ?? 0;
  const index = Math.min(selected, Math.max(count - 1, 0));
  const stats = useMemo(() => {
    let plus = 0,
      minus = 0,
      changed = 0;
    diff?.hunks.forEach((h) => {
      if (!h.leftLen) plus++;
      else if (!h.rightLen) minus++;
      else changed++;
    });
    return { plus, minus, changed };
  }, [diff]);
  const endings = [
    useMemo(() => eolName(pair[0].text), [pair[0].text]),
    useMemo(() => eolName(pair[1].text), [pair[1].text]),
  ];
  const quantities = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const changeCount = useMemo(
    () => (count ? formatCount(locale, count, messages[locale].changes) : ""),
    [locale, count],
  );
  const inlineLimit = t(
    "部分差异仅按行标记",
    "Some lines have no inline detail",
  );
  const errorText = error || (diffErr ? explain(diffErr, zh) : "");
  const ops = useRef({
    drop: (_p: string[], _s: Side) => {},

    key: (_e: KeyboardEvent) => {},
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.lang = locale;
    document.documentElement.dir = directionFor(locale);
    localStorage.setItem("theme", dark ? "dark" : "light");
    localStorage.setItem("lang", zh ? "zh" : "en");
  }, [dark, zh]);
  const displayed =
    mode === "directory"
      ? dirSaved.paths
      : mode === "session"
        ? sessionPaths
        : special(mode)
          ? formatPaths
          : ([pair[0].file.path, pair[1].file.path] as Paths);
  const named = displayed.map((path, i) =>
    path
      ? basename(path)
      : ["text", "three", "json"].includes(mode) &&
          (snapshotNames[i] || demo || triDemo || pair[i].text)
        ? fileName(i as Side)
        : "",
  );
  const tabTitle =
    (named[0] && named[0] === named[1]
      ? named[0]
      : named.filter(Boolean).join("  ↔  ")) ||
    (mode === "text"
      ? ""
      : special(mode)
        ? {
            image: t("图片比较", "Images"),
            table: t("表格比较", "Tables"),
            zip: "ZIP",
          }[mode]
        : modeLabel[mode]);
  const [leftPath, rightPath] = displayed;
  useLayoutEffect(() => {
    const saved: SavedTab = { mode, paths: [leftPath, rightPath], options };
    if (mode === "three") saved.base = base?.path;
    if (mode === "directory") saved.rules = dirSaved.rules;
    const backed =
      !anchors.length &&
      !changed &&
      !busy &&
      !demo &&
      !triDemo &&
      !external &&
      !pair.some((b) => explicitDecode.current.has(b.file)) &&
      !snapshotNames.some(Boolean) &&
      pair.every(
        (b) => !b.undo.length && !b.redo.length && (!b.text || !!b.file.path),
      );
    const standalone = !dirSaved.paths.some(Boolean) && !base && !restored;
    const pathsOnDisk = !!(leftPath || rightPath);
    onInfo(tabId, {
      bytes:
        2 *
        (pair[0].text.length + pair[1].text.length + (base?.text.length ?? 0)),
      canPark:
        backed &&
        standalone &&
        pathsOnDisk &&
        (mode === "text" || (mode === "session" && pair.every((b) => !b.text))),
      transferable:
        backed &&
        !restored &&
        (standalone || mode === "directory" || mode === "three") &&
        pathsOnDisk,
      saved,
      initializing,
      originalGit:
        !!seed.copies &&
        ["text", "json", "three"].includes(mode) &&
        seed.copies.every(
          (copy, i) =>
            snapshotNames[i] === copy.name && pair[i].file.text === copy.text,
        ) &&
        (mode !== "three" ||
          (!!seed.ancestor && base?.text === seed.ancestor.text)),
      title: tabTitle,
      sample: demo ? "text" : triDemo ? "three" : undefined,
      dirty: changed,
      busy,
      gitPath:
        mode === "directory" ? "" : displayed[side] || displayed[1 - side],
    });
  }, [
    onInfo,
    initializing,
    tabId,
    mode,
    options,
    anchors.length,
    base?.path,
    external,
    changed,
    busy,
    tabTitle,
    dirSaved.rules,
    dirSaved.paths,
    pair,
    base,
    restored,
    demo,
    triDemo,
    snapshotNames,
    leftPath,
    rightPath,
    side,
  ]);
  useEffect(() => {
    if (!feedback) return;
    const id = setTimeout(() => notify(undefined), 3200);
    return () => clearTimeout(id);
  }, [feedback]);
  function update(s: Side, fn: (b: BufferState) => BufferState) {
    setComparison(({ pair: old, anchors }) => {
      const next: Pair = [...old];
      next[s] = fn(old[s]);
      return {
        pair: next,
        anchors: remapAnchors(anchors, s, old[s], next[s]),
      };
    });
    focus(s);
    notify(undefined);
  }
  // Inert workspaces lose focus while a native IPC preview is prepared.
  // Restore its trigger after the last dialog closes if focus was lost.
  const previousControl = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (busy || question) return;
    const control = previousControl.current;
    previousControl.current = null;
    if (document.activeElement === document.body && control?.isConnected)
      control.focus({ preventScroll: true });
  }, [busy, question]);
  function perform(job: () => Promise<void>) {
    if (inFlight.current) return;
    if (
      document.activeElement instanceof HTMLElement &&
      !document.activeElement.closest("dialog")
    )
      previousControl.current = document.activeElement;
    inFlight.current = true;
    lock(true);
    report("");
    job()
      .catch((e) => report(explain(e, zh)))
      .finally(() => {
        inFlight.current = false;
        lock(false);
      });
  }
  function ifClean(affects: readonly Side[], run: () => void) {
    const files = affects.filter(dirty);
    if (!files.length && !triDirty) {
      run();
      return;
    }
    ask({
      title: t("放弃未保存的修改？", "Discard unsaved changes?"),
      body: (
        <>
          <p>
            {files.length > 0 &&
              t(
                "以下编辑区的修改将丢失。",
                "These buffers have unsaved edits.",
              )}
            {triDirty &&
              t(
                "离开会清除尚未应用的三方合并决定。",
                "Leaving discards the unapplied three-way resolutions.",
              )}
          </p>
          {files.map((s) => (
            <p key={s}>
              {label(s)} · {fileName(s)}
            </p>
          ))}
        </>
      ),
      action: t("放弃修改", "Discard changes"),
      warning: true,
      run,
    });
  }
  function load(
    paths: [string | null | undefined, string | null | undefined],
    returnToText = false,
    basePath?: string,
    encoding?: string,
  ) {
    const affected = sides.filter((s) => paths[s] !== undefined);
    ifClean(affected, () =>
      perform(async () => {
        const next: Pair = [...pair];
        if (!basePath && mode !== "three" && !encoding) {
          const checks = await Promise.all(
            affected.map((s) =>
              paths[s]
                ? invoke<{ paged: boolean; size: number }>("probe_document", {
                    path: paths[s],
                  })
                : null,
            ),
          );
          if (
            checks.some(
              (x) =>
                x?.paged &&
                (mode !== "json" || x.size > 32 * 1024 * 1024 || returnToText),
            )
          ) {
            const diskPaths = sides.map((s) =>
              paths[s] === undefined ? pair[s].file.path : paths[s] || "",
            ) as [string, string];
            setSessionPaths(diskPaths);
            setMode("session");
            setPrefs(false);
            return;
          }
        }
        await Promise.all(
          affected.map(async (s) => {
            const path = paths[s];
            next[s] = path
              ? buffer(
                  await invoke<FileDoc>(
                    encoding ? "read_with_encoding" : "read_document",
                    encoding ? { path, encoding } : { path },
                  ),
                )
              : mode === "directory"
                ? buffer(null)
                : buffer();
            if (path && encoding && encoding !== "auto")
              explicitDecode.current.set(next[s].file, encoding);
          }),
        );
        if (basePath || mode === "three") {
          if (next.some((b) => b.file.binary))
            throw Error(
              t(
                "三方合并需要文本文件。",
                "Three-way merge requires text inputs.",
              ),
            );
          if (basePath) {
            const baseFile = await invoke<FileDoc>("read_document", {
              path: basePath,
            });
            if (baseFile.binary)
              throw Error(
                t("基准必须为文本文件。", "The base must be a text file."),
              );
            setBase({ ...baseFile, name: basename(baseFile.path) });
            setMode("three");
          }
          setTriDirty(false);
        }
        setDemo(false);
        setTriDemo(false);
        setRestored(undefined);
        setSnapshotNames([
          affected.includes(0) ? "" : snapshotNames[0],
          affected.includes(1) ? "" : snapshotNames[1],
        ]);
        setPair(next);
        focus(affected[0] ?? 0);
        select(0);
        position([1, 1]);
        reset((x) => x + 1);
        notify(undefined);
        if (!basePath && (returnToText || next.some((x) => x.file.binary)))
          setMode("text");
      }),
    );
  }
  function loadPaths(paths: string[], s: Side, forceText = false) {
    if (paths.length === 1 && /\.(?:dpane|dforge)$/i.test(paths[0])) {
      openReview(paths[0]);
      return;
    }
    const kind = detectFormat(paths);
    if (kind && mode !== "three" && mode !== "session" && !forceText) {
      const selected: Paths =
        paths.length === 2
          ? [paths[0], paths[1]]
          : s
            ? ["", paths[0]]
            : [paths[0], ""];
      if (empty && !changed) {
        setFormatPaths(selected);
        setMode(kind);
        setPrefs(false);
      } else addTab({ mode: kind, paths: selected });
      return;
    }
    if (paths.length === 3) {
      load([paths[1], paths[2]], false, paths[0]);
      return;
    }
    if (paths.length > 3) {
      report(
        t(
          "最多拖入三份文件，顺序为基准、左侧、右侧。",
          "Drop up to three files in base, left, right order.",
        ),
      );
      return;
    }
    if (paths.length > 1) load([paths[0], paths[1]], forceText);
    else if (paths.length)
      load(s === 0 ? [paths[0], undefined] : [undefined, paths[0]], forceText);
  }
  async function choose(s: Side, multiple = false) {
    try {
      const choice = await open({
        multiple,
        directory: false,
        title: multiple
          ? t("打开一个或两个文件", "Open one or two files")
          : t("打开", "Open ") + label(s),
      });
      if (choice) {
        if (Array.isArray(choice) && choice.length > 2)
          throw Error(t("一次最多选择两个文件。", "Choose up to two files."));
        loadPaths(Array.isArray(choice) ? choice : [choice], s);
      }
    } catch (err) {
      report(explain(err, zh));
    }
  }
  function samples() {
    ifClean(sides, () => {
      const example = (text: string) =>
        buffer({
          ...buffer().file,
          text,
          size: new TextEncoder().encode(text).length,
        });
      setRestored(undefined);
      setSnapshotNames(["", ""]);
      setPair([example(sampleL), example(sampleR)]);
      setDemo(true);
      setTriDemo(false);
      select(0);
      focus(0);
      reset((x) => x + 1);
      report("");
    });
  }
  function useThreeSamples() {
    ifClean(sides, () => {
      const example = (text: string) =>
        buffer({
          ...buffer().file,
          text,
          size: new TextEncoder().encode(text).length,
        });
      setBase({ path: "", name: "base/service.ts", text: ancestor });
      setRestored(undefined);
      setSnapshotNames(["", ""]);
      setPair([example(local), example(incoming)]);
      setDemo(false);
      setTriDemo(true);
      setTriDirty(false);
      focus(1);
      select(0);
      reset((x) => x + 1);
      report("");
    });
  }
  function pickVersion(version: Version) {
    if (version !== "base") {
      void choose(version === "left" ? 0 : 1);
      return;
    }
    ifClean([], () =>
      perform(async () => {
        const path = await open({
          directory: false,
          multiple: false,
          title: t("选择共同基准", "Choose common base"),
        });
        if (!path) return;
        const source = await invoke<FileDoc>("read_document", { path });
        if (source.binary)
          throw Error(
            t("基准必须为文本文件。", "The base must be a text file."),
          );
        setRestored(undefined);
        setBase({ ...source, name: basename(source.path) });
        setTriDirty(false);
        reset((x) => x + 1);
      }),
    );
  }
  function triInput(s: Side): InputFile | null {
    const { file, text } = pair[s];
    return (!file.path && !text && !file.text && !snapshotNames[s]) ||
      file.binary
      ? null
      : { text, path: file.path, name: fileName(s) + (dirty(s) ? " *" : "") };
  }
  function saveReview(session: ThreeSession) {
    perform(async () => {
      const raw = JSON.stringify(session);
      if (new TextEncoder().encode(raw).length > 32 * 1024 * 1024)
        throw Error("SESSION_LARGE");
      parseSession(raw);
      const path = await save({
        title: t("新建三方会话", "Create three-way session"),
        defaultPath: "review.dpane",
        filters: [{ name: "DeltaPane", extensions: ["dpane", "dforge"] }],
      });
      if (!path) return;
      if (!/\.(?:dpane|dforge)$/i.test(path)) throw Error("SESSION_EXTENSION");
      if ((await invoke<string | null>("fingerprint", { path })) !== null)
        throw Error("FILE_EXISTS");
      ask({
        title: t("保存三方会话？", "Save three-way session?"),
        body: (
          <>
            <p className="review-path">
              <bdi>{path}</bdi>
            </p>
            <p>
              {t(
                "文件含三份完整原文和所有草稿、决策，均为明文。请将它保存在可信位置。",
                "This file contains all three source texts, drafts and decisions in plain text. Choose a trusted location.",
              )}
            </p>
            <p>
              {t(
                "仅新建会话，不改动原文件。恢复时每项决策都需再次确认。",
                "Creates a new session and leaves all originals untouched. Confirm each decision again on restore.",
              )}
            </p>
          </>
        ),
        action: t("确认新建", "Create session"),
        run: () =>
          perform(async () => {
            await invoke("save_review", { path, raw, confirmed: true });
            notify({ kind: "session", file: basename(path) });
          }),
      });
    });
  }
  function openReview(selectedPath?: string) {
    perform(async () => {
      const path =
        selectedPath ??
        (await open({
          title: t("恢复三方会话", "Restore three-way session"),
          multiple: false,
          directory: false,
          filters: [{ name: "DeltaPane", extensions: ["dpane", "dforge"] }],
        }));
      if (!path) return;
      const session = parseSession(
        await invoke<string>("read_review", { path }),
      );
      const { base, left, right } = session.inputs;
      const plan = await invoke<Plan>("compare_three", {
        base: base.text,
        left: left.text,
        right: right.text,
      });
      validateSession(session, plan);
      const n = session.decisions.length;
      ask({
        title: t("恢复三方会话？", "Restore three-way session?"),
        body: (
          <>
            <p className="review-path">
              <bdi>{path}</bdi>
            </p>
            <dl className="review-files">
              {[base, left, right].map((f, i) => (
                <div key={i}>
                  <dt>{[t("基准", "Base"), label(0), label(1)][i]}</dt>
                  <dd>
                    <bdi>{f.name}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p>
              {t(
                "恢复为独立副本，不关联原路径。",
                "Restores detached copies without original paths. ",
              )}
              {formatCount(locale, n, messages[locale].drafts)}
            </p>
          </>
        ),
        action: t("恢复到副本", "Restore copies"),
        run: () =>
          ifClean(sides, () => {
            const copy = (text: string) =>
              buffer({
                ...buffer().file,
                text,
                size: new TextEncoder().encode(text).length,
              });
            setBase({ ...base, path: "" });
            setPair([copy(left.text), copy(right.text)]);
            setSnapshotNames([left.name, right.name]);
            setRestored(session);
            setMode("three");
            setTriDirty(false);
            setDemo(false);
            setTriDemo(false);
            setPrefs(false);
            focus(session.target);
            reset((x) => x + 1);
            select(0);
            position([1, 1]);
            notify(undefined);
          }),
      });
    });
  }
  function applyThree(s: Side, result: string) {
    if (pair[s].file.binary) return;
    if (base?.path && pair[s].file.path === base.path) {
      report(
        t(
          "目标与共同基准是同一文件，请选择另一侧。",
          "The destination is the base file. Select the other side.",
        ),
      );
      return;
    }
    const target = pair[s].text;
    ask({
      title:
        t("三方合并预览", "Three-way merge preview") + " · " + routeLabel(s),
      action: t("确认合并", "Apply merge"),
      body: (
        <>
          <p>
            {t("目标编辑区", "Target buffer")} ·{" "}
            {pair[s].file.path || routeLabel(s)}
          </p>
          <div className="preview-grid">
            <div>
              <b>{t("当前内容", "Before")}</b>
              <pre className="before" tabIndex={0}>
                {showEol(target, t("（无内容）", "(empty)"))}
              </pre>
            </div>
            <div>
              <b>{t("合并结果", "Result")}</b>
              <pre className="after" tabIndex={0}>
                {showEol(result, t("（无内容）", "(empty)"))}
              </pre>
            </div>
          </div>
          <p>
            {t(
              "只更新所选编辑区，可撤销。基准文件和磁盘内容保持不变。",
              "Updates only the selected editor. You can undo this. The base and files on disk stay unchanged.",
            )}
          </p>
        </>
      ),
      run: () => {
        update(s, (b) => edit(b, result));
        setTriDirty(false);
        setRestored(undefined);
        setMode("text");
        select(0);
        notify({ kind: "three" });
      },
    });
  }
  function reread(s: Side, encoding: string) {
    const path = pair[s].file.path;
    if (!path) return;
    load(
      s === 0 ? [path, undefined] : [undefined, path],
      false,
      undefined,
      encoding,
    );
  }
  function saveSide(s: Side, as = false) {
    const current = pair[s],
      file = current.file;
    if (file.binary || inFlight.current) return;
    perform(async () => {
      const path =
        (!as && file.path) ||
        (await save({
          defaultPath:
            file.path ||
            (snapshotNames[s]
              ? "merge-result" +
                (snapshotNames[s].match(/\.[a-zA-Z0-9]{1,12}$/)?.[0] || ".txt")
              : basename(fileName(s)) + (demo || triDemo ? "" : ".txt")),
        }));
      if (!path) return;
      const same = path === file.path;
      const other = pair[1 - s].file;
      if (!same && path === other.path)
        throw Error(
          t(
            "目标正在另一侧打开，请改用合并或另选文件。",
            "Target open on the opposite side. Merge or choose another file.",
          ),
        );
      const hash = same
        ? file.hash
        : await invoke<string | null>("fingerprint", { path });
      const encoding = as && !same ? "UTF-8" : file.encoding;
      const overwrite = hash !== null;
      ask({
        title: overwrite
          ? t("确认覆盖文件？", "Overwrite file?")
          : t("保存新文件？", "Save a new file?"),
        body: (
          <>
            <p>
              {label(s)} · {encoding}
            </p>
            <code className="filename">{path}</code>
            <p>
              {overwrite
                ? t(
                    "将用当前编辑区的完整内容替换此文件。",
                    "The entire editor buffer will replace this file.",
                  )
                : t(
                    "将在此路径创建新文件。",
                    "A new file will be created at this path.",
                  )}
            </p>
          </>
        ),
        action: overwrite
          ? t("确认覆盖", "Overwrite")
          : t("保存文件", "Save file"),
        warning: overwrite,
        run: () =>
          perform(async () => {
            const saved = await invoke<FileDoc>("save_document", {
              path,
              text: current.text,
              encoding,
              expectedHash: hash,
              confirmed: true,
            });
            update(s, (b) => ({ ...b, file: saved, hasSource: true }));
            notify({ kind: "saved", file: basename(path) });
          }),
      });
    });
  }
  function textSummary() {
    if (waitingFor === 0) return t("等待左侧内容", "Waiting for left input");
    if (waitingFor === 1) return t("等待右侧内容", "Waiting for right input");
    if (!native) return t("请在桌面应用内运行", "Use the desktop app");
    if (empty) return t("新建比较", "New comparison");
    if (diffErr) return t("比较失败", "Comparison failed");
    if (!diff) return t("正在比较…", "Comparing…");
    return (
      changeCount ||
      t("当前规则下内容一致", "No differences with these options")
    );
  }
  function navigate(by: number) {
    if (!count) return;
    select((index + by + count) % count);
    setJump((x) => x + 1);
  }
  function merge(i: number, to: Side) {
    const h = diff?.hunks[i];
    if (!h || inFlight.current) return;
    select(i);
    const [left, right] = pair;
    const target = pair[to];
    perform(async () => {
      const text = await invoke<string>("preview_merge", {
        left: left.text,
        right: right.text,
        options: comparisonOptions,
        index: i,
        toRight: to === 1,
      });
      const [start, len] = range(h, to);
      const [old, after] = previewLines(target.text, text, start, len);
      const missing = t("（无内容）", "(empty)");
      const dest =
        to === 1
          ? t("合并到右侧", "Merge right")
          : t("合并到左侧", "Merge left");
      ask({
        title: t("合并预览", "Merge preview") + " · " + dest,
        action: t("确认合并", "Apply merge"),
        body: (
          <>
            <p className="merge-route">
              <span>{routeLabel(to === 0 ? 1 : 0)}</span>
              <ArrowRight size={16} />
              <span>{routeLabel(to)}</span>
            </p>
            {options.ignoreComments && (
              <p>
                {t(
                  "按原文整行合并，包含行内注释。",
                  "Whole lines are copied, including inline comments.",
                )}
              </p>
            )}
            <div className="preview-grid">
              <div>
                <b>
                  {t("当前内容", "Before")} ·{" "}
                  {len
                    ? zh
                      ? "第 " + (start + 1) + " 行起"
                      : "From line " + (start + 1)
                    : t("插入", "Insert")}
                </b>
                <pre className="before">{showEol(old, missing)}</pre>
              </div>
              <div>
                <b>{t("合并后", "After")}</b>
                <pre className="after">{showEol(after, missing)}</pre>
              </div>
            </div>
            <p>
              {t(
                "仅修改目标编辑区。保存前不会改写磁盘文件。",
                "Only the target buffer changes. The file stays untouched until you save.",
              )}
            </p>
          </>
        ),
        run: () => {
          update(to, (b) => edit(b, text));
          select(Math.max(0, Math.min(i, count - 2)));
          notify({ kind: "merged" });
        },
      });
    });
  }
  function changeMode(m: Mode) {
    if (
      m === mode ||
      busy ||
      question ||
      document.querySelector("dialog[open]")
    )
      return;
    ifClean([], () => {
      if (m === "directory") setDirectoryOpened(true);
      if (m === "session" && !sessionPaths.some(Boolean))
        setSessionPaths([pair[0].file.path, pair[1].file.path]);
      setRestored(undefined);
      setMode(m);
      setTriDirty(false);
      report("");
      setPrefs(false);
    });
  }
  function history(op: "undo" | "redo") {
    update(side, (b) => step(b, op));
    report("");
  }
  const hint = useHints();
  const regular = mode === "text" || mode === "json";
  function cycle(back: boolean) {
    const regions = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".brand + nav button[aria-pressed=true], .toolbar button:first-of-type, .cm-content, [data-testid=find-query], .tri-queue, .tri-editor, [data-array-key], .json-list, .df-paths input, .df-filters input[type=search], .df-dir-view, [data-testid=session-input], .session-scroll, footer button[aria-pressed=true]",
      ),
    ).filter((el) => el.getClientRects().length && !el.matches(":disabled"));
    const i = regions.indexOf(document.activeElement as HTMLElement);
    regions[
      i < 0 && back
        ? regions.length - 1
        : (i + (back ? -1 : 1) + regions.length) % regions.length
    ]?.focus();
  }
  useCommands({
    nextRegion: () => cycle(false),
    prevRegion: () => cycle(true),
    text: () => changeMode("text"),
    directory: () => changeMode("directory"),
    json: () => changeMode("json"),
    three: () => changeMode("three"),
    session: () => changeMode("session"),
    ...(regular && {
      open: () => void choose(openTarget, true),
      save: !binary && dirty(side) && (() => saveSide(side)),
      saveAs: !binary && (() => saveSide(side, true)),
      undo: !binary && !!active.undo.length && (() => history("undo")),
      redo: !binary && !!active.redo.length && (() => history("redo")),
    }),
    ...(textMode &&
      !binary && {
        find: () => setFindRequest({ replace: false }),
        replace: () => setFindRequest({ replace: true }),
        nextDiff: !!count && (() => navigate(1)),
        prevDiff: !!count && (() => navigate(-1)),
        mergeLeft: !!count && (() => merge(index, 0)),
        mergeRight: !!count && (() => merge(index, 1)),
        sync: () => setSync(!sync),
      }),
  });
  ops.current = {
    drop: (paths, s) => {
      if (
        question ||
        busy ||
        document.querySelector("dialog[open]") ||
        mode === "directory" ||
        !paths.length
      )
        return;
      if (special(mode) && paths.length <= 2) {
        setFormatPaths((old) =>
          paths.length === 2
            ? [paths[0], paths[1]]
            : s
              ? [old[0], paths[0]]
              : [paths[0], old[1]],
        );
      } else if (mode === "session" && paths.length <= 2) {
        setSessionPaths((old) =>
          paths.length === 2
            ? [paths[0], paths[1]]
            : s === 0
              ? [paths[0], old[1]]
              : [old[0], paths[0]],
        );
      } else loadPaths(paths, s);
    },
    key: (e) => {
      if (
        !selectedTab ||
        e.defaultPrevented ||
        question ||
        busy ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      const editable =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement;
      if (e.key !== "Escape") return;
      if (prefs) closePrefs();
      else if (!editable) report("");
      else return;
      e.preventDefault();
    },
  };
  useEffect(() => {
    setInitializing(false);
    if (seed.sample === "text") return samples();
    if (seed.sample === "three") return useThreeSamples();
    if (
      seed.copies ||
      special(seed.mode) ||
      seed.mode === "session" ||
      seed.mode === "directory" ||
      !seed.paths.some(Boolean)
    )
      return;
    if (
      seed.mode === "text" &&
      seed.paths.filter(Boolean).length === 1 &&
      /\.(?:dpane|dforge)$/i.test(seed.paths.find(Boolean)!)
    )
      openReview(seed.paths.find(Boolean));
    else load([seed.paths[0] || null, seed.paths[1] || null], false, seed.base);
  }, []);
  useEffect(() => {
    if (!selectedTab) return;
    const key = (e: KeyboardEvent) => ops.current.key(e);
    const drop = (e: Event) => {
      const { paths, side } = (e as CustomEvent).detail;
      ops.current.drop(paths, side);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("df-drop", drop);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("df-drop", drop);
    };
  }, [selectedTab]);
  const footer = (
    <footer>
      {sides.map((s) => (
        <button key={s} aria-pressed={s === side} onClick={() => focus(s)}>
          {label(s)}
          {" · "}
          {pair[s].file.encoding}
          {" · "}
          {endings[s] === "Mixed" ? t("混合", "Mixed") : endings[s]}
          {dirty(s) ? " *" : ""}
        </button>
      ))}
      {active.file.path && (
        <label className="encoding">
          {t("重读", "Reload")}
          <select
            data-testid="encoding"
            aria-label={t(
              "以指定编码重读所选侧",
              "Reopen selected side with encoding",
            )}
            value=""
            onChange={(e) => reread(side, e.target.value)}
          >
            <option disabled value="">
              {t("选择编码", "Encoding")}
            </option>
            {encodingChoices.map((e) => (
              <option value={e} key={e}>
                {e === "auto" ? t("自动识别", "Auto") : e}
              </option>
            ))}
          </select>
        </label>
      )}
      <span className="push" role="status">
        {busy
          ? t("处理中…", "Working…")
          : status || (demo || triDemo ? t("示例文件", "Examples") : "")}
      </span>
      {textMode && !binary && (
        <span>
          {zh
            ? "第 " + cursor[0] + " 行，第 " + cursor[1] + " 列"
            : "Ln " + cursor[0] + ", Col " + cursor[1]}
        </span>
      )}
    </footer>
  );
  return (
    <div className="app">
      <header className="app-header" inert={busy}>
        <strong className="brand">
          <img src={mark} width="28" height="28" alt="" draggable={false} />
          DeltaPane
        </strong>
        <nav aria-label={t("比较模式", "Comparison mode")}>
          {modes.map((m) => (
            <button
              data-testid={"mode-" + m}
              key={m}
              title={hint(m, modeLabel[m])}
              aria-pressed={m === mode}
              onClick={() => changeMode(m)}
            >
              {modeLabel[m]}
            </button>
          ))}
        </nav>
        <div className="push utility">
          <Tool
            id="keys"
            icon={Keyboard}
            iconOnly
            label={t("键盘快捷键", "Keyboard shortcuts")}
            action={onShortcuts}
            shortcut={hint("shortcuts")}
          />
          <Tool
            id="language"
            shortcut={hint("language")}
            icon={Languages}
            iconOnly
            label={t("切换到英文 · English", "Switch to 简体中文")}
            action={() => language(!zh)}
          />
          <Tool
            id="theme"
            shortcut={hint("theme")}
            icon={dark ? Sun : Moon}
            iconOnly
            label={
              dark ? t("浅色主题", "Light theme") : t("深色主题", "Dark theme")
            }
            action={() => theme(!dark)}
          />
          {textMode && (
            <Tool
              id="options"
              icon={SlidersHorizontal}
              label={t("比较选项", "Compare options")}
              expanded={prefs}
              action={prefs ? closePrefs : showPrefs}
            />
          )}
        </div>
        {prefs && (
          <>
            <div className="shade" onClick={closePrefs} />
            <div
              className="prefs"
              ref={prefsPanel}
              role="group"
              aria-label={t("比较选项", "Compare options")}
              onBlur={(e) => {
                if (
                  e.relatedTarget &&
                  !e.currentTarget.contains(e.relatedTarget)
                )
                  setPrefs(false);
              }}
            >
              {(
                [
                  [
                    "ignoreWhitespace",
                    "ignore-whitespace",
                    t("忽略空白", "Ignore whitespace"),
                  ],
                  [
                    "ignoreEol",
                    "ignore-eol",
                    t("忽略换行符", "Ignore line endings"),
                  ],
                  ["ignoreCase", "ignore-case", t("忽略大小写", "Ignore case")],
                  [
                    "ignoreBlank",
                    "ignore-blank",
                    t("忽略空行", "Ignore blank lines"),
                  ],
                  [
                    "ignoreComments",
                    "ignore-comments",
                    t("忽略注释", "Ignore comments"),
                  ],
                ] as const
              ).map(([k, id, name]) => (
                <label key={k}>
                  <input
                    data-testid={id}
                    type="checkbox"
                    checked={!!options[k]}
                    onChange={() => {
                      setOptions({ ...options, [k]: !options[k] });
                      select(0);
                    }}
                  />
                  {name}
                </label>
              ))}
              {options.ignoreComments && (
                <select
                  data-testid="comment-style"
                  aria-label={t("注释格式", "Comment syntax")}
                  value={options.commentStyle || "slash"}
                  onChange={(e) => {
                    setOptions({
                      ...options,
                      commentStyle: e.target.value as Options["commentStyle"],
                    });
                    select(0);
                  }}
                >
                  <option value="slash">{"C# · JS · Rust　//　/* */"}</option>
                  <option value="hash">{"Python · YAML　#"}</option>
                  <option value="sql">{"SQL　--　/* */"}</option>
                  <option value="xml">{"XML　<!-- -->"}</option>
                </select>
              )}
              <label className="ignore-pattern">
                {t("忽略匹配正则表达式的整行", "Ignore lines matching regex")}
                <input
                  data-testid="ignore-pattern"
                  type="text"
                  spellCheck={false}
                  maxLength={1024}
                  placeholder={t("例如 ^DEBUG ", "Example ^DEBUG ")}
                  value={options.ignorePattern ?? ""}
                  onChange={(e) => {
                    setOptions({ ...options, ignorePattern: e.target.value });
                    select(0);
                  }}
                />
              </label>
              {diffErr && <small role="alert">{explain(diffErr, zh)}</small>}
              <div className="prefs-actions">
                <button
                  data-testid="reset-rules"
                  onClick={() => {
                    setOptions({ ignoreEol: false, ignoreWhitespace: false });
                    select(0);
                  }}
                >
                  {t("重置", "Reset")}
                </button>
                <button onClick={closePrefs}>
                  <Check />
                  {t("完成", "Done")}
                </button>
              </div>
            </div>
          </>
        )}
      </header>
      {strip}
      {selectedTab && (mode === "text" || mode === "json") && (
        <DiskAlert
          zh={zh}
          onChange={setExternal}
          files={[pair[0].file, pair[1].file]}
          reload={(s) => {
            if (!busy)
              load(
                s
                  ? [undefined, pair[s].file.path]
                  : [pair[s].file.path, undefined],
                false,
                undefined,
                explicitDecode.current.get(pair[s].file),
              );
          }}
        />
      )}
      {special(mode) && (
        <div className="workspace">
          <FormatsView
            zh={zh}
            paths={formatPaths}
            kind={mode}
            onPaths={setFormatPaths}
            active={selectedTab}
          />
        </div>
      )}
      {mode === "three" && status && (
        <div role="status" className="review-notice">
          {status}
        </div>
      )}
      {errorText && (
        <div className="error" data-testid="error" role="alert">
          <CircleAlert />
          {errorText}
          <button
            onClick={() => report("")}
            className="icon push"
            aria-label={t("关闭", "Close")}
          >
            <X />
          </button>
        </div>
      )}
      {directoryOpened && (
        <div className="workspace" hidden={mode !== "directory"}>
          <Directory
            zh={zh}
            initial={dirSaved}
            acceptingDrops={selectedTab && mode === "directory"}
            onCompared={setDirSaved}
            onOpen={(l, r) => {
              const kind = detectFormat([l, r].filter((x): x is string => !!x));
              if (kind) addTab({ mode: kind, paths: [l || "", r || ""] });
              else load([l, r], true);
            }}
          />
        </div>
      )}
      {mode === "three" && (
        <div className="workspace" inert={busy}>
          <ThreeView
            active={selectedTab}
            key={epoch}
            zh={zh}
            inputs={{ base, left: triInput(0), right: triInput(1) }}
            pick={pickVersion}
            samples={useThreeSamples}
            onDirty={setTriDirty}
            apply={applyThree}
            restored={restored}
            saveSession={saveReview}
            openSession={() => openReview()}
          />
        </div>
      )}
      {mode === "session" && (
        <div className="workspace">
          <SessionView
            initialHex={
              binary &&
              pair.some(
                (b, s) => b.file.binary && b.file.path === sessionPaths[s],
              )
            }
            en={!zh}
            paths={sessionPaths}
            onPaths={setSessionPaths}
          />
        </div>
      )}
      {(textMode || mode === "json") && (
        <div
          className={
            textMode && !binary && !missing.length
              ? "workspace paired-text"
              : "workspace"
          }
          inert={busy}
        >
          <div className="toolbar file-tools">
            <Tool
              id="open"
              icon={FolderOpen}
              label={t("打开文件", "Open files")}
              action={() => void choose(openTarget, true)}
              shortcut={hint("open")}
            />
            <Tool
              id="save"
              icon={Save}
              label={t("保存", "Save")}
              action={() => saveSide(side)}
              shortcut={hint("save")}
              disabled={binary || !dirty(side)}
            />
            <Tool
              id="save-as"
              icon={SaveAll}
              label={t("另存为", "Save As")}
              action={() => saveSide(side, true)}
              shortcut={hint("saveAs")}
              disabled={binary}
            />
            <Tool
              id="new"
              icon={FilePlus2}
              iconOnly
              label={t("新建空白比较", "New blank comparison")}
              action={() => load([null, null])}
            />
            {mode === "json" && !binary && (
              <>
                <i />
                <Tool
                  id="undo"
                  icon={Undo2}
                  iconOnly
                  label={t("撤销", "Undo")}
                  disabled={!active.undo.length}
                  action={() => history("undo")}
                  shortcut={hint("undo")}
                />
                <Tool
                  id="redo"
                  icon={Redo2}
                  iconOnly
                  label={t("重做", "Redo")}
                  disabled={!active.redo.length}
                  action={() => history("redo")}
                  shortcut={hint("redo")}
                />
              </>
            )}
            {textMode && !binary && (
              <>
                <i />
                <Tool
                  id="find"
                  icon={Search}
                  iconOnly
                  label={t("查找与替换", "Find and replace")}
                  action={() => setFindRequest({ replace: false })}
                  shortcut={hint("find")}
                />
                <Tool
                  id="prev"
                  icon={ArrowUp}
                  label={t("上一处", "Previous")}
                  disabled={!count}
                  shortcut={hint("prevDiff")}
                  action={() => navigate(-1)}
                />
                <b
                  data-testid="count"
                  className={count ? "has-changes" : ""}
                  style={
                    count > 9
                      ? { minWidth: String(count).length * 2 + 2.5 + "ch" }
                      : undefined
                  }
                >
                  {!diff ? "—" : `${count ? index + 1 : 0} / ${count}`}
                </b>
                <Tool
                  id="next"
                  icon={ArrowDown}
                  label={t("下一处", "Next")}
                  disabled={!count}
                  shortcut={hint("nextDiff")}
                  action={() => navigate(1)}
                />
                <i />
                <Tool
                  id="merge-left"
                  icon={ArrowLeft}
                  label={t("合并到左侧", "Merge left")}
                  disabled={!count}
                  shortcut={hint("mergeLeft")}
                  action={() => merge(index, 0)}
                />
                <Tool
                  id="merge-right"
                  icon={ArrowRight}
                  label={t("合并到右侧", "Merge right")}
                  disabled={!count}
                  shortcut={hint("mergeRight")}
                  action={() => merge(index, 1)}
                />
                <i />
                <Tool
                  id="undo"
                  icon={Undo2}
                  iconOnly
                  label={t("撤销", "Undo")}
                  disabled={!active.undo.length}
                  action={() => history("undo")}
                  shortcut={hint("undo")}
                />
                <Tool
                  id="redo"
                  icon={Redo2}
                  iconOnly
                  label={t("重做", "Redo")}
                  disabled={!active.redo.length}
                  action={() => history("redo")}
                  shortcut={hint("redo")}
                />
                <div className="push" />
                <Tool
                  id="sync"
                  shortcut={hint("sync")}
                  icon={sync ? Link2 : Link2Off}
                  label={t("同步滚动", "Sync scroll")}
                  pressed={sync}
                  action={() => setSync(!sync)}
                />
              </>
            )}
            {empty && (!textMode || binary) && (
              <button className="push" onClick={samples}>
                <FlaskConical />
                {t("打开示例", "Open examples")}
              </button>
            )}
          </div>
          <div className="paths file-paths">
            {sides.map((s) => {
              const name = fileName(s),
                path = pair[s].file.path;
              const extension = name.match(/\.[a-z\d]{1,10}$/i)?.[0];
              return (
                <div key={s} className={s === side ? "active-file" : ""}>
                  <button
                    className="filename-select"
                    title={path || label(s)}
                    aria-pressed={s === side}
                    aria-description={label(s)}
                    onClick={() => focus(s)}
                  >
                    <FileCode2 />
                    <b>
                      {extension && extension !== name ? (
                        <>
                          <span>{name.slice(0, -extension.length)}</span>
                          {extension}
                        </>
                      ) : (
                        name
                      )}
                    </b>
                    {dirty(s) && (
                      <span
                        role="img"
                        className="file-dirty"
                        aria-label={t("未保存", "Unsaved")}
                      >
                        *
                      </span>
                    )}
                    <small>
                      <bdi dir="ltr">
                        {path
                          ? shortDirectory(path)
                          : demo
                            ? t("示例", "Example")
                            : label(s)}
                      </bdi>
                    </small>
                  </button>
                  <Tool
                    id={"open-" + s}
                    icon={FolderOpen}
                    iconOnly
                    label={
                      s === 0
                        ? t("打开左侧文件", "Open left file")
                        : t("打开右侧文件", "Open right file")
                    }
                    action={() => void choose(s)}
                  />
                  {hasInput(pair[s]) && (
                    <Tool
                      id={"clear-" + s}
                      icon={X}
                      iconOnly
                      label={t("关闭", "Close ") + label(s)}
                      action={() =>
                        load(s === 0 ? [null, undefined] : [undefined, null])
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
          {binary ? (
            <div className="binary">
              <div className="summary">
                <b>
                  {pair[0].file.hash === pair[1].file.hash
                    ? t("内容一致", "Identical bytes")
                    : pair.every((b) => b.file.path)
                      ? t("内容不同", "Different bytes")
                      : t("请选择另一侧文件", "Choose the other file")}
                </b>
                {t("二进制比较 · 只读", "Binary comparison · Read only")}
                <button
                  className="push primary"
                  data-testid="binary-hex"
                  onClick={() => {
                    setSessionPaths([pair[0].file.path, pair[1].file.path]);
                    setMode("session");
                  }}
                >
                  {t("查看十六进制", "Open Hex")}
                </button>
              </div>
              <div className="byte-cols">
                {pair.map((b, s) => (
                  <div key={s}>
                    <FileDigit />
                    <b>{b.file.path ? fileName(s as Side) : "—"}</b>
                    {b.file.path && (
                      <>
                        <span>
                          {prettyBytes(b.file.size)} · {b.file.encoding}
                        </span>
                        <small>BLAKE3</small>
                        <code>{b.file.hash}</code>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : textMode ? (
            <>
              <div className="summary text-summary">
                <b role="status">
                  {diff && !count && <CircleCheck aria-hidden="true" />}
                  {textSummary()}
                </b>
                {empty && (
                  <button className="sample" onClick={samples}>
                    <FlaskConical />
                    {t("打开示例", "Open examples")}
                  </button>
                )}
                {stats.changed > 0 && (
                  <span className="stat">
                    <Pencil aria-hidden="true" />
                    {zh
                      ? "修改 " + quantities.format(stats.changed) + " 处"
                      : quantities.format(stats.changed) + " modified"}
                  </span>
                )}
                {stats.plus > 0 && (
                  <span className="stat added">
                    <CirclePlus aria-hidden="true" />
                    {zh
                      ? "新增 " + quantities.format(stats.plus) + " 处"
                      : quantities.format(stats.plus) + " added"}
                  </span>
                )}
                {stats.minus > 0 && (
                  <span className="stat deleted">
                    <CircleMinus aria-hidden="true" />
                    {zh
                      ? "删除 " + quantities.format(stats.minus) + " 处"
                      : quantities.format(stats.minus) + " deleted"}
                  </span>
                )}
                {diff?.inlineTruncated && (
                  <span className="inline-limit" title={inlineLimit}>
                    {inlineLimit}
                  </span>
                )}
                <div className="code-tools push" ref={setToolHost} />
                <button
                  className="rules"
                  aria-expanded={prefs}
                  onClick={showPrefs}
                >
                  {options.ignoreCase ||
                  options.ignoreBlank ||
                  options.ignoreComments ||
                  options.ignorePattern ? (
                    t("自定义规则", "Custom rules") +
                    " · " +
                    [
                      options.ignoreCase,
                      options.ignoreBlank,
                      options.ignoreComments,
                      options.ignorePattern,
                      options.ignoreWhitespace,
                      options.ignoreEol,
                    ].filter(Boolean).length
                  ) : (
                    <>
                      {options.ignoreWhitespace
                        ? t("忽略空白", "Ignore spaces")
                        : t("区分空白", "Match spaces")}
                      {" · "}
                      {options.ignoreEol
                        ? t("忽略换行符", "Ignore EOL")
                        : t("区分换行符", "Match EOL")}
                    </>
                  )}
                  <ChevronDown aria-hidden="true" />
                </button>
                {diff && (
                  <ReportButton
                    compact
                    zh={zh}
                    build={() =>
                      textAudit(
                        diff,
                        pair[0].text,
                        pair[1].text,
                        [leftPath, rightPath],
                        zh,
                        options,
                      )
                    }
                  />
                )}
              </div>
              <div className="edit-stage">
                <Editors
                  toolHost={toolHost}
                  options={options}
                  anchors={anchors}
                  onAlign={(anchors) => {
                    setComparison((old) => ({ ...old, anchors }));
                    select(0);
                  }}
                  onSelectionMerge={(s, text) => {
                    update(s, (b) => edit(b, text));
                    notify({ kind: "merged" });
                  }}
                  side={side}
                  active={selectedTab}
                  findRequest={findRequest}
                  onNavigate={(n) => {
                    select(n);
                    setJump((x) => x + 1);
                  }}
                  key={epoch}
                  texts={[pair[0].text, pair[1].text]}
                  paths={
                    sides.map((s) => pair[s].file.path || fileName(s)) as [
                      string,
                      string,
                    ]
                  }
                  diff={diff}
                  selected={index}
                  jump={jump}
                  sync={sync}
                  dark={dark}
                  zh={zh}
                  onChange={(s, text, hint) =>
                    update(s, (b) => edit(b, text, hint))
                  }
                  onCursor={(s, l, c) => {
                    focus(s);
                    position([l, c]);
                  }}
                  onSelect={select}
                  onMerge={merge}
                />
                {missing.length > 0 && (
                  <div className={empty ? "open-pair blank" : "open-pair"}>
                    {missing.map((s) => (
                      <button
                        className="open-pane"
                        key={s}
                        style={{ gridColumn: s + 1 }}
                        onClick={() => void choose(s)}
                      >
                        <FolderOpen />
                        <b>
                          {s === 0
                            ? t("打开左侧文件", "Open left file")
                            : t("打开右侧文件", "Open right file")}
                        </b>
                        <span>
                          {t(
                            "也可拖入文件或粘贴文本",
                            "Or drop a file or paste text here",
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <JsonView
              zh={zh}
              missingInputs={missing}
              left={pair[0].text}
              right={pair[1].text}
              ask={ask}
              perform={perform}
              routeLabel={routeLabel}
              apply={(to, text) => {
                update(to, (b) => edit(b, text));
                notify({ kind: "merged" });
              }}
            />
          )}
          {footer}
        </div>
      )}
      {question && <Dialog q={question} zh={zh} close={() => ask(undefined)} />}
    </div>
  );
}
