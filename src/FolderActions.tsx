import { Modal } from "./Modal";
import type { Direction, Plan } from "./FolderModel";
import { useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { ArrowLeft, ArrowRight, FileDown, History, X } from "lucide-react";

import {
  AuditList,
  BackupList,
  ManagementPlan,
  manageLabels,
  mode,
  type Backup,
  type Change,
  type Inspection,
  type Management,
} from "./FolderReview";

export type Snapshot = {
  leftMode: number | null;
  rightMode: number | null;
  path: string;
  rightPath: string | null;
  leftHash: string | null;
  rightHash: string | null;
};

type Result = {
  source: string;
  target: string;
  proof: string;
  backup: string | null;
  backups: Backup[];
  rows: Change[];
  inspection: Inspection[];
  patch: string;
  skipped: string[];
};
type Task = {
  action:
    | "patch"
    | "sync"
    | "syncModes"
    | "recover"
    | "inspect"
    | "manage"
    | "backups";
  operation?: Management;
  selected?: string[];
  toRight?: boolean;
  backup?: string;
};
type Review = {
  task: Task;
  result?: Result;
  armed?: boolean;
  path?: string;
  inspectedAt?: string;
  report?: { path: string; text: string };
  saved?: string;
  error?: string;
};

export function FolderActions({
  zh,
  paths,
  files,
  plan,
  planned,
  offerModes,
  syncModes,
  changeModes,
  disabled,
  done,
}: {
  zh: boolean;
  paths: string[];
  files: Snapshot[];
  plan?: Plan;
  planned: Snapshot[];
  offerModes: boolean;
  syncModes: boolean;
  changeModes: (enabled: boolean) => void;
  disabled: boolean;
  done: (message: string, rescan: boolean, completed?: Direction) => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const [review, setReview] = useState<Review | null>(null);
  const [chosen, setChosen] = useState(new Set<string>());
  const batch = (to: Direction) =>
    plan ? planned.filter((item) => plan.get(item.path) === to) : files;
  const toLeft = batch("left");
  const toRight = batch("right");
  const canWrite = (f: Snapshot) =>
    syncModes || f.leftHash !== f.rightHash || !!f.rightPath;
  const [pending, setPending] = useState(false);
  const [first, setFirst] = useState(0);
  const pageSize = 200;
  const fileCount = (count: number) =>
    count === 1 ? "1 file" : count + " files";
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opened = !!review;
  useLayoutEffect(() => {
    if (!opened) return;
    const element = dialog.current!;
    element.show();
    return () => element.close();
  }, [opened]);
  useLayoutEffect(() => {
    if (!pending && opened) cancel.current?.focus();
  }, [opened, pending, review?.armed]);

  function err(e: unknown) {
    const message = String(e);
    const code = message.split(":")[0];
    const labels: Record<string, string> = {
      FILE_IO: t(
        "无法访问文件，请检查权限和磁盘空间。",
        "Check file permissions and free disk space.",
      ),
      FILE_MISSING: t(
        "文件不存在，请重新比较。",
        "A file is missing. Compare again.",
      ),
      FOLDER_EMPTY: t(
        "当前筛选下没有可复制的文件。",
        "No files to copy with the current filter.",
      ),
      FOLDER_PATH: t(
        "请使用绝对目录路径和普通文件名。",
        "Use absolute folder paths and regular file names.",
      ),
      FOLDER_CHANGED: t(
        "文件已改变，请重新完整比较。",
        "A file changed. Run a full comparison again.",
      ),
      FOLDER_LINK: t(
        "路径含链接、连接点或类型冲突。",
        "A path contains a link, junction, or type conflict.",
      ),
      FOLDER_OVERLAP: t(
        "请选取两个没有包含关系的不同目录。",
        "Choose two independent folders.",
      ),
      FOLDER_DUPLICATE: t(
        "目标文件名可能冲突，请缩小筛选范围。",
        "Potential file name collision. Narrow the filter.",
      ),
      FOLDER_PREVIEW: t(
        "清单有变动，请重新预览。",
        "Plan changed. Preview it again.",
      ),
      FOLDER_RECEIPT: t(
        "文件已写入，但记录失败。请手工检查所列文件和备份，再恢复其他已记录项目。",
        "File written without a receipt. Check the listed file and backup manually before restoring recorded changes.",
      ),
      FOLDER_PARTIAL: t(
        "写入中断，部分文件可能已更改。请用“管理备份”检查以下备份。",
        "Write interrupted. Some files may have changed. Use Restore with this backup.",
      ),
      FOLDER_EXTRA: t(
        "备份含清单之外的文件，已停止操作。",
        "Backup contains unrecognized files. No changes made.",
      ),
      FOLDER_PROTECTED: t(
        "请先解除备份保护。",
        "Remove backup protection first.",
      ),
      FOLDER_MODE: t(
        "无法安全保留权限或恢复原件。请检查硬链接、特殊权限及所有者读写权限。",
        "Cannot guarantee rollback. Check hard links, special bits, and owner read/write access.",
      ),
      FOLDER_BACKUP: t(
        "无效的备份目录或清单。",
        "Invalid backup directory or manifest.",
      ),
      FOLDER_RESTORED: t(
        "未找到需要恢复的已完成写入记录。",
        "No recorded writes need recovery.",
      ),
      FOLDER_LOCKED: t(
        "目标已被锁定，请关闭占用该文件的应用。",
        "Destination locked. Close the app using it.",
      ),
      FOLDER_LARGE: t(
        "清单或补丁超过 16 MiB，请缩小筛选范围。",
        "Plan or patch exceeds 16 MiB. Narrow the filter.",
      ),
      FILE_EXISTS: t(
        "目标已存在，请另选新文件。",
        "File already exists. Choose a new name.",
      ),
      FILE_READ_ONLY: t("目标为只读。", "Destination is read-only."),
    };
    return labels[code]
      ? labels[code] + " " + message.slice(code.length).replace(/^: /, "")
      : message;
  }

  const call = (task: Task, proof?: string) =>
    invoke<Result>("folder_tools", {
      left: paths[0],
      right: paths[1],
      request: {
        ...task,
        confirmed: !!proof,
        proof,
        files:
          task.action === "patch"
            ? files
            : task.action === "sync" || task.action === "syncModes"
              ? task.toRight
                ? toRight
                : toLeft
              : undefined,
      },
    });
  async function preview(task: Task) {
    if (pending) return;
    setFirst(0);
    setReview({ task });
    setPending(true);
    try {
      const result = await call(task);
      if (task.action === "inspect")
        setChosen(
          new Set(
            result.inspection
              .filter((row) => row.state === "ready")
              .map((row) => row.path),
          ),
        );
      setReview({ task, result, inspectedAt: new Date().toISOString() });
    } catch (e) {
      setReview({ task, error: err(e) });
    } finally {
      setPending(false);
    }
  }

  async function exportReview() {
    if (pending || !review?.result || review.task.action !== "inspect") return;
    const { task, result } = review;
    setPending(true);
    try {
      if (!review.report) {
        const path = await save({
          defaultPath: "deltapane-audit.json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (!path) return;
        if (
          !/\.json$/i.test(path) ||
          path
            .split(/[/\\]/)
            .some((segment) =>
              /^\.(deltapane|diffforge)-backup-/i.test(segment),
            )
        ) {
          setReview({
            ...review,
            saved: undefined,
            error: t(
              "请在备份之外新建 .json 文件。",
              "Create a .json file outside backup folders.",
            ),
          });
          return;
        }
        if ((await invoke<string | null>("fingerprint", { path })) !== null)
          throw "FILE_EXISTS";
        const states: Record<string, number> = {};
        for (const item of result.inspection)
          states[item.state] = (states[item.state] ?? 0) + 1;
        const text =
          JSON.stringify(
            {
              format: "DeltaPane/folder-audit/1",
              inspectedAt: review.inspectedAt,
              backup: result.source,
              target: result.target,
              targetSide: task.toRight ? "right" : "left",
              hashAlgorithm: "BLAKE3",
              modeFormat: "octal",
              count: result.inspection.length,
              states,
              entries: result.inspection.map((item) => ({
                ...item,
                beforeMode:
                  item.beforeMode == null ? null : mode(item.beforeMode),
                afterMode: item.afterMode == null ? null : mode(item.afterMode),
                currentMode:
                  item.currentMode == null ? null : mode(item.currentMode),
                selectedForReview: chosen.has(item.path),
              })),
            },
            null,
            2,
          ) + "\n";
        if (new TextEncoder().encode(text).length > 16 * 1024 * 1024) {
          setReview({
            ...review,
            saved: undefined,
            error: t(
              "审阅报告超过 16 MiB 上限。",
              "The review report exceeds 16 MiB.",
            ),
          });
          return;
        }
        setReview({
          ...review,
          report: { path, text },
          armed: true,
          error: undefined,
          saved: undefined,
        });
        return;
      }
      const fresh = await call(task);
      if (
        result.source !== fresh.source ||
        result.target !== fresh.target ||
        JSON.stringify(fresh.inspection) !== JSON.stringify(result.inspection)
      ) {
        setChosen(new Set());
        setReview({
          task,
          result: fresh,
          inspectedAt: new Date().toISOString(),
          error: t(
            "磁盘状态已改变，报告未写入。已更新核对结果，请重新选择。",
            "Disk state changed. Nothing was exported. Review the updated checks and select again.",
          ),
        });
        return;
      }
      await invoke("save_document", {
        path: review.report.path,
        text: review.report.text,
        encoding: "UTF-8",
        expectedHash: null,
        confirmed: true,
      });
      setReview({
        ...review,
        saved: review.report.path,
        report: undefined,
        error: undefined,
        armed: false,
      });
    } catch (e) {
      setReview({
        ...review,
        report: undefined,
        armed: false,
        saved: undefined,
        error: err(e),
      });
    } finally {
      setPending(false);
    }
  }

  function cancelReview() {
    if (pending) return;
    if (review?.report)
      setReview({ ...review, report: undefined, armed: false });
    else setReview(null);
  }

  async function proceed() {
    if (!review?.result || pending) return;
    const { task, result } = review;
    setPending(true);
    try {
      if (task.action === "patch") {
        if (!review.path) {
          const path = await save({
            defaultPath: "changes.patch",
            filters: [{ name: "Patch", extensions: ["patch", "diff"] }],
          });
          if (!path) return;
          if ((await invoke<string | null>("fingerprint", { path })) !== null) {
            setReview({ ...review, error: err("FILE_EXISTS") });
            return;
          }
          setReview({ ...review, path, error: undefined, armed: true });
        } else {
          await invoke("save_document", {
            path: review.path,
            text: result.patch,
            encoding: "UTF-8",
            expectedHash: null,
            confirmed: true,
          });
          setReview(null);
          done(t("已导出补丁 ", "Patch exported to ") + review.path, false);
        }
      } else if (task.action === "inspect") {
        const next: Task = {
          ...task,
          action: "recover",
          selected: [...chosen],
        };
        const preview = await call(next);
        setFirst(0);
        setReview({ task: next, result: preview, armed: true });
      } else if (!review.armed) {
        setReview({ ...review, armed: true });
      } else {
        const receipt = await call(task, result.proof);
        if (task.action === "manage" && task.operation) {
          const list: Task = { action: "backups" };
          const updated = await call(list);
          setReview({ task: list, result: updated });
          done(
            manageLabels(t)[task.operation] + t("已完成", " complete"),
            false,
          );
          return;
        }
        const count = receipt.rows.length;
        setReview(null);
        done(
          task.action === "sync" || task.action === "syncModes"
            ? t(
                "已同步 " + count + " 个文件，备份位于 ",
                "Synced " + fileCount(count) + ". Backup in ",
              ) + receipt.backup
            : t(
                "已恢复 " + count + " 个文件。",
                "Restored " + fileCount(count) + ".",
              ),
          true,
          plan && (task.action === "sync" || task.action === "syncModes")
            ? task.toRight
              ? "right"
              : "left"
            : undefined,
        );
      }
    } catch (e) {
      setReview({ task, error: err(e) });
    } finally {
      setPending(false);
    }
  }

  const result = review?.result;
  const task = review?.task;
  const patch = task?.action === "patch";
  const restore = task?.action === "recover";
  const inspect = task?.action === "inspect";
  const manage = task?.action === "manage" && task.operation;
  const sync = task?.action === "sync" || task?.action === "syncModes";
  const list = task?.action === "backups";
  const title = review?.report
    ? t("导出审阅报告", "Export review report")
    : manage
      ? manageLabels(t)[manage]
      : inspect
        ? t("核对写入记录", "Review sync records")
        : patch
          ? t("导出补丁 · 左侧至右侧", "Export patch · Left to right")
          : list
            ? t("管理备份", "Manage backups")
            : restore
              ? t("恢复文件", "Restore files")
              : task?.toRight
                ? t("同步到右侧", "Sync to right")
                : t("同步到左侧", "Sync to left");
  const actions = [
    {
      id: "to-left",
      icon: ArrowLeft,
      label: t("同步到左侧", "Sync left"),
      count: plan ? toLeft.length : undefined,
      task: { action: syncModes ? "syncModes" : "sync", toRight: false },
      enabled: toLeft.some((f) => f.rightHash && canWrite(f)),
    },
    {
      id: "to-right",
      icon: ArrowRight,
      label: t("同步到右侧", "Sync right"),
      count: plan ? toRight.length : undefined,
      task: { action: syncModes ? "syncModes" : "sync", toRight: true },
      enabled: toRight.some((f) => f.leftHash && canWrite(f)),
    },
    {
      id: "patch",
      count: undefined,
      icon: FileDown,
      label: t("导出补丁", "Export patch"),
      task: { action: "patch" },
      enabled: files.some((f) => f.leftHash !== f.rightHash || !!f.rightPath),
    },
    {
      id: "restore",
      count: undefined,
      icon: History,
      label: t("管理备份", "Backups"),
      task: { action: "backups" },
      enabled: true,
    },
  ] as const;
  return (
    <>
      <div className="df-folder-actions">
        {offerModes && (
          <label
            className="df-sync-modes"
            title={t(
              "勾选后同步已有文件的 Unix 读、写和执行权限",
              "Apply source Unix read, write and execute bits to existing files",
            )}
          >
            <input
              data-testid="folder-sync-modes"
              type="checkbox"
              disabled={pending || disabled}
              checked={syncModes}
              onChange={(e) => changeModes(e.target.checked)}
            />
            {t("同步权限", "Sync modes")}
          </label>
        )}
        {actions.map(({ id, icon: Icon, label, task, enabled, count }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label + (count === undefined ? "" : " · " + count)}
            data-testid={"folder-" + id}
            disabled={disabled || !enabled || pending}
            onClick={() => void preview(task)}
          >
            <Icon size={17} />
            <span>{label}</span>
            {count !== undefined && <b>{count}</b>}
          </button>
        ))}
      </div>
      {review && (
        <Modal
          className="df-review"
          ref={dialog}
          aria-labelledby="df-review-title"
          onCancel={(e) => {
            e.preventDefault();
            cancelReview();
          }}
        >
          <div className="dialog-title">
            <h2 id="df-review-title">{title}</h2>
            <button
              aria-label={t("关闭", "Close")}
              className="icon"
              disabled={pending}
              onClick={cancelReview}
            >
              <X />
            </button>
          </div>
          <div className="dialog-body">
            {pending && (
              <p role="status">
                {review.armed
                  ? t("正在写入…", "Writing…")
                  : t("正在检查文件…", "Checking files…")}
              </p>
            )}
            {review.error && (
              <div role="alert" className="df-action-error">
                {review.error}
              </div>
            )}
            {review.saved && (
              <p role="status" data-testid="folder-report-saved">
                {t("已新建审阅报告", "Report created")} ·{" "}
                <bdi>{review.saved}</bdi>
              </p>
            )}
            {review.report && (
              <>
                <div className="df-route">
                  <span>{t("新建文件", "New file")}</span>
                  <code>
                    <bdi>{review.report.path}</bdi>
                  </code>
                </div>
                <p>
                  {t(
                    "报告含完整路径、全部条目的状态、回执、权限和哈希，不包含文件正文。确认后会再次核对磁盘，不执行恢复。",
                    "Includes full paths, every entry, receipt status, modes and hashes. File contents are excluded. Disk state will be checked again. No files are restored.",
                  )}
                </p>
                <pre
                  data-testid="folder-report-preview"
                  className="df-patch"
                  tabIndex={0}
                >
                  {review.report.text}
                </pre>
              </>
            )}
            {list && result && (
              <BackupList
                t={t}
                zh={zh}
                backups={result.backups}
                choose={(b, operation) =>
                  void preview({
                    action: operation ? "manage" : "inspect",
                    backup: b.path,
                    toRight: b.toRight,
                    operation,
                  })
                }
              />
            )}
            {result && !list && !review.report && (
              <>
                <div className="df-route">
                  <span>
                    {restore || inspect || manage
                      ? t("备份", "Backup")
                      : t("来源", "From")}
                  </span>
                  <code>{result.source}</code>
                  <span>{t("目标", "To")}</span>
                  <code>{result.target}</code>
                </div>
                {manage ? (
                  <ManagementPlan
                    operation={manage}
                    t={t}
                    b={result.backups[0]}
                    armed={!!review.armed}
                  />
                ) : inspect ? (
                  <AuditList
                    t={t}
                    items={result.inspection}
                    chosen={chosen}
                    setChosen={setChosen}
                  />
                ) : patch ? (
                  <>
                    <p>
                      {t(
                        "仅导出筛选范围内的 UTF-8 文本改动和重命名，保留两个目录的原文件。",
                        "Export filtered UTF-8 changes and renames. Originals are preserved.",
                      )}
                    </p>
                    {!!result.skipped.length && (
                      <div className="df-action-error">
                        {t(
                          "已跳过二进制、非 UTF-8、特殊行尾或过大文件",
                          "Skipped binary, non-UTF-8, unusual line endings or oversized files",
                        )}{" "}
                        · {result.skipped.join(" · ")}
                      </div>
                    )}
                    {result.patch && (
                      <pre className="df-patch" tabIndex={0}>
                        {result.patch}
                      </pre>
                    )}
                    {review.path && (
                      <p>
                        {t("新建补丁文件", "Create patch file")}{" "}
                        <strong>{review.path}</strong>
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      {restore
                        ? t(
                            "将覆盖已修改文件的内容，并把同步时新增的文件移入备份目录。仅恢复清单中仍与同步结果匹配的文件。",
                            "Restore previous content and move files created by sync into backup storage. Files must still match the sync result.",
                          )
                        : plan
                          ? t(
                              "只写入本方向勾选的文件，包含已隐藏或折叠的选项。写入前自动备份，保留旧名称。另一方向需另行预览和确认。",
                              "Only checked files in this direction are included, even when hidden or collapsed. Old names are kept. Backups precede writes. Review and confirm the opposite direction separately.",
                            )
                          : t(
                              "按当前筛选复制来源侧有改动的普通文件。保留目标侧独有文件和旧名称，写入前自动备份。",
                              "Copy changed source files matching the filter. Preserve target-only files and old names. Back up before writing.",
                            )}
                    </p>
                    {sync &&
                      result.rows.some((row) => row.afterMode != null) && (
                        <p>
                          {task.action === "syncModes"
                            ? t(
                                "已有文件将采用来源权限。请核对新增的执行或写入权限。",
                                "Existing files will take the source mode. Check new execute or write access.",
                              )
                            : t(
                                "保留已有文件权限。新文件沿用来源的普通权限。",
                                "Keep existing modes. New files inherit source read, write, and execute bits.",
                              )}
                        </p>
                      )}
                    <div
                      className="df-plan df-changes"
                      tabIndex={0}
                      key={first}
                    >
                      {result.rows.slice(first, first + pageSize).map((row) => (
                        <div key={row.path}>
                          <strong
                            className={row.before ? "df-action-error" : ""}
                          >
                            {row.before === row.after
                              ? t("仅权限", "Mode only")
                              : restore
                                ? row.before
                                  ? t("还原", "Restore")
                                  : t("移入备份", "Move to backup")
                                : row.before
                                  ? t("覆盖", "Replace")
                                  : t("新增", "Create")}
                          </strong>
                          <code>{row.path}</code>
                          {row.afterMode != null && (
                            <code
                              className={
                                row.beforeMode !== row.afterMode
                                  ? "df-mode-diff"
                                  : ""
                              }
                            >
                              {restore
                                ? mode(row.afterMode)
                                : mode(row.beforeMode)}{" "}
                              →{" "}
                              {restore
                                ? mode(row.beforeMode)
                                : mode(row.afterMode)}
                            </code>
                          )}
                        </div>
                      ))}
                    </div>
                    {result.rows.length > pageSize && (
                      <div className="df-plan-pages">
                        <button
                          disabled={!first}
                          onClick={() => setFirst(first - pageSize)}
                        >
                          {t("上一页", "Previous page")}
                        </button>
                        <span role="status">
                          {first + 1}–
                          {Math.min(first + pageSize, result.rows.length)} /{" "}
                          {result.rows.length}
                        </span>
                        <button
                          disabled={first + pageSize >= result.rows.length}
                          onClick={() => setFirst(first + pageSize)}
                        >
                          {t("下一页", "Next page")}
                        </button>
                      </div>
                    )}
                    <strong
                      role="status"
                      className={review.armed ? "df-action-error" : ""}
                    >
                      {review.armed
                        ? t(
                            "确认写入以上 " + result.rows.length + " 个文件？",
                            "Write " + fileCount(result.rows.length) + "?",
                          )
                        : t(
                            "共 " + result.rows.length + " 个文件，尚未写入。",
                            fileCount(result.rows.length) +
                              ". Nothing written yet.",
                          )}
                    </strong>
                  </>
                )}
              </>
            )}
          </div>
          <div className="dialog-buttons">
            <button
              ref={cancel}
              className="outline"
              disabled={pending}
              onClick={cancelReview}
            >
              {t("取消", "Cancel")}
            </button>
            {review.report && (
              <button
                className="primary"
                data-testid="folder-report-confirm"
                disabled={pending}
                onClick={() => void exportReview()}
              >
                {t("确认新建报告", "Create report")}
              </button>
            )}
            {!review.report &&
              (inspect || manage || restore || review.task.backup) && (
                <button
                  className="outline"
                  disabled={pending}
                  onClick={() => void preview({ action: "backups" })}
                >
                  {t("返回列表", "Back to list")}
                </button>
              )}
            {inspect && result && !review.report && (
              <button
                disabled={pending}
                data-testid="folder-report"
                onClick={() => void exportReview()}
              >
                <FileDown />
                {t("导出审阅报告", "Export report")}
              </button>
            )}
            {!review.report && inspect && result && (
              <button
                disabled={pending}
                onClick={() => void preview(review.task)}
              >
                {t("重新核对", "Recheck")}
              </button>
            )}
            {result && !list && !review.report && (!patch || result.patch) && (
              <button
                className={review.armed && !patch ? "warn" : "primary"}
                data-testid="folder-confirm"
                disabled={pending || (inspect && !chosen.size)}
                onClick={(e) => {
                  if (!review.armed || e.detail <= 1) void proceed();
                }}
              >
                {manage && review.armed
                  ? manageLabels(t)[manage]
                  : inspect
                    ? t("预览恢复", "Review restore")
                    : patch
                      ? review.path
                        ? t("确认导出", "Create patch")
                        : t("选择保存位置", "Choose destination")
                      : review.armed
                        ? restore
                          ? t("确认恢复", "Restore files")
                          : t("确认同步", "Sync files")
                        : t("继续", "Continue")}
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
