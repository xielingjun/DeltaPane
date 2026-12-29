import { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  LockKeyhole,
  LockKeyholeOpen,
} from "lucide-react";

export type Change = {
  path: string;
  before: string | null;
  after: string;
  beforeMode?: number;
  afterMode?: number;
};
export type Backup = {
  path: string;
  toRight: boolean;
  modified: number;
  bytes: number;
  count: number;
  protected: boolean;
  archived: boolean;
  valid: boolean;
};
export type Management = "archive" | "unarchive" | "protect" | "unprotect";
export type Inspection = Change & {
  state:
    | "ready"
    | "planned"
    | "restored"
    | "original"
    | "blocked"
    | "missing"
    | "conflict"
    | "damaged";
  receipt: "applied" | "missing" | "invalid" | "restored";
  current: string | null;
  currentMode: number | null;
  index: number;
};
type Translate = (cn: string, en: string) => string;

export function mode(m: number | null | undefined) {
  return m == null ? "—" : m.toString(8).padStart(4, "0");
}
function amount(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const p = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  return (
    (bytes / 1024 ** p).toFixed(1) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][p]
  );
}

export function manageLabels(t: Translate) {
  return {
    archive: t("归档备份", "Archive backup"),
    unarchive: t("移回备份列表", "Return to active backups"),
    protect: t("保护备份", "Protect backup"),
    unprotect: t("解除保护", "Remove protection"),
  };
}
export function BackupList({
  t,
  zh,
  backups,
  choose,
}: {
  t: Translate;
  zh: boolean;
  backups: Backup[];
  choose: (backup: Backup, op?: Management) => void;
}) {
  const [view, setView] = useState("all");
  const [sort, setSort] = useState("newest");
  const labels = manageLabels(t);
  if (!backups.length)
    return <p>{t("这两个目录中没有备份。", "No backups in either folder.")}</p>;
  const visible = backups
    .filter(
      (b) =>
        view === "all" ||
        (view === "protected"
          ? b.protected
          : b.archived === (view === "archived")),
    )
    .sort((a, b) =>
      sort === "size"
        ? b.bytes - a.bytes
        : sort === "oldest"
          ? a.modified - b.modified
          : b.modified - a.modified,
    );
  return (
    <>
      <div className="df-review-bar">
        <select
          aria-label={t("按保留状态筛选", "Filter by retention")}
          value={view}
          onChange={(e) => setView(e.target.value)}
        >
          <option value="all">{t("所有备份", "All backups")}</option>
          <option value="active">{t("未归档", "Active")}</option>
          <option value="protected">{t("已保护", "Protected")}</option>
          <option value="archived">{t("已归档", "Archived")}</option>
        </select>
        <select
          aria-label={t("备份排序", "Sort backups")}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="newest">{t("最新优先", "Newest first")}</option>
          <option value="oldest">{t("最早优先", "Oldest first")}</option>
          <option value="size">{t("最大优先", "Largest first")}</option>
        </select>
        <span>
          {visible.length} / {backups.length} ·{" "}
          {amount(visible.reduce((sum, b) => sum + b.bytes, 0))}
        </span>
      </div>
      <div className="df-plan df-backup-list">
        {visible.map((b) => {
          const lock = b.protected ? "unprotect" : "protect";
          const archive = b.archived ? "unarchive" : "archive";
          const Lock = b.protected ? LockKeyhole : LockKeyholeOpen;
          const Box = b.archived ? ArchiveRestore : Archive;
          return (
            <div key={b.path}>
              <button
                className="df-pick"
                data-testid="folder-pick-backup"
                onClick={() => choose(b)}
              >
                <span>
                  {b.toRight ? t("右侧", "Right") : t("左侧", "Left")} ·{" "}
                  {new Date(b.modified * 1000).toLocaleString(
                    zh ? "zh-CN" : "en-US",
                  )}{" "}
                  · {b.count}
                  {t(" 项", b.count === 1 ? " entry" : " entries")} ·{" "}
                  {amount(b.bytes)}
                  {!b.valid && <em>{t("需核查", "Check contents")}</em>}
                  {b.archived && <em>{t("已归档", "Archived")}</em>}
                  {b.protected && <em>{t("已保护", "Protected")}</em>}
                </span>
                <code title={b.path}>
                  {b.path.length > 58
                    ? "…/" + b.path.split(/[\\/]/).slice(-2).join("/")
                    : b.path}
                </code>
              </button>
              <button
                title={labels[lock]}
                aria-label={labels[lock] + " · " + b.path}
                disabled={!b.valid}
                data-testid={"folder-" + lock}
                onClick={() => choose(b, lock)}
              >
                <Lock size={16} />
                {b.protected
                  ? t("解除保护", "Unprotect")
                  : t("保护", "Protect")}
              </button>
              <button
                title={labels[archive]}
                aria-label={labels[archive] + " · " + b.path}
                disabled={!b.valid || b.protected}
                data-testid={"folder-" + archive}
                onClick={() => choose(b, archive)}
              >
                <Box size={16} />
                {b.archived ? t("移回", "Unarchive") : t("归档", "Archive")}
              </button>
            </div>
          );
        })}
        {!visible.length && (
          <p>{t("此筛选下没有备份。", "No backups match this filter.")}</p>
        )}
      </div>
      <p>
        {t(
          "点击备份核对每个文件。已保护的备份不能归档。归档可撤回，仍占磁盘空间。",
          "Open a backup to review each file. Protected backups cannot be archived. Archiving is reversible and retains all bytes.",
        )}
      </p>
    </>
  );
}
export function ManagementPlan({
  operation,
  t,
  b,
  armed,
}: {
  operation: Management;
  t: Translate;
  b: Backup;
  armed: boolean;
}) {
  const details = {
    archive: t(
      "整份备份将移到目标隐藏目录，可从“已归档”移回。不会释放磁盘空间。",
      "Move this backup to the hidden folder shown above. Return it from Archived anytime. This frees no disk space.",
    ),
    unarchive: t(
      "备份将回到原来的目录。",
      "Move this backup back to its original location.",
    ),
    protect: t(
      "创建保护标记，避免误归档。这不会阻止手动恢复。",
      "Add a marker to prevent archiving. Files can still be restored.",
    ),
    unprotect: t(
      "只移除保护标记。之后可单独选择归档。",
      "Only the protection marker will be removed. You can archive the backup separately.",
    ),
  };
  return (
    <>
      <p>
        {details[operation]}{" "}
        {t("工作文件保持不变。", "Working files remain untouched.")}
      </p>
      <p>
        <strong className={armed ? "df-action-error" : ""}>
          {armed
            ? t("确认此操作？", "Confirm this change?")
            : t("已核验备份内容", "Backup verified")}
        </strong>{" "}
        · {b.count}
        {t(" 项", b.count === 1 ? " entry" : " entries")} · {amount(b.bytes)}
      </p>
    </>
  );
}

export function AuditList({
  t,
  items,
  chosen,
  setChosen,
}: {
  t: Translate;
  items: Inspection[];
  chosen: Set<string>;
  setChosen: (next: Set<string>) => void;
}) {
  const [first, setFirst] = useState(0);
  const pageSize = 100;
  const states = {
    ready: t("可恢复", "Ready"),
    planned: t("计划中 · 保持原状", "Planned · unchanged"),
    restored: t("已恢复", "Restored"),
    original: t("已与原件一致", "Original matches"),
    missing: t("缺回执 · 请人工核对", "Missing receipt"),
    damaged: t("备份异常", "Damaged backup"),
    blocked: t("无法安全访问", "Access blocked"),
    conflict: t("已发生变动", "Conflict"),
  };
  const receipts = {
    applied: t("写入回执有效", "Write verified"),
    restored: t("恢复回执有效", "Restore verified"),
    missing: t("无回执", "No receipt"),
    invalid: t("回执无效", "Invalid receipt"),
  };
  const ready = items.filter((item) => item.state === "ready");
  return (
    <>
      <p>
        {t(
          "只可恢复有写入回执且仍与写入结果一致的文件。展开路径可核对哈希和权限。",
          "Only recorded writes that still match can be restored. Expand a path to compare hashes and modes.",
        )}
      </p>
      <div className="df-review-bar">
        <button
          disabled={!ready.length}
          onClick={() =>
            setChosen(
              new Set(
                chosen.size === ready.length
                  ? []
                  : ready.map((item) => item.path),
              ),
            )
          }
        >
          {chosen.size === ready.length && ready.length
            ? t("取消全选", "Clear selection")
            : t("全选可恢复项", "Select recoverable")}
        </button>
        <span role="status">
          {t("已选 ", "Selected ")}
          {chosen.size} / {ready.length} · {t("共 ", "Total ")}
          {items.length}
        </span>
      </div>
      <div className="df-plan df-audit" key={first}>
        {items.slice(first, first + pageSize).map((item) => (
          <div key={item.path} data-state={item.state}>
            <input
              type="checkbox"
              aria-label={t("恢复 ", "Restore ") + item.path}
              disabled={item.state !== "ready"}
              checked={chosen.has(item.path)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(item.path);
                else next.delete(item.path);
                setChosen(next);
              }}
            />
            <span>{states[item.state]}</span>
            <details>
              <summary>
                <code>{item.path}</code>
              </summary>
              <small>
                {receipts[item.receipt]} ·{" "}
                {item.before
                  ? item.index + ".orig"
                  : t("同步时新建", "Created during sync")}
              </small>
              <dl>
                {(
                  [
                    [t("原件", "Before"), item.before, item.beforeMode],
                    [t("计划", "Planned"), item.after, item.afterMode],
                    [t("当前", "Current"), item.current, item.currentMode],
                  ] as const
                ).map(([label, hash, m]) => (
                  <div key={label}>
                    <dt>
                      {label} {m != null && mode(m)}
                    </dt>
                    <dd>
                      <code>{hash ?? "—"}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </div>
        ))}
      </div>
      {items.length > pageSize && (
        <div className="df-plan-pages">
          <button disabled={!first} onClick={() => setFirst(first - pageSize)}>
            {t("上一页", "Previous page")}
          </button>
          <span>
            {first + 1}–{Math.min(items.length, first + pageSize)} /{" "}
            {items.length}
          </span>
          <button
            disabled={first + pageSize >= items.length}
            onClick={() => setFirst(first + pageSize)}
          >
            {t("下一页", "Next page")}
          </button>
        </div>
      )}
    </>
  );
}
