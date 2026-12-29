export type RetryPolicy = {
  attempts: number;
  delayMs: number;
  maxDelayMs: number;
};

export const defaults: RetryPolicy = {
  attempts: 3,
  delayMs: 250,
  maxDelayMs: 5000,
};

export function retryable(status: number) {
  return status === 429 || status >= 500;
}

export function backoff(attempt: number) {
  const { delayMs, maxDelayMs } = defaults;
  const step = Math.max(0, attempt - 1);
  return Math.min(delayMs * 2 ** step, maxDelayMs);
}

export async function loadStatus(url: string) {
  for (let i = 1; i <= defaults.attempts; i++) {
    const reply = await fetch(url);
    if (!retryable(reply.status)) return reply;
    if (i === defaults.attempts) return reply;
    await new Promise(r => setTimeout(r, backoff(i)));
  }
  throw new Error("No attempts configured");
}
