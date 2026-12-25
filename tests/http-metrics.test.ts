import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHttpMetrics} from '../backend/http-metrics.ts'
test('HTTP metrics aggregate bounded status classes and cumulative latency buckets', () => {
  const m = createHttpMetrics(); m.observe(200,0.08); m.observe(503,2); m.observe(999,1); m.observe(200,NaN)
  const output=m.render()
  assert.match(output,/status_class="2xx"} 1/)
  assert.match(output,/status_class="5xx"} 1/)
  assert.match(output,/le="0.05"} 0/)
  assert.match(output,/le="0.1"} 1/)
  assert.match(output,/le="\+Inf"} 2/)
  assert.match(output,/nexus_http_duration_seconds_count 2/)
})
test('HTTP metrics instances are independent and start empty', () => {
  const a=createHttpMetrics(), b=createHttpMetrics(); a.observe(404,0.1)
  assert.match(b.render(),/nexus_http_duration_seconds_count 0/)
})
