import { createContext, useContext, useLayoutEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  commands,
  formatShortcut,
  macShortcuts,
  matchShortcut,
  useShortcuts,
  type CommandId,
} from "./shortcuts";

export const ActivePage = createContext(true);
type Actions = Partial<Record<CommandId, (() => void) | false>>;
// Each visible view owns its commands. Switching a tab or changing its selection
// replaces the handlers before input can arrive, including native menu clicks.
const scopes = new Set<Actions>();
let invalidate = () => {};
export function useCommands(actions: Actions) {
  const active = useContext(ActivePage);
  useLayoutEffect(() => {
    if (!active) return;
    scopes.add(actions);
    invalidate();
    return () => {
      scopes.delete(actions);
      invalidate();
    };
  });
}
export function useHints() {
  const bindings = useShortcuts();
  return (id: CommandId, label = "") =>
    label +
    (bindings[id] ? (label ? " · " : "") + formatShortcut(bindings[id]) : "");
}

function actionFor(id: CommandId) {
  const field = document.activeElement;
  if (
    field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement
  ) {
    if (id === "undo" || id === "redo") return () => document.execCommand(id);
    if (id === "mergeLeft" || id === "mergeRight") return;
  }
  for (const scope of scopes) if (Object.hasOwn(scope, id)) return scope[id];
}

export function useDesktopCommands(
  zh: boolean,
  blocked: boolean,
  error: (s: string) => void,
) {
  const bindings = useShortcuts();
  useLayoutEffect(() => {
    const dispatch = (id: CommandId, event?: KeyboardEvent) => {
      if (
        blocked ||
        !commands.includes(id) ||
        document.querySelector("dialog[open]")
      )
        return;
      const fn = actionFor(id);
      if (!fn) return;
      event?.preventDefault();
      event?.stopImmediatePropagation();
      fn();
    };
    const key = (event: KeyboardEvent) => {
      const id = matchShortcut(event, bindings);
      if (id) dispatch(id, event);
    };
    window.addEventListener("keydown", key, true);
    const removeKeys = () => window.removeEventListener("keydown", key, true);
    if (!macShortcuts || !isTauri()) return removeKeys;

    const shortcuts = Object.fromEntries(
      commands.map((id) => [id, formatShortcut(bindings[id])]),
    );
    let previous = "",
      frame = 0;
    const refresh = () => {
      frame = 0;
      const available = !blocked && !document.querySelector("dialog[open]");
      const enabled = Object.fromEntries(
        commands.map((id) => [id, available && !!actionFor(id)]),
      );
      const state = JSON.stringify(enabled);
      if (previous === state) return;
      previous = state;
      void invoke("configure_menu", { zh, shortcuts, enabled }).catch((e) =>
        error(String(e)),
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(refresh);
    };
    invalidate = schedule;
    schedule();
    const focus = () => {
      previous = "";
      schedule();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    document.addEventListener("close", schedule, true);
    const listener = getCurrentWebview().listen<CommandId>(
      "menu-command",
      (e) => dispatch(e.payload),
    );
    void listener.catch((e) => error(String(e)));
    return () => {
      removeKeys();
      invalidate = () => {};
      cancelAnimationFrame(frame);
      window.removeEventListener("focus", focus);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      document.removeEventListener("close", schedule, true);
      void listener.then((stop) => stop()).catch(() => {});
    };
  }, [bindings, zh, blocked, error]);
}
