import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, apply, fire, project, action } from '../lib/engine.ts'
import { day, instant } from '../lib/hub.ts'
const now = Date.parse('2026-12-21T15:30:00Z')
const go = (role: 'customer' | 'manager' | 'employee', office = 'tire', employee = 0, who = 0) => ({
  op: 'switch' as const,
  role,
  office,
  employee,
  who,
})
test('each client only sees their own bookings and reminders', () => {
  const w = start(now)
  apply(w, go('customer', 'tire', 0, 1), now)
  const v = project(w, 5)
  assert.equal(v.orders.length, 2)
  assert.equal(v.reminders.length, 0)
  assert.throws(() => apply(w, { op: 'open', id: 'NX-1048' }, now))
  assert.throws(() => apply(w, { op: 'complete', id: 'RM-201' }, now))
})
test('customers cannot advance work, change ETA or assign employees', () => {
  for (const op of ['advance', 'eta', 'assign', 'message']) {
    const w = start(now)
    assert.throws(
      () => apply(w, action.parse({ op, id: 'NX-1048', at: now + 90000, employee: 1, note: 0 }), now),
      /forbidden/,
    )
  }
})
test('employee scope, manager scope, handoff', () => {
  const w = start(now),
    id = 'NX-1048'
  apply(w, go('employee'), now)
  assert.equal(project(w, 1).orders.length, 1)
  assert.throws(() => apply(w, { op: 'assign', employee: 1, id }, now))
  apply(w, go('manager', 'hospital'), now)
  assert.throws(() => apply(w, { op: 'open', id }, now))
  assert.ok(project(w, 1).log.every((e) => e.office === 'hospital'))
  apply(w, go('manager'), now)
  apply(w, { op: 'assign', employee: 1, id }, now)
  apply(w, go('employee'), now)
  assert.throws(() => apply(w, { op: 'advance', id }, now))
  apply(w, go('employee', 'tire', 1), now)
  apply(w, { op: 'advance', id }, now)
  assert.equal(project(w, 2).orders.find((x) => x.id === id)?.stage, 'ready')
})
test('changes persist with notification choices at event time', () => {
  const w = start(now),
    id = 'NX-1048'
  apply(w, { op: 'preferences', email: false, sms: true }, now)
  apply(w, go('employee'), now)
  apply(w, { op: 'eta', id, at: now + 3600000 }, now)
  apply(w, go('customer'), now)
  const events = project(w, 1).orders[0].events
  assert.deepEqual(events.at(-1)?.channels, ['app', 'sms'])
  assert.equal(events.at(-1)?.due, now + 3600000)
  assert.ok(events[0].channels.includes('email'))
})
test('book, reject collision, move and cancel', () => {
  const w = start(now),
    slot = instant(day(now, 4), 15),
    book = { op: 'book' as const, slot, pid: 'fix', service: 0 }
  assert.throws(() => apply(w, book, now))
  apply(w, { op: 'connect', pid: 'fix' }, now)
  const id = apply(w, book, now)!
  assert.throws(() => apply(w, book, now), /busy/)
  apply(w, { op: 'move', id, slot: slot + 3600000 }, now)
  apply(w, { op: 'cancel', id }, now)
  assert.throws(() => apply(w, { op: 'move', id, slot }, now))
})
test('signup is opt-in and isolated', () => {
  const w = start(now)
  apply(w, { op: 'signup', who: 2 }, now)
  const v = project(w, 1)
  assert.equal(v.orders.length, 0)
  assert.equal(v.me?.sms, false)
  assert.equal(v.me?.email, false)
  assert.throws(() => apply(w, { op: 'signup', who: 0 }, now))
})
test('reminders fire once, can be snoozed and acknowledged', () => {
  const w = start(now),
    id = apply(w, { op: 'remind', type: 0, at: now + 1 }, now)!
  assert.equal(fire(w, now + 1), 1)
  assert.equal(fire(w, now + 2), 0)
  apply(w, { op: 'snooze', id }, now + 2)
  assert.equal(fire(w, now + 600002), 1)
  apply(w, { op: 'complete', id }, now + 600003)
  assert.equal(fire(w, now + 610000), 0)
})
test('only whitelisted services, messages, and future valid NY hours', () => {
  const w = start(now)
  assert.equal(action.safeParse({ op: 'message', id: 'abc', note: 7 }).success, false)
  assert.equal(action.safeParse({ op: 'connect', pid: 'bogus' }).success, false)
  assert.throws(() => apply(w, { op: 'book', pid: 'clip', slot: now, service: 0 }, now))
  assert.equal(new Date(instant('2026-08-01', 14)).getUTCHours(), 18)
  assert.equal(new Date(instant('2026-12-01', 14)).getUTCHours(), 19)
})

test('the hospital has 1,200 simulated employees and one current assignee for the transferred record', () => {
  const w = start(now),
    id = 'NX-1050'
  apply(w, go('manager', 'hospital'), now)
  apply(w, { op: 'assign', id, employee: 1199 }, now)
  let count = 0
  for (let i = 0; i < 1200; i++) {
    apply(w, go('employee', 'hospital', i), now)
    const v = project(w, 1)
    const visible = v.orders.some((o) => o.id === id)
    assert.equal(visible, i === 1199)
    if (visible) count++
  }
  assert.equal(count, 1)
  assert.equal(action.safeParse(go('employee', 'hospital', 1200)).success, false)
  assert.throws(() => apply(w, go('employee', 'tire', 1199), now), /forbidden/)
  apply(w, go('manager', 'tire'), now)
  assert.throws(() => apply(w, { op: 'assign', id: 'NX-1048', employee: 1199 }, now), /forbidden/)
})
test('customer and employee views do not expose private notification settings to staff', () => {
  const w = start(now),
    id = 'NX-1050'
  apply(w, go('employee', 'hospital'), now)
  assert.throws(() => apply(w, { op: 'eta', id, at: now + 86400000 * 6 }, now), /forbidden/)
  const v = project(w, 5)
  assert.equal(v.me, null)
  assert.equal(v.reminders.length, 0)
  assert.ok(v.orders.every((o) => o.events.every((e) => e.channels.length === 0)))
})
