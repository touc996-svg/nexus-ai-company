import { randomInt, randomUUID } from 'node:crypto'
import twilio from 'twilio'
import * as webpush from 'web-push'
import { z } from 'zod'
import { requireAccess, scope, type SQL, type Store } from './db.ts'
import { digest, type Vault } from './security.ts'
import type { Reminder } from '../lib/engine.ts'

export type DeliveryConfig = {
  emailSecret?: string
  publicReceptionist?: boolean
  voiceOffice?: string
  voiceLanguage?: 'en-US' | 'fr-FR' | 'es-US'
  transfer?: string
  live: boolean
  emailAuthEnabled?: boolean
  origin: string
  twilioSid?: string
  twilioToken?: string
  phone?: string
  emailKey?: string
  emailFrom?: string
  pushPublic?: string
  pushPrivate?: string
  pushSubject?: string
}
export const deliveryConfig = (
  origin: string,
  env: NodeJS.ProcessEnv = process.env,
): DeliveryConfig => ({
  emailSecret: env.RESEND_WEBHOOK_SECRET,
  voiceOffice: env.VOICE_OFFICE,
  publicReceptionist: env.VOICE_PUBLIC_RECEPTIONIST === '1',
  voiceLanguage: z.enum(['en-US', 'fr-FR', 'es-US']).default('en-US').parse(env.VOICE_LANGUAGE),
  transfer: z
    .string()
    .regex(/^\+[1-9]\d{7,14}$/)
    .optional()
    .parse(env.VOICE_TRANSFER),
  live: env.NEXUS_DELIVERY === 'live',
  emailAuthEnabled: env.NEXUS_DELIVERY !== 'off' && env.NEXUS_DELIVERY !== 'disabled' && !!env.RESEND_API_KEY?.trim(),
  origin,
  twilioSid: env.TWILIO_ACCOUNT_SID,
  twilioToken: env.TWILIO_AUTH_TOKEN,
  phone: env.TWILIO_PHONE,
  emailKey: env.RESEND_API_KEY?.trim(),
  emailFrom: env.EMAIL_FROM?.trim() || (env.RESEND_API_KEY?.trim() ? 'onboarding@resend.dev' : undefined),
  pushPublic: env.VAPID_PUBLIC_KEY,
  pushPrivate: env.VAPID_PRIVATE_KEY,
  pushSubject: env.VAPID_SUBJECT,
})
export function authDeliveryEnabled(c: DeliveryConfig,channel:string){
 return channel==='email'?(c.live||c.emailAuthEnabled===true)&&!!(c.emailKey&&c.emailFrom):enabled(c,channel)
}
export function enabled(c: DeliveryConfig, channel: string) {
  return (
    c.live &&
    (channel === 'email'
      ? !!(c.emailKey && c.emailFrom)
      : channel === 'push'
        ? !!(c.pushPublic && c.pushPrivate && c.pushSubject)
        : !!(c.twilioSid && c.twilioToken && c.phone))
  )
}
type Payload = {
  text: string
  address?: string | webpush.PushSubscription
  verification?: boolean
  binding?: string
}
export async function enqueue(
  q: SQL,
  box: Vault,
  uid: number,
  office: string | null,
  channel: string,
  payload: Payload,
  dedupe: string,
  due: number,
) {
  const id = randomUUID()
  await q(
    'INSERT INTO outbox(id,uid,office,channel,payload,dedupe,due) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(dedupe) DO NOTHING',
    [id, uid, office, channel, box.seal('outbox:' + id, payload), dedupe, due],
  )
}
export async function notifyUser(
  q: SQL,
  box: Vault,
  uid: number,
  office: string | null,
  event: string,
  now: number,
) {
  const contacts = await q(
    "SELECT channel,address_hash FROM contacts c JOIN people p ON p.id=c.uid WHERE uid=$1 AND verified AND consent AND (channel='push' OR (channel='email' AND p.email_alert) OR (channel='sms' AND p.sms_alert))",
    [uid],
  )
  for (const c of contacts)
    await enqueue(
      q,
      box,
      uid,
      office,
      c.channel,
      { text: 'A private update is available in your Nexus account.', binding: c.address_hash },
      event + ':' + c.channel,
      now,
    )
}
export const contactInput = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('contact'),
      channel: z.enum(['email', 'sms']),
      address: z.string().trim().max(254),
      consent: z.boolean(),
      calls: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      op: z.literal('verifyContact'),
      channel: z.enum(['email', 'sms']),
      code: z.string().regex(/^\d{6}$/),
    })
    .strict(),
  z.object({ op: z.literal('unsubscribe'), channel: z.enum(['email', 'sms', 'push']) }).strict(),
  z
    .object({
      op: z.literal('push'),
      subscription: z.object({
        endpoint: z.string().url(),
        keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(10).max(100) }),
      }),
    })
    .strict(),
  z.object({ op: z.literal('callMe') }).strict(),
])
export function safePush(endpoint: string) {
  const u = new URL(endpoint)
  return (
    u.protocol === 'https:' &&
    !u.username &&
    !u.password &&
    !u.port &&
    ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].some(
      (d) => u.hostname === d || u.hostname.endsWith('.' + d),
    )
  )
}
export async function contact(
  q: SQL,
  box: Vault,
  uid: number,
  input: unknown,
  now: number,
  settings: DeliveryConfig,
) {
  const p = contactInput.safeParse(input)
  requireAccess(p.success, 'invalid', 400)
  const c = p.data
  if (c.op === 'unsubscribe') {
    if (c.channel !== 'push')
      await q(
        'UPDATE people SET ' +
          (c.channel === 'email' ? 'email_alert' : 'sms_alert') +
          '=false WHERE id=$1',
        [uid],
      )
    await q('UPDATE contacts SET consent=false,call_consent=false WHERE uid=$1 AND channel=$2', [
      uid,
      c.channel,
    ])
    await q(
      "UPDATE outbox SET state='cancelled' WHERE uid=$1 AND (channel=$2 OR ($2='sms' AND channel='voice')) AND state='pending'",
      [uid, c.channel],
    )
    return { ok: true }
  }
  if (c.op === 'callMe') {
    requireAccess(enabled(settings, 'voice'), 'voice_unconfigured', 503)
    const [p] = await q(
      "SELECT address_hash FROM contacts WHERE uid=$1 AND channel='sms' AND verified AND call_consent",
      [uid],
    )
    requireAccess(p, 'phone_consent')
    await enqueue(
      q,
      box,
      uid,
      null,
      'voice',
      {
        text: 'This is Nexus AI Company calling at your request. You have an update in your secure portal.',
        binding: p.address_hash,
      },
      'call:' + uid + ':' + Math.floor(now / 300000),
      now,
    )
    return { queued: true }
  }
  if (c.op === 'verifyContact') {
    const [p] = await q(
      'SELECT challenge,expires,attempts FROM contacts WHERE uid=$1 AND channel=$2 FOR UPDATE',
      [uid, c.channel],
    )
    requireAccess(p, 'verification')
    // Returning the error commits the failed attempt counter.
    await q('UPDATE contacts SET attempts=attempts+1 WHERE uid=$1 AND channel=$2', [uid, c.channel])
    if (
      p.attempts >= 5 ||
      Number(p.expires) < now ||
      p.challenge !== digest(uid + ':' + c.channel + ':' + c.code)
    )
      return { error: 'verification' }
    await q('UPDATE contacts SET verified=true,challenge=NULL WHERE uid=$1 AND channel=$2', [
      uid,
      c.channel,
    ])
    return { verified: true }
  }
  if (c.op === 'push') {
    requireAccess(enabled(settings, 'push'), 'push_unconfigured', 503)
    requireAccess(safePush(c.subscription.endpoint), 'invalid', 400)
    await q(
      "INSERT INTO contacts(uid,channel,payload,address_hash,verified,consent) VALUES($1,'push',$2,$3,true,true) ON CONFLICT(uid,channel) DO UPDATE SET payload=EXCLUDED.payload,address_hash=EXCLUDED.address_hash,verified=true,consent=true",
      [uid, box.seal('contact:' + uid + ':push', c.subscription), digest(c.subscription.endpoint)],
    )
    return { verified: true }
  }
  requireAccess(enabled(settings, c.channel), 'delivery_unconfigured', 503)
  const address =
    c.channel === 'email'
      ? z.string().email().parse(c.address.toLowerCase())
      : z
          .string()
          .regex(/^\+[1-9]\d{7,14}$/)
          .parse(c.address)
  const code = String(randomInt(100000, 1000000))
  const binding = digest(address)
  await q(
    "UPDATE outbox SET state='cancelled' WHERE uid=$1 AND channel=$2 AND state='pending' AND dedupe LIKE 'verify:%'",
    [uid, c.channel],
  )
  await q(
    'UPDATE people SET ' + (c.channel === 'email' ? 'email_alert' : 'sms_alert') + '=$1 WHERE id=$2',
    [c.consent, uid],
  )
  await q(
    'INSERT INTO contacts(uid,channel,payload,address_hash,consent,call_consent,challenge,expires) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(uid,channel) DO UPDATE SET payload=EXCLUDED.payload,address_hash=EXCLUDED.address_hash,consent=EXCLUDED.consent,call_consent=EXCLUDED.call_consent,challenge=EXCLUDED.challenge,expires=EXCLUDED.expires,verified=false,attempts=0',
    [
      uid,
      c.channel,
      box.seal('contact:' + uid + ':' + c.channel, address),
      binding,
      c.consent,
      c.calls,
      digest(uid + ':' + c.channel + ':' + code),
      now + 600000,
    ],
  )
  await enqueue(
    q,
    box,
    uid,
    null,
    c.channel,
    {
      address,
      text: 'Your Nexus verification code is ' + code + '. It expires in 10 minutes.',
      verification: true,
      binding,
    },
    'verify:' + randomUUID(),
    now,
  )
  return { queued: true }
}
export type Sender = (
  channel: string,
  address: string | webpush.PushSubscription,
  text: string,
  id: string,
) => Promise<string>
export function sender(c: DeliveryConfig, request:typeof fetch=fetch,authOnly=false): Sender {
  return async (channel, address, text, id) => {
    requireAccess(authOnly?authDeliveryEnabled(c,channel):enabled(c, channel), 'delivery_unconfigured', 503)
    if (channel === 'email') {
      const r = await request('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + c.emailKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': id,
        },
        body: JSON.stringify({
          from: c.emailFrom,
          to: [address],
          subject: 'Your Nexus account',
          text: text + '\n' + c.origin,
        }),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      })
      if (!r.ok) throw Error('provider_' + r.status)
      return (await r.json()).id
    }
    if (channel === 'push') {
      const s = address as webpush.PushSubscription
      requireAccess(safePush(s.endpoint))
      await webpush.sendNotification(
        s,
        JSON.stringify({ title: 'Nexus', body: 'An update is available in your account.', url: '/' }),
        {
          TTL: 3600,
          timeout: 15000,
          vapidDetails: {
            subject: c.pushSubject!,
            publicKey: c.pushPublic!,
            privateKey: c.pushPrivate!,
          },
        },
      )
      return id
    }
    const client = twilio(c.twilioSid, c.twilioToken, { timeout: 15000, autoRetry: false })
    if (channel === 'voice') {
      const response = new twilio.twiml.VoiceResponse()
      response.say(
        { language: c.voiceLanguage },
        c.voiceLanguage === 'fr-FR'
          ? 'Nexus vous appelle à votre demande. Consultez votre compte sécurisé.'
          : c.voiceLanguage === 'es-US'
            ? 'Nexus llama a petición suya. Consulte su cuenta segura.'
            : text,
      )
      response.hangup()
      return (
        await client.calls.create({
          to: address as string,
          from: c.phone!,
          twiml: response.toString(),
          statusCallback: c.origin + '/hooks/twilio/status?task=' + encodeURIComponent(id),
          statusCallbackEvent: ['completed'],
        })
      ).sid
    }
    return (
      await client.messages.create({
        to: address as string,
        from: c.phone!,
        body: text + ' ' + c.origin + ' Reply STOP to unsubscribe.',
        statusCallback: c.origin + '/hooks/twilio/status?task=' + encodeURIComponent(id),
      })
    ).sid
  }
}
export async function deliverBatch(
  db: Store,
  box: Vault,
  settings: DeliveryConfig,
  now = Date.now(),
  send: Sender = sender(settings),
) {
  // A crashed or timed-out send stays uncertain for operator reconciliation.
  await db.tx((q) =>
    q(
      "UPDATE outbox SET state='uncertain',error='worker_interrupted' WHERE state='sending' AND locked<$1",
      [now - 120000],
    ),
  )
  let completed = 0
  for (let i = 0; i < 25; i++) {
    const task = await db.tx(async (q) => {
      const [row] = await q(
        "SELECT * FROM outbox WHERE state='pending' AND due<=$1 AND channel=ANY($2::text[]) ORDER BY due FOR UPDATE SKIP LOCKED LIMIT 1",
        [now, ['sms', 'voice', 'push', 'email'].filter((ch) => enabled(settings, ch))],
      )
      if (!row) return
      if (!enabled(settings, row.channel)) return
      const payload = box.open<Payload>('outbox:' + row.id, row.payload)
      const ch = row.channel === 'voice' ? 'sms' : row.channel
      const [c] = await q('SELECT * FROM contacts WHERE uid=$1 AND channel=$2 FOR SHARE', [row.uid, ch])
      const allowed =
        c &&
        c.address_hash === payload.binding &&
        (payload.verification
          ? Number(c.expires) > now && !c.verified
          : c.verified && (row.channel === 'voice' ? c.call_consent : c.consent))
      if (!allowed) {
        await q("UPDATE outbox SET state='cancelled' WHERE id=$1", [row.id])
        return { skip: true } as const
      }
      await q("UPDATE outbox SET state='sending',locked=$2,attempts=attempts+1 WHERE id=$1", [
        row.id,
        now,
      ])
      return {
        id: row.id,
        channel: row.channel,
        address:
          payload.address ??
          box.open<string | webpush.PushSubscription>('contact:' + row.uid + ':' + ch, c.payload),
        text: payload.text,
      }
    })
    if (!task) break
    if ('skip' in task) continue
    try {
      const id = await send(task.channel, task.address, task.text, task.id)
      if (typeof id !== 'string' || !id) throw Error('missing_receipt')
      await db.tx((q) =>
        q(
          "UPDATE outbox SET state='accepted',provider_id=$2,payload=$3 WHERE id=$1 AND state IN ('sending','uncertain')",
          [task.id, id, box.seal('outbox:' + task.id, { text: 'Submitted to provider.' })],
        ),
      )
      completed++
    } catch (e) {
      const status = Number(
        (e as any)?.statusCode ??
          (e as any)?.status ??
          (e as Error)?.message?.match(/^provider_(\d+)$/)?.[1],
      )
      const rejected = [400, 401, 403, 404, 410, 422].includes(status)
      await db.tx((q) =>
        q("UPDATE outbox SET state=$2,error=$3 WHERE id=$1 AND state='sending'", [
          task.id,
          rejected ? 'failed' : 'uncertain',
          rejected ? 'provider_rejected' : 'provider_result_unknown',
        ]),
      )
    }
  }
  return completed
}
export async function runReminders(db: Store, box: Vault, now = Date.now()) {
  const users = await db.tx((q) => q('SELECT id,email_alert,sms_alert FROM people'))
  for (const u of users)
    await db.tx(async (q) => {
      await scope(q, u.id)
      const rows = await q('SELECT id,payload FROM reminders WHERE uid=$1 FOR UPDATE', [u.id])
      for (const row of rows) {
        const r = box.open<Reminder>('reminder:' + u.id + ':' + row.id, row.payload)
        if (r.fired || r.done || r.at > now) continue
        r.fired = now
        r.channels = ['app']
        await q('UPDATE reminders SET payload=$1 WHERE uid=$2 AND id=$3', [
          box.seal('reminder:' + u.id + ':' + r.id, r),
          u.id,
          r.id,
        ])
        await notifyUser(q, box, u.id, null, 'reminder:' + r.id + ':' + r.at, now)
        await q('UPDATE people SET revision=revision+1 WHERE id=$1', [u.id])
      }
    })
}
