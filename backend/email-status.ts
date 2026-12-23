import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { requireAccess, type Store } from './db.ts'

export async function emailStatus(
  req: IncomingMessage,
  db: Store,
  secret: string | undefined,
  now: number,
) {
  requireAccess(secret?.startsWith('whsec_') && secret.length > 6, 'email_unconfigured', 503)
  const id = req.headers['svix-id'],
    time = req.headers['svix-timestamp']
  requireAccess(
    typeof id === 'string' &&
      typeof time === 'string' &&
      /^\d+$/.test(time) &&
      Math.abs(now - Number(time) * 1000) <= 300000,
    'webhook_timestamp',
  )
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    requireAccess(size <= 65536, 'limit', 413)
    chunks.push(chunk)
  }
  const body = Buffer.concat(chunks)
  const expected = createHmac('sha256', Buffer.from(secret!.slice(6), 'base64'))
    .update(id + '.' + time + '.')
    .update(body)
    .digest()
  requireAccess(
    String(req.headers['svix-signature'] || '')
      .split(' ')
      .some((sig) => {
        if (!sig.startsWith('v1,')) return false
        const value = Buffer.from(sig.slice(3), 'base64')
        return value.length === expected.length && timingSafeEqual(expected, value)
      }),
    'webhook_signature',
  )
  const event = JSON.parse(body.toString())
  const state =
    event.type === 'email.delivered'
      ? 'delivered'
      : ['email.failed', 'email.bounced', 'email.suppressed'].includes(event.type)
        ? 'failed'
        : null
  if (state) {
    requireAccess(typeof event.data?.email_id === 'string', 'invalid', 400)
    const rows = await db.tx((q) =>
      q(
        "UPDATE outbox SET state=CASE WHEN state IN ('failed','delivered') THEN state ELSE $2 END,error=NULL WHERE channel='email' AND provider_id=$1 AND state IN ('accepted','uncertain','delivered','failed') RETURNING id",
        [event.data.email_id, state],
      ),
    )
    requireAccess(rows.length, 'receipt_pending', 503)
  }
}
