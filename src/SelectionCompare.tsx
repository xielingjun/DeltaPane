import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, X } from "lucide-react";
import { Modal } from "./Modal";
import { formatCount, messages } from "./locale";
import {
  selectedFragment,
  selectionMerge,
  selectionRows,
  type Fragment,
  type SelectionRange,
} from "./selectionText";
import type { Diff, Options, Side } from "./types";
import "./selectionCompare.css";

type Props = {
  texts: [string, string];
  ranges: [SelectionRange, SelectionRange];
  zh: boolean;
  options: Options;
  onChange: (side: Side, raw: string) => void;
  onClose: () => void;
};
type Request = {
  left: string;
  right: string;
  options: Options;
  lines: [number, number];
  labels: [string, string];
  result?: string;
};
const sides = [0, 1] as const;
const pageSize = 100;

function position({ a, b, text }: Fragment) {
  return a.line + ":" + a.col + (text ? "–" + b.line + ":" + b.col : "");
}

function cell(
  rows: ReturnType<typeof selectionRows>,
  index: number,
  start: number,
) {
  const row = rows.read(index);
  if (!row) return <div className="sc-gap" aria-hidden />;
  const content: ReactNode[] = [];
  let offset = 0;
  for (const [a, b] of row.spans) {
    content.push(
      row.body.slice(offset, a),
      <mark key={a}>{row.body.slice(a, b)}</mark>,
    );
    offset = b;
  }
  content.push(row.body.slice(offset));
  return (
    <div className={row.changed ? "sc-changed" : ""}>
      <span className="sc-number">{start + row.i}</span>
      <code>
        {content}
        {(row.ending || row.markedEnding) && (
          <span className={row.markedEnding ? "sc-ending marked" : "sc-ending"}>
            {row.ending || "EOF"}
          </span>
        )}
      </code>
    </div>
  );
}

function Comparison({
  request,
  diff,
  zh,
}: {
  request: Request;
  diff: Diff;
  zh: boolean;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const locale = zh ? "zh-CN" : "en";
  const { left, right, labels, lines } = request;
  const [a, b] = useMemo(
    () => [selectionRows(left, 0, diff), selectionRows(right, 1, diff)],
    [left, right, diff],
  );
  const count = diff.hunks.length;
  const first = (n: number) => a.starts[n] ?? b.starts[n] ?? 0;
  const [index, select] = useState(0);
  const [page, move] = useState(() => Math.floor(first(0) / pageSize));
  const total = Math.ceil(Math.max(a.count, b.count) / pageSize);
  const start = page * pageSize;
  const digits = String(
    Math.max(lines[0] + diff.leftLines - 1, lines[1] + diff.rightLines - 1),
  ).length;
  const focus = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    focus.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [index, page]);
  function jump(by: number) {
    const n = (index + by + count) % count;
    if (n === index)
      focus.current?.scrollIntoView({ block: "center", inline: "nearest" });
    select(n);
    move(Math.floor(first(n) / pageSize));
  }
  const summary = count
    ? formatCount(locale, count, messages[locale].changes)
    : left === right
      ? t("选区内容相同", "Selections are identical")
      : t(
          "按当前规则无差异，原文不同",
          "No changes under current rules. Original text differs.",
        );
  return (
    <>
      <div className="sc-summary">
        <span role="status">{summary}</span>
        {(count > 1 || (count === 1 && total > 1)) && (
          <>
            <button
              className="icon"
              aria-label={t("上一处差异", "Previous change")}
              onClick={() => jump(-1)}
            >
              <ChevronUp />
            </button>
            <span>
              {index + 1} / {count}
            </span>
            <button
              className="icon"
              aria-label={t("下一处差异", "Next change")}
              onClick={() => jump(1)}
            >
              <ChevronDown />
            </button>
          </>
        )}
        {diff.inlineTruncated && (
          <span>{t("部分行仅标出整行", "Some changes shown by line")}</span>
        )}
        {total > 1 && (
          <>
            <button
              className="push"
              disabled={!page}
              onClick={() => move(page - 1)}
            >
              {t("上一页", "Previous page")}
            </button>
            <span>
              {page + 1} / {total}
            </span>
            <button
              disabled={page + 1 === total}
              onClick={() => move(page + 1)}
            >
              {t("下一页", "Next page")}
            </button>
          </>
        )}
      </div>
      <div className="sc-head">
        {labels.map((label, s) => (
          <b key={s}>{label}</b>
        ))}
      </div>
      <div
        key={page}
        className="sc-table"
        style={{ "--sc-digits": digits + "ch" } as CSSProperties}
        role="region"
        tabIndex={0}
        aria-label={t("选区差异", "Selection differences")}
      >
        {Array.from(
          { length: Math.min(pageSize, Math.max(a.count, b.count) - start) },
          (_, i) => {
            const row = i + start;
            const current = count && row === first(index);
            return (
              <div
                className="sc-row"
                key={row}
                ref={current ? focus : null}
                data-current={!!current}
              >
                {cell(a, row, lines[0])}
                {cell(b, row, lines[1])}
              </div>
            );
          },
        )}
      </div>
    </>
  );
}

export function SelectionCompare({
  texts,
  ranges,
  options,
  zh,
  onChange,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot] = useState(() => {
    const rules = { ...options };
    delete rules.anchors;
    try {
      const fragments = sides.map((s) => selectedFragment(texts[s], ranges[s]));
      return { texts, rules, fragments };
    } catch {
      return;
    }
  });
  const [to, setTarget] = useState<Side>();
  const [answer, setAnswer] = useState<{
    request: Request;
    data?: Diff;
    error?: string;
  }>();
  const t = (cn: string, en: string) => (zh ? cn : en);
  const names = [t("左侧", "Left"), t("右侧", "Right")];
  const parts = snapshot?.fragments;
  const stale = !snapshot || sides.some((s) => texts[s] !== snapshot.texts[s]);
  const { request, issue } = useMemo<{
    request?: Request;
    issue?: string;
  }>(() => {
    if (!snapshot || !parts) return {};
    const label = (s: Side) =>
      names[s] +
      (parts[s].text ? "" : t("光标", " cursor")) +
      " · " +
      position(parts[s]);
    if (to === undefined) {
      if (!parts[0].text && !parts[1].text) return { issue: "EMPTY" };
      return {
        request: {
          left: parts[0].text,
          right: parts[1].text,
          options: snapshot.rules,
          lines: [parts[0].a.line, parts[1].a.line],
          labels: [label(0), label(1)],
        },
      };
    }
    try {
      const plan = selectionMerge(
        snapshot.texts[to],
        parts[to],
        parts[1 - to].text,
      );
      const line = parts[to].a.line;
      return {
        request: {
          left: plan.before,
          right: plan.after,
          result: plan.result,
          options: { ignoreWhitespace: false, ignoreEol: false },
          lines: [line, line],
          labels: [
            t("合并前", "Before") + " · " + label(to),
            t("合并后", "After") + " · " + names[to],
          ],
        },
      };
    } catch (e) {
      return { issue: e instanceof Error ? e.message : "RANGE" };
    }
  }, [snapshot, to, zh]);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.show();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current?.focus();
  }, [to]);
  useEffect(() => {
    if (!request || stale) return;
    let active = true;
    const { left, right, options } = request;
    invoke<Diff>("compare_text", { left, right, options }).then(
      (data) => {
        if (active) setAnswer({ request, data });
      },
      (error) => {
        if (active) setAnswer({ request, error: String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [request, stale]);
  const response = answer?.request === request ? answer : undefined;
  const error = stale ? "RANGE" : (issue ?? response?.error);
  const problems: Record<string, string> = {
    RANGE: t(
      "选区已失效，请重新选择。",
      "Selection changed. Select the text again.",
    ),
    EMPTY: t(
      "请在左右两侧分别选择要比较的代码。",
      "Select code in both panes to compare.",
    ),
    FILE_LARGE: t(
      "超出编辑限制，每侧最多 128 MiB 或 200 万行。",
      "Editor limit exceeded (128 MiB or 2 million lines per side).",
    ),
    RULE_PATTERN: t("请检查忽略行的正则表达式。", "Check the ignore pattern."),
    RULE_LIMIT: t(
      "忽略规则产生过多对齐区段，请简化规则。",
      "Too many alignment ranges. Simplify the rules.",
    ),
  };
  const ready =
    !error && !!response?.data && !!parts && parts[0].text !== parts[1].text;
  return (
    <Modal
      ref={dialog}
      className="selection-compare"
      data-testid="selection-compare"
      aria-labelledby="sc-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-title">
        <h2 id="sc-title">
          {to === undefined
            ? t("比较选区", "Compare selections")
            : t("选区合并预览", "Selection merge preview") +
              " · " +
              names[1 - to] +
              " → " +
              names[to]}
        </h2>
        <button
          className="icon"
          aria-label={t("关闭", "Close")}
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        {error ? (
          <p role="alert">
            {problems[error] ??
              t("选区比较失败。", "Selection comparison failed.")}
          </p>
        ) : request && response?.data ? (
          <>
            <Comparison request={request} diff={response.data} zh={zh} />
            <p className="sc-note">
              {to !== undefined
                ? t(
                    "仅修改目标编辑区，可一次撤销。保存前不会改写文件。",
                    "This changes only the target editor in one undoable step. Files stay untouched until saved.",
                  )
                : parts?.some((p) => !p.text)
                  ? t(
                      "未选中文本的一侧将从光标处插入。",
                      "The selected text will be inserted at the other cursor.",
                    )
                  : t(
                      "合并会用来源选区的原文替换整个目标选区，包括按规则忽略的内容。",
                      "Merging replaces the entire target selection, including text ignored by comparison rules.",
                    )}
            </p>
          </>
        ) : (
          <p role="status">{t("正在比较…", "Comparing…")}</p>
        )}
      </div>
      <div className="dialog-buttons">
        <button className="outline" onClick={onClose}>
          {t("取消", "Cancel")}
        </button>
        {to === undefined ? (
          sides.map((s) => (
            <button
              key={s}
              className={"outline" + (s ? "" : " push")}
              data-testid={s ? "selection-to-right" : "selection-to-left"}
              disabled={!ready || !parts?.[1 - s].text}
              onClick={() => setTarget(s)}
            >
              {!s && <ArrowLeft />}
              {s
                ? t("预览合并到右侧", "Preview merge right")
                : t("预览合并到左侧", "Preview merge left")}
              {!!s && <ArrowRight />}
            </button>
          ))
        ) : (
          <>
            <button
              className="outline push"
              data-testid="selection-back"
              onClick={() => setTarget(undefined)}
            >
              {t("返回比较", "Back to comparison")}
            </button>
            <button
              className="primary"
              data-testid="selection-confirm"
              disabled={!ready}
              onClick={() => {
                if (!ready || request?.result === undefined) return;
                onChange(to, request.result);
                onClose();
              }}
            >
              {t("确认合并", "Apply merge")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
