import { Modal } from "./Modal";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowUp, ArrowDown, X } from "lucide-react";
import {
  type TextInput,
  type Archive,
  type Change,
  type Pair,
} from "./formats";
import { formatError, type Translate } from "./formatsMessages";
import type { Diff } from "./types";

type Props = {
  row: Change;
  paths: Pair<string>;
  archive: Pair<Archive>;
  zh: boolean;
  t: Translate;
  close: () => void;
};
type Row = { a?: number; b?: number; changed: boolean };
function align(diff: Diff) {
  const rows: Row[] = [],
    changes: number[] = [];
  let a = 0,
    b = 0;
  for (const h of diff.hunks) {
    while (a < h.leftStart) rows.push({ a: a++, b: b++, changed: false });
    changes.push(rows.length);
    for (let i = 0; i < Math.max(h.leftLen, h.rightLen); i++)
      rows.push({
        a: i < h.leftLen ? a++ : undefined,
        b: i < h.rightLen ? b++ : undefined,
        changed: true,
      });
  }
  while (a < diff.leftLines) rows.push({ a: a++, b: b++, changed: false });
  return { rows, changes };
}
const lines = (input: TextInput) =>
  input.text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
type Preview = ReturnType<typeof align> & {
  texts: string[][];
  encodings: string[];
};
export function FormatsText({ row, archive, paths, t, close, zh }: Props) {
  const [data, setData] = useState<Preview>();
  const [error, report] = useState<unknown>();
  const [offset, scroll] = useState(0);
  const [index, select] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.show();
    return () => el.close();
  }, []);
  useEffect(() => {
    let live = true;
    async function read() {
      const pair = await Promise.all(
        paths.map((path, i) => {
          if (!(i ? row.right : row.left)) return { text: "", encoding: "—" };
          return invoke<TextInput>("format_read", {
            kind: "zip",
            path,
            entry: row.name,
            expected: archive[i].hash,
          });
        }),
      );
      const diff = await invoke<Diff>("compare_text", {
        left: pair[0].text,
        right: pair[1].text,
        options: { ignoreWhitespace: false, ignoreEol: false },
      });
      if (live)
        setData({
          ...align(diff),
          texts: pair.map(lines),
          encodings: pair.map((p) => p.encoding),
        });
    }
    void read().catch((e) => {
      if (live) report(e);
    });
    return () => {
      live = false;
    };
  }, [archive, paths[0], paths[1], row]);
  useLayoutEffect(() => {
    if (data && list.current)
      list.current.scrollTop = Math.max(0, (data.changes[index] - 3) * 26) || 0;
  }, [index, data]);
  const n = data?.changes.length ?? 0;
  const first = Math.max(0, Math.floor(offset / 26) - 4);
  const count = Math.ceil(window.innerHeight / 26) + 12;
  return (
    <Modal
      className="fm-dialog"
      ref={dialog}
      aria-label={row.name}
      onCancel={close}
    >
      <div className="dialog-title">
        <h2>
          <bdi>{row.name}</bdi>
        </h2>
        <button
          className="icon"
          aria-label={t("关闭", "Close")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      {error ? (
        <div className="dialog-body" role="alert">
          {formatError(error, zh)}
        </div>
      ) : data ? (
        <>
          <div className="fm-focus">
            <span>
              {t("只读文本", "Read-only text") +
                "  ·  " +
                data.encodings.join(" / ")}
            </span>
            <b className="push">
              {n ? index + 1 + " / " + n : t("文本相同", "Identical text")}
            </b>
            <button
              className="icon"
              aria-label={t("上一处", "Previous change")}
              disabled={n < 2}
              onClick={() => select((index + n - 1) % n)}
            >
              <ArrowUp />
            </button>
            <button
              className="icon"
              aria-label={t("下一处", "Next change")}
              disabled={n < 2}
              onClick={() => select((index + 1) % n)}
            >
              <ArrowDown />
            </button>
          </div>
          <div
            className="fm-lines"
            data-testid="format-text"
            tabIndex={0}
            ref={list}
            onScroll={(e) => scroll(e.currentTarget.scrollTop)}
          >
            <div style={{ height: data.rows.length * 26 }}>
              {data.rows.slice(first, first + count).map((r, i) => (
                <div
                  className={"fm-line" + (r.changed ? " fm-changed" : "")}
                  key={first + i}
                  style={{ top: (first + i) * 26 }}
                >
                  {[r.a, r.b].map((line, s) => {
                    const text =
                      line === undefined ? "" : (data.texts[s][line] ?? "");
                    const end = text.endsWith("\r\n")
                      ? "CRLF"
                      : text.endsWith("\r")
                        ? "CR"
                        : text.endsWith("\n")
                          ? "LF"
                          : "EOF";
                    return (
                      <div key={s}>
                        {line !== undefined && (
                          <>
                            <span>{line + 1}</span>
                            {text.replace(/[\r\n]+$/, "")}
                            {r.changed && <small>{end}</small>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="dialog-body" role="status">
          {t("正在核对压缩包…", "Verifying archive…")}
        </div>
      )}
    </Modal>
  );
}
