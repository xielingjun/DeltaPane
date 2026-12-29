import { useShortcuts, matchShortcut } from "./shortcuts";
import { useCommands, useHints } from "./commands";
import { Modal } from "./Modal";
import {
  memo,
  type CSSProperties,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CircleAlert,
  FileCode2,
  FlaskConical,
  FolderOpen,
  GitMerge,
  PencilLine,
  RotateCcw,
  ArchiveRestore,
  Save,
  ListChecks,
  Rows3,
  HardDrive,
  RefreshCw,
  X,
} from "lucide-react";
import {
  checkSyntax,
  createSession,
  languageOf,
  restoreDecisions,
  rowSources,
  syntaxPreview,
  type ThreeSession,
  nextConflict,
  physicalRows,
  restoreEol,
  resultText,
  type Block,
  type Choice,
  type Plan,
  type Version,
} from "./threeModel";
import type { Side, Diff, FileDoc } from "./types";
import { open } from "@tauri-apps/plugin-dialog";
import { basename } from "./model";
import { ThreeLines, ThreeSyntax, type SyntaxReview } from "./ThreeReview";
import "./three.css";

export type InputFile = { name: string; path: string; text: string };
const versions = ["left", "base", "right"] as const;
const queueRowHeight = 66;
const queueStart = (scrollTop: number) =>
  Math.max(0, Math.floor(scrollTop / queueRowHeight) - 4);
type Props = {
  active?: boolean;
  zh: boolean;
  inputs: Record<Version, InputFile | null>;
  pick: (v: Version) => void;
  samples: () => void;
  onDirty: (dirty: boolean) => void;
  apply: (side: Side, result: string) => void;
  saveSession: (session: ThreeSession) => void;
  openSession: () => void;
  restored?: ThreeSession;
};
const lineEnd = (s: string) =>
  s.endsWith("\r\n")
    ? "CRLF"
    : s.endsWith("\r")
      ? "CR"
      : s.endsWith("\n")
        ? "LF"
        : "EOF";
// Use a shared prefix/suffix to call out changed tokens in the selected
// block. Comparing code points avoids splitting surrogate pairs around emoji.
function highlightRow(row: string, reference?: string) {
  const text = row.replace(/[\r\n]+$/, "");
  if (
    !text ||
    !reference ||
    row === reference ||
    row.length + reference.length > 16384
  )
    return text || " ";
  const lhs = Array.from(text),
    rhs = Array.from(reference.replace(/[\r\n]+$/, ""));
  let from = 0,
    end = lhs.length,
    other = rhs.length;
  while (from < Math.min(end, other) && lhs[from] === rhs[from]) from++;
  while (end > from && other > from && lhs[end - 1] === rhs[other - 1]) {
    end--;
    other--;
  }
  if (end === from || (from === 0 && end === lhs.length)) return text;
  return (
    <>
      {lhs.slice(0, from).join("")}
      <mark>{lhs.slice(from, end).join("")}</mark>
      {lhs.slice(end).join("")}
    </>
  );
}
function Lines({
  rows,
  start,
  mark = false,
  reference,
}: {
  rows: string[];
  start: number;
  mark?: boolean;
  reference?: string[];
}) {
  return (
    <>
      {rows.map((row, i) => (
        <div key={i} className={"tri-line" + (mark ? " marked" : "")}>
          <span aria-hidden="true">{start + i}</span>
          <code>{highlightRow(row, reference?.[i])}</code>
          {mark && <small>{lineEnd(row)}</small>}
        </div>
      ))}
    </>
  );
}

const Context = memo(function Context({
  block,
  after,
  version,
  source,
  zh,
}: {
  block: Block;
  after: string;
  version: Version;
  source: ReturnType<typeof rowSources>;
  zh: boolean;
}) {
  const from = block.lines[version === "base" ? 0 : version === "left" ? 1 : 2];

  const prefix = physicalRows(block.prefix.slice(-4096)).slice(-4);
  const suffix = physicalRows(after.slice(0, 4096)).slice(0, 4);
  const rows = source[version];
  const [top, setTop] = useState(0);
  const [rowHeight, setHeight] = useState(26);
  const large = rows.length > 280;
  const first = large ? Math.max(0, Math.floor(top / rowHeight) - 12) : 0;
  const end = large
    ? Math.min(
        rows.length,
        first + Math.max(80, Math.ceil(screen.height / rowHeight) + 24),
      )
    : rows.length;
  const label =
    version === "left"
      ? zh
        ? "左侧变更"
        : "Left change"
      : version === "right"
        ? zh
          ? "右侧变更"
          : "Right change"
        : zh
          ? "共同基准"
          : "Base version";
  return (
    <div
      className="tri-code"
      tabIndex={0}
      role="region"
      aria-label={label}
      onScroll={
        large
          ? (e) => {
              const target = e.currentTarget;
              setTop(target.scrollTop);
              setHeight(
                target.querySelector<HTMLElement>(".marked")?.offsetHeight ||
                  26,
              );
            }
          : undefined
      }
    >
      <Lines rows={prefix} start={from - prefix.length} />
      {rows.length ? (
        <>
          {first > 0 && <div style={{ height: first * rowHeight }} />}
          <Lines
            mark
            rows={rows.slice(first, end)}
            reference={
              version === "base" ? undefined : source.base.slice(first, end)
            }
            start={from + first}
          />
          {end < rows.length && (
            <div style={{ height: (rows.length - end) * rowHeight }} />
          )}
        </>
      ) : (
        <div className="tri-line marked">
          <span>{from}</span>
          <em>{zh ? "（无内容）" : "(empty)"}</em>
        </div>
      )}
      <Lines rows={suffix} start={from + rows.length} />
    </div>
  );
});

export function ThreeView({
  active = true,
  inputs,
  zh,
  pick,
  samples,
  apply,
  onDirty,
  saveSession,
  openSession,
  restored,
}: Props) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const names = {
    base: t("共同基准", "Base"),
    left: t("左侧", "Left"),
    right: t("右侧", "Right"),
    manual: t("手动编辑", "Manual"),
  };
  const { base, left, right } = inputs;
  const [plan, setPlan] = useState<Plan>();
  const [error, report] = useState("");
  const [current, select] = useState(0);
  const [confirmed, commit] = useState(new Map<number, Choice>());
  const [pending, draft] = useState(new Map<number, Choice>());
  const [to, target] = useState<Side>(1);
  const [first, setFirst] = useState(0);
  const pane = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [lines, showLines] = useState(false);
  const [disk, showDisk] = useState(false);
  const queueId = useId();
  const [syntax, showSyntax] = useState<SyntaxReview>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const ready = !!(base && left && right);
  const b = base?.text,
    l = left?.text,
    r = right?.text;
  useEffect(() => {
    let live = true;
    setPlan(undefined);
    showLines(false);
    showSyntax(undefined);
    report("");
    select(0);
    commit(new Map());
    draft(new Map());
    if (ready)
      invoke<Plan>("compare_three", { base: b, left: l, right: r })
        .then((value) => {
          if (!live) return;
          if (restored) {
            if (
              restored.inputs.base.text !== b ||
              restored.inputs.left.text !== l ||
              restored.inputs.right.text !== r
            )
              throw Error("SESSION_STALE");
            draft(restoreDecisions(restored, value));
            select(restored.current);
            target(restored.target);
            setPlan(value);
            return;
          }
          setPlan(value);
          select(
            Math.max(
              0,
              value.blocks.findIndex((x) => x.kind === "conflict"),
            ),
          );
        })
        .catch((e) => {
          if (live) report(String(e));
        });
    return () => {
      live = false;
    };
  }, [b, l, r, ready, restored]);
  useLayoutEffect(() => {
    onDirty(pending.size + confirmed.size > 0);
  }, [pending, confirmed, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const blocks = plan?.blocks ?? [];
  const block = blocks[current];
  const source = useMemo(
    () => (block ? rowSources(block) : undefined),
    [block],
  );
  // Use one gutter for all three panes, including up to four context rows.
  const lastLine =
    source && block
      ? Math.max(
          block.lines[0] + source.base.length,
          block.lines[1] + source.left.length,
          block.lines[2] + source.right.length,
        ) + 3
      : 0;
  const conflicts = useMemo(
    () => plan?.blocks.filter((x) => x.kind === "conflict").length ?? 0,
    [plan],
  );
  const unresolved = conflicts - confirmed.size;
  const at = confirmed.get(current);
  const proposal = pending.get(current) ?? at;
  const isConflict = block?.kind === "conflict";
  const value =
    proposal?.value ??
    (block?.kind === "left" || block?.kind === "both"
      ? block.left
      : block?.kind === "right"
        ? block.right
        : (block?.base ?? ""));
  const result = useMemo(
    () => (plan && !pending.size ? resultText(plan, confirmed) : null),
    [plan, confirmed, pending],
  );
  const after = blocks[current + 1]?.prefix ?? plan?.tail ?? "";
  const labels = {
    conflict: t("待解决", "Unresolved"),
    left: t("仅左侧修改", "Left only"),
    right: t("仅右侧修改", "Right only"),
    both: t("两侧一致", "Same change"),
  };
  const queueLabel = t("变更队列", "Changes");
  const label = (i: number) =>
    pending.has(i)
      ? t("待确认", "Review")
      : confirmed.has(i)
        ? t("已解决", "Resolved")
        : labels[blocks[i].kind];
  const choose = (
    version: Choice["version"],
    manual?: string,
    rows?: Choice["rows"],
  ) => {
    if (!isConflict) return;
    const next = new Map(pending);
    next.set(current, {
      version,
      rows,
      value: version === "manual" ? (manual ?? value) : block[version],
    });
    draft(next);
    if (at) {
      const rest = new Map(confirmed);
      rest.delete(current);
      commit(rest);
    }
  };
  const undoChoice = () => {
    const next = new Map(pending);
    next.delete(current);
    draft(next);
    const saved = new Map(confirmed);
    saved.delete(current);
    commit(saved);
  };
  function accept() {
    if (!pending.has(current) || !proposal) return;
    const changes = new Map(confirmed);
    changes.set(current, proposal);
    commit(changes);
    const rest = new Map(pending);
    rest.delete(current);
    draft(rest);
    const next = nextConflict(blocks, changes, current, 1);
    if (next >= 0) select(next);
  }
  function step(direction: 1 | -1) {
    if (!blocks.length) return;
    const index = nextConflict(blocks, confirmed, current, direction);
    select(
      index >= 0 && index !== current
        ? index
        : (current + direction + blocks.length) % blocks.length,
    );
  }
  function save() {
    if (plan && base && left && right)
      saveSession(
        createSession(
          { base, left, right },
          plan,
          current,
          to,
          pending,
          confirmed,
        ),
      );
  }
  function inspect(proceed: boolean) {
    if (!plan) return;
    const language =
      languageOf((to ? right : left)?.name ?? "") ??
      languageOf(base?.name ?? "") ??
      languageOf((to ? left : right)?.name ?? "");
    if (proceed && !language && result !== null) {
      apply(to, result);
      return;
    }
    const preview = syntaxPreview(plan, new Map([...confirmed, ...pending]));
    const check = checkSyntax(preview.text, language ?? "JSON");
    if (proceed && result !== null && !check.skipped && !check.issues.length) {
      apply(to, result);
      return;
    }
    showSyntax({ preview, result: check, proceed });
  }
  function jumpToIssue(index: number, offset: number) {
    showSyntax(undefined);
    select(index);
    requestAnimationFrame(() => {
      const field = editor.current;
      if (!field) return;
      const choice = pending.get(index) ?? confirmed.get(index);
      const original =
        choice?.value ??
        blocks[index][
          blocks[index].kind === "right"
            ? "right"
            : blocks[index].kind === "conflict"
              ? "base"
              : "left"
        ];
      const pos = original.slice(0, offset).replace(/\r\n/g, "\n").length;
      field.focus();
      field.setSelectionRange(pos, pos + 1);
      const lineCount = field.value.slice(0, pos).split("\n").length;
      field.scrollTop = Math.max(
        0,
        (lineCount - 1) * parseFloat(getComputedStyle(field).lineHeight) -
          field.clientHeight / 2,
      );
    });
  }
  const hint = useHints();
  useCommands({
    open: active && openSession,
    save: active && !!plan && save,
    nextDiff: active && !!blocks.length && (() => step(1)),
    prevDiff: active && !!blocks.length && (() => step(-1)),
    mergeLeft: active && isConflict && (() => choose("left")),
    mergeRight: active && isConflict && (() => choose("right")),
    confirmConflict: active && isConflict && pending.has(current) && accept,
  });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const pos = current * queueRowHeight;
    if (
      pos < el.scrollTop ||
      pos + queueRowHeight > el.scrollTop + el.clientHeight
    )
      el.scrollTop = Math.max(0, pos - queueRowHeight);
    setFirst(queueStart(el.scrollTop));
  }, [current, plan]);
  const end = first + Math.ceil(screen.height / queueRowHeight) + 14;
  const sourceLabel = (v: Version) =>
    inputs[v]?.path || inputs[v]?.name || t("选择文件", "Choose file");
  const changed =
    !!block &&
    result !== null &&
    result !== inputs[to ? "right" : "left"]?.text;
  return (
    <section
      ref={pane}
      className="tri"
      aria-label={t("三方合并", "Three-way merge")}
    >
      <div className="toolbar tri-tools">
        <button data-testid="three-base" onClick={() => pick("base")}>
          <FolderOpen />
          {t("选择基准", "Open base")}
        </button>
        <button data-testid="three-example" onClick={samples}>
          <FlaskConical />
          {t("载入示例", "Example")}
        </button>
        <button
          data-testid="three-open-session"
          className="tri-session"
          aria-label={t("恢复会话", "Open session")}
          title={hint("open", t("恢复会话", "Open session"))}
          onClick={openSession}
        >
          <ArchiveRestore />
          <span>{t("恢复会话", "Open session")}</span>
        </button>
        <button
          data-testid="three-save-session"
          className="tri-session"
          disabled={!plan}
          aria-label={t("保存会话", "Save session")}
          title={hint("save", t("保存会话", "Save session"))}
          onClick={save}
        >
          <Save />
          <span>{t("保存会话", "Save session")}</span>
        </button>
        <i />
        <button
          className="icon"
          aria-label={t("上一处冲突", "Previous conflict")}
          title={hint("prevDiff", t("上一处冲突", "Previous conflict"))}
          disabled={!blocks.length}
          onClick={() => step(-1)}
        >
          <ArrowUp />
        </button>
        <b>
          {block ? current + 1 : 0} / {blocks.length}
        </b>
        <button
          className="icon"
          aria-label={t("下一处冲突", "Next conflict")}
          title={hint("nextDiff", t("下一处冲突", "Next conflict"))}
          disabled={!blocks.length}
          onClick={() => step(1)}
        >
          <ArrowDown />
        </button>
        <label className="push">
          {t("目标", "Target")}
          <select
            data-testid="three-target"
            value={to}
            onChange={(e) => target(Number(e.target.value) as Side)}
          >
            <option value="0">{names.left}</option>
            <option value="1">{names.right}</option>
          </select>
        </label>
        <button
          className="primary"
          data-testid="three-preview"
          disabled={!changed}
          onClick={() => changed && inspect(true)}
        >
          <GitMerge />
          {t("预览合并", "Preview merge")}
        </button>
      </div>
      <div className="tri-files">
        {versions.map((v) => (
          <button
            data-testid={"three-open-" + v}
            key={v}
            title={sourceLabel(v)}
            onClick={() => pick(v)}
          >
            <FileCode2 />
            <span>{names[v]}</span>
            <b>{inputs[v]?.name ?? t("选择文件", "Choose file")}</b>
            <FolderOpen className="push" />
          </button>
        ))}
      </div>
      {!block ? (
        <div className="notice" role="status">
          {error ? <CircleAlert /> : <GitMerge />}
          <strong>
            {error
              ? error === "THREE_LARGE" || error === "THREE_MANY"
                ? t(
                    "三方合并最多支持合计 48 MiB、每份 50 万行和 25,000 个变更块。",
                    "Three-way limit: 48 MiB total, 500k lines per file, 25k changes.",
                  )
                : error.includes("SESSION_STALE")
                  ? t(
                      "会话内容与当前输入不一致，请重新打开。",
                      "Session data does not match the inputs. Reopen the session.",
                    )
                  : error
              : !ready
                ? t("选择共同基准和两个版本", "Choose a base and two revisions")
                : !plan
                  ? t("正在比较三个版本…", "Comparing three revisions…")
                  : t("三个版本内容一致", "All three versions match")}
          </strong>
          {!ready && (
            <>
              <span>
                {t(
                  "左右两侧共享文本编辑区的内容，基准文件始终只读。",
                  "Left and right use your text buffers. The base stays read-only.",
                )}
              </span>
              <button className="outline" onClick={samples}>
                <FlaskConical />
                {t("用示例查看冲突", "Explore sample conflicts")}
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="summary" role="status" data-testid="three-count">
            <b>
              {zh ? unresolved + " 处冲突待解决" : unresolved + " unresolved"}
            </b>
            <span>
              {zh
                ? "已解决 " + confirmed.size + " / " + conflicts
                : confirmed.size + " / " + conflicts + " resolved"}
            </span>
            <span>
              {zh
                ? blocks.length - conflicts + " 处可自动合并"
                : blocks.length - conflicts + " automatic"}
            </span>
            <span className="push">
              {restored
                ? t(
                    "会话副本 · 决定需重新确认",
                    "Session copy · reconfirm decisions",
                  )
                : t(
                    "按原文比较，包含空白和换行符",
                    "Exact comparison including whitespace and EOL",
                  )}
            </span>
            {restored && (
              <button
                data-testid="three-disk"
                className="tri-syntax tri-disk-button"
                onClick={() => showDisk(true)}
              >
                <HardDrive />
                {t("对照磁盘", "Compare disk")}
              </button>
            )}
            <button
              data-testid="three-syntax"
              className="tri-syntax"
              onClick={() => inspect(false)}
            >
              <ListChecks />
              {t("语法检查", "Check syntax")}
            </button>
          </div>
          <div className="tri-work">
            <aside>
              <strong>
                {queueLabel}
                <span>{blocks.length}</span>
              </strong>
              <div
                className="tri-queue"
                ref={list}
                onScroll={(e) =>
                  setFirst(queueStart(e.currentTarget.scrollTop))
                }
                role="listbox"
                aria-label={queueLabel}
                tabIndex={0}
                aria-activedescendant={
                  current >= first && current < end
                    ? queueId + "-tri-row-" + current
                    : undefined
                }
                onKeyDown={(e) => {
                  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key))
                    return;
                  e.preventDefault();
                  select(
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? blocks.length - 1
                        : Math.max(
                            0,
                            Math.min(
                              blocks.length - 1,
                              current + (e.key === "ArrowDown" ? 1 : -1),
                            ),
                          ),
                  );
                }}
              >
                <div
                  style={{
                    height: queueRowHeight * blocks.length,
                    position: "relative",
                  }}
                >
                  {blocks.slice(first, end).map((item, offset) => {
                    const i = first + offset;
                    const Icon =
                      item.kind !== "conflict"
                        ? GitMerge
                        : confirmed.has(i)
                          ? CheckCircle2
                          : CircleAlert;
                    return (
                      <button
                        key={i}
                        role="option"
                        id={queueId + "-tri-row-" + i}
                        data-testid={"three-row-" + i}
                        tabIndex={-1}
                        aria-selected={i === current}
                        aria-posinset={i + 1}
                        aria-setsize={blocks.length}
                        className={
                          item.kind === "conflict" && !confirmed.has(i)
                            ? "unresolved"
                            : ""
                        }
                        style={{ top: i * queueRowHeight }}
                        onClick={() => {
                          select(i);
                          list.current?.focus({ preventScroll: true });
                        }}
                      >
                        <Icon />
                        <strong>{label(i)}</strong>
                        <span>L{item.lines[0]}</span>
                        <code>
                          {(item.base || item.left || item.right)
                            .trim()
                            .split(/[\r\n]/, 1)[0] || t("空行", "Blank line")}
                        </code>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
            <div className="tri-review" key={current}>
              <div
                className="tri-panes"
                style={
                  {
                    "--tri-digits": String(lastLine).length + "ch",
                  } as CSSProperties
                }
              >
                {versions.map((v) => (
                  <div key={v} className={"tri-pane tri-" + v}>
                    <div className="tri-caption">
                      <strong>{names[v]}</strong>
                      {isConflict && (
                        <button
                          data-testid={"three-use-" + v}
                          aria-pressed={proposal?.version === v}
                          onClick={() => choose(v)}
                        >
                          {proposal?.version === v && <Check />}
                          {v === "base"
                            ? t("保留基准", "Keep base")
                            : v === "left"
                              ? t("采用左侧", "Take left")
                              : t("采用右侧", "Take right")}
                        </button>
                      )}
                    </div>
                    <Context
                      block={block}
                      source={source!}
                      after={after}
                      version={v}
                      zh={zh}
                    />
                  </div>
                ))}
              </div>
              <div className="tri-output">
                <div className="tri-caption">
                  <strong>{t("当前块预览", "Block preview")}</strong>
                  <span>
                    {proposal
                      ? proposal.rows
                        ? t("逐行选择", "By line")
                        : names[proposal.version]
                      : isConflict
                        ? t(
                            "暂显基准，请选择或编辑",
                            "Showing base until you choose or edit",
                          )
                        : labels[block.kind]}
                  </span>
                  {isConflict && (
                    <>
                      <button
                        className="push"
                        data-testid="three-lines"
                        onClick={() => showLines(true)}
                      >
                        <Rows3 />
                        {t("逐行选择", "By line")}
                      </button>
                      <button
                        aria-label={t("手动编辑", "Edit manually")}
                        title={t("手动编辑", "Edit manually")}
                        onClick={() => {
                          choose("manual");
                          editor.current?.focus();
                        }}
                      >
                        <PencilLine />
                        {t("编辑", "Edit")}
                      </button>
                      <button
                        className="icon"
                        disabled={!proposal}
                        aria-label={t("重置当前决定", "Reset decision")}
                        title={t("重置当前决定", "Reset decision")}
                        onClick={undoChoice}
                      >
                        <RotateCcw />
                      </button>
                      <button
                        data-testid="three-accept"
                        className="primary"
                        disabled={!pending.has(current)}
                        onClick={accept}
                      >
                        <Check />
                        {at
                          ? t("已确认", "Confirmed")
                          : t("确认此处", "Confirm block")}
                      </button>
                    </>
                  )}
                </div>
                <textarea
                  aria-label={t("当前结果", "Current resolution")}
                  spellCheck="false"
                  className="tri-editor"
                  ref={editor}
                  readOnly={!isConflict}
                  value={value}
                  onChange={(e) =>
                    choose(
                      "manual",
                      restoreEol(
                        e.target.value,
                        value || block.base || block.left || block.right,
                      ),
                    )
                  }
                />
              </div>
            </div>
          </div>
          <footer>
            <span>
              {unresolved
                ? hint("nextDiff", t("下一处冲突", "Next conflict"))
                : changed
                  ? t(
                      "检查完整预览后，可将结果应用到目标编辑区。",
                      "Review the full result before applying it to the target buffer.",
                    )
                  : t("结果与所选目标一致", "Result matches selected target")}
            </span>
            <span className="push">
              {t(
                "确认只更新编辑区，保存前不会写入文件",
                "Applies to the editor only. Files stay unchanged until saved.",
              )}
            </span>
          </footer>
        </>
      )}
      {lines && isConflict && (
        <ThreeLines
          zh={zh}
          block={block}
          choice={proposal}
          close={() => showLines(false)}
          save={(choice) => choose("manual", choice.value, choice.rows)}
        />
      )}
      {disk && restored && (
        <SnapshotComparison
          zh={zh}
          session={restored}
          close={() => showDisk(false)}
        />
      )}
      {syntax && (
        <ThreeSyntax
          zh={zh}
          review={syntax}
          partial={unresolved > 0}
          close={() => showSyntax(undefined)}
          jump={jumpToIssue}
          proceed={() => {
            showSyntax(undefined);
            if (changed) apply(to, result!);
          }}
        />
      )}
    </section>
  );
}

type DiskReview = {
  file: FileDoc;
  diff: Diff;
  before: string[];
  after: string[];
};
function SnapshotComparison({
  zh,
  session,
  close,
}: {
  zh: boolean;
  session: ThreeSession;
  close: () => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const names = {
    base: t("基准", "Base"),
    left: t("左侧", "Left"),
    right: t("右侧", "Right"),
  };
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [comparisons, setComparisons] = useState<
    Partial<Record<Version, DiskReview>>
  >({});
  const [version, setVersion] = useState<Version>(
    session.target ? "right" : "left",
  );
  const [current, select] = useState(0);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const snapshot = session.inputs[version];
  const match = comparisons[version];
  const n = match?.diff.hunks.length ?? 0;
  const hunk = match?.diff.hunks[current];
  const pageSize = 48;
  const rowCount = hunk ? Math.max(hunk.leftLen, hunk.rightLen) : 0;
  const change = (index: number) => {
    select(index);
    setPage(0);
  };
  useLayoutEffect(() => {
    const el = ref.current!;
    el.show();
    return () => el.close();
  }, []);
  const diskButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (
      !busy &&
      ref.current?.open &&
      !ref.current.contains(document.activeElement)
    )
      diskButton.current?.focus({ preventScroll: true });
  }, [busy]);
  async function check(path?: string) {
    if (busy) return;
    setBusy(true);
    report("");
    try {
      const target =
        path ??
        (await open({
          title: t("选择对应的磁盘文件", "Select the matching file on disk"),
          directory: false,
          multiple: false,
        }));
      if (!target || !ref.current?.open) return;
      const { size } = await invoke<{ size: number }>("probe_document", {
        path: target,
      });
      if (size > 32 * 1024 * 1024) throw "FILE_LARGE";
      const file = await invoke<FileDoc>("read_document", { path: target });
      if (file.binary) throw "FILE_BINARY";
      if (file.size > 32 * 1024 * 1024) throw "FILE_LARGE";
      const before = physicalRows(snapshot.text),
        after = physicalRows(file.text);
      if (after.length > 500_000) throw "FILE_LARGE";
      if (!ref.current?.open) return;
      const diff = await invoke<Diff>("compare_text", {
        left: snapshot.text,
        right: file.text,
        options: { ignoreWhitespace: false, ignoreEol: false },
      });
      if (!ref.current?.open) return;
      setComparisons((old) => ({
        ...old,
        [version]: { file, diff, before, after },
      }));
      change(0);
    } catch (e) {
      const code = String(e);
      report(
        code === "FILE_BINARY"
          ? t("请选择文本文件。", "Choose a text file.")
          : code === "FILE_LARGE"
            ? t(
                "磁盘对照限 32 MiB 和 50 万行。",
                "Disk comparison supports up to 32 MiB and 500,000 lines.",
              )
            : t(
                "无法读取该文件，请重新选择。",
                "Cannot read this file. Select again.",
              ),
      );
      setComparisons((old) => ({ ...old, [version]: undefined }));
    } finally {
      setBusy(false);
    }
  }
  const slice = (rows: string[], start: number, n: number) =>
    rows.slice(start + page, start + Math.min(n, page + pageSize));
  const previous = () => change((current + n - 1) % n);
  const next = () => change((current + 1) % n);
  // Some native file pickers return focus to the document rather than a child
  // of the dialog. Handle the command while this modal owns the workspace.
  const bindings = useShortcuts();
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      const id = matchShortcut(e, bindings);
      if (
        (id !== "prevDiff" && id !== "nextDiff") ||
        busy ||
        !n ||
        !ref.current?.open
      )
        return;
      e.preventDefault();
      if (id === "prevDiff") previous();
      else next();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  return (
    <Modal
      className="tri-dialog tri-disk"
      ref={ref}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2 id={heading}>{t("会话与磁盘对照", "Compare session with disk")}</h2>
        <button
          className="icon"
          aria-label={t("关闭", "Close")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        <p>
          {t(
            "为每份快照选择对应的磁盘文件。只读比较，保留草稿和恢复副本。",
            "Choose the matching disk file for each snapshot. This read-only review keeps your drafts and restored copies intact.",
          )}
        </p>
        <div className="tri-disk-files">
          {versions.map((v) => (
            <button
              key={v}
              data-testid={"three-disk-" + v}
              aria-pressed={v === version}
              disabled={busy}
              onClick={() => {
                setVersion(v);
                change(0);
                report("");
              }}
            >
              <b>{names[v]}</b>
              <bdi title={session.inputs[v].name}>{session.inputs[v].name}</bdi>
              {comparisons[v] && (
                <span>
                  {comparisons[v].diff.hunks.length || <Check size={15} />}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="tri-disk-route">
          <button
            className="outline"
            ref={diskButton}
            data-testid="three-disk-pick"
            disabled={busy}
            onClick={() => void check()}
          >
            <FolderOpen />
            {t("选择磁盘文件", "Choose disk file")}
          </button>
          <code title={match?.file.path}>
            <bdi dir="ltr">
              {match?.file.path ?? t("尚未选择", "No file selected")}
            </bdi>
          </code>
          {match && (
            <button
              className="icon"
              aria-label={t("重新读取磁盘文件", "Reload disk file")}
              data-testid="three-disk-refresh"
              disabled={busy}
              onClick={() => void check(match.file.path)}
            >
              <RefreshCw />
            </button>
          )}
        </div>
        {busy && <p role="status">{t("正在核对…", "Comparing…")}</p>}
        {error && <p role="alert">{error}</p>}
        {match && !busy && (
          <>
            <div
              className="tri-disk-status"
              role="status"
              data-testid="three-disk-count"
            >
              <strong>
                {n
                  ? t("差异块", "Change") + " " + (current + 1) + " / " + n
                  : t("文本和换行符一致", "Text and line endings match")}
              </strong>
              <span>{match.file.encoding}</span>
              {n > 1 && (
                <>
                  <button
                    className="icon"
                    aria-label={t("上一处差异", "Previous change")}
                    onClick={previous}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    className="icon"
                    aria-label={t("下一处差异", "Next change")}
                    onClick={next}
                  >
                    <ArrowDown />
                  </button>
                </>
              )}
            </div>
            {hunk && (
              <>
                <div
                  className="tri-disk-grid"
                  key={version + "-" + current + "-" + page}
                >
                  {([0, 1] as const).map((side) => {
                    const start = side ? hunk.rightStart : hunk.leftStart;
                    const own = side ? hunk.rightLen : hunk.leftLen;
                    const rows = slice(
                      side ? match.after : match.before,
                      start,
                      own,
                    );
                    const other = side
                      ? slice(match.before, hunk.leftStart, hunk.leftLen)
                      : slice(match.after, hunk.rightStart, hunk.rightLen);
                    return (
                      <section
                        className={side ? "tri-right" : "tri-left"}
                        key={side}
                      >
                        <strong>
                          {side
                            ? t("磁盘内容", "Disk")
                            : t("会话快照", "Snapshot")}{" "}
                          ·{" "}
                          <bdi>
                            {side ? basename(match.file.path) : snapshot.name}
                          </bdi>
                        </strong>
                        <div
                          tabIndex={0}
                          className="tri-disk-code"
                          role="region"
                          aria-label={
                            side
                              ? t("磁盘内容", "Disk")
                              : t("会话快照", "Snapshot")
                          }
                        >
                          {rows.length ? (
                            <Lines
                              rows={rows}
                              start={start + page + 1}
                              mark
                              reference={other}
                            />
                          ) : (
                            <p>{t("此处无内容", "No content here")}</p>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
                {rowCount > pageSize && (
                  <div className="tri-disk-status">
                    <button
                      disabled={!page}
                      onClick={() => setPage(page - pageSize)}
                    >
                      {t("上页", "Previous page")}
                    </button>
                    {page + 1}–{Math.min(rowCount, page + pageSize)} /{" "}
                    {rowCount}
                    <button
                      disabled={page + pageSize >= rowCount}
                      onClick={() => setPage(page + pageSize)}
                    >
                      {t("下页", "Next page")}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      <div className="dialog-buttons">
        <button
          className="primary"
          data-testid="three-disk-close"
          onClick={close}
        >
          {t("返回会话", "Back to session")}
        </button>
      </div>
    </Modal>
  );
}
