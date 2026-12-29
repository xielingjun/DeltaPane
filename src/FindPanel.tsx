import { Modal } from "./Modal";
import {
  ArrowDown,
  ArrowUp,
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  Regex,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Side } from "./types";
import type { Match, Edit, FindSpec, Outcome } from "./findEngine";
import LocalWorker from "./findWorker?worker&inline";

const issues: Record<string, [string, string]> = {
  PATTERN: [
    "正则表达式无效，请检查括号和转义。",
    "Invalid pattern. Check brackets and escapes.",
  ],
  QUERY: [
    "查找或替换内容最长 4,096 个字符。",
    "Use at most 4,096 characters per field.",
  ],
  MATCHES: [
    "超过 25,000 个匹配，请缩小范围。",
    "Over 25,000 matches. Narrow the search.",
  ],
  INPUT: [
    "文本过长。请改用大文件查找。",
    "Text too long. Try the large-file viewer.",
  ],
  RESULT: [
    "替换结果过大，请缩小范围。",
    "Result too large. Narrow the search.",
  ],
  STOPPED: ["查找已停止。", "Search stopped."],
  TIMEOUT: [
    "查找超时，已中止。请简化表达式。",
    "Timed out. Simplify the expression.",
  ],
  FAILED: ["本地查找线程不可用。", "Local search worker unavailable."],
  SAME: ["替换前后内容相同。", "No changes to apply."],
  STALE: ["文本已改变，请重新查找。", "Text changed. Search again."],
};
type Preview = { input: string; output: string; edits: Edit[]; side: Side };
type Props = {
  active: boolean;
  request: { replace: boolean } | null;
  zh: boolean;
  side: Side;
  texts: [string, string];
  paths: [string, string];
  selectedText: (s: Side) => string;
  mark: (s: Side, matches: Match[], index: number) => void;
  onChange: (s: Side, text: string) => void;
  onClose: (s: Side) => void;
};
const visible = (s: string) =>
  s.replaceAll("\r", "␍").replaceAll("\n", "↵\n").replaceAll("\t", "⇥");
const batch = 12;

function Review({
  preview,
  zh,
  filename,
  close,
  confirm,
}: {
  preview: Preview;
  zh: boolean;
  filename: string;
  close: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [offset, page] = useState(0);
  const { input, edits, side } = preview;
  const t = (cn: string, en: string) => (zh ? cn : en);
  const count = edits.length;
  useLayoutEffect(() => {
    const d = ref.current!;
    d.show();
    return () => d.close();
  }, []);
  return (
    <Modal
      ref={ref}
      className="find-review"
      aria-labelledby="find-review-title"
      data-testid="find-preview"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2 id="find-review-title">
          {t("替换预览", "Preview replacements")} ·{" "}
          {side ? t("右侧", "Right") : t("左侧", "Left")}
        </h2>
        <button
          className="icon"
          onClick={close}
          aria-label={t("关闭", "Close")}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        <bdi className="find-file">{filename}</bdi>
        <p>
          {t(
            "确认后仅修改编辑区，可一次撤销。写入文件时仍需确认。",
            "This updates the editor in one undoable step. Saving needs separate confirmation.",
          )}
        </p>
        <div
          className="find-samples"
          role="region"
          tabIndex={0}
          aria-label={t("替换前后对照", "Before and after replacements")}
          key={offset}
        >
          <div>
            <span>{t("行 · 列", "Ln · Col")}</span>
            <b>{t("当前内容", "Before")}</b>
            <b>{t("替换为", "After")}</b>
          </div>
          {edits.slice(offset, offset + batch).map((change, i) => {
            const { from, to, insert } = change;
            return (
              <div key={i + offset}>
                <span>
                  {change.line} · {change.col}
                </span>
                <pre>
                  {from === to ? (
                    <i>{t("插入点", "Insertion point")}</i>
                  ) : (
                    visible(input.slice(from, to))
                  )}
                </pre>
                <pre>
                  {insert ? visible(insert) : <i>{t("删除", "Deleted")}</i>}
                </pre>
              </div>
            );
          })}
        </div>
      </div>
      <div className="dialog-buttons">
        {count > batch && (
          <>
            <button
              className="outline"
              disabled={!offset}
              onClick={() => page(offset - batch)}
            >
              {t("上一页", "Previous")}
            </button>
            <button
              className="outline"
              disabled={offset + batch >= count}
              onClick={() => page(offset + batch)}
            >
              {t("下一页", "Next")}
            </button>
          </>
        )}
        <span>
          {count > batch
            ? offset + 1 + "–" + Math.min(count, offset + batch) + " / "
            : ""}
          {count + (zh ? " 处" : count === 1 ? " edit" : " edits")}
        </span>
        <button
          className="outline push"
          data-testid="find-cancel"
          onClick={close}
        >
          {t("取消", "Cancel")}
        </button>
        <button
          className="primary"
          data-testid="find-confirm"
          onClick={confirm}
        >
          {t("确认替换", "Apply replacements")}
        </button>
      </div>
    </Modal>
  );
}

export function FindPanel({
  request,
  active,
  zh,
  texts,
  paths,
  side,
  selectedText,
  mark,
  onChange,
  onClose,
}: Props) {
  const [open, show] = useState(false);
  const [target, setTarget] = useState<Side>(side);
  const [replace, showReplace] = useState(false);
  const [query, setQuery] = useState("");
  const [value, setValue] = useState("");
  const [regex, setRegex] = useState(false);
  const [respectCase, setCase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [index, select] = useState(0);
  const [preview, review] = useState<Preview>();
  const worker = useRef<Worker | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const input = texts[target];
  const field = useRef<HTMLInputElement>(null);
  const replaceField = useRef<HTMLInputElement>(null);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const callbacks = useRef({ selectedText, mark });
  callbacks.current = { selectedText, mark };
  const handled = useRef(request);
  useLayoutEffect(() => {
    if (!active || !request || request === handled.current) return;
    handled.current = request;
    const selected = callbacks.current.selectedText(side);
    if (selected && !/[\r\n]/.test(selected) && selected.length <= 4096) {
      setQuery(selected);
      setRegex(false);
    }
    show(true);
    showReplace(request.replace);
    setTarget(side);
    const id = requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, [request, active, side]);

  function stop() {
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = null;
  }
  function launch(spec: FindSpec) {
    stop();
    setError("");
    setBusy(true);
    const fail = (code: string) => {
      stop();
      setBusy(false);
      setError(code);
    };
    try {
      const w = new LocalWorker();
      worker.current = w;
      timer.current = window.setTimeout(() => fail("TIMEOUT"), 2200);
      w.onerror = (e) => {
        e.preventDefault();
        if (worker.current === w) fail("FAILED");
      };
      w.onmessage = ({
        data,
      }: {
        data: { ok: boolean; error: string; result: Outcome };
      }) => {
        if (worker.current !== w) return;
        stop();
        setBusy(false);
        if (!data.ok) {
          setError(data.error);
          return;
        }
        const { matches, edits, output } = data.result;
        if (!spec.replace) {
          setMatches(matches);
          select(0);
          return;
        }
        if (output === undefined || output === input) {
          setError("SAME");
          return;
        }
        review({ input, output, edits, side: target });
      };
      w.postMessage(spec);
    } catch {
      fail("FAILED");
    }
  }
  useEffect(() => {
    stop();
    setMatches([]);
    select(0);
    setError("");
    setBusy(false);
    if (!active || !open || !query) return;
    setBusy(true);
    timer.current = window.setTimeout(
      () => launch({ input, query, regex, respectCase }),
      130,
    );
    return stop;
  }, [active, open, query, regex, respectCase, input, target]);
  useLayoutEffect(() => {
    if (!active || !open || preview) return;
    callbacks.current.mark(target, matches, index);
    return () => callbacks.current.mark(target, [], 0);
  }, [target, matches, index, open, active, preview]);
  function close() {
    show(false);
    stop();
    onClose(target);
  }
  function cancel() {
    stop();
    setBusy(false);
    setError("STOPPED");
  }
  function apply() {
    if (!preview) return;
    review(undefined);
    if (preview.input !== texts[preview.side]) {
      setError("STALE");
      return;
    }
    onChange(preview.side, preview.output);
  }
  const count = matches.length;
  const move = (by: number) => {
    if (count) select((i) => (i + count + by) % count);
  };
  const plan = (which: number | "all") =>
    launch({
      input,
      query,
      regex,
      respectCase,
      replace: { value, index: which },
    });
  const toggle = t("显示或隐藏替换", "Show or hide replacement");
  const labelCase = t("区分大小写", "Match case"),
    labelRegex = t("正则表达式", "Regular expression");
  if (!open) return null;
  return (
    <>
      <section
        className="find-panel"
        role="search"
        aria-label={t("编辑区查找", "Find in editor")}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.preventDefault();
            if (busy) cancel();
            else close();
          }
        }}
      >
        <div className="find-row">
          <button
            className="icon"
            data-testid="find-expand"
            title={toggle}
            aria-label={toggle}
            aria-expanded={replace}
            onClick={() => {
              showReplace(!replace);
              if (!replace)
                requestAnimationFrame(() => replaceField.current?.focus());
            }}
          >
            {replace ? <ChevronDown /> : <ChevronRight />}
          </button>
          <select
            value={target}
            data-testid="find-side"
            aria-label={t("查找范围", "Search side")}
            onChange={(e) => setTarget(Number(e.target.value) as Side)}
          >
            <option value={0}>{t("左侧", "Left")}</option>
            <option value={1}>{t("右侧", "Right")}</option>
          </select>
          <input
            data-testid="find-query"
            ref={field}
            spellCheck={false}
            maxLength={4096}
            aria-label={t("查找内容", "Find value")}
            placeholder={
              regex
                ? t("输入正则表达式", "Enter a regular expression")
                : t("查找", "Find")
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                move(e.shiftKey ? -1 : 1);
              }
            }}
          />
          <button
            className="icon"
            data-testid="find-case"
            aria-label={labelCase}
            title={labelCase}
            aria-pressed={respectCase}
            onClick={() => setCase(!respectCase)}
          >
            <CaseSensitive />
          </button>
          <button
            className="icon"
            data-testid="find-regex"
            aria-label={labelRegex}
            title={labelRegex}
            aria-pressed={regex}
            onClick={() => setRegex(!regex)}
          >
            <Regex />
          </button>
          <span role="status" data-testid="find-count">
            {busy
              ? t("处理中…", "Working…")
              : query && !error
                ? count
                  ? index + 1 + " / " + count
                  : t("无匹配", "No matches")
                : ""}
          </span>
          {busy ? (
            <button data-testid="find-stop" onClick={cancel}>
              {t("停止", "Stop")}
            </button>
          ) : (
            <>
              <button
                className="icon"
                data-testid="find-prev"
                aria-label={t("上一处匹配", "Previous match")}
                title="Shift+Enter"
                disabled={!count}
                onClick={() => move(-1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                data-testid="find-next"
                aria-label={t("下一处匹配", "Next match")}
                title="Enter"
                disabled={!count}
                onClick={() => move(1)}
              >
                <ArrowDown />
              </button>
            </>
          )}
          <button
            className="icon"
            data-testid="find-close"
            aria-label={t("关闭查找", "Close search")}
            title="Esc"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {replace && (
          <div className="find-row find-sub">
            <span>{t("替换为", "Replace with")}</span>
            <input
              data-testid="find-value"
              ref={replaceField}
              value={value}
              maxLength={4096}
              spellCheck={false}
              aria-label={t("替换为", "Replace with")}
              placeholder={
                regex
                  ? t("支持 $1、$&、\\n、\\t", "Use $1, $&, \\n, \\t")
                  : t("留空表示删除", "Leave empty to delete")
              }
              onChange={(e) => {
                setValue(e.target.value);
                if (error === "SAME") setError("");
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !busy &&
                  count &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  plan(index);
                }
              }}
            />
            <button
              className="outline"
              data-testid="find-one"
              disabled={busy || !count}
              onClick={() => plan(index)}
            >
              {t("替换此处…", "Replace one…")}
            </button>
            <button
              className="primary"
              data-testid="find-all"
              disabled={busy || !count}
              onClick={() => plan("all")}
            >
              {t("全部替换…", "Replace all…")}
            </button>
          </div>
        )}
        {error && (
          <div role="alert" data-testid="find-error">
            {(issues[error] ?? issues.FAILED)[zh ? 0 : 1]}
          </div>
        )}
      </section>
      {preview && (
        <Review
          preview={preview}
          filename={paths[target]}
          zh={zh}
          close={() => review(undefined)}
          confirm={apply}
        />
      )}
    </>
  );
}
