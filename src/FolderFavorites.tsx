import { useId, useLayoutEffect, useRef, useState } from "react";
import { Star, StarOff, X } from "lucide-react";
import { Modal } from "./Modal";
import { persistable, readList, type SavedTab } from "./workspace";

const key = "deltapane.folder-favorites.v1";
const limit = 80;
const matches = (a: SavedTab, b: SavedTab) =>
  a.paths[0] === b.paths[0] && a.paths[1] === b.paths[1] && a.rules === b.rules;

export function FolderFavorites({
  zh,
  paths,
  rules,
  load,
  close,
}: {
  zh: boolean;
  paths: string[];
  rules: string;
  load: (item: SavedTab) => void;
  close: () => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [items, setItems] = useState<SavedTab[]>([]);
  const [error, setError] = useState(false);
  const read = () =>
    readList(localStorage.getItem(key), limit).filter(
      (item) => item.mode === "directory",
    );
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.show();
    dialog.querySelector("button")?.focus();
    const refresh = (event?: StorageEvent) => {
      if (event?.key && event.key !== key) return;
      try {
        setItems(read());
        setError(false);
      } catch {
        setError(true);
      }
    };
    refresh();
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      dialog.close();
    };
  }, []);
  const current = persistable({ mode: "directory", paths, rules });
  const valid = current && current.rules === rules;
  const saved = !!current && items.some((item) => matches(current, item));
  async function update(item: SavedTab, remove: boolean) {
    const write = () => {
      const latest = read().filter((prev) => !matches(prev, item));
      if (!remove) {
        if (latest.length >= limit) {
          setItems(latest);
          return;
        }
        latest.unshift(item);
      }
      localStorage.setItem(key, JSON.stringify(latest));
      setItems(latest);
      setError(false);
    };
    try {
      if (navigator.locks) await navigator.locks.request(key, write);
      else write();
    } catch {
      setError(true);
    }
  }
  return (
    <Modal
      ref={ref}
      className="df-review df-favorites"
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-title">
        <h2 id={title}>{t("收藏的目录对", "Favorite folder pairs")}</h2>
        <button
          type="button"
          className="icon"
          aria-label={t("关闭", "Close")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="dialog-body">
        <p>
          {t(
            "仅在本机保存两侧完整路径和排除规则。选取收藏后，请核对路径再比较。",
            "Full paths and exclusions are stored on this device. Check both paths before scanning.",
          )}
        </p>
        <button
          type="button"
          className="outline"
          data-testid="folder-favorite-add"
          disabled={!valid || saved || items.length >= limit}
          onClick={() => current && update(current, false)}
        >
          <Star />
          {saved
            ? t("已收藏当前目录对", "Current pair saved")
            : t("收藏当前目录对与规则", "Save current pair and rules")}
        </button>
        {!valid && (
          <p>
            {t(
              "请先填写两侧绝对路径，排除规则最多 8,192 个字符。",
              "Enter two absolute paths and up to 8,192 characters of exclusions.",
            )}
          </p>
        )}
        {items.length >= limit && (
          <p>
            {t(
              "已收藏 80 个目录对，请先移除一个。",
              "80 pairs saved. Remove one to make room.",
            )}
          </p>
        )}
        {error && (
          <p className="df-action-error" role="alert">
            {t(
              "无法访问本机收藏，请检查存储权限。",
              "Cannot access favorites. Check local storage permissions.",
            )}
          </p>
        )}
        <div className="df-favorite-items">
          {items.map((item) => (
            <div key={JSON.stringify(item)}>
              <button
                type="button"
                data-testid="folder-favorite-load"
                onClick={() => load(item)}
              >
                <span>{t("左侧", "Left")}</span>
                <bdi dir="ltr">{item.paths[0]}</bdi>
                <span>{t("右侧", "Right")}</span>
                <bdi dir="ltr">{item.paths[1]}</bdi>
                <span>{t("排除", "Exclude")}</span>
                <bdi dir="ltr">{item.rules || t("无", "None")}</bdi>
              </button>
              <button
                type="button"
                data-testid="folder-favorite-remove"
                className="icon"
                title={t("移除收藏", "Remove favorite")}
                aria-label={
                  t("移除收藏", "Remove favorite") +
                  " " +
                  item.paths.join(" / ")
                }
                onClick={() => update(item, true)}
              >
                <StarOff />
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="dialog-buttons">
        <button className="primary" type="button" onClick={close}>
          {t("完成", "Done")}
        </button>
      </div>
    </Modal>
  );
}
