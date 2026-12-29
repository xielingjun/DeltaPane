import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CircleAlert,
  Columns2,
  Layers,
  Scan,
  ZoomIn,
  ZoomOut,
  Maximize,
} from "lucide-react";
import { FormatsActions } from "./FormatsActions";
import { ReportButton } from "./Report";
import { formatError, type Translate } from "./formatsMessages";
import { pixelDelta, maxPixels, type Pixels, type Pair } from "./formats";

type Source = Pixels & { canvas: HTMLCanvasElement };
type Mode = "pair" | "overlay" | "delta";
async function load(path: string): Promise<Source> {
  const { data, w, h } = await invoke<{ data: string; w: number; h: number }>(
    "format_read",
    { path, kind: "image" },
  );
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(Error("FORMAT_IMAGE"));
    image.src = data;
  });
  const width = image.naturalWidth,
    height = image.naturalHeight;
  if (
    !width ||
    !height ||
    width * height !== w * h ||
    width * height > maxPixels
  )
    throw Error("FORMAT_IMAGE");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("FORMAT_IMAGE");
  ctx.drawImage(image, 0, 0);
  return {
    width,
    height,
    canvas,
    data: ctx.getImageData(0, 0, width, height).data,
  };
}

export function FormatsImage({
  paths,
  zh,
  t,
}: {
  paths: Pair<string>;
  zh: boolean;
  t: Translate;
}) {
  const [sources, setSources] = useState<Pair<Source>>();
  const [error, report] = useState<unknown>();
  useEffect(() => {
    let live = true;
    void Promise.all(paths.map(load))
      .then((pair) => {
        const [a, b] = pair;
        if (
          Math.max(a.width, b.width) * Math.max(a.height, b.height) >
          maxPixels
        )
          throw Error("FORMAT_LIMIT");
        if (live) setSources([a, b]);
      })
      .catch((e) => {
        if (live) report(e);
      });
    return () => {
      live = false;
    };
  }, [paths[0], paths[1]]);
  if (error)
    return (
      <div role="alert" className="error">
        <CircleAlert />
        {formatError(error, zh)}
      </div>
    );
  return sources ? (
    <Images sources={sources} paths={paths} zh={zh} t={t} />
  ) : (
    <div className="fm-none" role="status">
      {t("正在解码…", "Decoding…")}
    </div>
  );
}
// Render from the original decoded sources and comparison result, independently
// of viewport zoom, scrolling, overlay mode and the currently visible buffers.
function thumbnails(
  sources: Pair<Source>,
  delta: ReturnType<typeof pixelDelta>,
) {
  const { width, height } = delta;
  const scale = Math.min(360 / width, 320 / height);
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const out = document.createElement("canvas");
  out.width = 3 * w + 16;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) throw Error("FORMAT_IMAGE");
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.imageSmoothingQuality = "high";
  sources.forEach((src, i) =>
    ctx.drawImage(
      src.canvas,
      i * (w + 8),
      0,
      Math.max(1, Math.round(src.width * scale)),
      Math.max(1, Math.round(src.height * scale)),
    ),
  );
  const changes = document.createElement("canvas");
  changes.width = width;
  changes.height = height;
  const c = changes.getContext("2d");
  if (!c) throw Error("FORMAT_IMAGE");
  c.putImageData(new ImageData(delta.data, width, height), 0, 0);
  ctx.drawImage(changes, 2 * (w + 8), 0, w, h);
  changes.width = 0;
  const uri = out.toDataURL("image/png");
  if (!uri.startsWith("data:image/png;base64,")) throw Error("FORMAT_IMAGE");
  return uri;
}

function Images({
  sources,
  t,
  paths,
  zh,
}: {
  sources: Pair<Source>;
  t: Translate;
  paths: Pair<string>;
  zh: boolean;
}) {
  const [a, b] = sources;
  const [mode, show] = useState<Mode>("pair");
  const [mix, blend] = useState(50);
  const [tolerance, threshold] = useState(0);
  const [zoom, setZoom] = useState(0);
  const [at, point] = useState<[number, number]>();
  const [size, setSize] = useState([0, 0]);
  const holder = useRef<HTMLDivElement>(null);
  const buffers = useRef<(HTMLCanvasElement | null)[]>([]);
  const delta = useMemo(() => pixelDelta(a, b, tolerance), [a, b, tolerance]);
  const { width, height } = delta;
  const pair = mode === "pair";
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);
  const scale =
    zoom ||
    Math.max(
      0.001,
      Math.min(
        (size[0] / (pair ? 2 : 1) - 32) / width,
        (size[1] - 32) / height,
        64,
      ),
    );
  useLayoutEffect(() => {
    for (let i = 0; i < (pair ? 2 : 1); i++) {
      const canvas = buffers.current[i]!;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, width, height);
      if (mode === "delta") {
        const d = ctx.createImageData(width, height);
        d.data.set(delta.data);
        ctx.putImageData(d, 0, 0);
      } else if (mode === "overlay") {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 1 - mix / 100;
        ctx.drawImage(a.canvas, 0, 0);
        ctx.globalAlpha = mix / 100;
        ctx.drawImage(b.canvas, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      } else ctx.drawImage(sources[i].canvas, 0, 0);
    }
  }, [a, b, mix, mode, pair, sources, delta, width, height]);
  const colour = (p: Pixels) => {
    if (!at || at[0] >= p.width || at[1] >= p.height) return "—";
    const start = (at[1] * p.width + at[0]) * 4;
    return (
      "#" +
      Array.from(p.data.slice(start, start + 4))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    );
  };
  const modeName = {
    pair: t("并排", "Side by side"),
    overlay: t("叠加", "Overlay"),
    delta: t("像素差异", "Pixel diff"),
  };
  const labels = [t("左侧", "Left"), t("右侧", "Right")];
  return (
    <>
      <FormatsActions>
        <ReportButton
          zh={zh}
          build={() => ({
            title: t("图片比较", "Image comparison"),
            paths,
            png: thumbnails(sources, delta),
            summary:
              t(
                "从左至右为左图、右图、像素差异。RGBA 容差 ",
                "Thumbnails from left to right show the left image, right image and pixel diff. RGBA tolerance ",
              ) + tolerance,
            columns: [
              labels[0],
              labels[1],
              t("差异像素", "Changed pixels"),
              t("占比", "Percentage"),
            ],
            rows: [
              [
                ...sources.map((s) => s.width + " × " + s.height),
                delta.changed + " / " + delta.points,
                ((100 * delta.changed) / delta.points).toFixed(2) + "%",
              ],
            ],
          })}
        />
      </FormatsActions>
      <div className="summary fm-summary fm-image-controls">
        {(["pair", "overlay", "delta"] as const).map((m, i) => {
          const Icon = [Columns2, Layers, Scan][i];
          return (
            <button
              key={m}
              data-testid={"format-" + m}
              aria-pressed={mode === m}
              onClick={() => show(m)}
            >
              <Icon />
              {modeName[m]}
            </button>
          );
        })}
        {mode === "overlay" ? (
          <label>
            {t("右侧", "Right")}{" "}
            <input
              data-testid="format-mix"
              type="range"
              min="0"
              max="100"
              value={mix}
              onChange={(e) => blend(Number(e.target.value))}
            />
            {mix}%
          </label>
        ) : (
          <label>
            {t("容差", "Tolerance")}{" "}
            <input
              data-testid="format-tolerance"
              type="range"
              min="0"
              max="255"
              value={tolerance}
              onChange={(e) => threshold(Number(e.target.value))}
            />
            {tolerance}
          </label>
        )}
        <button
          className="icon push"
          aria-label={t("缩小", "Zoom out")}
          disabled={scale <= 0.01}
          onClick={() => setZoom(Math.max(0.01, scale / 2))}
        >
          <ZoomOut />
        </button>
        <button onClick={() => setZoom(1)} title={t("实际尺寸", "Actual size")}>
          {Math.round(scale * 100)}%
        </button>
        <button
          className="icon"
          aria-label={t("放大", "Zoom in")}
          disabled={scale >= 64}
          onClick={() => setZoom(Math.min(64, scale * 2))}
        >
          <ZoomIn />
        </button>
        <button
          aria-label={t("适应窗口", "Fit to window")}
          className="icon"
          onClick={() => setZoom(0)}
        >
          <Maximize />
        </button>
      </div>
      <div className="fm-images" ref={holder}>
        {(pair ? sources : [sources[0]]).map((source, i) => (
          <div
            key={i}
            role="region"
            aria-label={pair ? labels[i] : modeName[mode]}
            tabIndex={0}
            onScroll={(e) => {
              const other = buffers.current[1 - i]?.parentElement;
              if (other && pair) {
                other.scrollTop = e.currentTarget.scrollTop;
                other.scrollLeft = e.currentTarget.scrollLeft;
              }
            }}
          >
            <canvas
              ref={(c) => {
                buffers.current[i] = c;
              }}
              data-testid={"format-canvas-" + i}
              width={width}
              height={height}
              aria-label={
                pair
                  ? labels[i] + " " + source.width + " × " + source.height
                  : modeName[mode]
              }
              style={{
                width: Math.max(1, width * scale),
                height: Math.max(1, height * scale),
                imageRendering: scale > 1 ? "pixelated" : "auto",
              }}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                point([
                  Math.floor(((e.clientX - r.left) * width) / r.width),
                  Math.floor(((e.clientY - r.top) * height) / r.height),
                ]);
              }}
              onPointerLeave={() => point(undefined)}
            />
          </div>
        ))}
      </div>
      <footer>
        <b role="status" data-testid="format-pixels">
          {t("差异像素 ", "Changed pixels ") +
            delta.changed +
            " / " +
            delta.points +
            " (" +
            ((100 * delta.changed) / delta.points).toFixed(2) +
            "%)"}
        </b>
        {sources.map((s, i) => (
          <span key={i}>
            {labels[i] +
              " " +
              s.width +
              " × " +
              s.height +
              (at ? "  " + colour(s) : "")}
          </span>
        ))}
        <span className="push">
          {at ? "X " + at[0] + "  Y " + at[1] : t("只读", "Read-only")}
        </span>
      </footer>
    </>
  );
}
