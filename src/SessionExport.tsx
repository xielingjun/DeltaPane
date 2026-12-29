import { Modal } from "./Modal";
import { useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { X, FilePlus2 } from "lucide-react";

type Side = 0 | 1;
type Preview = {
  path: string;
  source: string;
  token: string;
  hash: string;
  head: number[];
  tail: number[];
  start: number;
  end: number;
  length: number;
};
type Props = {
  session: { id: number; files: ({ size: number } | null)[] };
  paths: [string, string];
  initialSide: Side;
  en: boolean;
  close: (saved?: string) => void;
};
function offset(value: string) {
  return /^(?:0x[\da-f]+|\d+)$/i.test(value.trim()) ? Number(value) : NaN;
}
const hex = (bytes: number[]) =>
  bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");

export function SessionExport({
  session,
  paths,
  en,
  initialSide,
  close,
}: Props) {
  const t = (cn: string, english: string) => (en ? english : cn);
  const [side, choose] = useState<Side>(initialSide);
  const file = session.files[side]!;
  const [part, range] = useState(false);
  const [start, setStart] = useState("0"),
    [end, setEnd] = useState(String(file.size));
  const [preview, show] = useState<Preview>();
  const [final, confirm] = useState(false);
  const [error, report] = useState("");
  const [busy, lock] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const flight = useRef(false);
  const first = part ? offset(start) : 0;
  const last = part ? offset(end) : file.size;
  const valid =
    Number.isSafeInteger(first) &&
    Number.isSafeInteger(last) &&
    first >= 0 &&
    last <= file.size &&
    (first < last || (!part && file.size === 0));
  const label = (s: Side) => (s === 0 ? t("左侧", "Left") : t("右侧", "Right"));
  const message: Record<string, string> = {
    FILE_LINK: t(
      "路径经过链接。请选择实际目录下的新文件名。",
      "Choose a new name in a directory without links.",
    ),
    FILE_CHANGED: t(
      "源文件或目标目录已变化，请重新载入。",
      "The source or destination folder changed. Reload and try again.",
    ),
    FILE_EXISTS: t(
      "此名称已存在，请选择其他文件名。",
      "That name already exists. Choose another file name.",
    ),
    FILE_PATH: t("无效路径，请重新选择位置。", "Choose a valid destination."),
    FILE_MISSING: t(
      "源文件或目标目录不存在，请重新选择。",
      "The source or destination folder is missing.",
    ),
    FILE_TYPE: t(
      "请选择普通目录下的新文件。",
      "Choose a new file in a regular folder.",
    ),
    EXPORT_EXPIRED: t(
      "预览已过期，请重新选择位置。",
      "This preview expired. Pick a location again.",
    ),
    EXPORT_RANGE: t(
      "范围无效，请检查起始偏移和结束位置。",
      "Check the start and end offsets.",
    ),
  };
  const call = <T,>(op: string, args: Record<string, unknown>) =>
    invoke<T>("session_action", { request: { op, id: session.id, ...args } });
  useLayoutEffect(() => {
    const current = dialog.current!;
    current.show();
    return () => current.close();
  }, []);
  useLayoutEffect(() => {
    if (preview && !busy) cancel.current?.focus();
  }, [final, preview, busy]);
  function dismiss() {
    if (flight.current) return;
    if (preview)
      void call("discardExport", { token: preview.token }).catch(() => {});
    close();
  }
  async function progress() {
    if (flight.current || !valid) return;
    report("");
    if (preview && !final) {
      confirm(true);
      return;
    }
    flight.current = true;
    lock(true);
    try {
      if (!preview) {
        const path = await save({
          title: t("选择新文件路径", "Choose a new file"),
          defaultPath: paths[side] + ".part",
        });
        if (!path) return;
        show(
          await call<Preview>("previewExport", {
            path,
            side,
            start: first,
            end: last,
          }),
        );
      } else {
        const result = await call<{ path: string }>("export", {
          confirmed: true,
          token: preview.token,
        });
        close(result.path);
      }
    } catch (e) {
      report(String(e));
      show(undefined);
      confirm(false);
    } finally {
      flight.current = false;
      lock(false);
    }
  }
  const title = final
    ? t("确认新建文件？", "Create this file?")
    : preview
      ? t("导出预览", "Export preview")
      : t("导出原始字节", "Export original bytes");
  return (
    <Modal
      ref={dialog}
      className="session-export"
      aria-labelledby="session-export-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="dialog-title">
        <h2 id="session-export-title">{title}</h2>
        <button
          className="icon"
          disabled={busy}
          aria-label={t("关闭", "Close")}
          onClick={dismiss}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        {preview ? (
          <>
            <p>
              {label(side)} · {preview.source}
            </p>
            <p>{t("新文件", "New file")}</p>
            <code className="filename" dir="auto">
              {preview.path}
            </code>
            <b>{preview.length.toLocaleString()} B</b> ·{" "}
            {t("字节范围", "Byte range")} [{preview.start}, {preview.end})
            {final ? (
              <p>
                {t(
                  "将从磁盘重新读取并校验内容。目标已存在或文件发生变化时停止。",
                  "The source will be reread and verified. The export stops if the name exists or the file has changed.",
                )}
              </p>
            ) : (
              <>
                <pre className="session-byte-preview" tabIndex={0}>
                  {hex(preview.head) +
                    (preview.head.length + preview.tail.length < preview.length
                      ? "\n…"
                      : "") +
                    (preview.tail.length ? "\n" + hex(preview.tail) : "") ||
                    t("空文件", "Empty file")}
                </pre>
                <p className="session-digest">BLAKE3 · {preview.hash}</p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="session-export-mode">
              <label>
                {t("导出来源", "Source")}
                <select
                  data-testid="session-export-side"
                  value={side}
                  disabled={busy}
                  onChange={(e) => {
                    const side: Side = e.target.value === "1" ? 1 : 0;
                    choose(side);
                    setStart("0");
                    setEnd(String(session.files[side]!.size));
                  }}
                >
                  {([0, 1] as const).map(
                    (s) =>
                      session.files[s] && (
                        <option key={s} value={s}>
                          {label(s)}
                        </option>
                      ),
                  )}
                </select>
              </label>
              <label>
                {t("内容", "Content")}
                <select
                  data-testid="session-export-range"
                  disabled={busy}
                  value={part ? "part" : "all"}
                  onChange={(e) => range(e.target.value === "part")}
                >
                  <option value="all">{t("完整文件", "Entire file")}</option>
                  <option value="part" disabled={file.size === 0}>
                    {t("字节范围", "Byte range")}
                  </option>
                </select>
              </label>
            </div>
            <code className="filename" dir="auto">
              {paths[side]}
            </code>
            {part && (
              <div className="session-export-mode">
                <label>
                  {t("起始位置（包含）", "Start (inclusive)")}
                  <input
                    data-testid="session-export-start"
                    value={start}
                    disabled={busy}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label>
                  {t("结束位置（不含）", "End (exclusive)")}
                  <input
                    data-testid="session-export-end"
                    value={end}
                    disabled={busy}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
            )}
            <p>
              {valid
                ? (last - first).toLocaleString() +
                  " B / " +
                  file.size.toLocaleString() +
                  " B"
                : message.EXPORT_RANGE}
            </p>
            <p>
              {part
                ? t(
                    "从 0 开始，可填十进制或 0x 十六进制。按原始字节截取，可能切开字符。",
                    "Offsets start at zero. Use decimal or 0x hex. Byte ranges can split a character.",
                  )
                : t(
                    "保持原始编码、换行和二进制内容。",
                    "Preserves the original encoding, line endings and binary content.",
                  )}{" "}
              {t("只新建文件，不覆盖。", "Only new files can be created.")}
            </p>
          </>
        )}
        {error && (
          <div role="alert" className="error">
            {message[error] ?? error}
          </div>
        )}
        {busy && (
          <p role="status">
            {final
              ? t("正在校验并写入…", "Verifying and writing…")
              : t("正在准备预览…", "Preparing preview…")}
          </p>
        )}
      </div>
      <div className="dialog-buttons">
        <button
          ref={cancel}
          className="outline"
          data-testid="session-export-cancel"
          disabled={busy}
          onClick={dismiss}
        >
          {t("取消", "Cancel")}
        </button>
        <button
          className="primary"
          disabled={busy || !valid}
          data-testid={
            final
              ? "session-export-confirm"
              : preview
                ? "session-export-review"
                : "session-export-preview"
          }
          onClick={() => void progress()}
        >
          {final && <FilePlus2 />}
          {final
            ? t("确认新建", "Create file")
            : preview
              ? t("继续确认", "Review destination")
              : t("选择位置并预览", "Choose location and preview")}
        </button>
      </div>
    </Modal>
  );
}
