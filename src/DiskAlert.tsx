import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { FileWarning, RefreshCw } from "lucide-react";
import type { FileDoc, Side } from "./types";
import "./diskalert.css";

// Keep an explicit dismissal through a tab switch without persisting paths
// or retaining closed documents. A different open copy has its own baseline.
const dismissed = new WeakMap<FileDoc, string>();
type Warning = {
  path: string;
  hash: string;
  unavailable: boolean;
  stamp?: string;
};
function useWatch(file: FileDoc) {
  const { path, hash } = file;
  const [warning, setWarning] = useState<Warning | null>(null);
  useEffect(() => {
    setWarning(null);
    if (!path || !hash || !isTauri()) return;
    let stamp: string | null = dismissed.get(file) ?? null;
    let mounted = true,
      pending = false,
      failed = false;
    async function check() {
      if (!mounted || pending) return;
      pending = true;
      try {
        const result = await invoke<[string, boolean] | null>("watch_file", {
          path,
          expectedHash: hash,
          stamp,
        });
        if (!mounted) return;
        failed = false;
        // A dismissal leaves the stamp intact. Only a new snapshot may
        // raise another warning for this side.
        if (result) {
          stamp = result[0];
          dismissed.delete(file);
          setWarning(
            result[1] ? { path, hash, stamp, unavailable: false } : null,
          );
        }
      } catch {
        if (mounted && !failed) {
          // A transport failure is distinct from an inaccessible file.
          failed = true;
          stamp = null;
          setWarning({ path, hash, unavailable: true });
        }
      } finally {
        pending = false;
      }
    }
    void check();
    const timer = window.setInterval(check, 2000);
    window.addEventListener("focus", check);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [file, path, hash]);
  return {
    warning: warning?.path === path && warning.hash === hash ? warning : null,
    ignore: () => {
      if (warning?.stamp) dismissed.set(file, warning.stamp);
      setWarning(null);
    },
  };
}

export function DiskAlert({
  zh,
  files,
  onChange,
  reload,
}: {
  zh: boolean;
  files: [FileDoc, FileDoc];
  onChange: (state: boolean) => void;
  reload: (s: Side) => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const items = [useWatch(files[0]), useWatch(files[1])] as const;
  const changed = items.some((item) => item.warning);
  useEffect(() => onChange(changed), [changed, onChange]);
  if (!changed) return null;
  return (
    <div className="disk-alerts" data-testid="disk-alert">
      {([0, 1] as const).map((side) => {
        const { warning, ignore } = items[side];
        if (!warning) return null;
        const key = side ? "right" : "left";
        const name = side ? t("右侧", "Right") : t("左侧", "Left");
        const refresh = t("重新加载", "Reload");
        const dismiss = t("忽略本次", "Ignore once");
        return (
          <div className="disk-alert" key={key}>
            <FileWarning size={17} aria-hidden />
            <div role="status" aria-atomic="true">
              <strong>{name}</strong>
              <span>
                {warning.unavailable
                  ? t(
                      "暂时无法检查磁盘状态，将自动重试。",
                      "Cannot check the disk right now. Retrying automatically.",
                    )
                  : t(
                      "文件已在外部更改或无法访问。编辑区保留原内容。",
                      "File changed on disk or is unavailable. Editor contents are preserved.",
                    )}
              </span>
              <bdi dir="ltr" title={warning.path}>
                {warning.path}
              </bdi>
            </div>
            <button
              type="button"
              aria-label={refresh + " · " + name}
              data-testid={"disk-reload-" + key}
              onClick={() => reload(side)}
            >
              <RefreshCw />
              {refresh}
            </button>
            <button
              type="button"
              aria-label={dismiss + " · " + name}
              data-testid={"disk-ignore-" + key}
              onClick={ignore}
            >
              {dismiss}
            </button>
          </div>
        );
      })}
    </div>
  );
}
