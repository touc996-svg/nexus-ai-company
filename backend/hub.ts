import { notifyUser } from './delivery.ts'
import { triggerBookingAutomation } from './automation.ts'
import { z } from 'zod'
import {
  action,
  apply,
  blocked,
  fire,
  project,
  type World,
  type Row,
  type Reminder,
} from '../lib/engine.ts'
import { type Booking, closed, provider } from '../lib/hub.ts'
import { audit, requireAccess, scope, type SQL, Problem } from './db.ts'
import { authenticate, membership } from './accounts.ts'
import type { Vault } from './security.ts'

export const envelope = z.object({ revision: z.number().int().positive(), command: action }).strict()
type Body = z.infer<typeof envelope>
type RequestInfo = { cookie: string; uid: number; office: string; now: number; body?: Body }
const snapshot = <T extends { id: string }>(data: T[]) =>
  new Map(data.map((item) => [item.id, JSON.stringify(item)]))

export async function hub(q: SQL, box: Vault, req: RequestInfo) {
  const { cookie, uid, office, now, body } = req
  const user = await authenticate(q, cookie, now, !!body)
  requireAccess(uid === user.id, 'signin', 401)
  const role = office ? await membership(q, uid, office, user.strong) : 'customer'
  await scope(q, uid, office)
  const customer = role === 'customer'
  const c = body?.command
  requireAccess(!c || !['switch', 'signup', 'tick'].includes(c.op))
  // Acquire the provider lock first on either side of a booking change.
  let org = office
  if (customer && c) {
    if (c.op === 'book') org = c.pid
    else if ('id' in c)
      org =
        (await q('SELECT office FROM bookings WHERE id=$1 AND customer=$2', [c.id, uid]))[0]?.office ||
        ''
  }
  const [organization] = org
    ? await q('SELECT revision FROM organizations WHERE id=$1 ' + (body ? 'FOR UPDATE' : 'FOR SHARE'), [
        org,
      ])
    : []
  const [account] = await q(
    'SELECT revision,email_alert,sms_alert FROM people WHERE id=$1 ' + (customer ? 'FOR UPDATE' : ''),
    [uid],
  )
  let revision = customer ? account.revision : organization.revision
  if (body && body.revision !== revision) throw new Problem(409, 'conflict')
  const name = box.open('name:' + user.login, user.display_box)
  const staff: Record<number, string> = {}
  if (role === 'manager') {
    const employees = await q(
      "SELECT p.id,p.display_box,p.login FROM members m JOIN people p ON p.id=m.uid WHERE m.office=$1 AND active AND role='employee' ORDER BY p.id",
      [office],
    )
    for (const p of employees) staff[p.id] = box.open('name:' + p.login, p.display_box)
  } else if (role === 'employee') staff[uid] = name
  const links = customer
    ? (await q('SELECT office FROM connections WHERE uid=$1 ORDER BY office', [uid])).map((r) =>
        String(r.office),
      )
    : []
  const jobs = customer
    ? await q('SELECT * FROM bookings WHERE customer=$1', [uid])
    : await q("SELECT * FROM bookings WHERE office=$1 AND ($2='manager' OR assignee=$3)", [
        office,
        role,
        uid,
      ])
  const orders = jobs.map((j) => {
    const b = box.open<Booking>('job:' + j.id, j.payload)
    requireAccess(b.pid === j.office && b.who === j.customer && b.id === j.id, 'integrity', 500)
    return { ...b, assignee: j.assignee ?? 0 }
  })
  const profiles = [{ key: uid, links, email: account.email_alert, sms: account.sms_alert }]
  const customers: Record<number, string> = {}
  if (!customer && orders.length) {
    const people = await q(
      'SELECT id,login,display_box,email_alert,sms_alert FROM people WHERE id=ANY($1::int[])',
      [[...new Set(orders.map((o) => o.who))]],
    )
    for (const p of people) {
      profiles.push({ key: p.id, links: [], email: p.email_alert, sms: p.sms_alert })
      customers[p.id] = box.open('name:' + p.login, p.display_box)
    }
  }
  const reminders = customer
    ? (await q('SELECT * FROM reminders WHERE uid=$1', [uid])).map((r) =>
        box.open<Reminder>('reminder:' + uid + ':' + r.id, r.payload),
      )
    : []
  const w: World = {
    actor: { role, office: office || 'tire', who: uid, employee: customer ? 0 : uid },
    profiles,
    orders,
    seq: 0,
    reminders,
    log: [],
    runtime: { name, staff },
  }
  const before = snapshot(orders),
    prev = snapshot(reminders)
  const fired = fire(w, now)
  let id: string | undefined,
    error = ''
  if (c) {
    try {
      id = apply(w, c, now)
    } catch (e) {
      if (!(e instanceof Error) || !['forbidden', 'closed', 'time', 'busy'].includes(e.message)) throw e
      error = e.message
      blocked(w, c.op, now)
      await audit(q, uid, 'command.' + c.op, false, office || undefined)
    }
  }
  if (c && !error) {
    if (c.op === 'connect')
      await q('INSERT INTO connections(office,uid) VALUES($1,$2) ON CONFLICT DO NOTHING', [c.pid, uid])
    if (c.op === 'preferences'){
      await q("UPDATE contacts SET consent=CASE WHEN channel='email' THEN $1 WHEN channel='sms' THEN $2 ELSE consent END WHERE uid=$3",[c.email,c.sms,uid])
      await q('UPDATE people SET email_alert=$1,sms_alert=$2 WHERE id=$3', [c.email, c.sms, uid])
    }
    for (const b of w.orders) {
      const old = before.get(b.id)
      if (old === JSON.stringify(b)) continue
      const original = old ? (JSON.parse(old) as Booking) : null
      for(const event of b.events)if(!original?.events.some(e=>e.id===event.id))await notifyUser(q,box,b.who,b.pid,'booking:'+event.id,now)
      const boxText = box.seal('job:' + b.id, b)
      const params = [b.id, b.pid, b.who, b.assignee || null, b.slot, !closed(b.stage), boxText]
      if (!old)
        await q(
          'INSERT INTO bookings(id,office,customer,assignee,slot,active,payload) VALUES($1,$2,$3,$4,$5,$6,$7)',
          params,
        )
      else {
        const updated = await q(
          'UPDATE bookings SET assignee=$4,slot=$5,active=$6,payload=$7 WHERE id=$1 AND office=$2 AND customer=$3 RETURNING id',
          params,
        )
        requireAccess(updated.length === 1)
      }
      if (!original || original.slot !== b.slot || closed(b.stage) !== closed(original.stage)) {
        if (original && !closed(original.stage))
          await q('DELETE FROM occupied WHERE office=$1 AND slot=$2', [b.pid, original.slot])
        if (!closed(b.stage))
          await q('INSERT INTO occupied(office,slot) VALUES($1,$2)', [b.pid, b.slot])
      }
        if (!original) {
          await triggerBookingAutomation(q, b.pid, 'booking.created', b.id, now)
          await scope(q, uid, office)
        } else if (original.stage !== 'cancelled' && b.stage === 'cancelled') {
          await triggerBookingAutomation(q, b.pid, 'booking.cancelled', b.id, now)
          await scope(q, uid, office)
        }
        if (!customer) await q('UPDATE people SET revision=revision+1 WHERE id=$1', [b.who])
      else if (c.op !== 'open' && c.op !== 'read')
        await q('UPDATE organizations SET revision=revision+1 WHERE id=$1', [b.pid])
    }
  }
  if (fired || c) {
    for (const r of w.reminders) {
      const old = prev.get(r.id)
      prev.delete(r.id)
      if (old === JSON.stringify(r)) continue
      if(r.fired&&(!old||!JSON.parse(old).fired))await notifyUser(q,box,uid,null,'reminder:'+r.id+':'+r.at,now)
      const payload = box.seal('reminder:' + uid + ':' + r.id, r)
      if (old) await q('UPDATE reminders SET payload=$1 WHERE id=$2 AND uid=$3', [payload, r.id, uid])
      else await q('INSERT INTO reminders(id,uid,payload) VALUES($1,$2,$3)', [r.id, uid, payload])
    }
    for (const rid of prev.keys()) await q('DELETE FROM reminders WHERE id=$1 AND uid=$2', [rid, uid])
    for (const l of w.log)
      await q(
        'INSERT INTO activity(office,customer,actor,kind,stamp,result,payload) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          l.office || null,
          l.who > 0 ? l.who : null,
          l.role === 'system' ? null : uid,
          l.action,
          l.at,
          l.outcome,
          box.seal('activity:' + l.office + ':' + l.at, l),
        ],
      )
    if (customer) await q('UPDATE people SET revision=revision+1 WHERE id=$1', [uid])
    else await q('UPDATE organizations SET revision=revision+1 WHERE id=$1', [office])
    revision++
  }
  const rows = customer
    ? await q('SELECT * FROM activity WHERE customer=$1 ORDER BY id DESC LIMIT 250', [uid])
    : await q('SELECT * FROM activity WHERE office=$1 ORDER BY id DESC LIMIT 250', [office])
  w.log = rows
    .reverse()
    .map((l) => box.open<Row>('activity:' + (l.office || '') + ':' + l.stamp, l.payload))
  const data = project(w, revision)
  data.registered = []
  data.staff = staff
  data.customers = customers
  if (customer) {
    data.orders = data.orders.map(({ assignee, ...b }) => b)
    data.log = data.log.map((l) => ({ ...l, employee: -1 }))
    const slots = await q('SELECT office,slot FROM occupied WHERE slot>$1 AND slot<$2', [
      now,
      now + 90 * 86400000,
    ])
    for (const s of slots) (data.busy[s.office] ??= []).push(Number(s.slot))
  }
  return { data, id, error }
}
