import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
process.env.NODE_ENV = 'test'
process.env.NEXUS_DB = ':memory:'
const { server } = await import('../server.ts')
function request(url: string, command?: object, origin = 'http://127.0.0.1:3000') {
  return new Promise<{ status: number; data: any }>((resolve) => {
    const req = Object.assign(Readable.from(command ? [JSON.stringify(command)] : []), {
      url,
      method: command ? 'POST' : 'GET',
      headers: { host: '127.0.0.1:3000', origin, 'content-type': 'application/json', 'x-nexus': 'hub' },
    })
    let status = 0
    server.emit('request', req, {
      setHeader() {},
      writeHead(s: number) {
        status = s
      },
      end(body: any) {
        resolve({ status, data: url === '/api/hub' ? JSON.parse(body) : body })
      },
    })
  })
}
test('the local build serves the dashboard, scripts and style sheet', async () => {
  for (const path of ['/', '/main.js', '/globals.css', '/garage.png'])
    assert.equal((await request(path)).status, 200)
  assert.equal((await request('/demo.sqlite')).status, 404)
})
test('API enforces origin, persists a change and rejects a stale revision', async () => {
  const url = '/api/hub'
  const before = (await request(url)).data.data
  const data = { revision: before.revision, command: { op: 'preferences', sms: false, email: false } }
  assert.equal((await request(url, data, 'https://example.org')).status, 403)
  assert.equal((await request(url, data)).status, 200)
  assert.equal((await request(url)).data.data.me.sms, false)
  assert.equal((await request(url, data)).status, 409)
})
