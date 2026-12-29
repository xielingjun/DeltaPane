import { useCommands, useHints } from "./commands";
import {
  useId,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  ArrowLeftRight,
  ArrowDownUp,
  CircleAlert,
  CircleMinus,
  CirclePlus,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FolderOpen,
  FolderOpenDot,
  RotateCw,
  X,
  FileText,
  Check,
  Pencil,
  Eye,
} from "lucide-react";
import { basename } from "./model";
import {
  parseBook,
  tableRows,
  zipRows,
  type FormatKind,
  type Item,
  type Archive,
  type Pair,
  type Change,
  type Book,
  type TextInput,
} from "./formats";
import { FormatsImage } from "./FormatsImage";
import { FormatsText } from "./FormatsText";
import { formatError, type Translate } from "./formatsMessages";
import { keyOptions, keyedRows, KeyError } from "./formatsKeys";
import { FormatsSlot, FormatsActions } from "./FormatsActions";
import { ReportButton } from "./Report";
import "./formats.css";

export type { FormatKind };
type Props = {
  zh: boolean;
  kind: FormatKind;
  paths: Pair<string>;
  onPaths: (paths: Pair<string>) => void;
  active?: boolean;
};

const extensions = {
  image: ["png", "jpg", "jpeg", "webp", "bmp"],
  table: ["xlsx", "csv", "tsv"],
  zip: ["zip"],
};
const sides = [0, 1] as const;
const kinds = { image: FileImage, table: FileSpreadsheet, zip: FileArchive };
const marks = {
  leftOnly: CircleMinus,
  rightOnly: CirclePlus,
  modified: Pencil,
  same: Check,
  moved: ArrowDownUp,
};
const size = (bytes: number) => new Intl.NumberFormat().format(bytes) + " B";
export function FormatsView({
  zh,
  kind,
  paths,
  onPaths,
  active = true,
}: Props) {
  const t: Translate = (cn, en) => (zh ? cn : en);
  const name = {
    image: t("图片比较", "Image comparison"),
    table: t("表格比较", "Table comparison"),
    zip: t("压缩包比较", "ZIP comparison"),
  }[kind];
  const [reload, refresh] = useState(0);
  const [error, report] = useState("");
  const Icon = kinds[kind];
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  async function choose(side?: 0 | 1) {
    try {
      report("");
      const file = await open({
        directory: false,
        multiple: side === undefined,
        title: name,
        filters: [{ name, extensions: extensions[kind] }],
      });
      if (!file) return;
      const chosen = Array.isArray(file) ? file : [file];
      if (chosen.length > 2) throw Error("FORMAT_PAIR");
      const next: Pair<string> = [...paths];
      if (chosen.length === 2) onPaths([chosen[0], chosen[1]]);
      else if (chosen.length) {
        next[side ?? (paths[0] && !paths[1] ? 1 : 0)] = chosen[0];
        onPaths(next);
      }
      refresh((x) => x + 1);
    } catch (e) {
      report(formatError(e, zh));
    }
  }
  useCommands({ open: active && (() => void choose()) });
  const missing = !paths[0] || !paths[1];
  const swap = t("交换左右两侧", "Swap sides");
  const again = t("重新载入", "Reload files");
  const sideLabels = [t("左侧", "Left"), t("右侧", "Right")];
  return (
    <section className="formats workspace" aria-label={name} dir="ltr">
      <div className="toolbar">
        <button data-testid="format-open" onClick={() => void choose()}>
          <FolderOpen />
          {t("打开文件", "Open files")}
        </button>
        <button
          data-testid="format-swap"
          className="icon"
          title={swap}
          aria-label={swap}
          disabled={paths.every((p) => !p)}
          onClick={() => onPaths([paths[1], paths[0]])}
        >
          <ArrowLeftRight />
        </button>
        <button
          data-testid="format-refresh"
          className="icon"
          title={again}
          aria-label={again}
          disabled={missing}
          onClick={() => refresh((x) => x + 1)}
        >
          <RotateCw />
        </button>
        <i />
        <Icon aria-hidden />
        <strong>{name}</strong>
        <div className="push fm-actions" ref={setSlot} />
        <span className="fm-ext">
          {extensions[kind].join(" / ").toUpperCase()}
        </span>
      </div>
      <div className="paths">
        {sides.map((side) => (
          <div key={side}>
            <button
              className="filename-select"
              data-testid={"format-open-" + side}
              title={paths[side] || sideLabels[side]}
              onClick={() => void choose(side)}
            >
              <FolderOpenDot />
              <span>{sideLabels[side]}</span>
              <b dir="auto">
                {basename(paths[side]) || t("选择文件", "Choose file")}
              </b>
              <small>
                {paths[side].slice(0, -basename(paths[side]).length)}
              </small>
            </button>
            {paths[side] && (
              <button
                className="icon"
                aria-label={t("关闭", "Close ") + sideLabels[side]}
                onClick={() => {
                  const next: Pair<string> = [...paths];
                  next[side] = "";
                  onPaths(next);
                }}
              >
                <X />
              </button>
            )}
          </div>
        ))}
      </div>
      {error && (
        <div role="alert" className="error">
          <CircleAlert />
          {error}
          <button className="push" onClick={() => report("")}>
            {t("关闭", "Dismiss")}
          </button>
        </div>
      )}
      {missing ? (
        <div className="fm-empty">
          {sides.map((side) => (
            <div key={side}>
              <button className="outline" onClick={() => void choose(side)}>
                <Icon />
                {paths[side]
                  ? basename(paths[side])
                  : t("选择", "Choose ") +
                    sideLabels[side] +
                    t("文件", " file")}
              </button>
              {!paths[side] && (
                <span>{t("也可将文件拖到此处", "Or drop a file here")}</span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="workspace" key={JSON.stringify([paths, kind, reload])}>
          <FormatsSlot.Provider value={slot}>
            {kind === "image" ? (
              <FormatsImage paths={paths} zh={zh} t={t} />
            ) : (
              <Records
                kind={kind}
                paths={paths}
                t={t}
                zh={zh}
                active={active}
              />
            )}
          </FormatsSlot.Provider>
        </div>
      )}
    </section>
  );
}

type Source = Pair<Archive> | Pair<TextInput | { xml: Record<string, string> }>;
function Records({
  kind,
  paths,
  zh,
  t,
  active,
}: {
  kind: "zip" | "table";
  paths: Pair<string>;
  zh: boolean;
  t: Translate;
  active: boolean;
}) {
  const [data, setData] = useState<Source>();
  const [error, report] = useState<unknown>();
  const [separator, setSeparator] = useState("");
  const [sheet, setSheet] = useState("");
  const [keyMode, setKeyMode] = useState(false);
  const [primary, setPrimary] = useState("");
  const [all, showAll] = useState(false);
  const [query, setQuery] = useState("");
  const zip = kind === "zip";
  useEffect(() => {
    let live = true;
    void Promise.all(
      paths.map((path) => invoke("format_read", { path, kind })),
    ).then(
      (result) => {
        if (live) setData(result as Source);
      },
      (e) => {
        if (live) report(e);
      },
    );
    return () => {
      live = false;
    };
  }, [kind, paths[0], paths[1]]);
  const info = useMemo(() => {
    if (!data) return;
    try {
      if (zip)
        return {
          rows: zipRows(data as Pair<Archive>),
          encoding: ["ZIP", "ZIP"],
        };
      const books = sides.map((i) =>
        parseBook(
          (data as Pair<TextInput | { xml: Record<string, string> }>)[i],
          separator || (/\.tsv$/i.test(paths[i]) ? "\t" : ","),
        ),
      ) as Pair<Book>;
      if (books.some((b) => b.csv) && books.some((b) => b.sheets.size !== 1))
        throw Error("FORMAT_SHEETS");
      return {
        books,
        encoding: books.map((b) => b.encoding),
      };
    } catch (e) {
      return { error: e };
    }
  }, [data, zip, separator, paths[0], paths[1]]);
  const sheets = useMemo(
    () =>
      info?.books && !info.books.some((b) => b.csv)
        ? Array.from(new Set(info.books.flatMap((b) => [...b.sheets.keys()])))
        : [],
    [info],
  );
  const aligned = useMemo(() => {
    if (!keyMode || !info?.books) return;
    try {
      return { source: keyOptions(info.books, sheet) };
    } catch (error) {
      return { error };
    }
  }, [info, keyMode, sheet]);
  const primaryKey = primary || aligned?.source?.options[0];
  const result = useMemo(() => {
    if (!aligned)
      return { rows: info?.books ? tableRows(info.books) : info?.rows };
    if (!aligned.source || !primaryKey) return { error: aligned.error };
    try {
      return { rows: keyedRows(aligned.source, primaryKey) };
    } catch (error) {
      return { error };
    }
  }, [info, aligned, primaryKey]);
  const filtered = useMemo(() => {
    const rows = result?.rows ?? [];
    const needle = query.trim().toLocaleLowerCase();
    const visible = rows.filter(
      (r) =>
        (!sheet || r.sheet === sheet) &&
        (!needle ||
          [
            r.sheet,
            r.name,
            r.leftAt,
            r.rightAt,
            r.left && "value" in r.left ? r.left.value : "",
            r.right && "value" in r.right ? r.right.value : "",
            r.left && "value" in r.left ? r.left.formula : "",
            r.right && "value" in r.right ? r.right.formula : "",
          ].some((x) => x?.toLocaleLowerCase().includes(needle))),
    );
    const changed = visible.filter((r) => r.state !== "same");
    return {
      rows: all ? visible : changed,
      changed: changed.length,
      total: visible.length,
    };
  }, [result, all, sheet, query]);
  const problem = error || info?.error || result.error;
  const containsDelimited = !zip && paths.some((p) => !/\.xlsx$/i.test(p));
  const labels = {
    same: t("相同", "Same"),
    modified: t("修改", "Modified"),
    leftOnly: t("仅左侧", "Left only"),
    rightOnly: t("仅右侧", "Right only"),
    moved: t("移动", "Moved"),
  };
  const header = zip
    ? t("内部路径", "Member path")
    : keyMode
      ? t("主键 / 列名", "Key / column")
      : t("工作表 / 单元格", "Sheet / cell");
  const left = t("左侧", "Left"),
    right = t("右侧", "Right");
  const mode = primaryKey
    ? t("主键", "Key") + " · " + primaryKey
    : t("按坐标", "By address");
  function build(redact: boolean) {
    const describe = (value: Item | undefined, at?: string) =>
      [
        at,
        value && "type" in value ? typeLabel(value.type, t) : "",
        display(value, t, true),
      ]
        .filter(Boolean)
        .join(" · ");
    return {
      title: zip
        ? t("压缩包比较", "ZIP comparison")
        : t("表格比较", "Table comparison"),
      paths,
      summary: [
        zip ? "BLAKE3" : mode,
        !zip && sheet,
        all
          ? t("包含相同项", "Includes identical entries")
          : t("仅差异", "Differences only"),
        query.trim() && t("已筛选", "Filtered"),
        t("差异数 ", "Changes ") + filtered.changed + " / " + filtered.total,
      ]
        .filter(Boolean)
        .join(" · "),
      columns: [
        header,
        t("状态", "State"),
        left + " · " + info!.encoding![0],
        right + " · " + info!.encoding![1],
      ],
      rows: filtered.rows.map((r, i) => [
        zip && redact ? t("成员 ", "Entry ") + (i + 1) : entryName(r, t),
        labels[r.state],
        describe(r.left, r.leftAt),
        describe(r.right, r.rightAt),
      ]),
    };
  }
  return (
    <>
      <FormatsActions>
        {!zip && info?.books && (
          <>
            <select
              aria-label={t("对齐方式", "Alignment")}
              value={keyMode ? "key" : "address"}
              data-testid="format-alignment"
              onChange={(e) => {
                setKeyMode(e.target.value === "key");
                setPrimary("");
              }}
            >
              <option value="address">{t("按坐标", "By address")}</option>
              <option value="key">{t("按主键", "By key")}</option>
            </select>
            {aligned?.source && (
              <select
                data-testid="format-key"
                aria-label={t("主键列", "Key column")}
                value={primaryKey}
                title={primaryKey}
                onChange={(e) => setPrimary(e.target.value)}
              >
                {aligned.source.options.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        {!!result.rows && !problem && <ReportButton zh={zh} build={build} />}
      </FormatsActions>
      <div className="summary fm-summary">
        <b role="status" data-testid="format-count">
          {problem
            ? t("比较失败", "Comparison failed")
            : !info
              ? t("正在读取…", "Reading…")
              : t(
                  filtered.changed + " 处差异",
                  filtered.changed +
                    (filtered.changed === 1 ? " change" : " changes"),
                ) +
                " / " +
                filtered.total}
        </b>
        {containsDelimited && (
          <select
            aria-label={t("分隔符", "Separator")}
            data-testid="format-delimiter"
            value={separator}
            onChange={(e) => {
              setSeparator(e.target.value);
              setPrimary("");
            }}
          >
            <option value="">{t("按扩展名", "By extension")}</option>
            <option value=",">{t("逗号", "Comma")}</option>
            <option value=";">{t("分号", "Semicolon")}</option>
            <option value={"\t"}>{t("制表符", "Tab")}</option>
          </select>
        )}
        {!!sheets.length && (
          <select
            data-testid="format-sheet"
            aria-label={t("工作表", "Sheet")}
            value={sheet}
            onChange={(e) => {
              setSheet(e.target.value);
              setPrimary("");
            }}
          >
            <option value="">{t("全部工作表", "All sheets")}</option>
            {sheets.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        <label>
          <input
            type="checkbox"
            data-testid="format-all"
            checked={all}
            onChange={(e) => showAll(e.target.checked)}
          />
          {t("显示相同项", "Include identical")}
        </label>
        <input
          className="push"
          data-testid="format-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            zip
              ? t("筛选内部路径", "Filter member paths")
              : t("筛选单元格或值", "Filter cells or values")
          }
          aria-label={t("筛选结果", "Filter results")}
        />
      </div>
      {problem ? (
        <div role="alert" className="error">
          <CircleAlert />
          {problem instanceof KeyError && problem.at && (
            <b className="fm-issue-at">
              {(problem.side ? right : left) + " " + problem.at}
            </b>
          )}
          {formatError(problem, zh)}
        </div>
      ) : (
        info?.encoding &&
        result.rows && (
          <ResultList
            key={JSON.stringify([
              query,
              all,
              sheet,
              separator,
              keyMode,
              primaryKey,
            ])}
            labels={labels}
            header={header}
            primaryKey={primaryKey}
            rows={filtered.rows}
            t={t}
            zh={zh}
            active={active}
            archive={zip ? (data as Pair<Archive>) : undefined}
            paths={paths}
            encoding={info.encoding}
          />
        )
      )}
    </>
  );
}

function typeLabel(type: string, t: Translate) {
  const types: Record<string, string> = {
    row: t("行", "Row"),
    column: t("列", "Column"),
    text: t("文本", "Text"),
    sheet: t("工作表", "Sheet"),
    n: t("数值", "Number"),
    b: t("布尔值", "Boolean"),
    d: t("日期", "Date"),
    e: t("错误", "Error"),
  };
  return Object.hasOwn(types, type) ? types[type] : type;
}
function display(item: Item | undefined, t: Translate, detail = false) {
  if (!item) return t("（不存在）", "(missing)");
  if ("hash" in item)
    return item.name.endsWith("/")
      ? t("目录", "Folder")
      : detail
        ? size(item.size) + " · BLAKE3\n" + item.hash
        : size(item.size) + " · " + item.hash.slice(0, 12);
  if (item.type === "sheet") return t("空工作表", "Empty sheet");
  const value = item.value === "" ? t("（空值）", "(empty)") : item.value;
  return item.formula ? item.formula + "  →  " + value : value;
}
function entryName(r: Change, t: Translate) {
  return (
    (r.sheet ? r.sheet + " / " : "") +
    (r.axis && r.axis !== "cell" ? typeLabel(r.axis, t) + " / " : "") +
    (r.name || t("工作表", "Sheet"))
  );
}
const rowHeight = 34;
function ResultList({
  header,
  labels,
  primaryKey,
  rows,
  archive,
  paths,
  encoding,
  t,
  zh,
  active,
}: {
  header: string;
  labels: Record<Change["state"], string>;
  primaryKey?: string;
  rows: Change[];
  archive?: Pair<Archive>;
  paths: Pair<string>;
  encoding: string[];
  t: Translate;
  zh: boolean;
  active: boolean;
}) {
  const uid = useId();
  const [index, select] = useState(0);
  const [top, scroll] = useState(0);
  const [height, resize] = useState(600);
  const [opened, openText] = useState<Change>();
  const list = useRef<HTMLDivElement>(null);
  const first = Math.max(0, Math.floor(top / rowHeight) - 4),
    end = Math.min(rows.length, Math.ceil((top + height) / rowHeight) + 4);
  const row = rows[index];
  const canOpen = (current: Change | undefined) =>
    !!archive && !!current && !current.name.endsWith("/");
  useLayoutEffect(() => {
    if (!list.current) return;
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.height),
    );
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (index * rowHeight < el.scrollTop) el.scrollTop = index * rowHeight;
    if ((index + 1) * rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = (index + 1) * rowHeight - el.clientHeight;
  }, [index, height]);
  function move(step: number) {
    for (let n = 1; n <= rows.length; n++) {
      const i = (index + step * n + rows.length) % rows.length;
      if (rows[i].state !== "same") {
        select(i);
        break;
      }
    }
  }
  const hint = useHints();
  useCommands({
    nextDiff: active && !!rows.length && (() => move(1)),
    prevDiff: active && !!rows.length && (() => move(-1)),
  });
  const openLabel = t("比较文本", "Compare text");
  return (
    <>
      <div className="fm-columns fm-head">
        <span>{header}</span>
        <span>{t("状态", "State")}</span>
        <span>{t("左侧", "Left") + " · " + encoding[0]}</span>
        <span>{t("右侧", "Right") + " · " + encoding[1]}</span>
      </div>
      <div
        className="fm-list"
        ref={list}
        data-testid="format-rows"
        tabIndex={0}
        role="listbox"
        aria-label={header}
        aria-activedescendant={
          row && index >= first && index < end ? uid + "-" + index : undefined
        }
        onScroll={(e) => scroll(e.currentTarget.scrollTop)}
        onKeyDown={(e) => {
          let next = index;
          switch (e.key) {
            case "ArrowDown":
              next++;
              break;
            case "ArrowUp":
              next--;
              break;
            case "PageDown":
              next += Math.max(1, Math.floor(height / rowHeight) - 1);
              break;
            case "PageUp":
              next -= Math.max(1, Math.floor(height / rowHeight) - 1);
              break;
            case "Home":
              next = 0;
              break;
            case "End":
              next = rows.length - 1;
              break;
            case "Enter":
              if (canOpen(row)) openText(row);
              break;
            default:
              return;
          }
          e.preventDefault();
          select(Math.max(0, Math.min(rows.length - 1, next)));
        }}
      >
        <div style={{ height: rowHeight * rows.length, position: "relative" }}>
          {rows.slice(first, end).map((r, i) => {
            const Mark = marks[r.state],
              position = i + first;
            return (
              <div
                key={r.key}
                id={uid + "-" + position}
                className={"fm-columns fm-row " + r.state}
                role="option"
                aria-selected={position === index}
                aria-setsize={rows.length}
                aria-posinset={position + 1}
                style={{ top: position * rowHeight, height: rowHeight }}
                onClick={() => {
                  select(position);
                  list.current?.focus();
                }}
                onDoubleClick={() => {
                  if (canOpen(r)) openText(r);
                }}
              >
                <span title={entryName(r, t)}>
                  {r.sheet && !primaryKey && <small>{r.sheet} / </small>}
                  {r.axis && r.axis !== "cell" && (
                    <small>{typeLabel(r.axis, t)} / </small>
                  )}
                  <bdi>{r.name || t("工作表", "Sheet")}</bdi>
                </span>
                <span>
                  <Mark aria-hidden />
                  {labels[r.state]}
                </span>
                <span>
                  {r.leftAt && <small>{r.leftAt} · </small>}
                  {display(r.left, t).slice(0, 500).split("\n", 1)[0]}
                </span>
                <span>
                  {r.rightAt && <small>{r.rightAt} · </small>}
                  {display(r.right, t).slice(0, 500).split("\n", 1)[0]}
                </span>
              </div>
            );
          })}
        </div>
        {!rows.length && (
          <div className="fm-none">
            {t("没有符合条件的项目", "No matching entries")}
          </div>
        )}
      </div>
      {row && (
        <div className="fm-details">
          <div className="fm-focus">
            <b>
              <bdi>{entryName(row, t)}</bdi>
            </b>
            {archive && (
              <button
                data-testid="format-preview"
                className="outline"
                disabled={!canOpen(row)}
                onClick={() => openText(row)}
              >
                <FileText />
                {openLabel}
              </button>
            )}
            <button
              className="icon"
              aria-label={t("上一处差异", "Previous change")}
              onClick={() => move(-1)}
            >
              <ArrowUp />
            </button>
            <button
              className="icon"
              aria-label={t("下一处差异", "Next change")}
              onClick={() => move(1)}
            >
              <ArrowDown />
            </button>
          </div>
          <div className="fm-pair">
            {[row.left, row.right].map((item, i) => (
              <pre
                role="region"
                key={i}
                tabIndex={0}
                aria-label={
                  i
                    ? t("右侧详情", "Right details")
                    : t("左侧详情", "Left details")
                }
              >
                {row.leftAt && <small>{i ? row.rightAt : row.leftAt} · </small>}
                {item && "type" in item && (
                  <small>{typeLabel(item.type, t) + "  "}</small>
                )}
                {display(item, t, true)}
              </pre>
            ))}
          </div>
        </div>
      )}
      <footer>
        <span>
          <Eye aria-hidden />
          {t("只读", "Read-only")}
        </span>
        <span>
          {archive
            ? t(
                "按解压内容比较，不写出文件",
                "Compares uncompressed bytes in memory",
              )
            : primaryKey
              ? t(
                  "首行为列名，按主键配对，不执行公式",
                  "First row as headers. Matched by key. Formulas off.",
                )
              : t(
                  "按坐标比较，公式不执行",
                  "By cell address. Formulas are never evaluated.",
                )}
        </span>
        <span className="push">
          {hint("nextDiff", t("下一处差异", "Next change"))}
        </span>
      </footer>
      {opened && archive && (
        <FormatsText
          row={opened}
          paths={paths}
          archive={archive}
          zh={zh}
          t={t}
          close={() => openText(undefined)}
        />
      )}
    </>
  );
}
