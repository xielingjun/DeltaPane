import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Delete, Keyboard, RotateCcw, Search, X } from "lucide-react";
import { Modal } from "./Modal";
import {
  alternateShortcut,
  commands,
  defaultShortcuts,
  formatShortcut,
  macShortcuts,
  recordedShortcut,
  sameShortcuts,
  saveShortcuts,
  shortcutConflict,
  shortcutIssue,
  useShortcuts,
  type CommandId,
} from "./shortcuts";
import "./shortcuts.css";

const defaults = defaultShortcuts();
const labels: Record<CommandId, [string, string]> = {
  newTab: ["新建标签", "New tab"],
  closeTab: ["关闭当前标签", "Close tab"],
  reopenTab: ["恢复已关闭的标签", "Reopen closed tab"],
  nextTab: ["下一个标签", "Next tab"],
  prevTab: ["上一个标签", "Previous tab"],
  newWindow: ["新建窗口", "New window"],
  detach: ["将当前标签移至新窗口", "Move tab to new window"],
  recent: ["最近与工作区", "Recent & workspace"],
  shortcuts: ["键盘快捷键设置", "Keyboard shortcuts"],
  open: ["打开文件或恢复三方会话", "Open files or restore a session"],
  save: ["保存所选侧或三方会话", "Save selected side or session"],
  saveAs: ["另存为", "Save as"],
  find: ["查找", "Find"],
  replace: ["查找替换", "Find and replace"],
  undo: ["撤销", "Undo"],
  redo: ["重做", "Redo"],
  nextDiff: ["下一处差异", "Next change"],
  prevDiff: ["上一处差异", "Previous change"],
  mergeLeft: ["向左合并", "Merge left"],
  mergeRight: ["向右合并", "Merge right"],
  text: ["文本比较", "Text comparison"],
  directory: ["目录比较", "Folder comparison"],
  json: ["JSON 比较", "JSON comparison"],
  three: ["三方合并", "Three-way merge"],
  session: ["大文件与 Hex", "Large files & Hex"],
  nextRegion: ["下一个工作区域", "Next workspace region"],
  prevRegion: ["上一个工作区域", "Previous workspace region"],
  confirmConflict: ["确认当前冲突的预览", "Confirm conflict preview"],
  fold: ["折叠或展开相同代码", "Fold or expand unchanged lines"],
  align: ["手动对齐行", "Align lines manually"],
  selection: ["比较选区", "Compare selections"],
  editorSettings: ["编辑器设置", "Editor settings"],
  sync: ["同步滚动", "Synchronized scrolling"],
  theme: ["切换深浅色主题", "Toggle theme"],
  language: ["切换界面语言", "Switch language"],
  git: ["Git 历史", "Git history"],
  more: ["更多比较", "More comparisons"],
  moveTabLeft: ["向左移动标签", "Move tab left"],
  moveTabRight: ["向右移动标签", "Move tab right"],
};
const groups: [[string, string], CommandId[]][] = [
  [
    ["标签与窗口", "Tabs & windows"],
    [
      "newTab",
      "closeTab",
      "reopenTab",
      "nextTab",
      "prevTab",
      "moveTabLeft",
      "moveTabRight",
      "newWindow",
      "detach",
      "recent",
    ],
  ],
  [
    ["文件与编辑", "Files & editing"],
    ["open", "save", "saveAs", "find", "replace", "undo", "redo"],
  ],
  [
    ["比较与合并", "Compare & merge"],
    [
      "nextDiff",
      "prevDiff",
      "mergeLeft",
      "mergeRight",
      "confirmConflict",
      "fold",
      "align",
      "selection",
      "sync",
      "editorSettings",
    ],
  ],
  [
    ["视图与导航", "Views & navigation"],
    [
      "text",
      "directory",
      "json",
      "three",
      "session",
      "git",
      "more",
      "nextRegion",
      "prevRegion",
      "theme",
      "language",
      "shortcuts",
    ],
  ],
];

export function ShortcutDialog({
  zh,
  onClose,
}: {
  zh: boolean;
  onClose: () => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const lang = zh ? 0 : 1;
  const saved = useShortcuts();
  const [base, setBase] = useState(saved);
  const [draft, setDraft] = useState(saved);
  const [record, listen] = useState<CommandId>();
  const [query, search] = useState("");
  const [onlyChanged, filter] = useState(false);
  const [problem, warn] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const changed = commands.filter((id) => draft[id] !== defaults[id]);
  const dirty = !sameShortcuts(draft, base);
  const stale = !sameShortcuts(base, saved);
  const remote = t(
    "其他窗口已更新快捷键，请载入最新设置。",
    "Another window changed these shortcuts. Load the latest settings.",
  );
  const error = stale ? remote : problem;

  function reload() {
    setBase(saved);
    setDraft(saved);
    listen(undefined);
    warn("");
  }

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.show();
    field.current?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (stale && !dirty && !record) reload();
  }, [saved, dirty, record, stale]);

  function assign(id: CommandId, value: string) {
    const issue = shortcutIssue(value);
    const conflict = shortcutConflict(draft, id, value);
    if (issue === "modifier")
      warn(
        t(
          "请加上修饰键，或使用 F1 至 F24。",
          "Add a modifier or use F1 to F24.",
        ),
      );
    else if (issue === "reserved")
      warn(
        formatShortcut(value) +
          t(
            " 是系统或编辑保留键，请换一个组合。",
            " is reserved for system or editing actions. Try a different shortcut.",
          ),
      );
    else if (issue)
      warn(
        t(
          "无法识别此组合，请重试。",
          "Unsupported shortcut. Try a different combination.",
        ),
      );
    else if (conflict)
      warn(
        formatShortcut(value) +
          t(" 已用于「", " is assigned to “") +
          labels[conflict][lang] +
          t(
            "」，请先清除该绑定或换一个组合。",
            "”. Clear it first or try a different shortcut.",
          ),
      );
    else {
      warn("");
      listen(undefined);
      setDraft({ ...draft, [id]: value });
    }
  }
  function cancelRecord() {
    listen(undefined);
    warn("");
  }
  useLayoutEffect(() => {
    if (!record) return;
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (
        event.key === "Tab" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        cancelRecord();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (
        event.repeat ||
        [
          "Shift",
          "Control",
          "Alt",
          "Meta",
          "AltGraph",
          "CapsLock",
          "Fn",
        ].includes(event.key)
      )
        return;
      if (event.key === "Escape") return cancelRecord();
      if (
        ["Delete", "Backspace"].includes(event.key) &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey
      )
        return assign(record, "");
      const value = recordedShortcut(event);
      if (!value)
        return warn(
          t(
            "无法识别此组合，请重试。",
            "Unsupported shortcut. Try a different combination.",
          ),
        );
      assign(record, value);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancelRecord);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancelRecord);
    };
  }, [record, draft, zh]);

  function save() {
    const failure = saveShortcuts(draft, base);
    if (!failure) return onClose();
    if (failure === "changed") warn(remote);
    else if (failure === "storage")
      warn(
        t(
          "本地存储不可用，快捷键尚未保存。",
          "Local storage unavailable. Shortcuts were not saved.",
        ),
      );
    else
      warn(
        t(
          "存在无效或冲突的快捷键，请检查设置。",
          "Check for invalid or duplicate shortcuts.",
        ),
      );
  }
  const needle = query.trim().toLowerCase();
  const rows = groups
    .map(([group, ids]) => ({
      group: group[lang],
      items: ids.filter((id) => {
        if (onlyChanged && !changed.includes(id)) return false;
        const v = draft[id],
          alt = alternateShortcut(id, v);
        return (
          !needle ||
          [
            ...group,
            ...labels[id],
            v,
            alt,
            formatShortcut(v),
            formatShortcut(alt),
            formatShortcut(v, false),
            formatShortcut(alt, false),
          ].some((s) => s.toLowerCase().includes(needle))
        );
      }),
    }))
    .filter((g) => g.items.length);
  const empty = t("未设置", "Unassigned");
  const help = record
    ? t(
        "按下新的组合键，Esc 取消录制，退格键清除。",
        "Press a shortcut. Esc cancels recording. Backspace clears the binding.",
      )
    : t(
        "点击快捷键即可录制，保存后应用到所有窗口。",
        "Select a shortcut to record it. Saving updates all windows.",
      );

  return (
    <Modal
      ref={dialog}
      data-testid="shortcuts-dialog"
      className="shortcut-dialog"
      aria-labelledby="shortcut-title"
      aria-describedby="shortcut-help"
      onCancel={(e) => {
        e.preventDefault();
        if (record) cancelRecord();
        else onClose();
      }}
    >
      <div className="dialog-title">
        <h2 id="shortcut-title">
          <Keyboard aria-hidden size={20} />
          {t("键盘快捷键", "Keyboard shortcuts")}
        </h2>
        <button
          className="icon"
          onClick={onClose}
          aria-label={t("关闭", "Close")}
        >
          <X />
        </button>
      </div>
      <div className="shortcut-filter">
        <label>
          <Search size={16} aria-hidden />
          <input
            ref={field}
            type="search"
            data-testid="shortcut-search"
            value={query}
            placeholder={t("搜索命令或快捷键", "Search commands or shortcuts")}
            aria-label={t("搜索命令或快捷键", "Search commands or shortcuts")}
            onChange={(e) => {
              search(e.target.value);
              warn("");
            }}
          />
        </label>
        <button
          aria-pressed={onlyChanged}
          data-testid="shortcut-modified"
          onClick={() => {
            filter(!onlyChanged);
            warn("");
          }}
        >
          {t("已修改", "Modified")} · {changed.length}
        </button>
      </div>
      <div
        className="shortcut-list"
        role="region"
        tabIndex={0}
        aria-label={t("命令列表", "Commands")}
      >
        {rows.map(({ group, items }) => (
          <section key={group}>
            <h3>{group}</h3>
            {items.map((id) => {
              const name = labels[id][lang];
              const v = draft[id],
                alt = alternateShortcut(id, v);
              const recording = id === record;
              const edit = t("录制快捷键", "Record shortcut") + " · " + name;
              const del = t("清除快捷键", "Clear shortcut") + " · " + name;
              const reset =
                t("恢复默认", "Restore default") +
                " · " +
                name +
                " · " +
                (formatShortcut(defaults[id]) || empty);
              return (
                <div
                  className="shortcut-row"
                  key={id}
                  data-recording={recording}
                >
                  <span className="shortcut-name">
                    {name}
                    {v !== defaults[id] && (
                      <span
                        className="shortcut-changed"
                        title={t("已修改", "Modified")}
                      >
                        {" "}
                        ·
                      </span>
                    )}
                  </span>
                  {alt && !recording && (
                    <kbd
                      className="shortcut-alias"
                      title={t("备用快捷键", "Alternate shortcut")}
                    >
                      {formatShortcut(alt)}
                    </kbd>
                  )}
                  <button
                    className="shortcut-key"
                    aria-pressed={recording}
                    data-testid={"shortcut-record-" + id}
                    aria-label={edit + " · " + (formatShortcut(v) || empty)}
                    title={edit}
                    onBlur={() => {
                      if (recording) cancelRecord();
                    }}
                    onClick={(e) => {
                      e.currentTarget.focus();
                      warn("");
                      listen(recording ? undefined : id);
                    }}
                  >
                    {recording ? (
                      t("请按键…", "Press keys…")
                    ) : v ? (
                      <kbd>{formatShortcut(v)}</kbd>
                    ) : (
                      <span>{empty}</span>
                    )}
                  </button>
                  <button
                    className="icon"
                    disabled={!v}
                    aria-label={del}
                    title={del}
                    data-testid={"shortcut-clear-" + id}
                    onClick={() => assign(id, "")}
                  >
                    <Delete />
                  </button>
                  <button
                    className="icon"
                    disabled={v === defaults[id]}
                    aria-label={reset}
                    title={reset}
                    data-testid={"shortcut-reset-" + id}
                    onClick={() => assign(id, defaults[id])}
                  >
                    <RotateCcw />
                  </button>
                </div>
              );
            })}
          </section>
        ))}
        {!rows.length && (
          <p className="shortcut-empty" role="status">
            {t("没有匹配的命令", "No matching commands")}
          </p>
        )}
      </div>
      <div className="shortcut-info">
        <div id="shortcut-help" role="status">
          {help}
        </div>
        {!record && !error && (
          <small>
            {macShortcuts &&
              t(
                "⌘ 快捷键也可使用 Control。",
                "Control also works for ⌘ shortcuts. ",
              )}
            {t(
              "在查找框中用 Enter / Shift+Enter 切换匹配。",
              "Use Enter / Shift+Enter in Find to move between matches.",
            )}
          </small>
        )}
        {error && (
          <div role="alert" data-testid="shortcut-error">
            {error}
            {stale && (
              <button onClick={reload}>
                {t("载入最新设置", "Load latest settings")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="dialog-buttons">
        <button
          data-testid="shortcut-reset-all"
          disabled={!changed.length}
          onClick={() => {
            setDraft(defaults);
            filter(false);
            cancelRecord();
          }}
        >
          <RotateCcw />
          {t("全部恢复默认", "Restore all defaults")}
        </button>
        <button
          className="outline push"
          data-testid="shortcut-cancel"
          onClick={onClose}
        >
          {t("取消", "Cancel")}
        </button>
        <button
          className="primary"
          data-testid="shortcut-save"
          disabled={!dirty || stale || !!record}
          onClick={save}
        >
          {t("保存", "Save")}
        </button>
      </div>
    </Modal>
  );
}
