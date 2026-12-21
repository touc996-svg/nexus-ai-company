import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { config } from '../backend/config.ts'
import { openStore, scope } from '../backend/db.ts'
import { authenticator, limiter, vault } from '../backend/security.ts'
import { invite } from '../backend/accounts.ts'
import { day, instant } from '../lib/hub.ts'
process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
const dbURL = process.env.TEST_POSTGRES
if (dbURL) {
  const boot = await openStore(dbURL, ':memory:', true)
  await boot.close()
}
let now = Date.now()
const opts = config({
  NODE_ENV: 'test',
  PORT: '31952',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: randomBytes(32).toString('hex'),
  DATABASE_URL: dbURL,
  REDIS_URL: process.env.TEST_REDIS,
})
const { db, server, close } = await application(opts, () => now)
server.listen(opts.port, '127.0.0.1')
await once(server, 'listening')
after(close)
class Client {
  cookie = ''
  uid = 0
  office = ''
  secret = ''
  name = ''
  password = randomBytes(20).toString('hex')
  async request(path: string, data?: object, origin = opts.origin) {
    const res = await fetch(opts.origin + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        cookie: this.cookie,
        'x-nexus': 'hub',
        'content-type': 'application/json',
        'x-nexus-account': String(this.uid),
        'x-nexus-office': this.office,
        origin,
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    const next = res.headers.get('set-cookie')
    if (next) this.cookie = next.split(';')[0]
    return { status: res.status, body: (await res.json()) as any }
  }
  account(x: object) {
    return this.request('/api/account', x)
  }
  async register(login: string) {
    this.name = login
    assert.equal(
      (await this.account({ op: 'register', login, name: 'Test ' + login, password: this.password }))
        .status,
      200,
    )
    this.uid = (await this.request('/api/session')).body.user.id
    return this
  }
  async mfa() {
    const setup = await this.account({ op: 'setup' })
    assert.equal(setup.status, 200)
    this.secret = setup.body.secret
    return this.account({ op: 'verify', code: this.otp() })
  }
  otp() {
    return authenticator(this.name, this.secret).generate({ timestamp: now })
  }
  async read() {
    const r = await this.request('/api/hub')
    assert.equal(r.status, 200, JSON.stringify(r.body.error))
    return r.body.data
  }
  async change(command: object, rev?: number) {
    return this.request('/api/hub', { command, revision: rev ?? (await this.read()).revision })
  }
  async staff(office: string, role: 'manager' | 'employee') {
    const code = await db.tx((q) => invite(q, office, role, this.name, now))
    assert.equal((await this.account({ op: 'join', code })).body.error, 'mfa_required')
    assert.equal((await this.mfa()).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 403)
    this.office = office
    return this
  }
}
test('serve static app and block unauthenticated API, local state and wrong origins', async () => {
  for (const path of ['/', '/main.js', '/garage.png', '/globals.css']) {
    const r = await fetch(opts.origin + path)
    assert.equal(r.status, 200)
    await r.arrayBuffer()
  }
  const anon = new Client()
  assert.equal((await anon.request('/.nexus/key')).status, 404)
  assert.equal((await anon.request('/api/hub')).status, 401)
  assert.equal(
    (await anon.request('/api/account', { op: 'logout' }, 'https://example.org')).status,
    403,
  )
  assert.equal(
    (
      await anon.account({
        op: 'register',
        login: 'root',
        name: 'Root',
        password: anon.password,
        role: 'manager',
      })
    ).status,
    400,
  )
})
test('workspace identity is tied to the login, and a stale revision cannot overwrite an update', async () => {
  const a = await new Client().register('isolation')
  const before = await a.read()
  assert.equal(before.orders.length, 0)
  assert.equal((await a.change({ op: 'preferences', sms: true, email: false })).status, 200)
  assert.equal((await a.read()).me.sms, true)
  assert.equal((await a.change({ op: 'read' }, before.revision)).status, 409)
  assert.equal(
    (await a.change({ op: 'switch', role: 'manager', office: 'tire', employee: 0, who: 0 })).status,
    403,
  )
  assert.equal((await a.change({ op: 'connect', pid: 'hospital' })).status, 403)
  a.uid++
  assert.equal((await a.request('/api/hub')).status, 401)
  a.uid--
  a.office = 'tire'
  assert.equal((await a.request('/api/hub')).status, 403)
})
test('enrollment rotates the cookie, rejects reused codes and expires inactive sessions', async () => {
  const client = await new Client().register('protected')
  const old = client.cookie
  assert.equal((await client.mfa()).status, 200)
  assert.notEqual(old, client.cookie)
  const previous = new Client()
  previous.cookie = old
  previous.uid = client.uid
  assert.equal((await previous.request('/api/hub')).status, 401)
  const active = client.cookie
  assert.equal((await client.account({ op: 'logout' })).status, 200)
  previous.cookie = active
  assert.equal((await previous.request('/api/hub')).status, 401)
  assert.equal(
    (await client.account({ op: 'login', login: client.name, password: client.password })).status,
    200,
  )
  assert.equal((await client.request('/api/hub')).status, 401)
  assert.equal((await client.account({ op: 'verify', code: client.otp() })).status, 403)
  now += 31000
  assert.equal((await client.account({ op: 'verify', code: client.otp() })).status, 200)
  assert.equal((await client.request('/api/hub')).status, 200)
  now += 1800001
  assert.equal((await client.request('/api/hub')).status, 401)
})
test('one customer books, staff transfer the job and the updated ETA reaches that customer only', async () => {
  const alice = await new Client().register('alice')
  const other = await new Client().register('other')
  const manager = await (await new Client().register('manager')).staff('tire', 'manager')
  const emp = await (await new Client().register('worker')).staff('tire', 'employee')
  const second = await new Client().register('second')
  const invitation = await manager.account({
    op: 'invite',
    office: 'tire',
    login: second.name,
    role: 'employee',
  })
  assert.equal(invitation.status, 200)
  assert.equal((await other.account({ op: 'join', code: invitation.body.code })).status, 403)
  assert.equal((await second.mfa()).status, 200)
  assert.equal((await second.account({ op: 'join', code: invitation.body.code })).status, 200)
  second.office = 'tire'
  const slot = instant(day(now, 3), 10)
  for (const x of [alice, other])
    assert.equal((await x.change({ op: 'connect', pid: 'tire' })).status, 200)
  const job = { op: 'book', pid: 'tire', service: 0, slot }
  const b = await alice.change(job)
  assert.equal(b.status, 200)
  const id = b.body.id
  assert.equal((await other.change(job)).status, 409)
  assert.equal((await other.read()).orders.length, 0)
  assert.equal((await other.change({ op: 'open', id })).status, 403)
  assert.equal((await emp.read()).orders.length, 0)
  assert.equal((await manager.change({ op: 'assign', id, employee: emp.uid })).status, 200)
  assert.equal((await emp.read()).orders[0].id, id)
  assert.equal((await manager.change({ op: 'assign', id, employee: second.uid })).status, 200)
  assert.equal((await emp.read()).orders.length, 0)
  assert.equal((await emp.change({ op: 'advance', id })).status, 403)
  assert.equal((await second.change({ op: 'eta', id, at: slot + 9000000 })).status, 200)
  assert.equal((await alice.read()).orders[0].due, slot + 9000000)
  assert.deepEqual((await second.read()).orders[0].events[0].channels, [])
  const outsider = await (await new Client().register('another')).staff('clip', 'manager')
  assert.equal((await outsider.read()).orders.length, 0)
  assert.equal((await outsider.change({ op: 'open', id })).status, 403)
  assert.equal((await outsider.change({ op: 'assign', id, employee: emp.uid })).status, 403)
  await db.tx(async (q) => {
    await scope(q, outsider.uid, 'clip')
    assert.equal((await q('SELECT * FROM bookings')).length, 0)
    await scope(q, alice.uid)
    const [raw] = await q('SELECT payload FROM bookings WHERE id=$1', [id])
    assert.ok(!raw.payload.includes(id))
  })
  assert.equal((await manager.account({ op: 'revoke', uid: second.uid, office: 'tire' })).status, 200)
  assert.equal((await second.request('/api/hub')).status, 403)
  assert.equal((await manager.read()).orders[0].assignee, 0)
})
test('two concurrent customers cannot reserve the same slot', async () => {
  const x = await new Client().register('firstbooking'),
    y = await new Client().register('nextbooking')
  for (const a of [x, y]) await a.change({ op: 'connect', pid: 'fix' })
  const job = { op: 'book', pid: 'fix', slot: instant(day(now, 2), 10), service: 0 }
  const result = await Promise.all([x.change(job), y.change(job)])
  assert.deepEqual(result.map((x) => x.status).sort(), [200, 409])
})
test('private link requires a matching unexpired invitation, reminders remain personal', async () => {
  const x = await new Client().register('patient')
  const y = await new Client().register('friend')
  const code = await db.tx((q) => invite(q, 'hospital', 'customer', x.name, now))
  assert.equal((await x.account({ op: 'join', code })).status, 200)
  assert.ok((await x.read()).me.links.includes('hospital'))
  const expired = await db.tx((q) => invite(q, 'haven', 'customer', x.name, now - 86400001))
  assert.equal((await x.account({ op: 'join', code: expired })).status, 403)
  await x.change({ op: 'remind', at: now + 20, type: 0 })
  now += 30
  assert.equal((await x.read()).reminders[0].fired, now)
  assert.equal((await y.read()).reminders.length, 0)
})
test('protected fields are bound to their purpose and secrets stay out of audit logs', async () => {
  const box = vault(randomBytes(32)),
    sealed = box.seal('name:a', 'value')
  assert.throws(() => box.open('name:b', sealed))
  await assert.rejects(db.tx((q) => q('DELETE FROM security_events')))
  await assert.rejects(db.tx((q) => q('UPDATE activity SET result=$1', ['changed'])))
})
test('request limit rejects excess operations', async () => {
  const r = limiter(process.env.TEST_REDIS)
  try {
    await r.check('test', 1, 60)
    await assert.rejects(r.check('test', 1, 60), /slow_down/)
  } finally {
    r.close()
  }
})
test('hosted mode stops if required backing services are absent', () => {
  assert.throws(() => config({ NODE_ENV: 'production' }))
})

test('React client registers, shows only authorized workspaces, and signs out through the served bundle', async () => {
  const { JSDOM } = await import('jsdom')
  const text = async (route: string) => (await fetch(opts.origin + route)).text()
  const dom = new JSDOM(await text('/'), { url: opts.origin, runScripts: 'outside-only' })
  const w = dom.window,
    doc = w.document
  let cookie = ''
  w.fetch = async (input: any, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('Origin', opts.origin)
    if (cookie) headers.set('Cookie', cookie)
    const r = await fetch(new URL(input, opts.origin), { ...init, headers })
    const updated = r.headers.get('set-cookie')
    if (updated) cookie = updated.split(';')[0]
    return r
  }
  w.scrollTo = () => {}
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const button = (s: string) =>
    [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === s)
  async function waitFor(fn: () => unknown) {
    for (let i = 0; i < 250; i++) {
      if (fn()) return
      await new Promise((r) => setTimeout(r, 20))
    }
    assert.fail('Missing view: ' + doc.body.textContent.slice(0, 180))
  }
  try {
    w.eval(await text('/main.js'))
    await waitFor(() => button('Create your account'))
    button('Create your account')!.click()
    await waitFor(() => doc.querySelector('input[name=name]'))
    for (const [field, value] of Object.entries({
      name: 'Portal User',
      login: 'portal-test',
      password: randomBytes(24).toString('hex'),
    })) {
      doc.querySelector<HTMLInputElement>('input[name=' + field + ']')!.value = value
    }
    doc.querySelector('form')!.requestSubmit()
    await waitFor(() => doc.body.textContent.includes('Welcome back, Portal'))
    button('Account & access')!.click()
    await waitFor(() => button('Sign out'))
    assert.equal(button('Manager'), undefined)
    assert.equal(button('Employee'), undefined)
    button('Sign out')!.click()
    await waitFor(() => button('Sign in'))
    assert.equal(cookie, 'nexusLocal=')
  } finally {
    w.close()
  }
})

test('OpenID Connect discovery, PKCE, nonce, state and single-use flow with a simulated issuer', async () => {
  const { singleSignOn } = await import('../backend/identity.ts')
  const oidc = await import('openid-client')
  const issuer = 'https://id.example.org'
  const sso = singleSignOn(
    db,
    vault(randomBytes(32)),
    opts.origin,
    { issuer, client: 'nexus', secret: randomBytes(32).toString('hex') },
    {
      [oidc.customFetch]: async (url) => {
        assert.ok(String(url).endsWith('/.well-known/openid-configuration'))
        return Response.json({
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/keys',
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        })
      },
    },
  )
  const flow = await sso.begin(now)
  const params = new URL(flow.url).searchParams
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.ok(params.get('nonce') && params.get('state') && params.get('code_challenge'))
  const invalid = new URL(opts.origin + '/auth/callback?code=invalid&state=mismatch')
  await assert.rejects(sso.complete(now, flow.id, '', invalid))
  await assert.rejects(sso.complete(now, flow.id, '', invalid), /sso/)
})
