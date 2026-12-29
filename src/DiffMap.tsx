import { useLayoutEffect, useMemo, useRef } from "react";
import type { Fold } from "./codeReview";
import type { Diff } from "./types";

export type Viewport = { top: number; height: number };
export function DiffMap({
  diff,
  folds,
  selected,
  zh,
  dark,
  viewport,
  onNavigate,
}: {
  diff: Diff;
  folds: Fold[];
  selected: number;
  zh: boolean;
  dark: boolean;
  viewport: Viewport;
  onNavigate: (index: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bands = useMemo(() => {
    let extra = 0,
      cursor = 0,
      folded = 0;
    const pads = (diff.spaces ?? []).filter((x) => x[0] === 0);
    function align(row: number) {
      while (
        folded < folds.length &&
        folds[folded].leftStart + folds[folded].len <= row
      )
        extra -= folds[folded++].len - 1;
      while (cursor < pads.length && pads[cursor][1] <= row)
        extra += pads[cursor++][2];
    }
    const entries = diff.hunks.map((h) => {
      align(h.leftStart);
      const top = h.leftStart + extra,
        tall = Math.max(h.leftLen, h.rightLen);
      extra += tall - h.leftLen;
      return { top, tall, height: tall, left: h.leftLen, right: h.rightLen };
    });
    align(Infinity);
    const total = Math.max(1, diff.leftLines + extra);
    for (const entry of entries) {
      entry.top /= total;
      entry.height /= total;
    }
    return entries;
  }, [diff, folds]);
  function nearest(fraction: number) {
    let i = 0,
      j = bands.length;
    while (i < j) {
      const m = (i + j) >>> 1;
      if (bands[m].top + bands[m].height < fraction) i = m + 1;
      else j = m;
    }
    if (!i) return 0;
    if (i === bands.length) return i - 1;
    const previous = bands[i - 1];
    return fraction - (previous.top + previous.height) < bands[i].top - fraction
      ? i - 1
      : i;
  }
  useLayoutEffect(() => {
    const el = canvas.current!;
    let width = 0,
      height = 0,
      scale = 0;
    const draw = () => {
      const w = el.clientWidth,
        h = el.clientHeight,
        ratio = window.devicePixelRatio || 1;
      if (!w || !h || (w === width && h === height && ratio === scale)) return;
      const ctx = el.getContext("2d");
      if (!ctx) return;
      width = w;
      height = h;
      scale = ratio;
      el.width = w * ratio;
      el.height = h * ratio;
      ctx.scale(ratio, ratio);
      const styles = getComputedStyle(el);
      const color = (variable: string) =>
        styles.getPropertyValue(variable).trim();
      const negative = color("--danger"),
        positive = color("--map-green");
      const half = Math.floor(w / 2);
      for (const b of bands) {
        const y = Math.min(h - 2, Math.floor(b.top * h)),
          length = Math.max(2, Math.ceil(b.height * h));
        if (b.left) {
          ctx.fillStyle = negative;
          ctx.fillRect(4, y, half - 5, Math.max(2, (length * b.left) / b.tall));
        }
        if (b.right) {
          ctx.fillStyle = positive;
          ctx.fillRect(
            half + 1,
            y,
            half - 5,
            Math.max(2, (length * b.right) / b.tall),
          );
        }
      }
    };
    // ResizeObserver delivers the first paint after the parent sets the theme.
    // Selection and scrolling move overlays without repainting every change.
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    window.addEventListener("resize", draw);
    return () => {
      window.removeEventListener("resize", draw);
      observer.disconnect();
    };
  }, [bands, dark]);
  const active = bands[selected];
  const total = bands.length;
  const name = zh ? "差异地图" : "Difference map";
  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = nearest((e.clientY - rect.top) / rect.height);
    if (e.type === "pointerdown" || i !== selected) onNavigate(i);
  };
  const top = Math.max(0, Math.min(1, viewport.top)),
    height = Math.min(1, viewport.height);
  return (
    <div className="df-map">
      <span
        className="df-map-viewport"
        aria-hidden="true"
        style={{
          top: `min(${Math.min(top, 1 - height) * 100}%, 100% - 5px)`,
          height: height * 100 + "%",
        }}
      />
      <canvas
        data-testid="diff-map"
        ref={canvas}
        tabIndex={0}
        role="slider"
        aria-orientation="vertical"
        aria-label={name}
        title={
          zh
            ? "差异地图 · 点击跳转，方向键逐处浏览"
            : "Difference map · Click to jump, arrow keys to step"
        }
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={selected + 1}
        aria-valuetext={selected + 1 + " / " + total}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          jump(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) jump(e);
        }}
        onKeyDown={(e) => {
          let i;
          switch (e.key) {
            case "Home":
              i = 0;
              break;
            case "End":
              i = total - 1;
              break;
            case "ArrowDown":
            case "ArrowRight":
              i = selected + 1;
              break;
            case "ArrowUp":
            case "ArrowLeft":
              i = selected - 1;
              break;
            default:
              return;
          }
          e.preventDefault();
          onNavigate(Math.max(0, Math.min(total - 1, i)));
        }}
      />
      {active && (
        <span
          aria-hidden="true"
          className="df-map-selected"
          style={{
            top: `min(${active.top * 100}%, 100% - 4px)`,
            height: active.height * 100 + "%",
          }}
        />
      )}
    </div>
  );
}
