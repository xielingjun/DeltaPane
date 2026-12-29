export const service = {
  name: "dispatch",
  region: "华东",
  network: {
    host: "127.0.0.1",
    port: 8081,
    timeoutMs: 8000,
    keepAlive: true,
  },
  queue: {
    maxRetries: 5,
    batchSize: 48,
    retryDelayMs: 300,
  },
  logging: {
    level: "debug",
    format: "json",
  },
  metrics: false,
}
