import { scan, type FindSpec } from "./findEngine";
self.onmessage = ({ data }: MessageEvent<FindSpec>) => {
  try {
    self.postMessage({ ok: true, result: scan(data) });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "PATTERN",
    });
  }
};
