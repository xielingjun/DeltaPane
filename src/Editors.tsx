import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CodeTools, useEditorSettings } from "./CodeTools";
import {
  firstRow,
  foldKey,
  foldPlan,
  lineHeight,
  type EditorSettings,
  type Fold,
} from "./codeReview";
import { DiffLinks } from "./DiffLinks";
import {
  measureLinks,
  moveRows,
  sameLinks,
  type DiffLink,
} from "./linkGeometry";
import { ArrowLeft, ArrowRight } from "lucide-react";
import {
  Annotation,
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  type Range,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit, syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";
import { language } from "./syntax";
import type { Side, Diff, Hunk, Options, Anchor } from "./types";
import { EditorText } from "./editorText";
import type { EditHint } from "./model";
import { DiffMap, type Viewport } from "./DiffMap";
import { FindPanel } from "./FindPanel";
import type { Match } from "./findEngine";
import "./editors.css";

interface Inputs {
  toolHost: HTMLElement | null;
  options: Options;
  anchors: Anchor[];
  onAlign: (anchors: Anchor[]) => void;
  onSelectionMerge: (s: Side, text: string) => void;
  texts: [string, string];
  paths: [string, string];
  diff: Diff | null;
  selected: number;
  jump: number;
  active: boolean;
  side: Side;
  findRequest: { replace: boolean } | null;
  onNavigate: (index: number) => void;
  sync: boolean;
  zh: boolean;
  dark: boolean;
  onChange: (side: Side, raw: string, hint?: EditHint) => void;
  onCursor: (side: Side, line: number, column: number) => void;
  onSelect: (index: number) => void;
  onMerge: (index: number, to: Side) => void;
}

interface Props extends Inputs {
  settings: EditorSettings;
  folds: Fold[];
  expand: (folds: Fold[]) => void;
}

const tabWidth = (columns: number) => [
  EditorState.tabSize.of(columns),
  indentUnit.of(" ".repeat(columns)),
];

const rememberedSelection = EditorView.decorations.compute(
  ["selection"],
  (state) => {
    const { from, to } = state.selection.main;
    return from === to
      ? Decoration.none
      : Decoration.set([
          Decoration.mark({ class: "df-selection" }).range(from, to),
        ]);
  },
);
const start = (h: Hunk, side: Side) => (side ? h.rightStart : h.leftStart);
const size = (h: Hunk, side: Side) => (side ? h.rightLen : h.leftLen);
const height = (h: Hunk) => Math.max(h.leftLen, h.rightLen);
const gapEffect = StateEffect.define<DecorationSet>();
const paintEffect = StateEffect.define<null>();
const pasteText = Annotation.define<string>();
const gapState = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    for (const e of tr.effects) if (e.is(gapEffect)) return e.value;
    return tr.docChanged ? Decoration.none : set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const hitsEffect = StateEffect.define<DecorationSet>();
const hitsState = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    for (const e of tr.effects) if (e.is(hitsEffect)) return e.value;
    return tr.docChanged ? Decoration.none : set;
  },
  provide: (field) => EditorView.decorations.from(field),
});
class InsertPoint extends WidgetType {
  constructor(private readonly current: boolean) {
    super();
  }
  eq(other: InsertPoint) {
    return other.current === this.current;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.current
      ? "df-insert-point current"
      : "df-insert-point";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}
const hit = Decoration.mark({ class: "df-found" });
const currentHit = Decoration.mark({ class: "df-found current" });
const insertMarks = [false, true].map((current) =>
  Decoration.widget({ widget: new InsertPoint(current), side: 1 }),
);

class Gap extends WidgetType {
  constructor(
    readonly index: number,
    readonly rows: number,
    readonly only: boolean,
    readonly rowHeight: number,
  ) {
    super();
  }
  get estimatedHeight() {
    return this.rows * this.rowHeight;
  }
  eq(other: Gap) {
    return (
      this.index === other.index &&
      this.rows === other.rows &&
      this.only === other.only &&
      this.rowHeight === other.rowHeight
    );
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = "df-gap df-bottom" + (this.only ? " df-top" : "");
    if (this.index >= 0) el.dataset.hunk = String(this.index);
    else el.className = "df-align";
    el.style.height = this.estimatedHeight + "px";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
}

class FoldMarker extends WidgetType {
  constructor(
    readonly fold: Fold,
    readonly zh: boolean,
    readonly rowHeight: number,
    readonly expand: (folds: Fold[]) => void,
  ) {
    super();
  }
  get estimatedHeight() {
    return this.rowHeight;
  }
  eq(other: FoldMarker) {
    return (
      other.zh === this.zh &&
      other.rowHeight === this.rowHeight &&
      foldKey(other.fold) === foldKey(this.fold)
    );
  }
  toDOM() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "df-fold";
    const count = this.fold.len.toLocaleString(this.zh ? "zh-CN" : "en");
    button.textContent = this.zh
      ? "展开 " + count + " 行相同代码"
      : "Show " + count + " unchanged lines";
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => this.expand([this.fold]);
    return button;
  }
}

// Block decorations must be known to CodeMirror before it computes a viewport.
// A single widget can stand for an entire run of missing lines.
function gaps(view: EditorView, side: Side, props: Props) {
  const { diff, folds, anchors, settings, zh, expand } = props;
  const rowHeight = lineHeight(settings.size);
  if (!diff) return Decoration.none;
  const doc = view.state.doc,
    ranges: Range<Decoration>[] = [];
  for (const fold of folds) {
    const row = firstRow(fold, side);
    const from = doc.line(row + 1).from;
    const to = doc.line(row + fold.len).to;
    ranges.push(
      Decoration.replace({
        block: true,
        widget: new FoldMarker(fold, zh, rowHeight, expand),
      }).range(from, to),
    );
  }
  for (const point of anchors) {
    const n = point[side];
    if (n <= doc.lines)
      ranges.push(
        Decoration.line({
          class: "df-anchor",
          attributes: {
            "data-anchor": String(n),
            title: (zh ? "行对齐" : "Aligned") + " · " + point.join(" ↔ "),
          },
        }).range(doc.line(n).from),
      );
  }
  diff.hunks.forEach((h, index) => {
    // An empty CodeMirror document still contains its editable first line.
    // Leave it at the top so the user can paste into the empty side.
    const count = doc.length ? size(h, side) : 1,
      rows = height(h) - count;
    if (rows <= 0) return;
    const next = start(h, side) + count;
    const atEnd = next >= doc.lines;
    const pos = atEnd ? doc.length : doc.line(next + 1).from;
    ranges.push(
      Decoration.widget({
        widget: new Gap(index, rows, count === 0, rowHeight),
        block: true,
        side: atEnd ? 1 : -1,
      }).range(pos),
    );
  });
  for (const [which, next, rows] of diff.spaces ?? []) {
    if (which !== side) continue;
    const end = next >= doc.lines;
    ranges.push(
      Decoration.widget({
        widget: new Gap(-1, rows, false, rowHeight),
        block: true,
        side: end ? 1 : -1,
      }).range(end ? doc.length : doc.line(next + 1).from),
    );
  }
  return Decoration.set(ranges, true);
}

function lowerBound<T>(values: T[], predicate: (item: T) => boolean) {
  let a = 0,
    b = values.length;
  while (a < b) {
    const mid = (a + b) >>> 1;
    if (predicate(values[mid])) b = mid;
    else a = mid + 1;
  }
  return a;
}

const token = Decoration.mark({ class: "df-token" });

// Line and character marks are produced only for visible rows. Looking up
// the first block is logarithmic even when a file has thousands of changes.
function highlight(
  view: EditorView,
  side: Side,
  diff: Diff | null,
  selected: number,
  zh: boolean,
) {
  if (!diff) return Decoration.none;
  const { doc } = view.state;
  if (!doc.length && diff.hunks.length) {
    const cls =
      "df-empty-line df-top" +
      (selected === 0 ? " df-chosen" : "") +
      (height(diff.hunks[0]) === 1 ? " df-bottom" : "");
    return Decoration.set([
      Decoration.line({ class: cls, attributes: { "data-hunk": "0" } }).range(
        0,
      ),
    ]);
  }
  const first = doc.lineAt(view.viewport.from).number - 1;
  const end = doc.lineAt(view.viewport.to).number;
  const marks: Range<Decoration>[] = [];
  const moves = moveRows(diff, side);
  let m = lowerBound(moves, (move) => firstRow(move, side) + move.len > first);
  let i = lowerBound(diff.hunks, (h) => start(h, side) + size(h, side) > first);
  for (; i < diff.hunks.length; i++) {
    const h = diff.hunks[i],
      from = start(h, side);
    if (from >= end) break;
    const until = Math.min(end - from, size(h, side));
    let row = Math.max(0, first - from);
    let detail = lowerBound(h.inline, (d) => d.row >= row);
    for (; row < until; row++) {
      const line = doc.line(from + row + 1);
      const attrs: Record<string, string> = { "data-hunk": String(i) };
      let cls = "df-line";
      while (
        m < moves.length &&
        firstRow(moves[m], side) + moves[m].len <= from + row
      )
        m++;
      const move = moves[m];
      if (move && firstRow(move, side) <= from + row) {
        cls += " df-moved";
        attrs["data-move"] = String(move.index);
        const other = side ? move.leftStart : move.rightStart;
        attrs.title =
          (zh
            ? side
              ? "原位置 · 左侧 "
              : "新位置 · 右侧 "
            : side
              ? "Moved from left "
              : "Moved to right ") +
          (other + 1) +
          "–" +
          (other + move.len);
      }
      if (i === selected) cls += " df-chosen";
      if (row === 0) cls += " df-top";
      if (row + 1 === height(h)) cls += " df-bottom";
      const d = h.inline[detail];
      if (d?.row === row) {
        const ending = side ? d.rightEol : d.leftEol;
        if (ending !== undefined)
          attrs["data-ending"] =
            ending === "\r\n"
              ? "CRLF"
              : ending === "\r"
                ? "CR"
                : ending === "\n"
                  ? "LF"
                  : "EOF";
        for (const [a, b] of side ? d.right : d.left) {
          if (a < b && b <= line.length)
            marks.push(token.range(line.from + a, line.from + b));
        }
        detail++;
      }
      marks.push(
        Decoration.line({ class: cls, attributes: attrs }).range(line.from),
      );
    }
  }
  return Decoration.set(marks, true);
}

function labels(side: Side, zh: boolean) {
  return [
    EditorView.contentAttributes.of({
      "aria-label": zh
        ? side
          ? "右侧文本"
          : "左侧文本"
        : side
          ? "Right text"
          : "Left text",
      "aria-multiline": "true",
      spellcheck: "false",
      autocapitalize: "off",
      autocorrect: "off",
    }),
    placeholder(
      zh ? "粘贴文本，或将文件拖到这里" : "Paste text or drop a file here",
    ),
  ];
}

type Pin = { index: number; y: number };
type Link = { props: Props; measure: () => void; scroll: (side: Side) => void };

class Pane {
  readonly view: EditorView;
  readonly source: EditorText;
  private readonly syntax = new Compartment();
  private readonly tabs = new Compartment();
  private syntaxVersion = 0;
  private readonly label = new Compartment();
  private external = false;
  private diff: Diff | null = null;
  private selected = -1;
  private path: string;
  private zh: boolean;
  constructor(
    parent: HTMLDivElement,
    private readonly side: Side,
    private readonly link: Link,
  ) {
    const { texts, paths, zh } = link.props;
    this.path = paths[side];
    this.zh = zh;
    this.source = new EditorText(texts[side]);
    const paint = (view: EditorView) =>
      highlight(view, side, this.diff, this.selected, this.zh);
    const visibleMarks = ViewPlugin.fromClass(
      class {
        decorations = Decoration.none;
        update(u: ViewUpdate) {
          if (u.docChanged) this.decorations = Decoration.none;
          else if (
            u.viewportChanged ||
            u.transactions.some((t) => t.effects.some((e) => e.is(paintEffect)))
          ) {
            this.decorations = paint(u.view);
          }
        }
      },
      { decorations: (plugin) => plugin.decorations },
    );
    this.view = new EditorView({
      parent,
      doc: this.source.raw,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        gapState,
        visibleMarks,
        hitsState,
        rememberedSelection,
        this.tabs.of(tabWidth(link.props.settings.tab)),
        keymap.of([...defaultKeymap, indentWithTab]),
        this.label.of(labels(side, zh)),
        this.syntax.of(this.loadSyntax()),
        syntaxHighlighting(classHighlighter),
        EditorView.domEventHandlers({
          paste(event, view) {
            const raw = event.clipboardData?.getData("text/plain");
            if (!raw || !/[\r\n]/.test(raw)) return false;
            event.preventDefault();
            view.dispatch({
              ...view.state.replaceSelection(raw),
              scrollIntoView: true,
              annotations: [
                Transaction.userEvent.of("input.paste"),
                pasteText.of(raw),
              ],
            });
            return true;
          },
        }),
        EditorView.updateListener.of((update) => this.update(update)),
      ],
    });
    this.view.scrollDOM.tabIndex = 0;
    this.view.scrollDOM.setAttribute("role", "region");
    this.view.scrollDOM.addEventListener("scroll", () => link.scroll(side), {
      passive: true,
    });
    this.view.dom.addEventListener(
      "mousedown",
      (event) => {
        const item = (event.target as Element).closest<HTMLElement>(
          "[data-hunk]",
        );
        if (item && this.diff) link.props.onSelect(Number(item.dataset.hunk));
      },
      true,
    );
  }
  private loadSyntax(): Extension {
    const version = ++this.syntaxVersion;
    const support = language(this.path);
    if (!(support instanceof Promise)) return support;
    // A pane can change files or close while its local module is loading.
    support.then(
      (extension) => {
        if (version === this.syntaxVersion)
          this.view.dispatch({ effects: this.syntax.reconfigure(extension) });
      },
      (error) => console.warn("Syntax highlighting unavailable", error),
    );
    return [];
  }
  private update(update: ViewUpdate) {
    if (update.docChanged && !this.external) {
      this.diff = null;
      const raw = this.source.apply(
        update,
        update.transactions[0]?.annotation(pasteText),
      );
      this.link.props.onChange(this.side, raw, this.source.takeChange());
    }
    if (
      update.view.hasFocus &&
      (update.selectionSet || update.focusChanged || update.docChanged)
    ) {
      const head = update.state.selection.main.head,
        line = update.state.doc.lineAt(head);
      if (!this.external && !update.docChanged) this.reveal(head);
      this.link.props.onCursor(this.side, line.number, head - line.from + 1);
    }
    if (update.viewportChanged || update.geometryChanged || update.docChanged)
      this.link.measure();
  }
  private reveal(pos: number, end = pos) {
    const { folds, expand } = this.link.props;
    if (!folds.length) return;
    const doc = this.view.state.doc;
    const row = doc.lineAt(pos).number - 1;
    const last =
      doc.lineAt(Math.max(pos, Math.min(end, doc.length) - 1)).number - 1;
    const i = lowerBound(folds, (f) => firstRow(f, this.side) + f.len > row);
    let j = i;
    while (j < folds.length && firstRow(folds[j], this.side) <= last) j++;
    if (j > i) expand(folds.slice(i, j));
  }
  refresh(props: Props, prev: Props) {
    const { texts, paths, zh, diff, selected } = props;
    let rebuild =
      this.diff !== diff ||
      props.folds !== prev.folds ||
      props.settings !== prev.settings ||
      this.zh !== zh;
    const raw = texts[this.side],
      path = paths[this.side];
    const view = this.view;
    if (zh !== this.zh || this.selected === -1)
      view.scrollDOM.setAttribute(
        "aria-label",
        zh
          ? this.side
            ? "右侧滚动区域"
            : "左侧滚动区域"
          : this.side
            ? "Right scroll area"
            : "Left scroll area",
      );
    const effects: StateEffect<unknown>[] = [];
    if (props.settings.tab !== prev.settings.tab)
      effects.push(this.tabs.reconfigure(tabWidth(props.settings.tab)));
    const opening = this.path !== path;
    if (opening) {
      this.path = path;
      effects.push(this.syntax.reconfigure(this.loadSyntax()));
    }
    if (zh !== this.zh) {
      this.zh = zh;
      effects.push(this.label.reconfigure(labels(this.side, zh)));
    }
    if (raw !== this.source.raw) {
      this.external = true;
      this.diff = null;
      this.source.reset(raw);
      try {
        const anchor = opening
          ? 0
          : Math.min(this.source.length, view.state.selection.main.head);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: raw },
          selection: { anchor },
        });
      } finally {
        this.external = false;
      }
      rebuild = true;
    }
    if (opening) view.scrollDOM.scrollTo(0, 0);
    if (rebuild || this.selected !== selected) {
      this.diff = diff;
      this.selected = selected;
      if (rebuild) effects.push(gapEffect.of(gaps(view, this.side, props)));
      effects.push(paintEffect.of(null));
    }
    if (effects.length) view.dispatch({ effects });
    if (props.settings !== prev.settings) view.requestMeasure();
  }
  mark(matches: Match[], index: number) {
    const view = this.view,
      doc = view.state.doc;
    const ranges: Range<Decoration>[] = [];
    for (const [i, m] of matches.entries()) {
      if (m.end > doc.length) continue;
      ranges.push(
        m.start === m.end
          ? insertMarks[Number(i === index)].range(m.start)
          : (i === index ? currentHit : hit).range(m.start, m.end),
      );
    }
    const effects: StateEffect<unknown>[] = [
      hitsEffect.of(Decoration.set(ranges, true)),
    ];
    const current = matches[index];
    if (current && current.start <= doc.length) {
      this.reveal(current.start, current.end);
      effects.push(EditorView.scrollIntoView(current.start, { y: "center" }));
    }
    view.dispatch({ effects });
  }
  jump(row: number) {
    const { doc } = this.view.state;
    const pos = row < doc.lines ? doc.line(row + 1).from : doc.length;
    this.view.dispatch({
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
  }
  destroy() {
    this.syntaxVersion++;
    this.view.destroy();
  }
}

class Pair implements Link {
  readonly panes: [Pane, Pane];
  private frame = 0;
  private jumpFrame = 0;
  private leader: Side = 0;
  private readonly observer: ResizeObserver;
  private pendingJump: number | undefined;
  private alignTarget?: Anchor;
  private mirrored: [number | null, number | null] = [null, null];

  constructor(
    public props: Props,
    left: HTMLDivElement,
    right: HTMLDivElement,
    private readonly pins: (p: Pin[]) => void,
    private readonly links: (links: DiffLink[]) => void,
    private readonly viewport: (v: Viewport) => void,
  ) {
    this.panes = [new Pane(left, 0, this), new Pane(right, 1, this)];
    this.observer = new ResizeObserver(this.measure);
    this.observer.observe(left);
  }
  refresh(props: Props) {
    const prev = this.props;
    this.props = props;
    for (const p of this.panes) p.refresh(props, prev);
    if (props.active && !prev.active) {
      for (const p of this.panes) p.view.requestMeasure();
      this.measure();
    }
    if (props.sync && !prev.sync) this.scroll(this.leader);
    if (props.anchors !== prev.anchors) {
      this.alignTarget =
        props.anchors.length > prev.anchors.length
          ? props.anchors.find((a, i) => a !== prev.anchors[i])
          : undefined;
    }
    if (props.diff && this.alignTarget) {
      this.pendingJump = props.jump;
      const [left, right] = this.alignTarget;
      this.panes[0].jump(left - 1);
      this.panes[1].jump(right - 1);
      // Keep the toolbar's merge target on the pair the user just chose.
      const index = lowerBound(
        props.diff.hunks,
        (h) =>
          h.leftStart + h.leftLen >= left && h.rightStart + h.rightLen >= right,
      );
      if (props.diff.hunks.length)
        props.onSelect(Math.min(index, props.diff.hunks.length - 1));
      this.alignTarget = undefined;
    } else if (
      props.jump !== this.pendingJump &&
      props.diff?.hunks[props.selected]
    ) {
      this.pendingJump = props.jump;
      const h = props.diff.hunks[props.selected];
      // For insertions the cursor in the opposite file is *after* its spacer.
      // Navigating to both cursors would land at the end of a tall change.
      cancelAnimationFrame(this.jumpFrame);
      const anchor = h.leftLen >= h.rightLen ? 0 : 1;
      const opposite = anchor ? 0 : 1;
      const target = this.panes[anchor];
      const other = this.panes[opposite];
      this.leader = anchor;
      target.jump(start(h, anchor));
      if (size(h, opposite)) other.jump(start(h, opposite));
      // Very tall documents use CodeMirror's scaled scroll coordinates.
      // Let each editor finish measuring its own viewport before resuming
      // user-driven synchronization.
      let frames =
        Math.max(props.diff.leftLines, props.diff.rightLines) > 250_000 ? 4 : 1;
      const settle = () => {
        if (!size(h, opposite))
          other.view.scrollDOM.scrollTop = target.view.scrollDOM.scrollTop;
        this.jumpFrame = --frames ? requestAnimationFrame(settle) : 0;
        this.measure();
      };
      this.jumpFrame = requestAnimationFrame(settle);
    }
    if (
      props.diff !== prev.diff ||
      props.folds !== prev.folds ||
      props.settings !== prev.settings ||
      props.selected !== prev.selected ||
      props.jump !== prev.jump
    )
      this.measure();
  }
  scroll = (side: Side) => {
    if (this.jumpFrame) return;
    const top = this.panes[side].view.scrollDOM.scrollTop;
    const mirror = this.mirrored[side];
    this.mirrored[side] = null;
    if (mirror !== null && Math.abs(mirror - top) < 1) return;
    this.leader = side;
    if (this.props.sync) {
      const other = side === 0 ? 1 : 0;
      const dest = this.panes[other].view.scrollDOM;
      if (Math.abs(dest.scrollTop - top) >= 1) {
        dest.scrollTop = top;
        this.mirrored[other] = dest.scrollTop;
      }
    }
    this.measure();
  };
  measure = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.props.active) return;
      const view = this.panes[this.leader].view;
      const scroller = view.scrollDOM;
      const docHeight = Math.max(1, scroller.scrollHeight);
      const visibleHeight = scroller.clientHeight;
      const top = scroller.scrollTop / docHeight;
      const height = visibleHeight / docHeight;
      const origin = scroller.getBoundingClientRect().top;
      const pins: Pin[] = [];
      const rowHeight = lineHeight(this.props.settings.size);
      this.links(
        this.props.settings.links
          ? measureLinks(
              [this.panes[0].view, this.panes[1].view],
              this.props.diff,
            )
          : [],
      );
      const seen = new Set<number>();
      for (const row of view.contentDOM.querySelectorAll<HTMLElement>(
        "[data-hunk]",
      )) {
        const index = Number(row.dataset.hunk);
        if (seen.has(index) || !this.props.diff?.hunks[index]) continue;
        const bounds = row.getBoundingClientRect();
        // A pin must sit on its own changed row. Do not clamp a partly
        // visible row onto an unchanged neighbour at either viewport edge.
        // A tall insertion spacer may hold the pin at its visible top.
        const y = Math.max(0, bounds.top - origin);
        const bottom = Math.min(visibleHeight, bounds.bottom - origin);
        if (bottom - y < rowHeight - 0.5) continue;
        seen.add(index);
        pins.push({ index, y });
      }
      // Change gap outlines only after measuring all pin positions.
      for (const pane of this.panes) {
        for (const gap of pane.view.contentDOM.querySelectorAll<HTMLElement>(
          ".df-gap",
        ))
          gap.classList.toggle(
            "df-chosen",
            Number(gap.dataset.hunk) === this.props.selected,
          );
      }
      this.viewport({ top, height });
      this.pins(pins);
    });
  };
  destroy() {
    this.observer.disconnect();
    for (const pane of this.panes) pane.destroy();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.jumpFrame);
  }
}

export function Editors(inputs: Inputs) {
  const settings = useEditorSettings();
  const [folded, setFolded] = useState(false);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [links, setLinks] = useState<DiffLink[]>([]);
  const { diff, anchors } = inputs;
  const plan = useMemo(
    () => (folded && diff ? foldPlan(diff, settings.context, anchors) : []),
    [folded, diff, settings.context, anchors],
  );
  useLayoutEffect(() => {
    setOpened((old) => (old.size ? new Set() : old));
  }, [plan]);
  const folds = useMemo(
    () => (opened.size ? plan.filter((f) => !opened.has(foldKey(f))) : plan),
    [plan, opened],
  );
  const props: Props = {
    ...inputs,
    settings,
    folds,
    expand: (ranges) =>
      setOpened((old) => {
        const next = new Set(old);
        for (const f of ranges) next.add(foldKey(f));
        return next;
      }),
  };

  const left = useRef<HTMLDivElement>(null),
    right = useRef<HTMLDivElement>(null);
  const pair = useRef<Pair | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [viewport, setViewport] = useState<Viewport>({ top: 0, height: 1 });
  useLayoutEffect(() => {
    const instance = new Pair(
      props,
      left.current!,
      right.current!,
      (next) =>
        setPins((old) =>
          old.length === next.length &&
          old.every((p, i) => p.index === next[i].index && p.y === next[i].y)
            ? old
            : next,
        ),
      (next) => setLinks((old) => (sameLinks(old, next) ? old : next)),
      (next) =>
        setViewport((old) =>
          old.top === next.top && old.height === next.height ? old : next,
        ),
    );
    pair.current = instance;
    return () => {
      pair.current = null;
      instance.destroy();
    };
  }, []);
  useLayoutEffect(() => {
    pair.current?.refresh(props);
  }, [props]);
  return (
    <div className="df-workbench">
      {props.toolHost &&
        createPortal(
          <CodeTools
            {...props}
            folded={folded}
            toggle={() => setFolded(!folded)}
            refold={() => setOpened(new Set())}
            expanded={opened.size > 0}
            read={() => {
              const read = (s: Side) => {
                const state = pair.current!.panes[s].view.state;
                const { from, to, head } = state.selection.main;
                return { doc: state.doc, from, to, head };
              };
              return [read(0), read(1)];
            }}
          />,
          props.toolHost,
        )}
      <FindPanel
        request={props.findRequest}
        active={props.active}
        side={props.side}
        zh={props.zh}
        texts={props.texts}
        paths={props.paths}
        onChange={props.onChange}
        selectedText={(s) => {
          const state = pair.current?.panes[s].view.state;
          if (!state) return "";
          const range = state.selection.main;
          return range.to - range.from <= 4096
            ? state.sliceDoc(range.from, range.to)
            : "";
        }}
        mark={(s, m, i) => pair.current?.panes[s].mark(m, i)}
        onClose={(s) => pair.current?.panes[s].view.focus()}
      />
      <div
        className={
          props.diff?.hunks.length ? "df-editors df-has-map" : "df-editors"
        }
      >
        <div ref={left} className="df-pane df-left" data-side="left" />
        <div className="df-rail">
          {props.diff && settings.links && (
            <DiffLinks links={links} selected={props.selected} />
          )}
          {pins.map(
            ({ index, y }) =>
              props.diff?.hunks[index] && (
                <div
                  className={
                    "df-pin" + (props.selected === index ? " df-current" : "")
                  }
                  style={{ top: y }}
                  key={index}
                >
                  {([0, 1] as const).map((to) => {
                    const label = props.zh
                      ? to
                        ? "预览合并到右侧"
                        : "预览合并到左侧"
                      : to
                        ? "Preview merge to right"
                        : "Preview merge to left";
                    const Icon = to ? ArrowRight : ArrowLeft;
                    return (
                      <button
                        key={to}
                        type="button"
                        aria-label={label + " (" + (index + 1) + ")"}
                        title={label}
                        onClick={() => {
                          props.onSelect(index);
                          props.onMerge(index, to);
                        }}
                      >
                        <Icon size={17} strokeWidth={2} />
                      </button>
                    );
                  })}
                </div>
              ),
          )}
        </div>
        <div ref={right} className="df-pane df-right" data-side="right" />
        {props.diff && props.diff.hunks.length > 0 && (
          <DiffMap
            folds={folds}
            diff={props.diff}
            selected={props.selected}
            zh={props.zh}
            dark={props.dark}
            viewport={viewport}
            onNavigate={props.onNavigate}
          />
        )}
      </div>
    </div>
  );
}
