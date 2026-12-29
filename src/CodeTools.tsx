import { useCommands, useHints } from "./commands";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Text } from "@codemirror/state";
import {
  AlignHorizontalSpaceAround,
  ArrowRight,
  ChevronsDownUp,
  ChevronsUpDown,
  MoveRight,
  TextSelect,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { Modal } from "./Modal";
import { SelectionCompare } from "./SelectionCompare";
import type { Anchor, Diff, Options, Side } from "./types";
import {
  addAnchor,
  defaults,
  fontStack,
  lineHeight,
  settingsFrom,
  validFont,
  type EditorSettings,
} from "./codeReview";
import "./codeTools.css";

const key = "deltapane.editor.1";
export function useEditorSettings() {
  const [settings, set] = useState(() =>
    settingsFrom(localStorage.getItem(key)),
  );
  useLayoutEffect(() => {
    const reload = () => set(settingsFrom(localStorage.getItem(key)));
    const storage = (event: StorageEvent) => {
      if (event.key === key) reload();
    };
    window.addEventListener(key, reload);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(key, reload);
      window.removeEventListener("storage", storage);
    };
  }, []);
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--df-font", fontStack(settings.font));
    style.setProperty("--df-size", settings.size + "px");
    style.setProperty("--df-tab", String(settings.tab));
    style.setProperty("--df-row", lineHeight(settings.size) + "px");
  }, [settings]);
  return settings;
}

type Snapshot = { doc: Text; from: number; to: number; head: number };
type Props = {
  zh: boolean;
  settings: EditorSettings;
  folded: boolean;
  expanded: boolean;
  toggle: () => void;
  refold: () => void;
  anchors: Anchor[];
  onAlign: (anchors: Anchor[]) => void;
  diff: Diff | null;
  options: Options;
  texts: [string, string];
  read: () => [Snapshot, Snapshot];
  onSelectionMerge: (side: Side, raw: string) => void;
  onNavigate: (index: number) => void;
};
type Panel = { zh: boolean; title: string; close: () => void };
function Shell({
  zh,
  title,
  close,
  children,
}: Panel & { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.show();
    el.querySelector<HTMLInputElement>("input")?.focus();
    return () => el.close();
  }, []);
  return (
    <Modal
      className="code-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
          onClick={close}
          aria-label={zh ? "关闭" : "Close"}
        >
          <X />
        </button>
      </div>
      {children}
    </Modal>
  );
}
function Settings({
  settings,
  ...panel
}: Panel & { settings: EditorSettings }) {
  const [draft, change] = useState(settings);
  const t = (cn: string, en: string) => (panel.zh ? cn : en);
  const number = (
    name: "size" | "tab" | "context",
    label: string,
    min: number,
    max: number,
  ) => (
    <label>
      {label}
      <input
        data-testid={"code-" + name}
        type="number"
        min={min}
        max={max}
        required
        value={Number.isFinite(draft[name]) ? draft[name] : ""}
        onChange={(e) => change({ ...draft, [name]: e.target.valueAsNumber })}
      />
    </label>
  );
  return (
    <Shell {...panel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!validFont(draft.font)) return;
          localStorage.setItem(
            key,
            JSON.stringify({ ...draft, font: draft.font.trim() }),
          );
          window.dispatchEvent(new Event(key));
          panel.close();
        }}
      >
        <div className="dialog-body">
          <label className="code-font">
            {t("字体", "Font family")}
            <input
              data-testid="code-font"
              value={draft.font}
              maxLength={100}
              list="code-fonts"
              autoComplete="off"
              placeholder={t("默认等宽字体", "Default monospace")}
              onChange={(e) => change({ ...draft, font: e.target.value })}
            />
            <datalist id="code-fonts">
              {[
                "Menlo",
                "Monaco",
                "SF Mono",
                "Courier New",
                "Consolas",
                "Cascadia Code",
                "JetBrains Mono",
                "Fira Code",
                "Source Code Pro",
                "Liberation Mono",
                "DejaVu Sans Mono",
              ].map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </label>
          <p>
            {t(
              "选择或输入本机字体名称，找不到时使用默认等宽字体。",
              "Choose or enter an installed font. Missing fonts use the default monospace.",
            )}
          </p>
          {!validFont(draft.font) && (
            <div role="alert">
              {t("请输入单个字体名称。", "Enter a single font name.")}
            </div>
          )}
          <div className="code-values">
            {number("size", t("字号 (px)", "Size (px)"), 10, 32)}
            {number("tab", t("Tab 宽度", "Tab width"), 1, 16)}
            {number("context", t("上下文行数", "Context lines"), 0, 50)}
          </div>
          <pre
            className="code-specimen"
            style={{
              fontFamily: fontStack(validFont(draft.font) ? draft.font : ""),
              fontSize: Math.max(10, Math.min(32, draft.size || 15)),
              tabSize: Math.max(1, Math.min(16, draft.tab || 4)),
            }}
          >
            <span>{"function"}</span>
            {" retry(attempt) {\n\t"}
            <span>{"return"}</span>
            {" attempt < 3;\n}"}
          </pre>
          <label className="code-connect">
            <input
              type="checkbox"
              data-testid="code-links"
              checked={draft.links}
              onChange={(e) => change({ ...draft, links: e.target.checked })}
            />
            {t("显示差异连接线", "Show difference connectors")}
          </label>
        </div>
        <div className="dialog-buttons">
          <button
            type="button"
            className="code-reset"
            onClick={() => change(defaults)}
          >
            {t("恢复默认", "Reset")}
          </button>
          <button type="button" className="outline" onClick={panel.close}>
            {t("取消", "Cancel")}
          </button>
          <button
            className="primary"
            data-testid="code-apply"
            disabled={!validFont(draft.font)}
          >
            {t("应用", "Apply")}
          </button>
        </div>
      </form>
    </Shell>
  );
}

function physical(doc: Text) {
  return doc.lines - Number(!doc.line(doc.lines).length);
}
function sample(doc: Text, n: number) {
  if (!Number.isInteger(n) || n < 1 || n > physical(doc)) return "—";
  const line = doc.line(n);
  return doc.sliceString(line.from, Math.min(line.to, line.from + 140)) || "↵";
}
function Align({
  snap,
  anchors,
  onAlign,
  ...panel
}: Panel &
  Pick<Props, "anchors" | "onAlign"> & { snap: [Snapshot, Snapshot] }) {
  const t = (cn: string, en: string) => (panel.zh ? cn : en);
  const limits: Anchor = [physical(snap[0].doc), physical(snap[1].doc)];
  const [point, set] = useState<Anchor>(
    () =>
      snap.map(({ doc, head }, s) =>
        Math.min(limits[s], doc.lineAt(head).number),
      ) as Anchor,
  );
  const next = addAnchor(anchors, point, limits);
  return (
    <Shell {...panel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (next) {
            onAlign(next);
            panel.close();
          }
        }}
      >
        <div className="dialog-body">
          <p>
            {t(
              "将左右光标所在行对齐，或输入其他行号。每对行的前后内容将分开比较。",
              "Pair the cursor lines or enter other line numbers. Each pair splits the comparison into independent sections.",
            )}
          </p>
          <div className="code-points">
            {([0, 1] as const).map((s) => (
              <div key={s}>
                <label>
                  {s ? t("右侧行号", "Right line") : t("左侧行号", "Left line")}
                  <input
                    data-testid={s ? "align-right" : "align-left"}
                    type="number"
                    min="1"
                    max={limits[s]}
                    required
                    value={point[s] || ""}
                    onChange={(e) => {
                      const copy: Anchor = [...point];
                      copy[s] = e.target.valueAsNumber;
                      set(copy);
                    }}
                  />
                </label>
                <code title={sample(snap[s].doc, point[s])}>
                  {sample(snap[s].doc, point[s])}
                </code>
              </div>
            ))}
          </div>
          {!next && (
            <div role="alert">
              {t(
                "请使用原文中的行号，行对不能交叉或重复。",
                "Use existing lines without repeating or crossing a pair.",
              )}
            </div>
          )}
          {anchors.length > 0 && (
            <div className="code-pairs">
              {anchors.map(([l, r], i) => (
                <div key={l}>
                  <code>
                    {l} · {sample(snap[0].doc, l)}
                  </code>
                  <ArrowRight size={15} />
                  <code>
                    {r} · {sample(snap[1].doc, r)}
                  </code>
                  <button
                    type="button"
                    className="icon"
                    aria-label={
                      t("移除对齐", "Remove pair") + " " + l + " ↔ " + r
                    }
                    onClick={() => onAlign(anchors.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="dialog-buttons">
          {anchors.length > 0 && (
            <button
              type="button"
              className="code-reset"
              data-testid="align-clear"
              onClick={() => {
                onAlign([]);
                panel.close();
              }}
            >
              {t("清除全部", "Clear all")}
            </button>
          )}
          <button className="outline" type="button" onClick={panel.close}>
            {t("关闭", "Close")}
          </button>
          <button className="primary" data-testid="align-add" disabled={!next}>
            {t("添加对齐", "Add pair")}
          </button>
        </div>
      </form>
    </Shell>
  );
}

function Moves({
  snap,
  diff,
  onNavigate,
  ...panel
}: Panel &
  Pick<Props, "onNavigate"> & { snap: [Snapshot, Snapshot]; diff: Diff }) {
  const [page, setPage] = useState(0);
  const moves = diff.moves ?? [];
  const t = (cn: string, en: string) => (panel.zh ? cn : en);
  const jump = (side: Side, row: number) => {
    const index = diff.hunks.findIndex((h) =>
      side
        ? row >= h.rightStart && row < h.rightStart + h.rightLen
        : row >= h.leftStart && row < h.leftStart + h.leftLen,
    );
    if (index >= 0) onNavigate(index);
    panel.close();
  };
  return (
    <Shell {...panel}>
      <div className="dialog-body">
        <p>
          {t(
            "点击行号跳转到原位置或新位置。合并时请分别检查两处差异。",
            "Choose a line range to jump to the source or destination. Review both changes when merging.",
          )}
        </p>
        <div className="code-moves">
          {moves
            .slice(page, page + 20)
            .map(({ leftStart: l, rightStart: r, len }) => (
              <div key={l}>
                <code>{sample(snap[0].doc, l + 1)}</code>
                <button onClick={() => jump(0, l)}>
                  {t("左 ", "L ")}
                  {l + 1}–{l + len}
                </button>
                <ArrowRight size={15} />
                <button onClick={() => jump(1, r)}>
                  {t("右 ", "R ")}
                  {r + 1}–{r + len}
                </button>
              </div>
            ))}
        </div>
      </div>
      {moves.length > 20 && (
        <div className="dialog-buttons">
          <button disabled={!page} onClick={() => setPage(page - 20)}>
            {t("上一页", "Previous")}
          </button>
          <button
            disabled={page + 20 >= moves.length}
            onClick={() => setPage(page + 20)}
          >
            {t("下一页", "Next")}
          </button>
        </div>
      )}
    </Shell>
  );
}

export function CodeTools(props: Props) {
  const { zh, folded, diff, anchors } = props;
  const [panel, show] = useState<
    "settings" | "align" | "selection" | "moves" | null
  >(null);
  const [snap, setSnap] = useState<[Snapshot, Snapshot]>();
  const open = (name: typeof panel) => {
    setSnap(props.read());
    show(name);
  };
  const close = () => {
    show(null);
    setSnap(undefined);
  };
  const t = (cn: string, en: string) => (zh ? cn : en);
  const labels = {
    settings: t("编辑器设置", "Editor settings"),
    align: t("行对齐", "Align lines"),
    selection: t("比较选区", "Compare selections"),
    moves: t("移动的代码块", "Moved blocks"),
  };
  const hint = useHints();
  useCommands({
    fold: (folded || !!diff) && props.toggle,
    align:
      !!(anchors.length || (diff?.leftLines && diff.rightLines)) &&
      (() => open("align")),
    selection: () => open("selection"),
    editorSettings: () => open("settings"),
  });
  const shared = { zh, title: panel ? labels[panel] : "", close };
  const fold = folded
    ? t("展开全部", "Expand all")
    : t("折叠相同行", "Fold unchanged");
  const moved = diff?.moves?.length ?? 0;
  return (
    <>
      {!!moved && (
        <button
          data-testid="code-moves"
          className="code-move"
          onClick={() => open("moves")}
          title={labels.moves}
        >
          <MoveRight />
          {zh ? "移动 " + moved + " 块" : moved + " moved"}
        </button>
      )}
      <button
        type="button"
        data-testid="code-fold"
        title={hint("fold", fold)}
        aria-label={fold}
        aria-pressed={folded}
        disabled={!folded && !diff}
        onClick={props.toggle}
      >
        {folded ? <ChevronsUpDown /> : <ChevronsDownUp />}
        <span>{fold}</span>
      </button>
      {folded && props.expanded && (
        <button
          title={t("重新折叠", "Collapse again")}
          data-testid="code-refold"
          aria-label={t("重新折叠", "Collapse again")}
          onClick={props.refold}
        >
          <ChevronsDownUp />
        </button>
      )}
      <button
        type="button"
        data-testid="code-align"
        disabled={!anchors.length && !(diff?.leftLines && diff.rightLines)}
        title={hint("align", labels.align)}
        aria-label={labels.align}
        aria-haspopup="dialog"
        onClick={() => open("align")}
      >
        <AlignHorizontalSpaceAround />
        <span>{labels.align}</span>
        {!!anchors.length && <strong>{anchors.length}</strong>}
      </button>
      <button
        type="button"
        data-testid="code-selection"
        title={hint("selection", labels.selection)}
        aria-label={labels.selection}
        aria-haspopup="dialog"
        onClick={() => open("selection")}
      >
        <TextSelect />
        <span>{labels.selection}</span>
      </button>
      <button
        type="button"
        data-testid="code-settings"
        title={hint("editorSettings", labels.settings)}
        aria-label={labels.settings}
        aria-haspopup="dialog"
        onClick={() => open("settings")}
      >
        <Type />
      </button>
      {panel === "settings" && (
        <Settings {...shared} settings={props.settings} />
      )}
      {panel === "align" && snap && (
        <Align
          {...shared}
          snap={snap}
          anchors={anchors}
          onAlign={props.onAlign}
        />
      )}
      {panel === "moves" && snap && diff && (
        <Moves
          {...shared}
          snap={snap}
          diff={diff}
          onNavigate={props.onNavigate}
        />
      )}
      {panel === "selection" &&
        snap &&
        (snap.some((s) => s.to > s.from) ? (
          <SelectionCompare
            zh={zh}
            ranges={snap}
            texts={props.texts}
            options={props.options}
            onClose={close}
            onChange={props.onSelectionMerge}
          />
        ) : (
          <Shell {...shared}>
            <div className="dialog-body">
              <p>
                {t(
                  "在左右两栏分别选中要比较的代码，再点“比较选区”。只选一侧时，可将选中内容插入另一侧光标处。",
                  "Select code in each pane and choose Compare selections. With one selection you can insert it at the other cursor.",
                )}
              </p>
            </div>
          </Shell>
        ))}
    </>
  );
}
