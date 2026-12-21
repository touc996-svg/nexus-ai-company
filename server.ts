import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { Problem, openStore, audit, requireAccess } from './backend/db.ts'
import { config } from './backend/config.ts'
import { accountInput, accounts, lifetime } from './backend/accounts.ts'
import { envelope, hub } from './backend/hub.ts'
import { loadKey, limiter, vault, digest } from './backend/security.ts'
import { singleSignOn } from './backend/identity.ts'

const files: Record<string, string> = {
  '/': 'text/html',
  '/main.js': 'text/javascript',
  '/globals.css': 'text/css',
  '/favicon.svg': 'image/svg+xml',
  '/garage.png': 'image/png',
  '/Inter.woff2': 'font/woff2',
  '/inter-license.txt': 'text/plain',
}
export async function application(settings = config(), clock = Date.now) {
  const { origin, secure } = settings
  const host = new URL(origin).host
  const box = vault(loadKey(settings.dir, settings.key))
  const db = await openStore(settings.db, settings.dir)
  try {
    await db.tx(async (q) => {
      await q('INSERT INTO key_check VALUES(true,$1) ON CONFLICT DO NOTHING', [
        box.seal('config', 'nexus'),
      ])
      const [row] = await q('SELECT sentinel FROM key_check WHERE id')
      requireAccess(box.open('config', row.sentinel) === 'nexus', 'wrong_key')
    })
  } catch {
    await db.close()
    throw Error('Check database migration and NEXUS_KEY before opening this workspace')
  }
  const account = accounts(db, box)
  const rate = limiter(settings.redis)
  const sso = settings.sso ? singleSignOn(db, box, origin, settings.sso) : null
  const js = (
    await build({
      entryPoints: ['app/main.tsx'],
      bundle: true,
      write: false,
      minify: true,
      platform: 'browser',
    })
  ).outputFiles[0].contents
  const prefix = secure ? '__Host-nexus' : 'nexusLocal'
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    )
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    const now = clock()
    function send(result: object, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result))
    }
    function getCookie(name: string) {
      return (
        (req.headers.cookie || '')
          .split(';')
          .map((x) => x.trim())
          .find((x) => x.startsWith(name + '='))
          ?.slice(name.length + 1) || ''
      )
    }
    const cookie = getCookie(prefix)
    function putCookie(value: string, flow = false) {
      const attr =
        (flow ? 'Flow' : '') +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (value ? (flow ? 300 : lifetime / 1000) : 0) +
        (secure ? '; Secure' : '')
      res.appendHeader('Set-Cookie', prefix + attr)
    }
    const uid = Number(req.headers['x-nexus-account'])
    const office = String(req.headers['x-nexus-office'] || '')
    const ip = req.socket.remoteAddress || 'local'
    let event = ''
    try {
      requireAccess(req.headers.host === host)
      const url = new URL(req.url || '/', origin)
      requireAccess(url.origin === origin)
      const path = url.pathname
      if (req.method === 'GET' && Object.hasOwn(files, path)) {
        const bytes =
          path === '/main.js'
            ? js
            : readFileSync(
                path === '/globals.css'
                  ? 'app/globals.css'
                  : path === '/'
                    ? 'public/index.html'
                    : 'public' + path,
              )
        res.writeHead(200, { 'Content-Type': files[path] })
        res.end(bytes)
        return
      }
      if (req.method === 'GET' && sso && (path === '/auth/sso' || path === '/auth/callback')) {
        event = 'sso'
        await rate.check('sso:' + ip, 60, 60)
        if (path === '/auth/sso') {
          const flow = await sso.begin(now)
          putCookie(flow.id, true)
          res.writeHead(303, { Location: flow.url })
        } else {
          const value = await sso.complete(now, getCookie(prefix + 'Flow'), cookie, url)
          putCookie('', true)
          putCookie(value)
          res.writeHead(303, { Location: '/' })
        }
        res.end()
        return
      }
      if (!['/api/session', '/api/hub', '/api/account'].includes(path))
        return send({ error: 'missing' }, 404)
      if (req.method === 'GET' && path === '/api/session') {
        if (!cookie) return send({ user: null, sso: !!sso })
        try {
          return send({ user: await account.info(cookie, now), sso: !!sso })
        } catch (e) {
          if (e instanceof Problem && e.status === 401) return send({ user: null, sso: !!sso })
          throw e
        }
      }
      let json: unknown
      if (req.method === 'POST') {
        requireAccess(
          req.headers.origin === origin &&
            req.headers['x-nexus'] === 'hub' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
        )
        let raw = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          raw += part
          requireAccess(raw.length <= 4096, 'limit', 413)
        }
        try {
          json = JSON.parse(raw)
        } catch {
          throw new Problem(400, 'invalid')
        }
      } else if (req.method !== 'GET') return send({ error: 'method' }, 405)
      if (path === '/api/account' && req.method === 'POST') {
        const parsed = accountInput.safeParse(json)
        requireAccess(parsed.success, 'invalid', 400)
        const c = parsed.data
        event = c.op
        if (c.op !== 'logout') {
          await rate.check('auth:' + ip, 120, 60)
          if (c.op === 'login' || c.op === 'register') {
            await rate.check('password:' + c.login, 10, 300)
            if (c.op === 'register') {
              requireAccess(!c.login.startsWith('sso-'), 'unavailable_name', 409)
              await rate.check('signup:' + ip, 30, 3600)
            }
          } else {
            await rate.check('account:' + digest(cookie), 20, 60)
            if (c.op === 'verify') {
              const [row] = await db.tx((q) =>
                q('SELECT uid FROM sessions WHERE digest=$1', [digest(cookie)]),
              )
              requireAccess(row, 'signin', 401)
              await rate.check('verify:' + row.uid, 6, 300)
            }
          }
        }
        const result = await account.act(c, cookie, now, uid)
        if (result.cookie !== undefined) putCookie(result.cookie)
        return send(result.body ?? { ok: true })
      }
      if (path !== '/api/hub') return send({ error: 'method' }, 405)
      requireAccess(cookie && Number.isSafeInteger(uid) && uid > 0, 'signin', 401)
      requireAccess(office.length <= 24)
      const parsed = req.method === 'POST' ? envelope.safeParse(json) : undefined
      if (parsed && !parsed.success) throw new Problem(400, 'invalid')
      event = parsed ? 'hub.write' : 'hub.read'
      if (parsed) await rate.check('write:' + digest(cookie), 120, 60)
      const result = await db.tx((q) => hub(q, box, { cookie, uid, office, now, body: parsed?.data }))
      return send(result, result.error ? (result.error === 'busy' ? 409 : 403) : 200)
    } catch (e) {
      if ((e as any)?.code === '23505') return send({ error: 'busy' }, 409)
      if (['40001', '40P01'].includes((e as any)?.code)) return send({ error: 'conflict' }, 409)
      if (event && event !== 'login' && event !== 'register')
        await db
          .tx(async (q) => {
            const [session] = await q('SELECT uid FROM sessions WHERE digest=$1', [digest(cookie)])
            await audit(q, session?.uid ?? null, event, false)
          })
          .catch(() => {})
      if (e instanceof Problem) return send({ error: e.message }, e.status)
      console.error(
        'nexus.request_failed',
        event,
        (e as any)?.code?.match?.(/^[A-Z0-9]{5}$/)?.[0] || 'internal',
      )
      return send({ error: 'server' }, 500)
    }
  })
  return {
    server,
    db,
    close: async () => {
      if (server.listening)
        await new Promise<void>((resolve) => {
          server.close(() => resolve())
          server.closeAllConnections()
        })
      rate.close()
      await db.close()
    },
  }
}
if (process.env.NODE_ENV !== 'test') {
  const settings = config()
  const app = await application(settings)
  app.server.listen(settings.port, '127.0.0.1', () =>
    console.log('Nexus AI Company • ' + settings.origin),
  )
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close())
}
