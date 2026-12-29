export const service = {
  name: "dispatch",
  region: "华东",
  network: {
    host: "127.0.0.1",
    port: 8443,
    timeoutMs: 12000,
    keepAlive: true,
  },
  queue: {
    maxRetries: 3,
    batchSize: 64,
    retryDelayMs: 300,
  },
  logging: {
    level: "info",
    format: "json",
  },
  metrics: true,
}
