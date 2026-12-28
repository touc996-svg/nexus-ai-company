// Process-local aggregate metrics. No paths, account identifiers or payloads.
export function createHttpMetrics() {
  const counts = [0, 0, 0, 0, 0]
  const bounds = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
  const buckets = bounds.map(() => 0)
  let total = 0, sum = 0
  return {
    observe(status: number, seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0 || !Number.isInteger(status) || status < 100 || status >= 600) return
      counts[Math.floor(status / 100) - 1]++
      total++; sum += seconds
      bounds.forEach((bound, i) => { if (seconds <= bound) buckets[i]++ })
    },
    render() {
      return ['# TYPE nexus_http_requests_total counter', ...counts.map((count, i) => `nexus_http_requests_total{status_class="${i + 1}xx"} ${count}`), '# TYPE nexus_http_duration_seconds histogram', ...bounds.map((bound, i) => `nexus_http_duration_seconds_bucket{le="${bound}"} ${buckets[i]}`), `nexus_http_duration_seconds_bucket{le="+Inf"} ${total}`, `nexus_http_duration_seconds_count ${total}`, `nexus_http_duration_seconds_sum ${sum}`, ''].join('\n')
    },
  }
}
