export const service = {
  name: "dispatch",
  region: "华东",
  network: {
    host: "127.0.0.1",
    port: 8080,
    timeoutMs: 5000,
    keepAlive: true,
  },
  queue: {
    maxRetries: 3,
    batchSize: 32,
    retryDelayMs: 300,
  },
  logging: {
    level: "info",
    format: "json",
  },
  metrics: false,
}
