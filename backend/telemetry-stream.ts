import {liveOperationsSnapshot} from './live-operations.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { authenticate, membership } from './accounts.ts'
import { requireAccess, scope, type Store } from './db.ts'

export async function streamTelemetry(
  db: Store,
  request: IncomingMessage,
  response: ServerResponse,
  cookie: string,
  office: string,
  now: number,
  operations=false,
) {
  requireAccess(cookie && /^[a-z0-9-]{1,24}$/.test(office), 'signin', 401)
  const identity = await db.tx(async (q) => {
    const user = await authenticate(q, cookie, now)
    await scope(q, user.id, office)
    requireAccess(await membership(q, user.id, office, user.strong) === 'manager', 'manager_required')
    return user.id
  })
  const supplied = request.headers['last-event-id']
  const match = typeof supplied === 'string' ? /^\d{1,18}$/.exec(supplied) : null
  const lastSequence = match ? Number(match[0]) : Number.NaN
  let cursor = Number.isSafeInteger(lastSequence) ? lastSequence : await db.tx(async (q) => {
    await scope(q, identity, office)
    const [row] = await q('SELECT coalesce(max(sequence),0) AS sequence FROM nexus_telemetry WHERE office=$1 AND created_at <= $2', [office, now - 5000])
    return Number(row.sequence)
  })
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  response.write('retry: 2000\n\n')
  let closed = false
  let reading = false
  let lastSnapshot=0
  const write=(data:string)=>{if(response.destroyed||closed)return false;if(!response.write(data)){closed=true;response.end();return false}return true}
  const poll = async () => {
    if (closed || reading || response.destroyed) return
    reading = true
    try {
      const {rows,snapshot} = await db.tx(async (q) => {
        const user = await authenticate(q, cookie, Date.now())
        requireAccess(user.id === identity, 'signin', 401)
        await scope(q, identity, office)
        requireAccess(await membership(q, identity, office, user.strong) === 'manager', 'manager_required')
        const rows=await q(
          `SELECT id,sequence,mission_id,agent,type,status,duration_ms,created_at
           FROM nexus_telemetry WHERE office=$1 AND sequence>$2 ORDER BY sequence LIMIT 100`,
          [office, cursor],
        )
        const snapshot=operations&&Date.now()-lastSnapshot>=10000?await liveOperationsSnapshot(q,office,identity,Date.now()):null
        return {rows,snapshot}
      })
      for (const row of rows) {
        const id = String(row.id)
        const sequence = Number(row.sequence)
        const createdAt = Number(row.created_at)
        const payload = {
          id, missionId: row.mission_id, agent: row.agent, type: row.type,
          status: row.status, durationMs: row.duration_ms, createdAt,
        }
        if(!write(`id: ${sequence}\nevent: telemetry\ndata: ${JSON.stringify(payload)}\n\n`))return
        cursor = sequence
      }
      if(snapshot){lastSnapshot=Date.now();if(!write(`event: operations\ndata: ${JSON.stringify(snapshot)}\n\n`))return}
      if (!rows.length) write(': keep-alive\n\n')
    } catch {
      response.write('event: stream_error\ndata: {"error":"telemetry_stream_unavailable"}\n\n')
      response.end()
      closed = true
      console.error('nexus.telemetry_stream_failed')
    } finally {
      reading = false
    }
  }
  const timer = setInterval(() => void poll(), 1500)
  timer.unref()
  response.once('close', () => {
    closed = true
    clearInterval(timer)
  })
  void poll()
}
