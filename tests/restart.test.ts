import { test } from 'node:test'
import { mkdtemp, rm, cp } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { accounts } from '../backend/accounts.ts'
import { loadKey, vault } from '../backend/security.ts'
import { config } from '../backend/config.ts'
process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
test('embedded database retains account across restarts and rejects a mismatched key', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nexus-account-'))
  const options = config({ NODE_ENV: 'test', NEXUS_DATA: dir })
  try {
    const first = await application(options)
    const password = randomBytes(30).toString('hex')
    try {
      await accounts(first.db, vault(loadKey(dir))).act(
        { op: 'register', name: 'Persistence', login: 'restart', password },
        '',
        Date.now(),
      )
    } finally {
      await first.close()
    }
    const restored = await mkdtemp(join(tmpdir(), 'nexus-restored-'))
    try {
      await cp(dir, restored, { recursive: true })
      const next = await application({ ...options, dir: restored })
      try {
        const service = accounts(next.db, vault(loadKey(restored)))
        const login = await service.act({ op: 'login', login: 'restart', password }, '', Date.now())
        const info = await service.info(login.cookie!, Date.now())
        assert.ok('name' in info && info.name === 'Persistence')
      } finally {
        await next.close()
      }
    } finally {
      await rm(restored, { recursive: true, force: true })
    }
    await assert.rejects(application({ ...options, key: randomBytes(32).toString('hex') }), /NEXUS_KEY/)
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
})
