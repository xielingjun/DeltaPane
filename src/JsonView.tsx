import { useCommands, useHints } from "./commands";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Braces,
  CircleCheck,
  CircleAlert,
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  ArrowDownUp,
  Pencil,
  CircleMinus,
  CirclePlus,
  X,
} from "lucide-react";
import type { JsonChange, Side } from "./types";
import "./json.css";

type Row = JsonChange & { moveLeftTo?: string; moveRightTo?: string };
type Model = {
  left: string;
  right: string;
  arrayKey: string;
  changes: Row[];
  moves: number;
  error?: string;
};
type Props = {
  left: string;
  right: string;
  missingInputs: readonly Side[];
  zh: boolean;
  ask: (question: {
    title: string;
    body: ReactNode;
    action: string;
    run: () => void;
    warning?: boolean;
  }) => void;
  perform: (job: () => Promise<void>) => void;
  routeLabel: (to: Side) => string;
  apply: (to: Side, text: string) => void;
};
const heightPerRow = 38;
const icons = {
  modified: Pencil,
  moved: ArrowDownUp,
  leftOnly: CircleMinus,
  rightOnly: CirclePlus,
};

function problem(raw: string, zh: boolean) {
  const keyErrors: Record<string, [string, string]> = {
    KEY_UNKNOWN: [
      "对象数组中未找到此主键。",
      "No object array contains this key.",
    ],
    KEY_MISSING: ["数组项缺少主键", "Missing key at"],
    KEY_DUPLICATE: ["数组主键重复", "Duplicate key at"],
    KEY_INVALID: [
      "主键必须是字符串、数字或布尔值",
      "Key must be a string, number or boolean at",
    ],
  };
  const prefix = raw.startsWith("L ")
    ? zh
      ? "左侧 "
      : "Left "
    : raw.startsWith("R ")
      ? zh
        ? "右侧 "
        : "Right "
      : "";
  const body = prefix ? raw.slice(2) : raw;
  const code = body.split(" ", 1)[0];
  if (Object.prototype.hasOwnProperty.call(keyErrors, code))
    return prefix + keyErrors[code][zh ? 0 : 1] + body.slice(code.length);
  if (!zh) return prefix + body;
  return (
    prefix +
    body
      .replace("duplicate object key", "存在重复键")
      .replace("expected a JSON value", "需要有效的 JSON 值")
      .replace("expected a string", "需要带双引号的字符串")
      .replace("unexpected trailing content", "末尾包含多余内容")
      .replace("invalid number", "数字格式无效")
      .replace("unterminated string", "字符串未闭合")
      .replace("invalid string", "字符串或转义无效")
      .replace("nesting exceeds 128", "嵌套超过 128 层")
      .replace("expected ',' or '}'", "应为逗号或右花括号")
      .replace("expected ',' or ']'", "应为逗号或右方括号")
      .replace("expected ':'", "缺少冒号")
  );
}

function FullResult({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="json-result"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{label}</summary>
      {open && <pre tabIndex={0}>{text}</pre>}
    </details>
  );
}

export function JsonView({
  left,
  right,
  missingInputs,
  zh,
  ask,
  perform,
  routeLabel,
  apply,
}: Props) {
  const [result, setResult] = useState<Model>();
  const [draft, setDraft] = useState("");
  const [arrayKey, setArrayKey] = useState("");
  const [selected, select] = useState(0);
  const afterMerge = useRef(0);
  const focusResult = useRef(false);
  const [topRow, setTopRow] = useState(0);
  const [height, setHeight] = useState(800);
  const ref = useRef<HTMLDivElement>(null);
  const arrayId = useId();
  const t = (cn: string, en: string) => (zh ? cn : en);
  const empty = missingInputs.length > 0;
  const busy =
    !empty &&
    (!result ||
      result.left !== left ||
      result.right !== right ||
      result.arrayKey !== arrayKey);
  const rows = empty || busy ? [] : (result?.changes ?? []);
  const count = rows.length;
  const current = rows[selected];
  const pending = draft !== arrayKey;
  const disabled = !current || pending;
  const missing = t("不存在", "Missing");
  const kind = {
    moved: t("移动", "Move"),
    modified: t("修改", "Modified"),
    leftOnly: t("仅左侧", "Left only"),
    rightOnly: t("仅右侧", "Right only"),
  };
  const pointer = (row: Row, s: Side) =>
    ((s === 0 ? row.leftPath : row.rightPath) ?? row.path) || t("根值", "Root");
  const where = (row: Row) =>
    [
      row.identity,
      pointer(row, 0),
      ...(pointer(row, 0) !== pointer(row, 1) ? [pointer(row, 1)] : []),
    ]
      .filter(Boolean)
      .join(" · ");
  const start = Math.max(0, topRow - 5);
  const end = start + Math.ceil(height / heightPerRow) + 11;

  useEffect(() => {
    if (empty) return;
    let valid = true;
    const finish = (changes: Row[], error?: string) => {
      if (!valid) return;
      const moves = changes.reduce(
        (n, row) => n + Number(row.kind === "moved"),
        0,
      );
      setResult({ left, right, arrayKey, changes, moves, error });
      const index = Math.min(
        afterMerge.current,
        Math.max(0, changes.length - 1),
      );
      if (!changes.length) focusResult.current = false;
      afterMerge.current = 0;
      select(index);
      setTopRow(index);
    };
    invoke<Row[]>("compare_json", { left, right, arrayKey: arrayKey || null })
      .then((changes) => finish(changes))
      .catch((error) => finish([], String(error)));
    return () => {
      valid = false;
    };
  }, [left, right, arrayKey, empty]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const measure = () => setHeight(panel.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [result, busy, empty]);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || !current) return;
    if (focusResult.current) {
      panel.focus({ preventScroll: true });
      focusResult.current = false;
    }
    const top = selected * heightPerRow;
    if (panel.scrollTop > top) panel.scrollTop = top;
    else if (top + heightPerRow > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = top + heightPerRow - panel.clientHeight;
    setTopRow(Math.floor(panel.scrollTop / heightPerRow));
  }, [selected, current]);

  function navigate(step: number) {
    if (count) select((selected + step + count) % count);
  }
  function merge(to: Side) {
    if (disabled) return;
    const moved = current.kind === "moved";
    const before = to === 0 ? current.left : current.right;
    const source = to === 0 ? current.right : current.left;
    const destPath = pointer(current, to);
    const afterPath =
      (to === 0 ? current.moveLeftTo : current.moveRightTo) ?? destPath;
    const operation = moved
      ? t("移动数组项", "Move array item")
      : source === null
        ? t("删除", "Delete")
        : before === null
          ? t("新增", "Insert")
          : t("替换", "Replace");
    perform(async () => {
      const text = await invoke<string>("preview_json_merge", {
        left,
        right,
        arrayKey: arrayKey || null,
        index: selected,
        toRight: to === 1,
      });
      ask({
        title:
          t("JSON 合并预览", "JSON merge preview") +
          " · " +
          (to ? t("合并到右侧", "Merge right") : t("合并到左侧", "Merge left")),
        action: t("确认合并", "Apply merge"),
        warning: source === null,
        body: (
          <>
            <p className="merge-route">
              <span>{routeLabel(to === 0 ? 1 : 0)}</span>
              <ArrowRight size={16} aria-hidden />
              <span>{routeLabel(to)}</span>
            </p>
            <p>
              {operation}
              {current.identity ? " · " + current.identity : ""}
            </p>
            <div className="preview-grid">
              <div>
                <b>
                  {t("当前内容", "Before")} · {destPath}
                </b>
                <pre className="before" tabIndex={0}>
                  {before ?? missing}
                </pre>
              </div>
              <div>
                <b>
                  {t("合并后", "After")} · {afterPath}
                </b>
                <pre className="after" tabIndex={0}>
                  {(moved ? before : source) ?? missing}
                </pre>
              </div>
            </div>
            {moved && (
              <p>
                {t(
                  "仅调整顺序，保留目标记录的全部字段。",
                  "Only the order changes. The destination record keeps its own fields.",
                )}
              </p>
            )}
            <FullResult
              text={text}
              label={t(
                "查看合并后的完整 JSON",
                "Inspect the complete merged JSON",
              )}
            />
            <p>
              {t(
                "只修改目标编辑区。保存前不会改写磁盘文件。",
                "Only the destination buffer changes. The file stays untouched until you save.",
              )}
            </p>
          </>
        ),
        run: () => {
          afterMerge.current = selected;
          focusResult.current = true;
          apply(to, text);
        },
      });
    });
  }
  const hint = useHints();
  useCommands({
    nextDiff: !!count && (() => navigate(1)),
    prevDiff: !!count && (() => navigate(-1)),
    mergeLeft: !disabled && (() => merge(0)),
    mergeRight: !disabled && (() => merge(1)),
  });
  let message: string | undefined;
  if (missingInputs.length === 1)
    message =
      missingInputs[0] === 0
        ? t("请打开左侧 JSON 文件", "Open the left JSON file")
        : t("请打开右侧 JSON 文件", "Open the right JSON file");
  else if (empty)
    message = t(
      "打开两个 JSON 文件，或在文本模式粘贴内容。",
      "Open two JSON files or paste content in Text mode.",
    );
  else if (busy) message = t("正在比较字段…", "Comparing fields…");
  else if (result?.error) message = problem(result.error, zh);
  else if (!count) message = t("JSON 内容一致", "JSON values match");
  const isKeyError = result?.error?.includes("KEY_");
  const labelPrev = t("上一处", "Previous");
  const labelNext = t("下一处", "Next");
  const labelLeft = t("合并到左侧", "Merge left");
  const labelRight = t("合并到右侧", "Merge right");
  const keyHelp = t(
    "输入字段名（如 id），按回车匹配记录。留空按下标比较。",
    "Enter a field name such as id to pair records. Leave blank to compare by index.",
  );
  return (
    <div className="json-view">
      <div className="summary json-actions">
        <b role="status" aria-label={t("选中的差异", "Selected change")}>
          {count ? selected + 1 : 0} / {count}
        </b>
        <button
          className="icon"
          data-testid="json-prev"
          disabled={!count}
          title={hint("prevDiff", labelPrev)}
          aria-label={labelPrev}
          onClick={() => navigate(-1)}
        >
          <ArrowUp aria-hidden />
        </button>
        <button
          className="icon"
          data-testid="json-next"
          disabled={!count}
          title={hint("nextDiff", labelNext)}
          aria-label={labelNext}
          onClick={() => navigate(1)}
        >
          <ArrowDown aria-hidden />
        </button>
        <i />
        <button
          data-testid="json-merge-left"
          disabled={disabled}
          title={hint("mergeLeft", labelLeft)}
          aria-label={labelLeft}
          onClick={() => merge(0)}
        >
          <ArrowLeft aria-hidden />
          {labelLeft}
        </button>
        <button
          data-testid="json-merge-right"
          disabled={disabled}
          title={hint("mergeRight", labelRight)}
          aria-label={labelRight}
          onClick={() => merge(1)}
        >
          <ArrowRight aria-hidden />
          {labelRight}
        </button>
        <span className="json-context">
          {pending
            ? t("应用主键后可合并", "Apply the key to enable merging")
            : result?.moves && count
              ? zh
                ? `${result.moves} 项移动 · ${count - result.moves} 处字段差异`
                : `Moves ${result.moves} · Field changes ${count - result.moves}`
              : t("忽略对象键顺序", "Object key order ignored")}
        </span>
        <form
          className="push"
          onSubmit={(e) => {
            e.preventDefault();
            focusResult.current = !!(pending && !empty);
            setArrayKey(draft);
          }}
        >
          <label htmlFor={arrayId}>{t("数组主键", "Array key")}</label>
          <input
            id={arrayId}
            data-array-key=""
            data-testid="json-key"
            value={draft}
            placeholder={t("按下标", "By index")}
            title={keyHelp}
            aria-description={keyHelp}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                setDraft(arrayKey);
              }
            }}
          />
          {(draft || arrayKey) && (
            <button
              type="button"
              className="icon"
              aria-label={t("恢复按下标比较", "Compare by index")}
              title={t("恢复按下标比较", "Compare by index")}
              onClick={() => {
                setDraft("");
                setArrayKey("");
              }}
            >
              <X aria-hidden />
            </button>
          )}
          <button
            className={pending ? "primary" : "outline"}
            type="submit"
            data-testid="json-apply-key"
            disabled={!pending}
          >
            {t("应用", "Apply")}
          </button>
        </form>
      </div>
      {message ? (
        <div className="notice" role="status">
          {empty || busy ? (
            <Braces aria-hidden />
          ) : result?.error ? (
            <CircleAlert aria-hidden />
          ) : (
            <CircleCheck aria-hidden />
          )}
          <strong>{message}</strong>
          {result?.error && !busy && !empty && (
            <small>
              {isKeyError
                ? t(
                    "检查主键名称和唯一性，或清空主键以按下标比较。",
                    "Check key spelling and uniqueness or clear it to compare by index.",
                  )
                : t(
                    "请在文本模式检查对应的行和列。",
                    "Check the line and column in Text mode.",
                  )}
            </small>
          )}
        </div>
      ) : (
        <>
          <div className="json-cols">
            <b>{t("字段路径", "JSON Pointer")}</b>
            <b>{t("左侧值", "Left value")}</b>
            <b>{t("右侧值", "Right value")}</b>
          </div>
          <div
            className="json-list"
            ref={ref}
            tabIndex={0}
            role="listbox"
            aria-label={t("JSON 差异", "JSON changes")}
            aria-activedescendant={
              selected >= start && selected < end
                ? arrayId + "-json-row-" + selected
                : undefined
            }
            onScroll={(e) =>
              setTopRow(Math.floor(e.currentTarget.scrollTop / heightPerRow))
            }
            onKeyDown={(e) => {
              if (
                e.altKey ||
                e.ctrlKey ||
                e.metaKey ||
                e.nativeEvent.isComposing
              )
                return;
              const page = Math.max(1, Math.floor(height / heightPerRow));
              const positions: Record<string, number> = {
                ArrowUp: selected - 1,
                ArrowDown: selected + 1,
                Home: 0,
                End: count - 1,
                PageUp: selected - page,
                PageDown: selected + page,
              };
              if (!Object.prototype.hasOwnProperty.call(positions, e.key))
                return;
              e.preventDefault();
              select(Math.max(0, Math.min(count - 1, positions[e.key])));
            }}
          >
            <div style={{ height: count * heightPerRow, position: "relative" }}>
              {rows.slice(start, end).map((row, j) => {
                const i = start + j;
                const Icon = icons[row.kind];
                const moved = row.kind === "moved";
                return (
                  <div
                    key={i}
                    role="option"
                    className="json-row"
                    id={arrayId + "-json-row-" + i}
                    style={{ top: i * heightPerRow }}
                    aria-selected={selected === i}
                    aria-posinset={i + 1}
                    aria-setsize={count}
                    onClick={() => {
                      select(i);
                      ref.current?.focus({ preventScroll: true });
                    }}
                  >
                    <span title={kind[row.kind] + " · " + where(row)}>
                      <Icon aria-label={kind[row.kind]} size={15} />
                      {moved
                        ? kind.moved + " · " + row.identity
                        : row.path || t("根值", "Root")}
                    </span>
                    <span className={row.left === null ? "absent" : "before"}>
                      {moved ? pointer(row, 0) : (row.left ?? missing)}
                    </span>
                    <span className={row.right === null ? "absent" : "after"}>
                      {moved ? pointer(row, 1) : (row.right ?? missing)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          {current && (
            <div className="json-preview">
              <div>
                {kind[current.kind]} · {where(current)}
              </div>
              <pre
                role="region"
                tabIndex={0}
                aria-label={t("左侧值", "Left value")}
              >
                {current.left ?? missing}
              </pre>
              <pre
                role="region"
                tabIndex={0}
                aria-label={t("右侧值", "Right value")}
              >
                {current.right ?? missing}
              </pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}
