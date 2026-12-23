import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { config } from '../backend/config.ts'
import { authenticator } from '../backend/security.ts'
process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
const options = config({
  NODE_ENV: 'test',
  PORT: '31954',
  NEXUS_ORIGIN: 'http://localhost:31954',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: randomBytes(32).toString('hex'),
})
const app = await application(options)
app.server.listen(options.port, '127.0.0.1')
await once(app.server, 'listening')
after(() => app.close())

const executablePath = process.env.CHROME_BIN || chromium.executablePath()

test('WebAuthn registration and authentication verify with a Chromium virtual authenticator', {
  skip: !existsSync(executablePath),
}, async () => {
  const login = 'virtual-passkey-' + randomBytes(6).toString('hex')
  const password = randomBytes(24).toString('hex')
  let cookie = ''
  let uid = 0
  async function api(path: string, body?: object) {
    const response = await fetch(options.origin + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(uid ? { 'x-nexus-account': String(uid) } : {}),
        ...(body ? { 'x-nexus': 'hub', origin: options.origin, 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const nextCookie = response.headers.get('set-cookie')
    if (nextCookie) cookie = nextCookie.split(';')[0]
    return { status: response.status, body: await response.json() as any }
  }

  const registered = await api('/api/account', { op: 'register', login, name: login, password })
  assert.equal(registered.status, 200)
  uid = (await api('/api/session')).body.user.id
  const setup = await api('/api/account', { op: 'setup' })
  assert.equal(setup.status, 200)
  const verifiedMfa = await api('/api/account', {
    op: 'verify',
    code: authenticator(login, setup.body.secret).generate(),
  })
  assert.equal(verifiedMfa.status, 200)

  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    const context = await browser.newContext()
    const page = await context.newPage()
    await context.addCookies([{
      name: 'nexusLocal',
      value: cookie.slice(cookie.indexOf('=') + 1),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    }])
    await page.goto(options.origin)
    const cdp = await context.newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })

    const registerOptions = await api('/api/passkey', { op: 'registerOptions' })
    assert.equal(registerOptions.status, 200)
    const credential = await page.evaluate(`(async () => {
      const options = ${JSON.stringify(registerOptions.body)}
      const decode = (value) => {
        const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
        return Uint8Array.from(binary, (character) => character.charCodeAt(0))
      }
      const encode = (value) => {
        const bytes = new Uint8Array(value)
        return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      }
      const publicKey = {
        ...options,
        challenge: decode(options.challenge),
        user: { ...options.user, id: decode(options.user.id) },
        excludeCredentials: options.excludeCredentials?.map((item) => ({ ...item, id: decode(item.id) })),
      }
      const result = await navigator.credentials.create({ publicKey })
      const response = result.response
      return {
        id: result.id,
        rawId: encode(result.rawId),
        type: result.type,
        response: {
          clientDataJSON: encode(response.clientDataJSON),
          attestationObject: encode(response.attestationObject),
          transports: response.getTransports(),
        },
        clientExtensionResults: result.getClientExtensionResults(),
      }
    })()`)
    const registeredPasskey = await api('/api/passkey', { op: 'registerVerify', response: credential })
    assert.equal(registeredPasskey.status, 200, JSON.stringify({body:registeredPasskey.body,credential}))
    const listed = await api('/api/passkey', { op: 'list' })
    assert.equal(listed.body.credentials.length, 1)

    const authOptions = await api('/api/passkey', { op: 'authenticateOptions' })
    assert.equal(authOptions.status, 200)
    const assertion = await page.evaluate(`(async () => {
      const options = ${JSON.stringify(authOptions.body)}
      const decode = (value) => {
        const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
        return Uint8Array.from(binary, (character) => character.charCodeAt(0))
      }
      const encode = (value) => {
        const bytes = new Uint8Array(value)
        return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      }
      const publicKey = {
        ...options,
        challenge: decode(options.challenge),
        allowCredentials: options.allowCredentials?.map((item) => ({ ...item, id: decode(item.id) })),
      }
      const result = await navigator.credentials.get({ publicKey })
      const response = result.response
      return {
        id: result.id,
        rawId: encode(result.rawId),
        type: result.type,
        response: {
          clientDataJSON: encode(response.clientDataJSON),
          authenticatorData: encode(response.authenticatorData),
          signature: encode(response.signature),
          userHandle: response.userHandle ? encode(response.userHandle) : null,
        },
        clientExtensionResults: result.getClientExtensionResults(),
      }
    })()`)
    const authenticatedPasskey = await api('/api/passkey', { op: 'authenticateVerify', response: assertion })
    assert.equal(authenticatedPasskey.status, 200, JSON.stringify(authenticatedPasskey.body))
    assert.equal(authenticatedPasskey.body.verified, true)
    assert.equal((await api('/api/passkey', { op: 'authenticateVerify', response: assertion })).status, 400)
    const stored = await app.db.tx(async (q) => {
      await q("SELECT set_config('nexus.uid',$1,true)", [String(uid)])
      return q('SELECT public_key,counter FROM nexus_passkeys WHERE uid=$1', [uid])
    })
    assert.equal(stored.length, 1)
    assert.ok(stored[0].public_key.length > 0)
    await context.close()
  } finally {
    await browser.close()
  }
})
