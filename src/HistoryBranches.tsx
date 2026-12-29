import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  ArrowRightLeft,
  FolderOpen,
  GitBranch,
  GitMerge,
  RefreshCw,
  Search,
} from "lucide-react";
import type { HistoryProps } from "./HistoryDialog";
import { basename } from "./model";

type Branch = { name: string; id: string };
type Refs = { root: string; branches: Branch[] };
type Row = { status: string; paths: [string, string]; modes: [string, string] };
type Base = { id: string; subject: string; best: boolean };
type Changes = { entries: Row[]; bases: Base[] };
type Source = { path: string; text: string; missing: boolean };
const rowHeight = 34;
const canOpen = (row: Row) =>
  row.modes.every((mode) => ["100644", "100755", "000000"].includes(mode));
const short = (id: string) => id.slice(0, 9);
const read = <T,>(path: string, request: object) =>
  invoke<T>("git_project", { path, request });

export function HistoryBranches({
  zh,
  initialPath,
  onClose,
  onCompare,
  messages,
}: HistoryProps & { messages: Record<string, string> }) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const [source, setSource] = useState(initialPath);
  const [repo, setRepo] = useState<Refs>();
  const [pair, setPair] = useState<Branch[]>([]);
  const [data, setData] = useState<Changes>();
  const [base, setBase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [filter, setFilter] = useState("");
  const [kind, setKind] = useState("");
  const [index, select] = useState(0);
  const [scroll, setScroll] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const rowId = useId();
  const reset = () => {
    setData(undefined);
    setBase("");
    setFilter("");
    setKind("");
    select(0);
    setScroll(0);
    fail("");
  };
  async function refresh(path: string) {
    const seq = ++generation.current;
    setSource(path);
    setRepo(undefined);
    setPair([]);
    reset();
    setBusy(true);
    try {
      const next = await read<Refs>(path, { kind: "refs" });
      if (seq !== generation.current) return;
      setRepo(next);
      const nextPair = pair
        .map((side) => next.branches.find((b) => b.name === side.name))
        .filter((b): b is Branch => !!b);
      if (next.branches.length >= 2)
        await compareBranches(
          next,
          nextPair.length === 2 ? nextPair : next.branches.slice(0, 2),
        );
    } catch (e) {
      if (seq === generation.current) fail(String(e));
    } finally {
      if (seq === generation.current) setBusy(false);
    }
  }
  useLayoutEffect(() => {
    if (initialPath) void refresh(initialPath);
    return () => {
      generation.current++;
    };
  }, [initialPath]);
  async function choose() {
    const seq = generation.current;
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title: t("选择本地 Git 工作目录", "Choose local Git working folder"),
      });
      if (path && generation.current === seq) void refresh(path);
    } catch (e) {
      if (seq === generation.current) fail(String(e));
    }
  }
  async function compareBranches(repo: Refs, next: Branch[]) {
    const seq = ++generation.current;
    setPair(next);
    reset();
    setBusy(true);
    try {
      const result = await read<Changes>(repo.root, {
        kind: "changes",
        left: next[0],
        right: next[1],
      });
      if (seq !== generation.current) return;
      setData(result);
      setBase(result.bases[0]?.id ?? "");
    } catch (e) {
      if (seq === generation.current) fail(String(e));
    } finally {
      if (seq === generation.current) setBusy(false);
    }
  }
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (
      data?.entries.filter(
        (row) =>
          (!kind || row.status[0] === kind) &&
          (!q || row.paths.some((p) => p.toLowerCase().includes(q))),
      ) ?? []
    );
  }, [data, filter, kind]);
  const current = rows[index];
  const ready = current && canOpen(current);
  const pathLabel =
    current?.paths[0] === current?.paths[1]
      ? current?.paths[0]
      : current?.paths.join(" → ");
  const states: Record<string, string> = {
    M: t("修改", "Modified"),
    R: t("重命名", "Renamed"),
    A: t("新增", "Added"),
    D: t("删除", "Deleted"),
    T: t("类型变化", "Type changed"),
  };
  const start = Math.max(Math.floor(scroll / rowHeight) - 2, 0);
  function jump(next: number) {
    const el = list.current;
    if (!el || !rows.length) return;
    const n = Math.min(rows.length - 1, Math.max(0, next));
    select(n);
    fail("");
    if (n * rowHeight < el.scrollTop) el.scrollTop = n * rowHeight;
    if ((n + 1) * rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = (n + 1) * rowHeight - el.clientHeight;
    setScroll(el.scrollTop);
  }
  function resetSelection() {
    select(0);
    setScroll(0);
    fail("");
    if (list.current) list.current.scrollTop = 0;
  }
  async function openRow(three: boolean, row = current) {
    if (!repo || busy || !row || !canOpen(row) || (three && !base)) return;
    const seq = ++generation.current;
    fail("");
    setBusy(true);
    try {
      const result = await read<{ left: Source; right: Source; base?: Source }>(
        repo.root,
        {
          kind: "open",
          left: pair[0],
          right: pair[1],
          row,
          base: three ? base : null,
        },
      );
      if (seq !== generation.current) return;
      const copy = (source: Source, tag: string) => ({
        name:
          tag +
          " · " +
          (source.missing ? t("缺失 · ", "Absent · ") : "") +
          basename(source.path),
        text: source.text,
      });
      onCompare(
        copy(result.left, pair[0].name + " @ " + short(pair[0].id)),
        copy(result.right, pair[1].name + " @ " + short(pair[1].id)),
        result.base ? copy(result.base, short(base)) : undefined,
      );
      onClose();
    } catch (e) {
      if (seq === generation.current) fail(String(e));
    } finally {
      if (seq === generation.current) setBusy(false);
    }
  }
  return (
    <>
      <div className="dialog-body git-project">
        <div className="git-controls">
          <button
            className="outline"
            data-testid="git-repo"
            onClick={() => void choose()}
            disabled={busy}
          >
            <FolderOpen />
            {t("选择仓库", "Choose repository")}
          </button>
          <code dir="rtl" title={repo?.root ?? source}>
            <bdi dir="ltr">
              {repo?.root ||
                source ||
                t(
                  "选择包含本地分支的工作目录",
                  "Select a working folder with local branches",
                )}
            </bdi>
          </code>
          <button
            className="icon"
            data-testid="git-reload"
            disabled={busy || !source}
            onClick={() => void refresh(repo?.root || source)}
            aria-label={t("刷新分支与差异", "Refresh branches and changes")}
          >
            <RefreshCw />
          </button>
        </div>
        {repo && repo.branches.length < 2 && (
          <p role="status">
            {t(
              "此仓库不足两个本地分支。请选择其他仓库，或查看文件历史。",
              "This repository needs two local branches. Choose another repository or open File history.",
            )}
          </p>
        )}
        {repo && pair.length === 2 && (
          <>
            <div className="git-select-pair">
              {pair.map((branch, i) => (
                <label key={i}>
                  <GitBranch />
                  {i ? t("右侧", "Right") : t("左侧", "Left")}
                  <select
                    data-testid={"git-branch-" + i}
                    title={branch.name + " · " + branch.id}
                    disabled={busy}
                    value={branch.name}
                    onChange={(e) => {
                      const selected = repo.branches.find(
                        (v) => v.name === e.target.value,
                      )!;
                      void compareBranches(
                        repo,
                        pair.map((b, j) => (j === i ? selected : b)),
                      );
                    }}
                  >
                    {repo.branches.map((b) => (
                      <option
                        key={b.name}
                        disabled={pair[1 - i].name === b.name}
                        value={b.name}
                      >
                        {b.name} · {short(b.id)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                className="icon"
                disabled={busy}
                aria-label={t("交换左右分支", "Swap branches")}
                data-testid="git-branches-swap"
                onClick={() => void compareBranches(repo, [...pair].reverse())}
              >
                <ArrowRightLeft />
              </button>
            </div>
            {data && (
              <>
                <div className="git-filter">
                  <label>
                    <Search />
                    <input
                      data-testid="git-filter"
                      type="search"
                      value={filter}
                      disabled={busy}
                      placeholder={t(
                        "筛选原路径或新路径",
                        "Filter by old or new path",
                      )}
                      aria-label={t("筛选路径", "Filter paths")}
                      onChange={(e) => {
                        setFilter(e.target.value);
                        resetSelection();
                      }}
                    />
                  </label>
                  <select
                    value={kind}
                    data-testid="git-status"
                    disabled={busy}
                    aria-label={t("筛选变更类型", "Filter changes")}
                    onChange={(e) => {
                      setKind(e.target.value);
                      resetSelection();
                    }}
                  >
                    <option value="">{t("全部变更", "All changes")}</option>
                    {Object.entries(states).map(([k, name]) => (
                      <option key={k} value={k}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <span role="status" data-testid="git-total">
                    {rows.length} / {data.entries.length}
                  </span>
                </div>
                {rows.length > 0 ? (
                  <div
                    className="git-tree"
                    ref={list}
                    role="listbox"
                    tabIndex={0}
                    aria-label={t("项目变更文件", "Changed files in project")}
                    aria-activedescendant={
                      index >= start && index < start + 20
                        ? rowId + index
                        : undefined
                    }
                    onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
                    onKeyDown={(e) => {
                      if (busy || e.nativeEvent.isComposing) return;
                      const step = Math.max(
                        1,
                        Math.floor(e.currentTarget.clientHeight / rowHeight),
                      );
                      const movement: Record<string, number> = {
                        ArrowUp: index - 1,
                        ArrowDown: index + 1,
                        Home: 0,
                        End: rows.length - 1,
                        PageUp: index - step,
                        PageDown: index + step,
                      };
                      if (e.key === "Enter" && ready) void openRow(false);
                      else if (Object.hasOwn(movement, e.key))
                        jump(movement[e.key]);
                      else return;
                      e.preventDefault();
                    }}
                  >
                    <div
                      style={{
                        height: rows.length * rowHeight,
                        position: "relative",
                      }}
                    >
                      {rows.slice(start, start + 20).map((row, n) => {
                        const i = n + start,
                          key = row.status[0],
                          rename = key === "R";
                        return (
                          <div
                            role="option"
                            aria-selected={index === i}
                            data-testid={"git-file-" + i}
                            key={i}
                            id={rowId + i}
                            aria-posinset={i + 1}
                            aria-setsize={rows.length}
                            className="git-row"
                            style={{ top: i * rowHeight, height: rowHeight }}
                            onClick={() => {
                              if (!busy) {
                                list.current?.focus({ preventScroll: true });
                                jump(i);
                              }
                            }}
                            onDoubleClick={() => {
                              void openRow(false, row);
                            }}
                          >
                            <span data-change={key}>
                              {states[key] ?? key}
                              {rename
                                ? " " + Number(row.status.slice(1)) + "%"
                                : ""}
                            </span>
                            <span className="git-names">
                              <bdi title={row.paths[0]}>{row.paths[0]}</bdi>
                              {rename && (
                                <>
                                  <ArrowRight />
                                  <bdi title={row.paths[1]}>{row.paths[1]}</bdi>
                                </>
                              )}
                            </span>
                            <code
                              title={t(
                                "Git 文件模式 · 左侧 → 右侧",
                                "Git file mode · left → right",
                              )}
                            >
                              {row.modes[0] === row.modes[1]
                                ? row.modes[0]
                                : row.modes
                                    .map((x) => (x === "000000" ? "—" : x))
                                    .join(" → ")}
                            </code>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p role="status">
                    {data.entries.length
                      ? t("没有匹配的路径。", "No matching paths.")
                      : t(
                          "两个分支的已提交文件一致。",
                          "Both branches have identical committed files.",
                        )}
                  </p>
                )}
                <label className="git-base">
                  <GitMerge />
                  {t("共同基准", "Common base")}
                  <select
                    data-testid="git-base"
                    disabled={busy || !base}
                    title={base}
                    value={base}
                    onChange={(e) => {
                      setBase(e.target.value);
                      fail("");
                    }}
                  >
                    {!base && (
                      <option value="">
                        {t(
                          "没有共同祖先，仅可双栏比较",
                          "No shared ancestor. Two-way comparison only.",
                        )}
                      </option>
                    )}
                    {data.bases.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.best ? t("合并基准 · ", "Merge base · ") : ""}
                        {short(b.id)} · {b.subject}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </>
        )}
        {busy && (
          <p role="status">{t("读取本地分支…", "Reading local branches…")}</p>
        )}
        {error ? (
          <p role="alert">{messages[error] ?? error}</p>
        ) : current && !ready ? (
          <p role="status">
            {t(
              "此项包含链接或子模块，仅显示变更信息。",
              "Links and submodules are listed for review only.",
            )}
          </p>
        ) : (
          <p>
            {t(
              "只比较本地提交。缺失文件按空文本打开，比较与三方合并均使用独立副本。",
              "Committed files only. Missing files open as empty text. Both actions use detached copies.",
            )}
          </p>
        )}
      </div>
      <div className="dialog-buttons">
        {pathLabel && (
          <span className="git-selected" title={pathLabel} dir="rtl">
            <bdi dir="ltr">{pathLabel}</bdi>
          </span>
        )}
        <button className="outline" onClick={onClose}>
          {t("取消", "Cancel")}
        </button>
        <button
          className="outline"
          data-testid="git-three"
          disabled={busy || !base || !ready}
          onClick={() => void openRow(true)}
        >
          <GitMerge />
          {t("打开三方合并", "Open 3-way")}
        </button>
        <button
          className="primary"
          data-testid="git-compare"
          disabled={busy || !ready}
          onClick={() => void openRow(false)}
        >
          {t("比较所选文件", "Compare file")}
        </button>
      </div>
    </>
  );
}
