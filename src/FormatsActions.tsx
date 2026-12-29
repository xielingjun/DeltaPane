import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The result owns its report snapshot and local settings. Mount its controls
// into this tab's existing toolbar without retaining stale comparison data.
export const FormatsSlot = createContext<HTMLElement | null>(null);
export function FormatsActions({ children }: { children: ReactNode }) {
  const slot = useContext(FormatsSlot);
  return slot ? createPortal(children, slot) : null;
}
