import { Modal } from "./Modal";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, ChevronLeft, ChevronRight, Trash2, X } from "lucide-react";
import {
  initialRows,
  rowSources,
  rowChoice,
  pickedRow,
  checkSyntax,
  type Block,
  type Choice,
  type RowPick,
  type SyntaxResult,
  type Language,
} from "./threeModel";

type Common = { zh: boolean; close: () => void };

function Review({
  title,
  zh,
  close,
  children,
}: Common & { title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.show();
    return () => el.close();
  }, []);
  return (
    <Modal
      className="tri-dialog"
      ref={ref}
      aria-labelledby="tri-review-heading"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2 id="tri-review-heading">{title}</h2>
        <button
          className="icon"
          aria-label={zh ? "关闭" : "Close"}
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </Modal>
  );
}

const ending = (s: string) => s.match(/\r\n|\r|\n/)?.[0] ?? "";
const content = (s: string) => s.replace(/[\r\n]+$/, "");
const eolName = (s: string) =>
  ({ "\r": "CR", "\n": "LF", "\r\n": "CRLF" })[ending(s)] ?? "EOF";

export function ThreeLines({
  block,
  choice,
  close,
  zh,
  save,
}: Common & { block: Block; choice?: Choice; save: (c: Choice) => void }) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const src = useMemo(() => rowSources(block), [block]);
  const [rows, set] = useState(() => initialRows(src, choice));
  const [i, to] = useState(0);
  const pick = rows[i];
  const text = pickedRow(src, pick, i);
  const names = {
    left: t("左侧", "Left"),
    base: t("基准", "Base"),
    right: t("右侧", "Right"),
  };
  function choose(source: RowPick) {
    const next = rows.slice();
    next[i] = source;
    set(next);
  }
  function done() {
    save(rowChoice(block, src, rows));
    close();
  }
  const fallback =
    ending(src.base[i] ?? "") ||
    ending(src.left[i] ?? "") ||
    ending(src.right[i] ?? "") ||
    "\n";
  const prev = () => to(Math.max(0, i - 1));
  const next = () => to(Math.min(rows.length - 1, i + 1));
  return (
    <Review title={t("逐行选择", "Choose by line")} zh={zh} close={close}>
      <div
        className="dialog-body"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "PageDown") next();
          else if (e.key === "PageUp") prev();
          else return;
          e.preventDefault();
        }}
      >
        <div className="tri-jump">
          <label>
            {t("块内行", "Line in block")}
            <input
              type="number"
              key={i}
              min={1}
              max={rows.length}
              defaultValue={i + 1}
              data-testid="three-line-index"
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isInteger(n) && n >= 1 && n <= rows.length)
                  to(n - 1);
                else e.target.value = String(i + 1);
              }}
            />
            / {rows.length}
          </label>
          <button
            className="icon"
            disabled={!i}
            data-testid="three-line-prev"
            title="Page Up"
            aria-label={t("上一行", "Previous line")}
            onClick={prev}
          >
            <ChevronLeft />
          </button>
          <button
            className="icon"
            disabled={i === rows.length - 1}
            data-testid="three-line-next"
            title="Page Down"
            aria-label={t("下一行", "Next line")}
            onClick={next}
          >
            <ChevronRight />
          </button>
          <button
            data-testid="three-line-delete"
            className="push"
            aria-pressed={pick === "delete"}
            onClick={() => choose("delete")}
          >
            <Trash2 />
            {t("不保留此行", "Delete line")}
          </button>
        </div>
        <div className="tri-options">
          {(["left", "base", "right"] as const).map((v) => {
            const row = src[v][i];
            const line =
              block.lines[v === "base" ? 0 : v === "left" ? 1 : 2] + i;
            return (
              <button
                key={v}
                className={"tri-choice tri-" + v}
                aria-pressed={pick === v}
                disabled={row === undefined}
                data-testid={"three-line-" + v}
                onClick={() => choose(v)}
              >
                <b>
                  {names[v]}
                  {row !== undefined && " · " + line}
                </b>
                <code>
                  {row === undefined
                    ? t("此处无行", "No line")
                    : content(row) || t("（空行）", "(blank)")}
                </code>
                <small>{row !== undefined && eolName(row)}</small>
                {pick === v && <Check />}
              </button>
            );
          })}
        </div>
        <label className="tri-custom">
          {t("此行结果", "Result")}
          <input
            aria-label={t("手动修改此行", "Edit line")}
            data-testid="three-line-edit"
            spellCheck={false}
            placeholder={
              pick === "delete"
                ? t("已删除，输入可恢复", "Deleted · type to restore")
                : t("空行", "Blank")
            }
            value={content(text)}
            onChange={(e) =>
              choose({
                text:
                  e.target.value +
                  (text && e.target.value
                    ? ending(text)
                    : ending(text) || fallback),
              })
            }
          />
          <small>{pick === "delete" ? "—" : eolName(text)}</small>
        </label>
        <p>
          {t(
            "按块内相同行号对齐。未改动的行沿用当前预览，完成后请核对并确认整块。",
            "Lines align by offset in this block. Untouched lines keep the current preview. Review and confirm the block when done.",
          )}
        </p>
      </div>
      <div className="dialog-buttons">
        <button onClick={close}>{t("取消", "Cancel")}</button>
        <button
          className="primary"
          data-testid="three-lines-done"
          onClick={done}
        >
          {t("更新块预览", "Update preview")}
        </button>
      </div>
    </Review>
  );
}

type Projection = {
  text: string;
  spans: { block: number; from: number; to: number }[];
};
export type SyntaxReview = {
  preview: Projection;
  result: SyntaxResult;
  proceed: boolean;
};
export function ThreeSyntax({
  zh,
  close,
  review,
  partial,
  proceed,
  jump,
}: Common & {
  review: SyntaxReview;
  partial: boolean;
  proceed: () => void;
  jump: (index: number, offset: number) => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const [result, set] = useState(review.result);
  const { preview } = review;
  const { language, issues, skipped } = result;
  return (
    <Review
      title={t("合并结果语法检查", "Check merged syntax")}
      zh={zh}
      close={close}
    >
      <div className="dialog-body">
        <div className="tri-jump">
          <select
            aria-label={t("文件类型", "Language")}
            value={language}
            data-testid="three-syntax-language"
            onChange={(e) =>
              set(checkSyntax(preview.text, e.target.value as Language))
            }
          >
            {["JSON", "JS", "TS", "JSX", "TSX"].map((lang) => (
              <option key={lang}>{lang}</option>
            ))}
          </select>
          <strong
            role="status"
            data-testid="three-syntax-status"
            className={issues.length ? "tri-bad" : ""}
          >
            {skipped
              ? t("未完成检查", "Check skipped")
              : issues.length
                ? t("发现语法问题", "Syntax issues detected")
                : t("未发现语法问题", "No syntax issues found")}
          </strong>
        </div>
        {skipped ? (
          <p>
            {t(
              "超过 1,048,576 个 UTF-16 码元或解析失败，请在外部编辑器复核。",
              "Over 1,048,576 UTF-16 code units or parser unavailable. Check with an external editor.",
            )}
          </p>
        ) : (
          issues.length > 0 && (
            <>
              <p>
                {t(
                  "最多显示 25 处。点击变更块中的问题定位，优先检查标点、括号与引号。",
                  "Up to 25 issues. Select an issue in a change to inspect punctuation, brackets and quotes.",
                )}
              </p>
              <div className="tri-issues">
                {issues.map(({ line, column, offset, snippet }, i) => {
                  const span =
                    preview.spans.find(
                      (s) => s.from <= offset && offset < s.to,
                    ) ?? preview.spans.find((s) => s.to === offset);
                  return (
                    <button
                      key={offset}
                      disabled={!span}
                      data-testid={"three-syntax-issue-" + i}
                      onClick={() =>
                        span && jump(span.block, offset - span.from)
                      }
                    >
                      <b>
                        {line}:{column}
                      </b>
                      <code>{snippet || t("（行末）", "(end of line)")}</code>
                      <small>
                        {span
                          ? t("变更 ", "Change ") + (span.block + 1)
                          : t("未变更", "Unchanged")}
                      </small>
                    </button>
                  );
                })}
              </div>
            </>
          )
        )}
        {partial && (
          <p>
            {t(
              "包含当前草稿。尚未选择的冲突暂用基准。",
              "Includes drafts. Unselected conflicts use the base.",
            )}
          </p>
        )}
        <p>
          {t(
            "仅本地解析语法，未执行代码，也未检查类型或依赖。",
            "Local syntax parsing only. No code execution, type checking or dependency checks.",
          )}
        </p>
      </div>
      <div className="dialog-buttons">
        <button data-testid="three-syntax-close" onClick={close}>
          {t("返回核对", "Back to review")}
        </button>
        {review.proceed && (
          <button
            data-testid="three-syntax-continue"
            className="primary"
            onClick={proceed}
          >
            {t("继续预览", "Continue to preview")}
          </button>
        )}
      </div>
    </Review>
  );
}
