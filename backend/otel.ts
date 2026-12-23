import { createHash } from 'node:crypto'
import { requireAccess, scope, type Store } from './db.ts'

type TelemetrySpan = {
  sequence: number
  id: string
  mission_id: string | null
  agent: string | null
  type: string
  status: string
  duration_ms: number | null
  created_at: number
}

const hex = (value: string, bytes: number) => createHash('sha256').update(value).digest('hex').slice(0, bytes * 2)
const nano = (milliseconds: number) => String(BigInt(Math.max(0, Math.trunc(milliseconds))) * 1_000_000n)

export function otlpPayload(office: string, events: TelemetrySpan[]) {
  return {
    resourceSpans: [{
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 'nexus-ai-company' } }] },
      scopeSpans: [{
        scope: { name: 'nexus.backend.telemetry' },
        spans: events.map((event) => {
          const end = Number(event.created_at)
          const start = end - Math.max(0, Number(event.duration_ms || 0))
          return {
            traceId: hex(office + ':' + (event.mission_id || event.id), 16),
            spanId: hex(event.id, 8),
            name: event.type,
            kind: 1,
            startTimeUnixNano: nano(start),
            endTimeUnixNano: nano(end),
            attributes: [
              { key: 'nexus.organization_id', value: { stringValue: office } },
              ...(event.agent ? [{ key: 'nexus.agent', value: { stringValue: event.agent } }] : []),
              ...(event.mission_id ? [{ key: 'nexus.mission_id', value: { stringValue: event.mission_id } }] : []),
              { key: 'nexus.status', value: { stringValue: event.status } },
              ...(event.duration_ms === null ? [] : [{ key: 'nexus.duration_ms', value: { intValue: String(event.duration_ms) } }]),
            ],
            status: { code: event.status === 'failed' ? 2 : 1 },
          }
        }),
      }],
    }],
  }
}

function exporterHeaders(raw: string | undefined) {
  const result: Record<string, string> = { 'Content-Type': 'application/json' }
  if (!raw) return result
  for (const part of raw.split(',')) {
    const separator = part.indexOf('=')
    requireAccess(separator > 0, 'otel_headers', 503)
    const name = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    requireAccess(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) && !/[\r\n]/.test(value), 'otel_headers', 503)
    result[name] = value
  }
  return result
}

export async function exportTelemetry(
  db: Store,
  endpoint: string,
  request: typeof fetch = fetch,
  now = Date.now(),
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
) {
  if (!endpoint) return 0
  const target = new URL(endpoint)
  requireAccess(
    (target.protocol === 'https:' || ['127.0.0.1', 'localhost', '::1'].includes(target.hostname)) &&
      !target.username && !target.password && !target.hash,
    'otel_endpoint',
    503,
  )
  const offices = await db.tx((q) => q('SELECT id FROM organizations ORDER BY id'))
  let exported = 0
  for (const { id: office } of offices) {
    const result = await db.tx(async (q) => {
      const [manager] = await q(
        "SELECT uid FROM members WHERE office=$1 AND role='manager' AND active ORDER BY uid LIMIT 1",
        [office],
      )
      if (!manager) return null
      await scope(q, manager.uid, office)
      const [cursor] = await q(
        'SELECT last_sequence FROM nexus_otel_export_cursors WHERE office=$1 FOR UPDATE',
        [office],
      )
      const rows = await q(
        `SELECT id,sequence,mission_id,agent,type,status,duration_ms,created_at FROM nexus_telemetry
         WHERE office=$1 AND sequence>$2 ORDER BY sequence LIMIT 200`,
        [office, cursor?.last_sequence ?? 0],
      )
      return { rows, manager: manager.uid }
    })
    if (!result?.rows.length) continue
    const rows: TelemetrySpan[] = result.rows.map((row) => ({
      id:String(row.id),
      sequence:Number(row.sequence),
      mission_id:row.mission_id===null?null:String(row.mission_id),
      agent:row.agent===null?null:String(row.agent),
      type:String(row.type),
      status:String(row.status),
      duration_ms:row.duration_ms===null?null:Number(row.duration_ms),
      created_at:Number(row.created_at),
    }))
    const response = await request(target.href, {
      method: 'POST',
      headers,
      body: JSON.stringify(otlpPayload(office, rows)),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    requireAccess(response.ok, 'otel_export_failed', 502)
    const last = rows.at(-1)!
    await db.tx(async (q) => {
      await scope(q, result.manager, office)
      await q(
        `INSERT INTO nexus_otel_export_cursors(office,last_sequence,updated_at)
         VALUES($1,$2,$3)
         ON CONFLICT(office) DO UPDATE SET last_sequence=EXCLUDED.last_sequence,updated_at=EXCLUDED.updated_at`,
        [office, last.sequence, now],
      )
    })
    exported += rows.length
  }
  return exported
}

export function otelExporterConfig(env: NodeJS.ProcessEnv = process.env) {
  const direct = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT
  let endpoint = direct || (base ? base.replace(/\/$/, '') + '/v1/traces' : '')
  if (base?.endsWith('/v1/traces') && !direct) endpoint = base
  return { endpoint, headers: exporterHeaders(env.OTEL_EXPORTER_OTLP_HEADERS) }
}
