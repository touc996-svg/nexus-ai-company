import { z } from 'zod'
import {
  type State,
  type Booking,
  type Copy,
  initial,
  provider,
  profileNames,
  instant,
  day,
  available,
  hours,
  flow,
  record,
  closed,
} from './hub.ts'

export const team = ['Avery Rose', 'Lucas Hall', 'Riley James']
const largeTeam = Array.from(
  { length: 1200 },
  (_, i) => team[i] ?? 'WB-' + String(i + 1).padStart(4, '0'),
)
export const roster = (office: string) => (office === 'hospital' ? largeTeam : team)
export type Role = 'customer' | 'employee' | 'manager'
export type Person = { role: Role; who: number; office: string; employee: number }
export type Reminder = {
  id: string
  who: number
  type: number
  at: number
  created: number
  fired?: number
  done?: number
  channels: string[]
}
export const labels: Copy[] = [
  ['Medication reminder', 'Rapèl medikaman'],
  ['Call the hospital', 'Rele lopital la'],
  ['Check my portal', 'Tcheke kont mwen'],
  ['Pickup reminder', 'Rapèl pou vin pran'],
  ['Appointment reminder', 'Rapèl randevou'],
]
export type Row = {
  by: string
  role: Role | 'system'
  action: string
  office: string
  ref: string
  at: number
  who: number
  employee: number
  outcome: 'ok' | 'blocked'
}
export type World = State & {
  actor: Person
  reminders: Reminder[]
  log: Row[]
  runtime?: { name: string; staff: Record<number, string> }
}
export type View = {
  revision: number
  actor: Person
  orders: Booking[]
  reminders: Reminder[]
  log: Row[]
  staff?: Record<number, string>
  customers?: Record<number, string>
  registered: number[]
  me: State['profiles'][number] | null
  busy: Record<string, number[]>
}
export const ownerLabel = (actor: Person) =>
  actor.role === 'customer'
    ? profileNames[actor.who]
    : actor.role === 'manager'
      ? 'Jamie Park'
      : roster(actor.office)[actor.employee]
export function start(now: number): World {
  const w: World = {
    ...initial(now),
    actor: { role: 'customer', who: 0, office: 'tire', employee: 0 },
    reminders: [],
    log: [],
  }
  w.profiles.push({ key: 1, links: ['tire', 'hospital'], email: true, sms: false })
  for (const pid of ['tire', 'hospital']) {
    const slot = instant(day(now, 1), 10)
    const b: Booking = {
      id: 'NX-' + ++w.seq,
      pid,
      service: 1,
      who: 1,
      stage: 'confirmed',
      slot,
      due: slot + 3600000,
      assignee: 1,
      events: [],
    }
    record(w, b, 'confirmed', now - 4 * 3600000)
    w.orders.push(b)
  }
  const at = instant(day(now), 20)
  w.reminders.push({
    id: 'RM-201',
    type: 0,
    at: at > now ? at : instant(day(now, 1), 20),
    created: now - 5 * 3600000,
    who: 0,
    channels: [],
  })
  for (const o of w.orders) {
    o.assignee ??= 0
    for (const e of o.events) {
      const self = e.change === 'confirmed'
      w.log.push({
        by: self ? profileNames[o.who] : roster(o.pid)[o.assignee],
        role: self ? 'customer' : 'employee',
        action: e.change,
        office: o.pid,
        ref: o.id,
        at: e.at,
        who: o.who,
        employee: self ? -1 : o.assignee,
        outcome: 'ok',
      })
    }
  }
  w.log.sort((a, b) => a.at - b.at)
  return w
}
const code = z.string().max(24),
  pid = code.regex(/^[a-z0-9-]+$/).refine(x=>!!provider(x))
const person = z
  .number()
  .int()
  .min(0)
  .max(profileNames.length - 1)
const member = z
  .number()
  .int()
  .min(0)
  .max(largeTeam.length - 1)
const time = z.number().int().positive().max(4102444800000)
export const action = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('switch'),
    role: z.enum(['customer', 'employee', 'manager']),
    office: pid,
    who: person,
    employee: member,
  }),
  z.object({ op: z.literal('signup'), who: person }),
  z.object({ op: z.literal('connect'), pid }),
  z.object({ op: z.literal('book'), pid, service: z.number().int().min(0).max(6), slot: time }),
  z.object({ op: z.literal('move'), id: code, slot: time }),
  z.object({ op: z.literal('cancel'), id: code }),
  z.object({ op: z.literal('open'), id: code }),
  z.object({ op: z.literal('advance'), id: code }),
  z.object({ op: z.literal('eta'), id: code, at: time }),
  z.object({ op: z.literal('message'), id: code, note: z.number().int().min(0).max(3) }),
  z.object({
    op: z.literal('assign'),
    id: code,
    employee: z.number().int().positive().max(2147483647),
  }),
  z.object({ op: z.literal('preferences'), email: z.boolean(), sms: z.boolean() }),
  z.object({ op: z.literal('read') }),
  z.object({
    op: z.literal('remind'),
    type: z
      .number()
      .int()
      .min(0)
      .max(labels.length - 1),
    at: time,
  }),
  z.object({ op: z.literal('complete'), id: code }),
  z.object({ op: z.literal('snooze'), id: code }),
  z.object({ op: z.literal('remove'), id: code }),
  z.object({ op: z.literal('tick') }),
])
export type Action = z.infer<typeof action>
function allow(condition: unknown, error = 'forbidden'): asserts condition {
  if (!condition) throw Error(error)
}
function inScope(x: Person, o: Booking) {
  return x.role === 'customer'
    ? o.who === x.who
    : o.pid === x.office && (x.role === 'manager' || o.assignee === x.employee)
}
export function project(w: World, revision: number): View {
  const a = w.actor,
    customer = a.role === 'customer'
  const orders = w.orders
    .filter((o) => inScope(a, o))
    .map((o) =>
      customer ? o : { ...o, events: o.events.map((e) => ({ ...e, channels: [], seen: false })) },
    )
  const log = w.log.filter((l) =>
    customer
      ? l.who === a.who &&
        l.outcome === 'ok' &&
        l.action !== 'assign' &&
        (l.role === 'customer' || l.role === 'system' || l.action !== 'open')
      : l.office === a.office &&
        (a.role === 'manager' || (l.role === 'employee' && l.employee === a.employee)),
  )
  const busy: Record<string, number[]> = {}
  if (customer)
    for (const o of w.orders) if (o.who !== a.who && !closed(o.stage)) (busy[o.pid] ??= []).push(o.slot)
  return {
    revision,
    actor: a,
    orders,
    me: customer ? w.profiles.find((x) => x.key === a.who)! : null,
    registered: w.profiles.map((x) => x.key),
    busy,
    reminders: customer ? w.reminders.filter((x) => x.who === a.who) : [],
    log: log
      .map((l) =>
        customer && l.role !== 'customer' && l.role !== 'system'
          ? { ...l, by: provider(l.office)?.name ?? 'Nexus' }
          : l,
      )
      .reverse(),
  }
}
function log(
  w: World,
  action: string,
  at: number,
  o?: Booking,
  ref = '',
  office = '',
  outcome: Row['outcome'] = 'ok',
) {
  const a = w.actor,
    customer = a.role === 'customer'
  w.log.push({
    by: w.runtime?.name ?? ownerLabel(a),
    role: a.role,
    office: o?.pid ?? (customer ? office : a.office),
    at,
    action,
    who: o?.who ?? (customer ? a.who : -1),
    employee: a.role === 'employee' ? a.employee : -1,
    ref: o?.id ?? ref,
    outcome,
  })
}
export function blocked(w: World, op: string, now: number) {
  log(w, op, now, undefined, '', '', 'blocked')
}
export function fire(w: World, now: number) {
  let fired = 0
  for (const r of w.reminders)
    if (!r.fired && !r.done && r.at <= now) {
      const user = w.profiles.find((x) => x.key === r.who)!
      r.fired = now
      r.channels = ['app', ...(user.email ? ['email'] : []), ...(user.sms ? ['sms'] : [])]
      w.log.push({
        at: now,
        by: 'Nexus',
        role: 'system',
        action: 'alert',
        office: '',
        ref: r.id,
        who: r.who,
        employee: -1,
        outcome: 'ok',
      })
      fired++
    }
  return fired
}
export function apply(w: World, c: Action, now: number) {
  const a = w.actor,
    customer = a.role === 'customer',
    me = w.profiles.find((p) => p.key === a.who)!
  if (w.runtime && (c.op === 'signup' || c.op === 'switch' || c.op === 'tick')) throw Error('forbidden')
  const isTime = (t: number) => t > now && t - now <= 90 * 86400000
  function checkSlot(slot: number, pid: string, ignore = '') {
    allow(!!provider(pid))
    allow(isTime(slot) && (provider(pid).hours ?? hours).some((h) => instant(day(slot), h) === slot), 'time')
    allow(available(w, pid, a.who, slot, ignore), 'busy')
  }
  if (c.op === 'tick') {
    fire(w, now)
    return
  }
  // Role switching is local and simulates fictional actors. It does not authenticate people.
  if (c.op === 'switch') {
    allow(w.profiles.some((x) => x.key === c.who) && roster(c.office)[c.employee])
    w.actor = { role: c.role, who: c.who, office: c.office, employee: c.employee }
    log(w, c.op, now)
    return
  }
  if (c.op === 'signup') {
    allow(customer && !w.profiles.some((x) => x.key === c.who))
    w.profiles.push({ key: c.who, links: [], email: false, sms: false })
    w.actor = { role: 'customer', who: c.who, office: 'tire', employee: 0 }
    log(w, c.op, now)
    return
  }
  if ('pid' in c) allow(!!provider(c.pid))
  if (c.op === 'connect') {
    allow(customer && (!w.runtime || !provider(c.pid).private))
    if (!me.links.includes(c.pid)) me.links.push(c.pid)
    log(w, c.op, now, undefined, '', c.pid)
    return
  }
  if (c.op === 'preferences') {
    allow(customer)
    me.email = c.email
    me.sms = c.sms
    log(w, c.op, now)
    return
  }
  if (c.op === 'read') {
    allow(customer)
    for (const o of w.orders) if (o.who === a.who) for (const e of o.events) e.seen = true
    log(w, c.op, now)
    return
  }
  if (c.op === 'remind') {
    allow(customer)
    allow(isTime(c.at), 'time')
    const id = 'RM-' + (w.runtime ? crypto.randomUUID().replaceAll('-', '').slice(0, 20) : ++w.seq)
    w.reminders.push({ id, who: a.who, at: c.at, type: c.type, created: now, channels: [] })
    log(w, c.op, now, undefined, id)
    return id
  }
  if (c.op === 'snooze' || c.op === 'complete' || c.op === 'remove') {
    const r = w.reminders.find((r) => r.id === c.id)
    allow(customer && r && r.who === a.who && !r.done)
    if (c.op === 'snooze') {
      r.at = Math.max(r.at, now) + 600000
      delete r.fired
      r.channels = []
    } else if (c.op === 'complete') r.done = now
    else w.reminders = w.reminders.filter((x) => x.id !== r.id)
    log(w, c.op, now, undefined, r.id)
    return
  }
  if (c.op === 'book') {
    const p = provider(c.pid)
    allow(customer && p.services[c.service] && me.links.includes(c.pid))
    checkSlot(c.slot, c.pid)
    const id = 'NX-' + (w.runtime ? crypto.randomUUID().replaceAll('-', '').slice(0, 20) : ++w.seq)
    const o: Booking = {
      id,
      pid: c.pid,
      service: c.service,
      who: a.who,
      slot: c.slot,
      due: c.slot + 3600000,
      stage: 'confirmed',
      events: [],
      assignee: 0,
    }
    record(w, o, 'confirmed', now)
    w.orders.push(o)
    log(w, 'confirmed', now, o)
    return id
  }
  const o = w.orders.find((o) => o.id === c.id)
  allow(o && inScope(a, o))
  if (c.op === 'open') {
    if (customer) for (const e of o.events) e.seen = true
    log(w, c.op, now, o)
    return
  }
  allow(!closed(o.stage), 'closed')
  if (c.op === 'assign') {
    const target = w.runtime ? w.runtime.staff[c.employee] : roster(o.pid)[c.employee]
    allow(a.role === 'manager' && target)
    o.assignee = c.employee
    log(w, 'assign', now, o, undefined)
    w.log.at(-1)!.ref = o.id + ' · ' + target
    return
  }
  if (c.op === 'move' || c.op === 'cancel') {
    allow(customer || a.role === 'manager')
    allow(o.stage === 'confirmed', 'closed')
    if (c.op === 'move') {
      checkSlot(c.slot, o.pid, o.id)
      o.slot = c.slot
      o.due = c.slot + 3600000
      record(w, o, 'rescheduled', now)
    } else {
      o.stage = 'cancelled'
      record(w, o, 'cancelled', now)
    }
    log(w, c.op, now, o)
    return
  }
  allow(!customer)
  if (c.op === 'advance') {
    o.stage = flow[flow.indexOf(o.stage) + 1]
    record(w, o, o.stage, now)
    log(w, o.stage, now, o)
  } else if (c.op === 'eta') {
    allow(!provider(o.pid).private)
    allow(isTime(c.at) && c.at > o.slot && o.stage !== 'ready', 'time')
    o.due = c.at
    record(w, o, 'delay', now)
    log(w, c.op, now, o)
  } else if (c.op === 'message') {
    record(w, o, 'note', now, c.note)
    log(w, c.op, now, o)
  }
}
