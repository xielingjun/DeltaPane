import { useCommands, useHints } from "./commands";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  Binary,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CornerDownRight,
  FileText,
  Search,
  FileOutput,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Square,
  X,
} from "lucide-react";
import { SessionExport } from "./SessionExport";
import "./session.css";

export const encodingChoices = [
  "auto",
  "UTF-8",
  "GB18030",
  "UTF-16LE",
  "UTF-16BE",
] as const;
type Paths = [string, string];
type Side = 0 | 1;
type FileInfo = {
  size: number;
  encoding: string;
  indexed: number;
  rows: number;
  lines: number;
};
type Session = {
  id: number;
  files: [FileInfo | null, FileInfo | null];
  binary: boolean;
  ready: boolean;
  alignedRows: number | null;
};
type Cell = {
  offset: number;
  line: number;
  text: string;
  eol: string;
  continued: boolean;
  wrap: boolean;
  bytes?: number[];
};
type Row = { left: Cell | null; right: Cell | null; changed: boolean };
type Find = { row: number | null; next: number | null };
type SearchResult = {
  hit: number;
  length: number;
  row: number;
  marks: [number, number, number][];
};
type Hit = SearchResult & { query: string; side: Side };
type Props = {
  en: boolean;
  paths: Paths;
  onPaths: (paths: Paths) => void;
  initialHex?: boolean;
};
const sides = [0, 1] as const;
const PAGE = 96;
const step = <T,>(op: string, args: Record<string, unknown>) =>
  invoke<T>("session_action", { request: { op, ...args } });
const byte = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
const pretty = (n: number) =>
  n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KiB"
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + " MiB"
        : (n / 1073741824).toFixed(2) + " GiB";
const basename = (s: string) => s.split(/[\\/]/).at(-1);
const delay = () => new Promise<void>((done) => setTimeout(done, 0));

function displayRows(session: Session | null, hex: boolean) {
  if (!session) return 0;
  const active = session.files.filter((f): f is FileInfo => !!f);
  if (hex) return Math.max(0, ...active.map((f) => Math.ceil(f.size / 16)));
  if (session.binary) return 0;
  if (session.ready)
    return session.alignedRows ?? Math.max(0, ...active.map((f) => f.rows));
  return Math.min(
    ...active.filter((f) => f.indexed < f.size).map((f) => f.rows),
  );
}

function changedSpan(value: string, peer?: string): ReactNode {
  if (peer === undefined || peer === value) return value;
  const a = Array.from(value),
    b = Array.from(peer);
  let start = 0,
    end = a.length,
    other = b.length;
  while (start < end && start < other && a[start] === b[start]) start++;
  while (end > start && other > start && a[end - 1] === b[other - 1]) {
    end--;
    other--;
  }
  return (
    <>
      {a.slice(0, start).join("")}
      <mark>{a.slice(start, end).join("")}</mark>
      {a.slice(end).join("")}
    </>
  );
}

function Hex({
  data,
  peer,
  pinpoint,
  hits,
}: {
  data: number[];
  peer: number[] | undefined;
  pinpoint: number | null;
  hits?: [number, number];
}) {
  return (
    <>
      <span className="session-bytes">
        {data.map((n, i) =>
          peer && peer[i] !== n ? (
            <mark
              key={i}
              data-byte={i}
              className={
                pinpoint === i || (hits && hits[0] <= i && hits[1] > i)
                  ? "session-pin"
                  : ""
              }
            >
              {byte(n)}
            </mark>
          ) : (
            <span
              key={i}
              data-byte={i}
              className={
                pinpoint === i || (hits && hits[0] <= i && hits[1] > i)
                  ? "session-pin"
                  : ""
              }
            >
              {byte(n)}
            </span>
          ),
        )}
      </span>
      <span className="session-ascii">
        {data.map((n, i) => {
          const c = n >= 32 && n <= 126 ? String.fromCharCode(n) : "·";
          return peer && peer[i] !== n ? <mark key={i}>{c}</mark> : c;
        })}
      </span>
    </>
  );
}

export function SessionView({ en, paths, onPaths, initialHex = false }: Props) {
  const t = (cn: string, english: string) => (en ? english : cn);
  const sideName = (i: Side) => (i ? t("右侧", "Right") : t("左侧", "Left"));
  const [session, setSession] = useState<Session | null>(null);
  const [hex, setHex] = useState(initialHex);
  const preferHex = useRef(initialHex);
  const [pinpoint, setPinpoint] = useState<number | null>(null);
  const [encoding, setEncoding] = useState<Paths>(["auto", "auto"]);
  const [paused, setPaused] = useState(false);
  const [retry, setRetry] = useState(0);
  const [target, setTarget] = useState<Side>(0);
  const [unit, setUnit] = useState<"byte" | "line">("line");
  const [input, setInput] = useState("");
  const [start, setStart] = useState(0);
  const [selection, select] = useState<number | null>(null);
  const [data, setData] = useState<Row[]>([]);
  const [error, report] = useState("");
  const [finding, setFinding] = useState(false);
  const [searchOpen, showSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [hit, showHit] = useState<Hit>();
  const [exportOpen, showExport] = useState(false);
  const [saved, setSaved] = useState("");
  const searchInput = useRef<HTMLTextAreaElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);

  const [signal, say] = useState<
    "" | "found" | "none" | "end" | "miss" | "last" | "stopped" | number
  >("");
  const status =
    typeof signal === "number"
      ? t("正在查找", "Searching") + " · " + signal + "%"
      : {
          miss: t("未找到匹配内容", "No matches"),
          last: t(
            "已到达文件边界，按 Enter 可重新查找",
            "Reached the boundary. Press Enter to search again.",
          ),
          stopped: t("已停止查找", "Search stopped"),
          found: t("已定位差异", "Difference located"),
          none: t("未发现差异", "No differences"),
          end: t("此方向没有更多差异", "No more differences in this direction"),
          "": "",
        }[signal];
  const activeSession = useRef<number | null>(null);
  const [opening, setOpening] = useState(false);
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  const search = useRef(0);
  const root = useRef<HTMLElement>(null);
  const panes = useRef<(HTMLDivElement | null)[]>([]);
  const previousPaths = useRef<Paths>(paths);
  const id = session?.id;
  const occupied = paths.some(Boolean);
  const rows = displayRows(session, hex);
  const count = Math.max(0, Math.min(PAGE, rows - start));
  const both = session?.files.every(Boolean);
  const ready = !!session && (hex || session.ready);
  const sources = session?.files.filter((f): f is FileInfo => !!f) ?? [];
  const progress = Math.floor(
    (100 * sources.reduce((n, f) => n + f.indexed, 0)) /
      Math.max(
        1,
        sources.reduce((n, f) => n + f.size, 0),
      ),
  );
  const actualSide =
    !occupied || session?.files[target] ? target : target === 0 ? 1 : 0;
  const file = session?.files[actualSide];
  const showByte = hex || unit === "byte";
  const errors: Record<string, string> = {
    SEARCH_HEX: t(
      "请输入成对的十六进制字节，例如 4D 5A。",
      "Enter pairs of hexadecimal digits, such as 4D 5A.",
    ),
    SEARCH_LIMIT: t(
      "请输入 1 到 4096 个字节的查询内容。",
      "Enter 1 to 4,096 bytes to find.",
    ),
    FILE_CHANGED: t(
      "文件已变化，请重新载入后再比较。",
      "File changed on disk. Reload before comparing.",
    ),
    FILE_DECODE: t(
      "此区域无法按所选编码读取。请选择其他编码或切换到十六进制。",
      "Cannot decode this range. Try another encoding or Hex.",
    ),
    FILE_LINK: t(
      "请直接打开链接指向的普通文件。",
      "Open the actual file instead of a symbolic link.",
    ),
    FILE_TYPE: t("请选择普通文件。", "Choose a regular file."),
    FILE_MISSING: t(
      "文件不存在，请重新选择。",
      "File not found. Open another file.",
    ),
    FILE_LARGE: t(
      "文件过大，无法定位字节。",
      "File exceeds the supported byte offset.",
    ),
    SESSION_CLOSED: t(
      "会话已结束，请重新载入。",
      "Session closed. Reload the files.",
    ),
    SESSION_INDEX: t("完成索引后即可跳转。", "Wait for indexing to finish."),
    SESSION_PAIR: t("请打开要比较的两个文件。", "Open two files to compare."),
    FILE_BINARY: t(
      "含二进制数据，请使用十六进制视图。",
      "Use Hex for binary data.",
    ),
  };
  function stop() {
    showHit(undefined);
    setSaved("");
    search.current++;
    setFinding(false);
    say("");
  }
  function jump(row: number, byte: number | null = null) {
    setPinpoint(byte);
    setStart(Math.floor(row / PAGE) * PAGE);
    select(row);
  }
  async function choose(side?: Side) {
    try {
      const result = await open({
        directory: false,
        multiple: side === undefined,
        title: t("选择一个或两个文件", "Choose one or two files"),
      });
      if (!result) return;
      const files = Array.isArray(result) ? result : [result];
      if (files.length > 2) {
        report(t("最多打开两个文件。", "Choose up to two files."));
        return;
      }
      const next: Paths = [...paths];
      if (files.length === 2) {
        next[0] = files[0];
        next[1] = files[1];
      } else next[side ?? (!paths[0] ? 0 : !paths[1] ? 1 : target)] = files[0];
      onPaths(next);
      setRetry((n) => n + 1);
    } catch (e) {
      report(String(e));
    }
  }
  useEffect(() => {
    if (
      paths[0] !== previousPaths.current[0] ||
      paths[1] !== previousPaths.current[1]
    ) {
      const updated: Paths = [...encoding];
      for (const s of sides)
        if (paths[s] !== previousPaths.current[s]) updated[s] = "auto";
      previousPaths.current = paths;
      if (updated[0] !== encoding[0] || updated[1] !== encoding[1]) {
        setEncoding(updated);
        return;
      }
    }
    const token = ++generation.current;
    let handle: number | undefined;
    const close = (value: number) =>
      void step("close", { id: value }).catch(() => {});
    stop();
    setSession(null);
    showExport(false);
    setOpening(occupied);
    report("");
    setInput("");
    setPaused(false);
    setStart(0);
    select(null);
    setPinpoint(null);
    setData([]);
    setHex(preferHex.current);
    setUnit("line");
    if (!occupied) return;
    void step<Session>("open", { paths, encodings: encoding })
      .then((info) => {
        if (generation.current !== token) {
          close(info.id);
          return;
        }
        handle = info.id;
        activeSession.current = info.id;
        setSession(info);
        setHex(info.binary || preferHex.current);
        setOpening(false);
      })
      .catch((e) => {
        if (generation.current === token) {
          report(String(e));
          setOpening(false);
        }
      });
    return () => {
      generation.current++;
      search.current++;
      if (activeSession.current === handle) activeSession.current = null;
      if (handle !== undefined) close(handle);
    };
  }, [paths[0], paths[1], encoding, retry]);

  useEffect(() => {
    if (
      id === undefined ||
      id !== activeSession.current ||
      session?.ready ||
      paused ||
      hex ||
      session?.binary
    )
      return;
    let cancelled = false;
    async function index() {
      try {
        while (!cancelled) {
          const info = await step<Session>("index", { id });
          if (cancelled) return;
          setSession(info);
          if (info.ready) return;
          await delay();
        }
      } catch (e) {
        if (!cancelled) {
          report(String(e));
          setPaused(true);
        }
      }
    }
    void index();
    return () => {
      cancelled = true;
    };
  }, [id, session?.ready, session?.binary, hex, paused]);

  useEffect(() => {
    setData([]);
    setPending(false);
    if (id === undefined || id !== activeSession.current || count === 0) return;
    let live = true;
    setPending(true);
    void step<Row[]>("page", { id, start, count, hex })
      .then((rows) => {
        if (live) {
          setData(rows);
          setPending(false);
        }
      })
      .catch((e) => {
        if (live) {
          report(String(e));
          setPending(false);
        }
      });
    return () => {
      live = false;
    };
  }, [id, start, count, hex, session?.alignedRows]);

  useLayoutEffect(() => {
    if (!data.length) return;
    const reveal = () => {
      for (const pane of panes.current) {
        if (!pane) continue;
        const chosen = pane.querySelector<HTMLElement>(".is-selected");
        if (!chosen) {
          pane.scrollTop = 0;
          pane.scrollLeft = 0;
          continue;
        }
        const top = chosen.offsetTop;
        if (
          top < pane.scrollTop ||
          top + 26 > pane.scrollTop + pane.clientHeight
        )
          pane.scrollTop = Math.max(0, top - pane.clientHeight / 2 + 13);
        const token =
          chosen.querySelector<HTMLElement>(".session-match") ??
          chosen.querySelector("mark");
        const pin = chosen.querySelector<HTMLElement>(".session-pin");
        if (pin)
          pane.scrollLeft = Math.max(0, pin.offsetLeft - pane.clientWidth / 2);
        if (!hex)
          pane.scrollLeft = token
            ? Math.max(0, token.offsetLeft - pane.clientWidth / 2)
            : 0;
      }
    };
    reveal();
    if (selection === null) return;
    const observer = new ResizeObserver(reveal);
    for (const pane of panes.current) if (pane) observer.observe(pane);
    return () => observer.disconnect();
  }, [data, selection, hex, hit]);

  async function locate() {
    if (!ready || !file) return;
    const raw = input.trim();
    const value = Number(raw);
    const valid =
      (showByte ? /^(?:0x[\da-f]+|\d+)$/i : /^\d+$/).test(raw) &&
      Number.isSafeInteger(value);
    if (
      !valid ||
      (showByte ? value >= file.size : value < 1 || value > file.lines)
    ) {
      report(
        showByte
          ? t(
              "字节偏移从 0 开始，必须小于文件大小。",
              "Enter a byte offset from zero up to the last byte.",
            )
          : t(
              "行号超出当前文件范围。",
              "Enter a line number within the selected file.",
            ),
      );
      return;
    }
    stop();
    report("");
    const token = search.current;
    try {
      const row = hex
        ? Math.floor(value / 16)
        : await step<number>("locate", {
            id,
            side: actualSide,
            pos: showByte ? value : value - 1,
            byLine: !showByte,
          });
      if (token === search.current) jump(row, hex ? value % 16 : null);
    } catch (e) {
      if (token === search.current) report(String(e));
    }
  }

  async function find(reverse: boolean) {
    if (!ready || !both || !rows || finding) return;
    showHit(undefined);
    setSaved("");
    const token = ++search.current;
    let from =
      selection === null
        ? reverse
          ? rows - 1
          : 0
        : selection + (reverse ? -1 : 1);
    setFinding(true);
    report("");
    say("");
    try {
      while (token === search.current && from >= 0 && from < rows) {
        const result = await step<Find>("find", {
          id,
          start: from,
          reverse,
          hex,
        });
        if (token !== search.current) return;
        if (result.row !== null) {
          jump(result.row);
          say("found");
          return;
        }
        if (result.next === null) break;
        from = result.next;
        say(Math.floor((100 * (reverse ? rows - from : from)) / rows));
      }
      if (token === search.current) say(selection === null ? "none" : "end");
    } catch (e) {
      if (token === search.current) report(String(e));
    } finally {
      if (token === search.current) setFinding(false);
    }
  }

  function toggleQuery(show: boolean) {
    showSearch(show);
    if (show)
      requestAnimationFrame(() => {
        searchInput.current?.focus();
        searchInput.current?.select();
      });
    else {
      stop();
      report("");
      searchButton.current?.focus();
    }
  }
  function interrupt() {
    stop();
    say("stopped");
  }
  async function queryFile(reverse: boolean) {
    if (!ready || !file || !query || finding) return;
    const matched = hit && hit.query === query && hit.side === actualSide;
    const token = ++search.current;
    let from: number | null = matched ? hit.hit + (reverse ? -1 : 1) : null;
    report("");
    showHit(undefined);
    setSaved("");
    say("");
    setFinding(true);
    try {
      while (token === search.current && (from === null || from >= 0)) {
        const result: SearchResult | { hit: null; next: number | null } =
          await step("search", {
            id,
            side: actualSide,
            query,
            hex,
            reverse,
            from,
          });
        if (token !== search.current) return;
        if (result.hit !== null) {
          showHit({ ...result, query, side: actualSide });
          jump(result.row, hex ? result.hit % 16 : null);
          say("");
          return;
        }
        if (result.next === null) break;
        from = result.next;
        say(
          Math.floor(
            (100 * (reverse ? file.size - from : from)) /
              Math.max(file.size, 1),
          ),
        );
      }
      if (token === search.current) say(matched ? "last" : "miss");
    } catch (e) {
      if (token === search.current) report(String(e));
    } finally {
      if (token === search.current) setFinding(false);
    }
  }
  function view(next: boolean) {
    if (next === hex) return;
    stop();
    setHex(next);
    setQuery("");
    preferHex.current = next;
    setStart(0);
    select(null);
    setPinpoint(null);
    setInput("");
    report("");
  }
  function page(direction: number) {
    const row = start + direction * PAGE;
    if (row < 0 || row >= rows) return;
    if (!hit || finding) stop();
    report("");
    jump(row);
  }
  const hint = useHints();
  const canNavigate = !!(ready && both && rows && !finding);
  useCommands({
    open: () => void choose(),
    find: () => toggleQuery(true),
    nextDiff: canNavigate && (() => void find(false)),
    prevDiff: canNavigate && (() => void find(true)),
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !root.current?.getClientRects().length ||
        (e.defaultPrevented && e.key !== "Escape") ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "Escape" && searchOpen && !finding) {
        toggleQuery(false);
        return;
      }
      if (e.key === "Escape" && finding) {
        interrupt();
        return;
      }
      if (
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        !rows
      )
        return;
      if (e.key === "PageUp" || e.key === "PageDown") {
        e.preventDefault();
        page(e.key === "PageUp" ? -1 : 1);
      }
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        stop();
        jump(e.key === "Home" ? 0 : rows - 1);
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        stop();
        jump(
          Math.max(
            0,
            Math.min(
              rows - 1,
              (selection ?? start) + (e.key === "ArrowUp" ? -1 : 1),
            ),
          ),
        );
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const queryLabel = t("查找", "Find");
  const exportLabel = t("导出", "Export");
  const openLabel = t("打开文件", "Open files");
  const prev = t("上一处差异", "Previous difference");
  const next = t("下一处差异", "Next difference");
  const textLabel = t("文本", "Text");
  const hexLabel = t("十六进制", "Hex");
  const reload = t("从磁盘重新载入", "Reload from disk");
  const changePage = (back: boolean) =>
    t(back ? "上一页" : "下一页", back ? "Previous page" : "Next page");
  const rangeLabel = t("当前分段范围", "Current row range");
  const shown = error ? (errors[error] ?? error) : "";
  const countText = rows
    ? (start + 1).toLocaleString() +
      "–" +
      (start + count).toLocaleString() +
      " / " +
      rows.toLocaleString()
    : "0 / 0";
  const locating = t("跳转", "Go");
  return (
    <section
      className="workspace session-view"
      ref={root}
      aria-label={t("分段查看", "Paged viewer")}
    >
      <div className="toolbar">
        <button data-testid="session-open" onClick={() => void choose()}>
          <FolderOpen />
          {openLabel}
        </button>
        <button
          className="icon"
          title={reload}
          aria-label={reload}
          onClick={() => setRetry((x) => x + 1)}
          disabled={!occupied}
        >
          <RefreshCw />
        </button>
        <i />
        <button
          data-testid="session-text"
          onClick={() => view(false)}
          disabled={session?.binary}
          aria-pressed={!hex}
          title={textLabel}
        >
          <FileText />
          {textLabel}
        </button>
        <button
          data-testid="session-hex"
          onClick={() => view(true)}
          aria-pressed={hex}
          title={hexLabel}
        >
          <Binary />
          {hexLabel}
        </button>
        <i />
        <button
          data-testid="session-prev"
          onClick={() => void find(true)}
          disabled={!ready || !both || !rows || finding}
          title={hint("prevDiff", prev)}
          aria-label={prev}
        >
          <ArrowUp />
          <span>{t("上一处", "Previous")}</span>
        </button>
        <button
          data-testid="session-next"
          onClick={() => void find(false)}
          disabled={!ready || !both || !rows || finding}
          title={hint("nextDiff", next)}
          aria-label={next}
        >
          <ArrowDown />
          <span>{t("下一处", "Next")}</span>
        </button>
        <i />
        <button
          ref={searchButton}
          title={hint("find", queryLabel)}
          aria-label={queryLabel}
          aria-pressed={searchOpen}
          data-testid="session-search"
          onClick={() => toggleQuery(!searchOpen)}
        >
          <Search />
          <span>{queryLabel}</span>
        </button>
        <button
          title={exportLabel}
          aria-label={exportLabel}
          data-testid="session-export"
          disabled={!file || finding}
          onClick={() => showExport(true)}
        >
          <FileOutput />
          <span>{exportLabel}</span>
        </button>
        {finding && (
          <button
            className="icon"
            title={t("停止查找", "Stop search")}
            aria-label={t("停止查找", "Stop search")}
            onClick={interrupt}
          >
            <Square />
          </button>
        )}
        <form
          className="push"
          onSubmit={(e) => {
            e.preventDefault();
            void locate();
          }}
        >
          <select
            aria-label={t("跳转单位", "Jump unit")}
            value={showByte ? "byte" : "line"}
            disabled={hex}
            onChange={(e) => {
              setUnit(e.target.value === "byte" ? "byte" : "line");
              setInput("");
            }}
          >
            <option value="line">{t("行号", "Line")}</option>
            <option value="byte">{t("字节", "Byte")}</option>
          </select>
          <input
            data-testid="session-input"
            aria-label={
              showByte ? t("字节偏移", "Byte offset") : t("行号", "Line number")
            }
            placeholder={showByte ? "0x0" : "1"}
            type="text"
            autoComplete="off"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!file}
          />
          <button
            type="submit"
            data-testid="session-jump"
            title={locating + " · " + sideName(actualSide)}
            disabled={!input || !ready}
          >
            {locating}
          </button>
        </form>
      </div>
      {searchOpen && (
        <div
          className="session-searchbar"
          role="search"
          aria-label={t("全文件查找", "Search entire file")}
        >
          <select
            value={actualSide}
            disabled={!file || finding}
            aria-label={t("查找范围", "Search side")}
            data-testid="session-search-side"
            onChange={(e) => {
              stop();
              setTarget(e.target.value === "1" ? 1 : 0);
            }}
          >
            {sides.map((s) => (
              <option key={s} value={s} disabled={!session?.files[s]}>
                {sideName(s)}
              </option>
            ))}
          </select>
          <textarea
            ref={searchInput}
            rows={1}
            value={query}
            spellCheck={false}
            data-testid="session-query"
            aria-label={
              hex
                ? t("十六进制字节", "Hex bytes")
                : t("精确查找文本", "Find exact text")
            }
            placeholder={
              hex
                ? t("十六进制字节，例如 4D 5A", "Hex bytes, e.g. 4D 5A")
                : t("查找全文，区分大小写", "Find exact text, case sensitive")
            }
            onChange={(e) => {
              stop();
              setQuery(e.target.value);
              report("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void queryFile(e.shiftKey);
              }
            }}
          />
          <button
            data-testid="session-match-prev"
            disabled={!query || !ready || finding}
            onClick={() => void queryFile(true)}
            title="Shift+Enter"
          >
            <ArrowUp />
            {t("上一个", "Previous")}
          </button>
          <button
            data-testid="session-match-next"
            disabled={!query || !ready || finding}
            onClick={() => void queryFile(false)}
            title="Enter"
          >
            <ArrowDown />
            {t("下一个", "Next")}
          </button>
          <button
            className="icon"
            onClick={() => toggleQuery(false)}
            aria-label={t("关闭查找", "Close search")}
            title="Esc"
          >
            <X />
          </button>
        </div>
      )}
      {session && exportOpen && (
        <SessionExport
          session={session}
          en={en}
          paths={paths}
          initialSide={actualSide}
          close={(path) => {
            showExport(false);
            if (path) {
              stop();
              setSaved(path);
            }
          }}
        />
      )}
      {shown && (
        <div className="error" role="alert">
          <CircleAlert />
          {shown}
          <button
            className="icon push"
            aria-label={t("关闭", "Dismiss")}
            onClick={() => report("")}
          >
            <X />
          </button>
        </div>
      )}
      <div className="paths">
        {sides.map((s) => {
          const f = session?.files[s];
          const label = t("打开", "Open ") + sideName(s);
          const close = t("关闭", "Close ") + sideName(s);
          return (
            <div key={s} className={s === actualSide ? "active-file" : ""}>
              <button
                className="filename-select"
                title={paths[s] || label}
                onClick={() => (paths[s] ? setTarget(s) : void choose(s))}
              >
                <FileText />
                <b>{basename(paths[s]) || label}</b>
                <small>{f ? pretty(f.size) : ""}</small>
              </button>
              <select
                value={encoding[s]}
                disabled={!paths[s]}
                data-testid={"session-encoding-" + s}
                aria-label={sideName(s) + t("编码", " encoding")}
                onChange={(e) => {
                  const updated: Paths = [...encoding];
                  updated[s] = e.target.value;
                  setEncoding(updated);
                }}
              >
                {encodingChoices.map((x) => (
                  <option key={x} value={x}>
                    {x === "auto"
                      ? t("自动", "Auto") +
                        (f
                          ? " · " +
                            (f.encoding === "binary"
                              ? t("二进制", "Binary")
                              : f.encoding)
                          : "")
                      : x}
                  </option>
                ))}
              </select>
              <button
                className="icon"
                title={label}
                aria-label={label}
                onClick={() => void choose(s)}
              >
                <FolderOpen />
              </button>
              <button
                className="icon"
                title={close}
                aria-label={close}
                disabled={!paths[s]}
                onClick={() => {
                  const next: Paths = [...paths];
                  next[s] = "";
                  onPaths(next);
                }}
              >
                <X />
              </button>
            </div>
          );
        })}
      </div>
      <div className="summary">
        <b>{t("只读", "Read-only")}</b>
        <span>
          {hex
            ? t("按字节偏移比较", "Compare by byte offset")
            : session?.alignedRows != null
              ? t(
                  "已跨页对齐 · 长行分段",
                  "Aligned across pages · split long lines",
                )
              : both
                ? t("对齐完成后显示差异", "Differences appear after alignment")
                : t("文本 · 长行分段", "Text · split long lines")}
        </span>
        {session && !ready && (
          <button
            onClick={() => setPaused(!paused)}
            title={
              paused
                ? t("继续建立索引", "Resume indexing")
                : t("暂停建立索引", "Pause indexing")
            }
          >
            {paused ? <Play /> : <Pause />}
            {paused ? t("已暂停", "Paused") : t("建立索引", "Indexing")}{" "}
            {progress}%
          </button>
        )}
        <div
          className="session-range push"
          role="group"
          aria-label={rangeLabel}
        >
          <button
            aria-label={changePage(true)}
            title={changePage(true) + " · Page Up"}
            className="icon"
            disabled={start === 0}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </button>
          <span>{countText}</span>
          <button
            aria-label={changePage(false)}
            title={changePage(false) + " · Page Down"}
            className="icon"
            disabled={start + count >= rows}
            onClick={() => page(1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="session-panes" aria-busy={opening || pending}>
        {sides.map((s) => {
          const f = session?.files[s];
          return (
            <div
              key={s}
              className="session-scroll"
              role="region"
              ref={(el) => {
                panes.current[s] = el;
              }}
              tabIndex={0}
              aria-label={sideName(s)}
              onFocus={() => setTarget(s)}
              onScroll={(e) => {
                const other = panes.current[1 - s];
                if (!other || !both || !sources.every((file) => file.size > 0))
                  return;
                if (Math.abs(other.scrollTop - e.currentTarget.scrollTop) > 0.5)
                  other.scrollTop = e.currentTarget.scrollTop;
              }}
            >
              {!paths[s] ? (
                <div className="session-placeholder">
                  <button className="open-pane" onClick={() => void choose(s)}>
                    <FolderOpen />
                    <b>
                      {t("打开", "Open ") + sideName(s) + t("文件", " file")}
                    </b>
                    <span>{t("或将文件拖到这里", "or drop a file here")}</span>
                  </button>
                </div>
              ) : f?.size === 0 ||
                (f && !hex && f.rows === 0 && session.ready) ? (
                <div className="session-placeholder">
                  {t("空文件", "Empty file")}
                </div>
              ) : (
                data.map((row, i) => {
                  const cell = s ? row.right : row.left;
                  const peer = s ? row.left : row.right;
                  const selected = selection === start + i;
                  const mark =
                    hit?.side === s
                      ? hit.marks.find(([row]) => row === start + i)
                      : undefined;
                  return (
                    <div
                      className={
                        "session-row" +
                        (selected ? " is-selected" : "") +
                        (row.changed ? " is-different" : "") +
                        (!cell ? " is-gap" : "")
                      }
                      key={i}
                      data-testid={
                        !s ? "session-row-" + (start + i) : undefined
                      }
                      onClick={(e) => {
                        stop();
                        setTarget(s);
                        const column =
                          e.target instanceof HTMLElement
                            ? e.target.dataset.byte
                            : undefined;
                        jump(
                          start + i,
                          column === undefined ? null : Number(column),
                        );
                      }}
                    >
                      {cell && (
                        <>
                          <span
                            className="session-offset"
                            title={
                              t("字节偏移", "Byte offset") + " · " + cell.offset
                            }
                          >
                            {hex ? (
                              cell.offset
                                .toString(16)
                                .toUpperCase()
                                .padStart(8, "0")
                            ) : cell.continued ? (
                              <CornerDownRight
                                size={14}
                                aria-label={t("续行", "Continuation")}
                              />
                            ) : (
                              cell.line
                            )}
                          </span>
                          {cell.bytes ? (
                            <Hex
                              data={cell.bytes}
                              peer={peer?.bytes}
                              pinpoint={
                                selected && (!hit || hit.side === s)
                                  ? pinpoint
                                  : null
                              }
                              hits={
                                hit?.side === s
                                  ? [
                                      hit.hit - cell.offset,
                                      hit.hit + hit.length - cell.offset,
                                    ]
                                  : undefined
                              }
                            />
                          ) : (
                            <span className="session-code">
                              {mark ? (
                                <>
                                  {cell.text.slice(0, mark[1])}
                                  <mark className="session-match">
                                    {cell.text.slice(mark[1], mark[2])}
                                  </mark>
                                  {cell.text.slice(mark[2])}
                                </>
                              ) : row.changed ? (
                                changedSpan(cell.text, peer?.text)
                              ) : (
                                cell.text
                              )}
                              {!!peer && cell.eol !== peer.eol && (
                                <em>
                                  {cell.eol ||
                                    (cell.wrap
                                      ? t("续行", "Wrap")
                                      : t("无行尾", "No EOL"))}
                                </em>
                              )}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
      <footer>
        <span>
          {sideName(actualSide)} ·{" "}
          {file
            ? file.size.toLocaleString() +
              " B" +
              (!hex && ready
                ? " · " + file.lines.toLocaleString() + t(" 行", " lines")
                : "")
            : t("未打开", "No file")}
        </span>
        <span role="status" className="push" title={saved || undefined}>
          {opening
            ? t("正在打开…", "Opening…")
            : pending
              ? t("载入分段…", "Loading page…")
              : saved
                ? t("已新建", "Created") + " · " + basename(saved)
                : hit
                  ? sideName(hit.side) +
                    " · 0x" +
                    hit.hit.toString(16).toUpperCase() +
                    " · " +
                    hit.length +
                    " B"
                  : status ||
                    (finding
                      ? t("正在查找…", "Searching…")
                      : t("仅查看磁盘内容", "On-disk data only"))}
        </span>
        {selection !== null && (
          <span>
            {hex
              ? "0x" +
                (selection * 16 + (pinpoint ?? 0)).toString(16).toUpperCase()
              : t("分段 ", "Row ") + (selection + 1).toLocaleString()}
          </span>
        )}
      </footer>
    </section>
  );
}
