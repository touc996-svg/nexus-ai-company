/** Synthetic workflows only. Times are instants, viewed and booked in New York. */
export type Copy = [string, string]
export const lines: Record<string, Copy> = {
  auto: ['Auto care', 'Sèvis machin'],
  barber: ['Barber & beauty', 'Barbye ak bote'],
  hospital: ['Healthcare', 'Swen sante'],
  plan: ['Insurance', 'Asirans'],
  home: ['Home services', 'Sèvis lakay'],
  tech: ['Electronics', 'Elektwonik'],
}
export type Provider = {
  id: string
  sector: string
  industry?: string
  companySize?: 'small'|'medium'|'enterprise'
  objectives?: string[]
  preferredLanguage?: 'en'|'fr'|'ht'|'es'
  industryProfile?: {
    agents: string[]
    workflows: string[]
    services: string[]
    receptionist: string[]
    analytics: string[]
    integrations: string[]
    compliance: string[]
  }
  name: string
  area: string
  services: Copy[]
  private?: boolean
  hours?: number[]
}
export const partners: Provider[] = [
  {
    id: 'tire',
    sector: 'auto',
    name: 'Brooklyn Tire Co.',
    area: 'Williamsburg',
    services: [
      ['Tire replacement', 'Chanjman kawotchou'],
      ['Wheel alignment', 'Aliyman wou'],
      ['Tire rotation', 'Wotasyon kawotchou'],
    ],
  },
  {
    id: 'clip',
    sector: 'barber',
    name: 'The Cut Studio',
    area: 'Bushwick',
    services: [
      ['Haircut & beard trim', 'Koupe cheve ak bab'],
      ['Haircut', 'Koupe cheve'],
      ['Beard trim', 'Ranje bab'],
    ],
  },
  {
    id: 'hospital',
    sector: 'hospital',
    name: 'Westbridge Hospital',
    area: 'Downtown Brooklyn',
    private: true,
    services: [
      ['General appointment', 'Randevou jeneral'],
      ['Follow-up visit', 'Vizit swivi'],
      ['Records pickup', 'Vin pran dosye'],
    ],
  },
  {
    id: 'haven',
    sector: 'plan',
    name: 'Haven Health Plan',
    area: 'Brooklyn Heights',
    private: true,
    services: [
      ['Benefits consultation', 'Randevou sou avantaj plan an'],
      ['Member support', 'Sèvis pou manm'],
      ['Claim status review', 'Swivi reklamasyon'],
    ],
  },
  {
    id: 'house',
    sector: 'home',
    name: 'Cedar Home Services',
    area: 'Greenpoint',
    services: [
      ['Appliance repair', 'Reparasyon aparèy'],
      ['Home cleaning', 'Netwayaj kay'],
      ['Plumbing visit', 'Vizit plonbye'],
    ],
  },
  {
    id: 'fix',
    sector: 'tech',
    name: 'Circuit Lab',
    area: 'Park Slope',
    services: [
      ['Screen repair', 'Reparasyon ekran'],
      ['Device diagnostics', 'Tès aparèy'],
      ['Battery replacement', 'Chanjman batri'],
    ],
  },
  {
    id: 'garage',
    sector: 'auto',
    name: 'Bridgeway Garage',
    area: 'Crown Heights',
    services: [
      ['Oil change', 'Chanjman lwil'],
      ['Brake inspection', 'Enspeksyon fren'],
    ],
  },
  {
    id: 'salon',
    sector: 'barber',
    name: 'Ivy & Oak Salon',
    area: 'Bed-Stuy',
    services: [
      ['Hair styling', 'Kwafi'],
      ['Braids', 'Tres cheve'],
    ],
  },
  {
    id: 'clinic',
    sector: 'hospital',
    name: 'Harbor Family Clinic',
    area: 'Red Hook',
    private: true,
    services: [
      ['Office visit', 'Vizit nan klinik'],
      ['Records pickup', 'Vin pran dosye'],
    ],
  },
]
export const provider = (id: string) => partners.find((p) => p.id === id)!
export const profileNames = [
  'Alex Morgan',
  'Jordan Lee',
  'Camille Jean',
  'Sam Rivera',
  'Mika Pierre',
  'Lou Chen',
]
export type Stage = 'confirmed' | 'arrived' | 'working' | 'ready' | 'closed' | 'cancelled'
export type Change = Stage | 'delay' | 'rescheduled' | 'note'
export const flow: Stage[] = ['confirmed', 'arrived', 'working', 'ready', 'closed']
export function stages(p: Provider): Record<Stage, Copy> {
  const pickup = ['auto', 'tech'].includes(p.sector)
  return {
    confirmed: ['Confirmed', 'Konfime'],
    arrived:
      p.sector === 'home' ? ['Team arrived', 'Ekip la rive'] : ['Checked in', 'Anrejistre sou plas'],
    working: ['In progress', 'An kou'],
    ready: pickup
      ? ['Ready for pickup', 'Pare pou vin pran']
      : p.private
        ? ['Update available', 'Mizajou disponib']
        : ['Service finished', 'Sèvis fini'],
    closed: ['Completed', 'Fini'],
    cancelled: ['Canceled', 'Anile'],
  }
}
export const closed = (s: Stage) => s === 'cancelled' || s === 'closed'
export type EventItem = {
  id: string
  at: number
  change: Change
  channels: string[]
  due: number
  slot: number
  seen: boolean
  note?: number
}
export type Booking = {
  assignee?: number
  id: string
  who: number
  pid: string
  service: number
  slot: number
  due: number
  stage: Stage
  events: EventItem[]
}
export type Profile = { key: number; links: string[]; email: boolean; sms: boolean }
export type State = { profiles: Profile[]; orders: Booking[]; seq: number }
export const zone = 'America/New_York'
export function day(t: number, delta = 0) {
  const a = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(t)
  const field = (x: string) => Number(a.find((p) => p.type === x)!.value)
  return new Date(Date.UTC(field('year'), field('month') - 1, field('day') + delta))
    .toISOString()
    .slice(0, 10)
}
export function instant(d: string, h: number) {
  const utc = Date.parse(d + 'T12:00:00Z')
  const localHour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(utc),
  )
  return utc + (h - localHour) * 3600000
}
export const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17]
export const texts: Copy[] = [
  [
    'We received your request. Our team will follow up.',
    'Nou resevwa demann ou an. Ekip nou an pral fè swivi.',
  ],
  [
    'Please contact the front desk to confirm your details.',
    'Tanpri kontakte resepsyon an pou konfime enfòmasyon w yo.',
  ],
  [
    'Your appointment information is available in this portal.',
    'Enfòmasyon sou randevou w la disponib sou pòtay sa a.',
  ],
  ['Your document is available at the front desk.', 'Dokiman w lan disponib nan resepsyon an.'],
]
export function notice(o: Booking, e: EventItem): Copy {
  if (e.change === 'note') return texts[e.note ?? 0]
  const p = provider(o.pid)
  if (e.change === 'delay') return ['Estimated time updated', 'Lè yo prevwa a chanje']
  if (e.change === 'rescheduled') return ['Appointment rescheduled', 'Randevou deplase']
  if (e.change === 'confirmed') return ['Booking confirmed', 'Randevou konfime']
  if (e.change === 'working') return ['Service started', 'Sèvis kòmanse']
  return stages(p)[e.change]
}
export function record(s: State, o: Booking, change: Change, at: number, note?: number, seen = false) {
  const user = s.profiles.find((x) => x.key === o.who)!
  const channels = ['app', ...(user.email ? ['email'] : []), ...(user.sms ? ['sms'] : [])]
  o.events.push({ id: crypto.randomUUID(), change, at, due: o.due, slot: o.slot, seen, channels, note })
}
export function initial(now = Date.now()): State {
  const s: State = {
    seq: 1047,
    orders: [],
    profiles: [{ key: 0, links: ['tire', 'clip', 'hospital', 'haven'], email: true, sms: true }],
  }
  const target = instant(day(now), 14)
  const due = target > now + 1800000 ? target : instant(day(now, 1), 14)
  const a: Booking = {
    id: 'NX-1048',
    who: 0,
    pid: 'tire',
    service: 0,
    stage: 'working',
    slot: now - 70 * 60000,
    due,
    events: [],
  }
  record(s, a, 'confirmed', now - 2 * 86400000, undefined, true)
  record(s, a, 'arrived', a.slot, undefined, true)
  record(s, a, 'working', now - 18 * 60000)
  s.orders.push(a)
  for (const [i, pid] of ['clip', 'hospital', 'haven'].entries()) {
    const slot = instant(day(now, [1, 3, 5][i]), [11, 9, 15][i])
    const o: Booking = {
      id: 'NX-' + (1049 + i),
      who: 0,
      pid,
      service: 0,
      slot,
      due: slot + 3600000,
      stage: 'confirmed',
      events: [],
    }
    record(s, o, 'confirmed', now - [55, 123, 1430][i] * 60000, undefined, i === 2)
    s.orders.push(o)
  }
  s.seq = 1051
  return s
}
export function available(s: State, pid: string, who: number, slot: number, ignore = '') {
  return !s.orders.some(
    (o) =>
      o.id !== ignore &&
      !closed(o.stage) &&
      (o.pid === pid || o.who === who) &&
      Math.abs(o.slot - slot) < 3600000,
  )
}
