import { useLayoutEffect, type ComponentPropsWithRef } from "react";
import { createPortal } from "react-dom";

// WebKit's modal accessibility filter can also hide the dialog itself after a
// tab switch. Expose a normal dialog there and explicitly isolate the workspace.
// Chromium and Firefox can additionally advertise aria-modal to screen readers.
const webKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent);
const controls =
  'button:enabled,input:enabled,select:enabled,textarea:enabled,[href],summary,[tabindex="0"]';

export function Modal(props: ComponentPropsWithRef<"dialog">) {
  useLayoutEffect(() => {
    const root = document.getElementById("root")!;
    const previous = document.activeElement;
    const wasInert = root.inert;
    root.inert = true;
    // Handle a lost focus as well: macOS can put focus back on the web area
    // after switching applications or dismissing a native file picker.
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const dialog = document.querySelector<HTMLDialogElement>(
        "body > dialog[open]",
      );
      if (!dialog) return;
      if (e.key === "Escape") {
        e.preventDefault();
        dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      } else if (e.key === "Tab") {
        const candidates = Array.from(
          dialog.querySelectorAll<HTMLElement>(controls),
        ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
        if (!candidates.length) {
          e.preventDefault();
          return;
        }
        const first = candidates[0],
          last = candidates.at(-1)!;
        const focus = document.activeElement;
        if (
          !dialog.contains(focus) ||
          focus === dialog ||
          focus === (e.shiftKey ? first : last)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    }
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      root.inert = wasInert;
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <>
      <div className="modal-backdrop" aria-hidden="true" />
      <dialog role="dialog" aria-modal={!webKit} {...props} />
    </>,
    document.body,
  );
}
