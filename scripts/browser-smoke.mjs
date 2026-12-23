import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { config } from '../backend/config.ts'

process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
const settings = config({
  NODE_ENV: 'test',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: randomBytes(32).toString('hex'),
  PORT: '31959',
})
const app = await application(settings)
const profile = await mkdtemp(join(tmpdir(), 'nexus-browser-'))
let browser, socket
async function until(read) {
  for (let i = 0; i < 150; i++) {
    const result = await read()
    if (result) return result
    await sleep(200)
  }
  throw Error('Timed out waiting for '+read.toString().slice(0,100))
}
try {
  app.server.listen(settings.port, '127.0.0.1')
  await once(app.server, 'listening')
  browser = spawn(
    process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--no-first-run',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const port = await until(() =>
    readFile(join(profile, 'DevToolsActivePort'), 'utf8')
      .then((s) => s.split('\n')[0])
      .catch(() => null),
  )
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await once(socket, 'open')
  let seq = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    pending.get(id)?.(result, error)
    pending.delete(id)
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, (result, error) => (error ? reject(Error(error.message)) : resolve(result)))
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  const evaluate = async (expression) =>
    (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
      .value
  await send('Emulation.setDeviceMetricsOverride', {
    width: 375,
    height: 812,
    deviceScaleFactor: 2,
    mobile: true,
  })
  await send('Page.navigate', { url: settings.origin })
  await until(() => evaluate("!!document.querySelector('.nx-public')"))
  assert.equal(
    await evaluate('document.documentElement.scrollWidth<=innerWidth'),
    true,
    'mobile layout overflows',
  )
  assert.equal(
    await evaluate("document.querySelector('.nx-public-nav>div button:last-child').offsetWidth>0"),
    true,
  )
  await until(() => evaluate('!!navigator.serviceWorker.controller'))
  assert.deepEqual(
    await evaluate(
      'caches.keys().then(async keys=> (await Promise.all(keys.map(async k=>(await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)))).flat())',
    ),
    ['/offline.html'],
  )
  console.log('Mobile viewport and service worker cache verified')
  // Disconnect the origin for every browser process, including the service worker.
  const closed = once(app.server,'close')
  app.server.close()
  app.server.closeAllConnections()
  await closed
  await send('Page.reload', { ignoreCache: false })
  await until(() => evaluate("document.title.includes('Offline')"))
  console.log(
    'Chrome mobile viewport, manager navigation, service worker cache and offline reload passed',
  )
} finally {
  socket?.close()
  if (browser?.pid && browser.exitCode === null) {
    const exited = once(browser, 'exit')
    browser.kill()
    await exited
  }
  await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
