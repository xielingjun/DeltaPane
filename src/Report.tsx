import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileDown, X, ChevronLeft, ChevronRight } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { Modal } from "./Modal";
import { type Audit, renderHtml } from "./reportHtml";
import "./report.css";

type Props = {
  zh: boolean;
  disabled?: boolean;
  build: (redact: boolean) => Audit;
  compact?: boolean;
};
export function ReportButton({ zh, build, disabled, compact }: Props) {
  const [source, set] = useState<Props["build"]>();
  const title = zh ? "导出 HTML 报告" : "Export HTML report";
  return (
    <>
      <button
        type="button"
        className={"report-open " + (compact ? "icon" : "")}
        disabled={disabled}
        data-testid="report-open"
        title={title}
        aria-label={title}
        onClick={() => set(() => build)}
      >
        <FileDown size={17} />
        {!compact && <span>{zh ? "报告" : "Report"}</span>}
      </button>
      {source && (
        <ReportPreview zh={zh} build={source} close={() => set(undefined)} />
      )}
    </>
  );
}
function ReportPreview({ zh, build, close }: Props & { close: () => void }) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const ref = useRef<HTMLDialogElement>(null);
  const [redact, mask] = useState(true),
    [page, go] = useState(0),
    [path, dest] = useState(""),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [done, finish] = useState(false);
  const prepared = useMemo(() => {
    try {
      const data = build(redact);
      return { data, html: renderHtml(data, redact, zh) };
    } catch {
      return null;
    }
  }, [redact, zh, build]);
  const data = prepared?.data,
    pages = Math.max(1, Math.ceil((data?.rows.length || 0) / 30));
  useLayoutEffect(() => {
    const d = ref.current!;
    d.show();
    return () => d.close();
  }, []);
  async function browse() {
    lock(true);
    warn("");
    try {
      const output = await save({
        defaultPath: "DeltaPane.html",
        filters: [{ name: "HTML", extensions: ["html", "htm"] }],
      });
      if (output) {
        if (!/\.html?$/i.test(output)) {
          dest("");
          warn(
            t(
              "文件名必须以 .html 或 .htm 结尾。",
              "Use a .html or .htm extension.",
            ),
          );
          return;
        }
        dest(output);
      }
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  async function write() {
    if (!path || !prepared || busy || done) return;
    lock(true);
    warn("");
    try {
      await invoke("save_document", {
        path,
        encoding: "UTF-8",
        text: prepared.html,
        expectedHash: null,
        confirmed: true,
      });
      finish(true);
    } catch (e) {
      warn(
        String(e).includes("FILE_EXISTS")
          ? t("文件已存在，请选择新路径。", "File exists. Choose a new path.")
          : String(e),
      );
    } finally {
      lock(false);
    }
  }
  const title = t("预览 HTML 报告", "Preview HTML report");
  return (
    <Modal
      ref={ref}
      className="report-modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          className="icon"
          disabled={busy}
          aria-label={t("关闭", "Close")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        <label>
          <input
            type="checkbox"
            data-testid="report-redact"
            checked={redact}
            disabled={busy || done}
            onChange={(e) => {
              mask(e.target.checked);
              go(0);
            }}
          />
          {t("隐藏文件路径", "Hide file paths")}
        </label>
        <p>
          {t(
            "仅新建本地文件。请检查正文、表格和图片中是否含敏感信息。",
            "Creates a new local file. Check text, cells and images for sensitive information.",
          )}
        </p>
        {data ? (
          <>
            <div className="report-pager">
              <b>
                {data.title} · {data.rows.length.toLocaleString()}
              </b>
              <button
                className="icon push"
                aria-label={t("上一页", "Previous page")}
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                <ChevronLeft />
              </button>
              {page + 1} / {pages}
              <button
                className="icon"
                aria-label={t("下一页", "Next page")}
                disabled={page + 1 >= pages}
                onClick={() => go(page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            {!redact && data.paths.map((p, i) => <code key={i}>{p}</code>)}
            {data.summary && <p>{data.summary}</p>}
            {data.png && /^data:image\/png;base64,/.test(data.png) && (
              <img src={data.png} alt={data.title} />
            )}
            <div className="report-page" tabIndex={0}>
              <table className={data.dual ? "report-dual" : undefined}>
                <thead>
                  <tr>
                    {data.columns.map((c, i) => (
                      <th key={i}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.slice(page * 30, page * 30 + 30).map((row, i) => (
                    <tr key={i}>
                      {row.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p role="alert">
            {t(
              "报告生成失败或超过 16 MiB。请缩小比较范围。",
              "Could not create the report within 16 MiB. Narrow the comparison.",
            )}
          </p>
        )}
        {path && <code data-testid="report-target">{path}</code>}
        {error && <p role="alert">{error}</p>}
        {done && (
          <p role="status" data-testid="report-done">
            {t("报告已保存。", "Report saved.")}
          </p>
        )}
      </div>
      <div className="dialog-buttons">
        <button
          className="outline"
          data-testid="report-cancel"
          onClick={close}
          disabled={busy}
        >
          {done ? t("关闭", "Close") : t("取消", "Cancel")}
        </button>
        {!done && (
          <>
            <button
              className="outline"
              disabled={busy || !data}
              data-testid="report-path"
              onClick={browse}
            >
              {t("选择位置", "Choose path")}
            </button>
            <button
              className="primary"
              disabled={busy || !path || !data}
              data-testid="report-confirm"
              onClick={write}
            >
              {t("确认新建", "Create report")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
