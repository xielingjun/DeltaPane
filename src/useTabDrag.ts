import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent,
} from "react";

type Drag = {
  id: number;
  pointer: number;
  x: number;
  y: number;
  client: number;
  from: number;
  to: number;
  moved: boolean;
  peel: boolean;
};
export function useTabDrag(
  list: RefObject<HTMLDivElement | null>,
  move: (from: number, to: number) => void,
  detach: (id: number) => void,
) {
  const drag = useRef<Drag | null>(null);
  const suppressed = useRef<number | undefined>(undefined);
  const frame = useRef(0);
  const [mark, setMark] = useState<{
    from: number;
    to: number;
    peel: boolean;
  }>();
  function clear() {
    cancelAnimationFrame(frame.current);
    drag.current = null;
    setMark(undefined);
  }
  useEffect(() => {
    const cancel = () => {
      if (drag.current) clear();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      cancelAnimationFrame(frame.current);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, []);
  function track() {
    const d = drag.current,
      row = list.current;
    if (!d || !row || d.peel) return;
    const items = Array.from(row.children);
    d.to = items.reduce((n, item, i) => {
      if (i === d.from) return n;
      const box = item.getBoundingClientRect();
      return n + Number(d.client >= box.left + box.width / 2);
    }, 0);
    setMark((prev) =>
      prev && prev.from === d.from && prev.to === d.to && !prev.peel
        ? prev
        : { from: d.from, to: d.to, peel: false },
    );
    const box = row.getBoundingClientRect();
    const step =
      d.client < box.left + 25 ? -12 : d.client > box.right - 25 ? 12 : 0;
    if (
      step &&
      (step < 0
        ? row.scrollLeft > 0
        : Math.ceil(row.scrollLeft + row.clientWidth) < row.scrollWidth)
    ) {
      row.scrollLeft += step;
      frame.current = requestAnimationFrame(track);
    }
  }
  function handlers(id: number, from: number) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (
          e.button ||
          !e.isPrimary ||
          (e.target as Element).closest(".tab-close")
        )
          return;
        suppressed.current = undefined;
        drag.current = {
          id,
          from,
          to: from,
          x: e.clientX,
          client: e.clientX,
          y: e.clientY,
          pointer: e.pointerId,
          moved: false,
          peel: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (
          !d ||
          d.pointer !== e.pointerId ||
          (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5)
        )
          return;
        cancelAnimationFrame(frame.current);
        d.client = e.clientX;
        d.peel = Math.abs(e.clientY - d.y) > 50;
        d.moved = true;
        suppressed.current = id;
        if (d.peel) setMark({ from, to: from, peel: true });
        else track();
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        clear();
        if (d.peel) detach(d.id);
        else if (d.moved && d.to !== d.from) move(d.from, d.to);
      },
      onPointerCancel: clear,
      onLostPointerCapture: clear,
    };
  }
  const marker = (i: number) =>
    !mark
      ? ""
      : i === mark.from
        ? " dragging"
        : i !== mark.to
          ? ""
          : mark.to < mark.from
            ? " drop-before"
            : " drop-after";
  return {
    handlers,
    marker,
    peel: mark?.peel,
    ignoreClick: (id: number) => suppressed.current === id,
  };
}
