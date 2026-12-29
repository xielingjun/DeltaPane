import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  Link2,
} from "lucide-react";
import {
  canPlan,
  leafName,
  physicalName,
  type Branch,
  type Direction,
} from "./FolderModel";
import { mode } from "./FolderReview";

type Props = {
  node: Branch;
  t: (cn: string, en: string) => string;
  size: (bytes: number | null) => string;
  label: string;
  direction?: Direction;
  modes: boolean;
  expanded: boolean;
  toggle: () => void;
  mark: (to?: Direction) => void;
};

export function FolderCells({
  node,
  t,
  size,
  label,
  direction,
  modes,
  expanded,
  toggle,
  mark,
}: Props) {
  const { item } = node;
  const branch = node.children.length > 0;
  const left = canPlan(item, "left", modes);
  const right = canPlan(item, "right", modes);
  const expandLabel = expanded ? t("折叠", "Collapse") : t("展开", "Expand");
  const action = (side: Direction) => {
    const path = physicalName(item, side === "left" ? "right" : "left");
    return (
      (side === "left"
        ? t("计划同步到左侧", "Plan sync to left")
        : t("计划同步到右侧", "Plan sync to right")) +
      " · " +
      path
    );
  };
  function pane(side: Direction) {
    const rel = physicalName(item, side);
    const modeValue = side === "left" ? item.leftMode : item.rightMode;
    const bytes = side === "left" ? item.leftSize : item.rightSize;
    const away = !!node.side && node.side !== side;
    const Kind =
      item.kind === "directory"
        ? branch && expanded
          ? FolderOpen
          : Folder
        : item.kind === "symlink"
          ? Link2
          : File;
    const Toggle = expanded ? ChevronDown : ChevronRight;
    const paneName = side === "left" ? t("左侧", "Left") : t("右侧", "Right");
    const conflict = side === "right" && item.status === "typeChanged";
    return (
      <div
        role="gridcell"
        className={"df-twin-pane" + (!rel || away ? " df-absent" : "")}
        style={{ paddingLeft: Math.min(node.depth - 1, 7) * 14 + 6 }}
        title={rel || undefined}
      >
        {!rel ? (
          <span aria-label={t("不存在", "Absent")}>—</span>
        ) : away ? (
          <span className="df-twin-name">
            <bdi>{rel}</bdi>
          </span>
        ) : (
          <>
            {branch && !conflict ? (
              <button
                type="button"
                tabIndex={-1}
                aria-label={expandLabel + " · " + paneName + " · " + rel}
                data-testid="folder-toggle"
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={toggle}
              >
                <Toggle />
              </button>
            ) : (
              <i />
            )}
            {!conflict && (
              <Kind
                size={16}
                className={
                  item.kind === "directory" ? "df-twin-folder" : undefined
                }
              />
            )}
            <span className="df-twin-name">
              <bdi>{leafName(rel)}</bdi>
            </span>
            {bytes != null && (
              <span className="df-twin-size" title={bytes + " B"}>
                {size(bytes)}
              </span>
            )}
            {modeValue != null && (
              <code
                className={
                  "df-mode" +
                  (item.leftMode != null &&
                  item.rightMode != null &&
                  item.leftMode !== item.rightMode
                    ? " df-mode-diff"
                    : "")
                }
              >
                {mode(modeValue)}
              </code>
            )}
          </>
        )}
      </div>
    );
  }
  function arrow(to: Direction, enabled: boolean) {
    const Icon = to === "left" ? ArrowLeft : ArrowRight;
    const name = action(to);
    return (
      <button
        type="button"
        data-testid={"folder-plan-" + to}
        tabIndex={-1}
        aria-label={name}
        title={name}
        aria-pressed={direction === to}
        disabled={!enabled}
        onClick={() => mark(to)}
      >
        <Icon />
      </button>
    );
  }
  return (
    <>
      {pane("left")}
      <div role="gridcell" className="df-twin-state" title={label}>
        {label}
      </div>
      <div
        role="gridcell"
        className="df-twin-plan"
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {left || right ? (
          <>
            {arrow("left", left)}
            <input
              type="checkbox"
              tabIndex={-1}
              data-testid="folder-check"
              aria-label={t("选择同步", "Select for sync") + " · " + item.path}
              checked={!!direction}
              onChange={() =>
                mark(direction ? undefined : right ? "right" : "left")
              }
            />
            {arrow("right", right)}
          </>
        ) : item.status === "permissions" ? (
          <span>{t("启用同步权限", "Enable modes")}</span>
        ) : null}
      </div>
      {pane("right")}
    </>
  );
}
