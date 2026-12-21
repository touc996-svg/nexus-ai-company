import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'
import { z } from 'zod'
import { action, start, apply, project, fire, blocked, type World } from './lib/engine.ts'

const js = (
  await build({
    entryPoints: ['app/main.tsx'],
    bundle: true,
    write: false,
    minify: true,
    platform: 'browser',
  })
).outputFiles[0].contents
const port = Number(process.env.PORT || 3000)
const db = new DatabaseSync(process.env.NEXUS_DB || 'demo.sqlite')
db.exec(readFileSync('schema.sql', 'utf8'))
db.prepare('INSERT OR IGNORE INTO workspaces VALUES (?,1,?)').run(
  'demo',
  JSON.stringify(start(Date.now())),
)
const envelope = z.object({ revision: z.number().int().positive(), command: action }).strict()
const files: Record<string, string> = {
  '/': 'text/html',
  '/globals.css': 'text/css',
  '/main.js': 'text/javascript',
  '/favicon.svg': 'image/svg+xml',
  '/garage.png': 'image/png',
  '/Inter.woff2': 'font/woff2',
  '/inter-license.txt': 'text/plain',
}
export const server = createServer(async (req, res) => {
  const t = Date.now()
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'",
  )
  function send(data: object, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  try {
    const path = req.url || '/'
    if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host || ''))
      return send({ error: 'forbidden' }, 403)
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
    if (path !== '/api/hub') return send({ error: 'missing' }, 404)
    let body: z.infer<typeof envelope> | undefined
    if (req.method === 'POST') {
      if (
        req.headers['x-nexus'] !== 'hub' ||
        req.headers.origin !== 'http://' + req.headers.host ||
        !req.headers['content-type']?.startsWith('application/json')
      )
        return send({ error: 'forbidden' }, 403)
      let raw = ''
      for await (const part of req) {
        raw += part
        if (raw.length > 2048) return send({ error: 'limit' }, 413)
      }
      try {
        body = envelope.parse(JSON.parse(raw))
      } catch {
        return send({ error: 'invalid' }, 400)
      }
    } else if (req.method !== 'GET') return send({ error: 'method' }, 405)
    const row = db.prepare('SELECT revision,data FROM workspaces WHERE owner=?').get('demo') as {
      revision: number
      data: string
    }
    if (body && body.revision !== row.revision) return send({ error: 'conflict' }, 409)
    const w = JSON.parse(row.data) as World
    const fired = fire(w, t)
    let id: string | undefined,
      error = ''
    if (body)
      try {
        id = apply(w, body.command, t)
      } catch (e) {
        if (!(e instanceof Error) || !['busy', 'time', 'forbidden', 'closed'].includes(e.message))
          throw e
        error = e.message
        blocked(w, body.command.op, t)
      }
    if (body || fired) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const saved = db
          .prepare('UPDATE workspaces SET data=?, revision=revision+1 WHERE owner=? AND revision=?')
          .run(JSON.stringify(w), 'demo', row.revision)
        if (!saved.changes) {
          db.exec('ROLLBACK')
          return send({ error: 'conflict' }, 409)
        }
        db.prepare('INSERT INTO operations VALUES (?,?,?,?,?)').run(
          randomUUID(),
          t,
          body?.command.op || 'alert',
          error || 'processed',
          Date.now() - t,
        )
        db.exec('COMMIT')
        row.revision++
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    }
    send({ data: project(w, row.revision), id, error }, error ? 403 : 200)
  } catch {
    send({ error: 'server' }, 500)
  }
})
if (process.env.NODE_ENV !== 'test')
  server.listen(port, '127.0.0.1', () => console.log('Nexus AI Company • http://127.0.0.1:' + port))
