import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { Redis } from 'ioredis'
import { TOTP, Secret } from 'otpauth'
import { Problem, requireAccess } from './db.ts'

export const token = () => randomBytes(32).toString('base64url')
export const digest = (v: string) => createHash('sha256').update(v).digest('hex')

export function loadKey(directory: string, configured?: string) {
  if (configured) {
    if (!/^[a-fA-F0-9]{64}$/.test(configured)) throw Error('NEXUS_KEY must be 32 bytes in hex')
    return Buffer.from(configured, 'hex')
  }
  if (directory === ':memory:') return randomBytes(32)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const file = directory + '/key'
  if (!existsSync(file)) {
    if (existsSync(directory + '/pg'))
      throw Error('Restore the matching key before opening this data directory')
    writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' })
  }
  const key = readFileSync(file)
  if (key.length !== 32) throw Error('Invalid local key')
  return key
}

export function vault(key: Buffer) {
  return {
    seal(purpose: string, value: unknown) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(purpose))
      const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
    },
    open<T = string>(purpose: string, box: string): T {
      const data = Buffer.from(box, 'base64url')
      const dec = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
      dec.setAAD(Buffer.from(purpose))
      dec.setAuthTag(data.subarray(12, 28))
      return JSON.parse(Buffer.concat([dec.update(data.subarray(28)), dec.final()]).toString('utf8'))
    },
  }
}
export type Vault = ReturnType<typeof vault>
let running = 0
export async function passwordHash(plain: string, salt = token()) {
  requireAccess(running < 3, 'slow_down', 429)
  running++
  try {
    const hash = await new Promise<Buffer>((resolve, reject) =>
      scrypt(plain, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, buf) =>
        err ? reject(err) : resolve(buf),
      ),
    )
    return ['s1', salt, hash.toString('hex')].join('$')
  } finally {
    running--
  }
}
export async function matches(plain: string, encoded?: string) {
  const actual = await passwordHash(plain, encoded?.split('$')[1] || token())
  return (
    !!encoded &&
    actual.length === encoded.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(encoded))
  )
}
export function authenticator(login: string, secret?: string) {
  return new TOTP({
    issuer: 'Nexus AI Company',
    label: login,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: secret ? Secret.fromBase32(secret) : new Secret({ size: 20 }),
  })
}
export function otpStep(secret: string, code: string, now: number, last: number) {
  const delta = authenticator('Nexus', secret).validate({ token: code, timestamp: now, window: 1 })
  if (delta === null) return null
  const step = Math.floor(now / 30000) + delta
  return step > last ? step : null
}
export function limiter(url?: string) {
  const redis = url
    ? new Redis(url, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2500,
        commandTimeout: 3000,
        enableOfflineQueue: false,
        lazyConnect: true,
        retryStrategy: () => null,
      })
    : undefined
  redis?.on('error', () => {})
  const local = new Map<string, { until: number; count: number }>()
  let connecting: Promise<unknown> | null = null
  return {
    async check(key: string, limit: number, seconds: number) {
      const id = 'nexus:limit:' + digest(key)
      let count: number
      if (redis) {
        try {
          if (redis.status !== 'ready') {
            connecting ??= redis.connect().finally(() => {
              connecting = null
            })
            await connecting
          }
          count = Number(
            await redis.eval(
              "local i=redis.call('INCR',KEYS[1]); if i==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return i",
              1,
              id,
              seconds,
            ),
          )
        } catch {
          throw new Problem(503, 'unavailable')
        }
      } else {
        const now = Date.now()
        let entry = local.get(id)
        if (!entry || entry.until <= now) {
          if (local.size >= 10000) for (const [k, v] of local) if (v.until <= now) local.delete(k)
          requireAccess(local.size < 10000, 'slow_down', 429)
          entry = { until: now + seconds * 1000, count: 0 }
          local.set(id, entry)
        }
        count = ++entry.count
      }
      requireAccess(count <= limit, 'slow_down', 429)
    },
    close: () => redis?.disconnect(),
  }
}
