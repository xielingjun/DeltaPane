import { HistoryBranches } from "./HistoryBranches";
import { Modal } from "./Modal";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRightLeft,
  FolderOpen,
  GitCommitHorizontal,
  RefreshCw,
  X,
} from "lucide-react";
import { basename } from "./model";
import type { FileDoc } from "./types";
import "./history.css";

type Copy = { name: string; text: string };
type Entry = {
  id: string;
  author: string;
  date: string;
  subject: string;
  path: string;
  previous: string | null;
};
type List = { entries: Entry[]; limited: boolean };
export type HistoryProps = {
  zh: boolean;
  initialPath: string;
  onClose: () => void;
  onCompare: (left: Copy, right: Copy, base?: Copy) => void;
};
const diskId = "disk";

export function HistoryDialog({
  zh,
  initialPath,
  onClose,
  onCompare,
}: HistoryProps) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [branches, setBranches] = useState(false);
  const [path, setPath] = useState(initialPath);
  const [revisions, setRevisions] = useState<List>();
  const [selected, select] = useState(["", diskId]);
  const [busy, setBusy] = useState(false);
  const [error, showError] = useState("");
  const latest = useRef(0);
  const disk = t("磁盘工作副本", "Working file on disk");
  const messages: Record<string, string> = {
    GIT_AMBIGUOUS: t(
      "两侧追溯到不同的基准路径，请先用双栏核对。",
      "Different original paths. Review this file in two panes first.",
    ),
    GIT_UNAVAILABLE: t(
      "未找到 Git，请先安装 Git。",
      "Install Git to open local history.",
    ),
    GIT_READ: t(
      "无法读取本地历史。请选择已提交到本地仓库的文件。",
      "Cannot read history. Choose a committed file in a local repository.",
    ),
    GIT_UNTRACKED: t(
      "当前分支上没有此路径的提交记录。",
      "No history for this path on the current branch.",
    ),
    GIT_TIMEOUT: t(
      "本地 Git 读取超时，请重试。",
      "Local Git timed out. Try again.",
    ),
    GIT_REVISION: t(
      "历史已改变，请刷新记录。",
      "History changed. Refresh the list.",
    ),
    GIT_LARGE: t(
      "列表超过限制，或文件版本超过 16 MiB、50 万行。",
      "History is too large or a revision exceeds 16 MiB or 500,000 lines.",
    ),
    GIT_BINARY: t(
      "此版本无法按文本打开。",
      "This revision cannot be decoded as text.",
    ),
    FILE_LINK: t(
      "请选择普通文件，不能使用链接。",
      "Select a regular file instead of a link.",
    ),
    FILE_TYPE: t(
      "该版本不是普通文件。",
      "The selected version is not a regular file.",
    ),
    FILE_MISSING: t(
      "文件已移动或删除，请重新选择。",
      "File moved or deleted. Select another file.",
    ),
    FILE_PATH: t(
      "请选择有效的本地工作树路径，避免控制字符。",
      "Choose a valid working tree path without control characters.",
    ),
  };
  function load(file: string) {
    const token = ++latest.current;
    setBusy(true);
    showError("");
    setPath(file);
    setRevisions(undefined);
    select(["", diskId]);
    void invoke<List>("git_history", { path: file, revision: null })
      .then((result) => {
        if (latest.current !== token) return;
        setRevisions(result);
        select([result.entries[0]?.id ?? "", diskId]);
      })
      .catch((e) => {
        if (latest.current === token) showError(String(e));
      })
      .finally(() => {
        if (latest.current === token) setBusy(false);
      });
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    el.show();
    if (initialPath) load(initialPath);
    return () => {
      latest.current++;
      el.close();
    };
  }, [initialPath]);
  async function choose() {
    try {
      const file = await open({
        title: t("选择 Git 仓库中的文件", "Select a file in a Git repository"),
        directory: false,
        multiple: false,
      });
      if (file && ref.current?.open) load(file);
    } catch (e) {
      showError(String(e));
    }
  }
  async function version(id: string): Promise<Copy> {
    if (id === diskId) {
      const doc = await invoke<FileDoc>("read_document", { path });
      if (doc.binary) throw "GIT_BINARY";
      return { name: disk + " · " + basename(path), text: doc.text };
    }
    const doc = await invoke<{ text: string; path: string }>("git_history", {
      path,
      revision: id,
    });
    return {
      name: id.slice(0, 10) + " · " + basename(doc.path),
      text: doc.text,
    };
  }
  async function compare() {
    const token = ++latest.current;
    setBusy(true);
    showError("");
    try {
      const [left, right] = await Promise.all(selected.map(version));
      if (latest.current !== token) return;
      onCompare(left, right);
      onClose();
    } catch (e) {
      if (latest.current === token) showError(String(e));
    } finally {
      if (latest.current === token) setBusy(false);
    }
  }
  const label = (id: string) => (id === diskId ? disk : id.slice(0, 10));
  const sides = [t("左侧", "Left"), t("右侧", "Right")];
  return (
    <Modal
      className="git-history"
      ref={ref}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-title">
        <h2 id={heading}>{t("Git 比较", "Git comparison")}</h2>
        <div
          className="git-switch"
          role="group"
          aria-label={t("比较范围", "Comparison scope")}
        >
          <button
            data-testid="history-file"
            aria-pressed={!branches}
            onClick={() => setBranches(false)}
          >
            {t("文件历史", "File history")}
          </button>
          <button
            data-testid="history-branches"
            aria-pressed={branches}
            disabled={busy}
            onClick={() => setBranches(true)}
          >
            {t("分支比较", "Branches")}
          </button>
        </div>
        <button
          className="icon"
          aria-label={t("关闭", "Close")}
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      {branches ? (
        <HistoryBranches
          zh={zh}
          initialPath={path}
          onClose={onClose}
          onCompare={onCompare}
          messages={messages}
        />
      ) : (
        <>
          <div className="dialog-body">
            <div className="git-controls">
              <button
                className="outline"
                data-testid="history-choose"
                onClick={() => void choose()}
                disabled={busy}
              >
                <FolderOpen />
                {t("选择文件", "Choose file")}
              </button>
              <code dir="rtl" title={path}>
                <bdi dir="ltr">
                  {path ||
                    t(
                      "从本地仓库选择一个文件",
                      "Select a file in a local repository",
                    )}
                </bdi>
              </code>
              <button
                className="icon"
                data-testid="history-refresh"
                aria-label={t("刷新历史", "Refresh history")}
                onClick={() => load(path)}
                disabled={!path || busy}
              >
                <RefreshCw />
              </button>
            </div>
            {revisions && (
              <>
                <div className="git-pair">
                  <span>
                    {sides[0]}
                    <b>{label(selected[0])}</b>
                  </span>
                  <button
                    className="icon"
                    disabled={busy}
                    data-testid="history-swap"
                    aria-label={t("交换左右版本", "Swap revisions")}
                    onClick={() => select([...selected].reverse())}
                  >
                    <ArrowRightLeft />
                  </button>
                  <span>
                    {sides[1]}
                    <b>{label(selected[1])}</b>
                  </span>
                </div>
                <div
                  className="git-list"
                  role="region"
                  aria-label={t("版本选择", "Select revisions")}
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>{t("提交与说明", "Commit and subject")}</th>
                        <th>{t("作者", "Author")}</th>
                        <th>{t("提交时间", "Authored")}</th>
                        <th>{sides[0]}</th>
                        <th>{sides[1]}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[null, ...revisions.entries].map((entry, i) => {
                        const id = entry?.id ?? diskId;
                        const title = entry
                          ? entry.subject || t("无说明", "No subject")
                          : disk;
                        const date = entry?.date
                          ? new Date(entry.date)
                          : undefined;
                        return (
                          <tr
                            key={id}
                            className={
                              selected.includes(id) ? "git-chosen" : ""
                            }
                          >
                            <td>
                              <div
                                title={
                                  entry
                                    ? title +
                                      " · " +
                                      (entry.previous
                                        ? entry.previous + " → "
                                        : "") +
                                      entry.path
                                    : title
                                }
                              >
                                {entry ? (
                                  <code title={id}>{id.slice(0, 8)}</code>
                                ) : (
                                  <GitCommitHorizontal />
                                )}
                                <bdi>{title}</bdi>
                                {entry?.previous && (
                                  <span className="git-rename">
                                    {t("重命名", "Renamed")}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td title={entry?.author}>
                              <bdi>{entry?.author || "—"}</bdi>
                            </td>
                            <td title={entry?.date}>
                              {date && !isNaN(date.valueOf())
                                ? date.toLocaleDateString(
                                    zh ? "zh-CN" : "en-CA",
                                    {
                                      year: "numeric",
                                      month: "2-digit",
                                      day: "2-digit",
                                    },
                                  )
                                : "—"}
                            </td>
                            {sides.map((side, s) => (
                              <td key={s}>
                                <label>
                                  <input
                                    type="radio"
                                    disabled={busy}
                                    name={heading + "-" + s}
                                    data-testid={
                                      "history-" +
                                      (s ? "right" : "left") +
                                      "-" +
                                      i
                                    }
                                    checked={selected[s] === id}
                                    onChange={() =>
                                      select(
                                        selected.map((v, index) =>
                                          s === index ? id : v,
                                        ),
                                      )
                                    }
                                    aria-label={
                                      side +
                                      " · " +
                                      (entry ? label(id) + " · " : "") +
                                      title
                                    }
                                  />
                                </label>
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {revisions.limited && (
                  <p>
                    {t(
                      "仅显示此路径最近 200 次提交。",
                      "Showing the latest 200 commits for this path.",
                    )}
                  </p>
                )}
              </>
            )}
            {busy && (
              <p role="status">
                {t("读取本地版本…", "Reading local versions…")}
              </p>
            )}
            {error && <p role="alert">{messages[error] ?? error}</p>}
            {!busy && revisions && selected[0] === selected[1] && (
              <p role="status">
                {t("请选择两个不同的版本。", "Select two different versions.")}
              </p>
            )}
            <p>
              {t(
                "工作副本从磁盘读取，不含未保存的编辑。比较会新开副本标签，不改动仓库。",
                "The working file excludes unsaved edits. Compare opens detached copies in a new tab and leaves your repository unchanged.",
              )}
            </p>
          </div>
          <div className="dialog-buttons">
            <button className="outline" onClick={onClose}>
              {t("取消", "Cancel")}
            </button>
            <button
              className="primary"
              data-testid="history-compare"
              disabled={
                busy ||
                !revisions ||
                !selected[0] ||
                selected[0] === selected[1]
              }
              onClick={() => void compare()}
            >
              {t("比较所选版本", "Compare revisions")}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
