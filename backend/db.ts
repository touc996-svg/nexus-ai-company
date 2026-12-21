import { readFileSync, mkdirSync } from 'node:fs'
import { Pool } from 'pg'
import { partners } from '../lib/hub.ts'
import type { PGlite } from '@electric-sql/pglite'

type Row = Record<string, any>
export type SQL = (sql: string, args?: unknown[]) => Promise<Row[]>
export interface Store {
  tx<T>(fn: (q: SQL) => Promise<T>): Promise<T>
  close(): Promise<void>
}
export class Problem extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code)
  }
}
export function requireAccess(valid: unknown, code = 'forbidden', status = 403): asserts valid {
  if (!valid) throw new Problem(status, code)
}

export async function openStore(url?: string, dir = '.nexus', migrate = false): Promise<Store> {
  let embedded: PGlite | undefined
  let pool: Pool | undefined
  if (url) {
    pool = new Pool({
      connectionString: url,
      max: 12,
      connectionTimeoutMillis: 5000,
      statement_timeout: 12000,
    })
    pool.on('error', () => console.error('database.connection_lost'))
  } else {
    const { PGlite } = await import('@electric-sql/pglite')
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true, mode: 0o700 })
    embedded = new PGlite(dir === ':memory:' ? 'memory://' : dir + '/pg')
    await embedded.waitReady
  }
  async function run<T>(work: (q: SQL, script: (ddl: string) => Promise<void>) => Promise<T>) {
    if (embedded)
      return embedded.transaction(async (tx) =>
        work(
          async (s, a) => (await tx.query<Row>(s, a)).rows,
          async (ddl) => {
            await tx.exec(ddl)
          },
        ),
      )
    const c = await pool!.connect()
    try {
      await c.query('BEGIN')
      const result = await work(
        async (s, a) => (await c.query(s, a)).rows,
        async (ddl) => {
          await c.query(ddl)
        },
      )
      await c.query('COMMIT')
      return result
    } catch (e) {
      await c.query('ROLLBACK')
      throw e
    } finally {
      c.release()
    }
  }
  const close = async () => {
    if (pool) await pool.end()
    if (embedded) await embedded.close()
  }
  try {
    if (migrate || embedded)
      await run(async (q, script) => {
        if (pool) await q('SELECT pg_advisory_xact_lock(54472010)')
        if (!(await q("SELECT to_regclass('public.nexus_version') AS installed"))[0].installed) {
          await script(readFileSync('schema.sql', 'utf8'))
        }
        const [v] = await q('SELECT max(version) AS n FROM nexus_version')
        requireAccess(v.n === 1, 'unsupported_schema', 503)
        for (const p of partners)
          await q('INSERT INTO organizations(id) VALUES ($1) ON CONFLICT DO NOTHING', [p.id])
      })
    const store: Store = {
      close,
      tx: (fn) =>
        run(async (q) => {
          await q('SET LOCAL ROLE nexus_client')
          return fn(q)
        }),
    }
    await store.tx(async (q) => {
      const [r] = await q('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')
      requireAccess(r && !r.rolsuper && !r.rolbypassrls, 'unsafe_database_role', 503)
      await q('SELECT id FROM organizations LIMIT 1')
    })
    return store
  } catch (e) {
    await close()
    throw e
  }
}
export async function scope(q: SQL, user: number, office = '') {
  await q("SELECT set_config('nexus.uid',$1,true),set_config('nexus.office',$2,true)", [
    String(user),
    office,
  ])
}
export async function audit(q: SQL, uid: number | null, event: string, ok = true, office?: string) {
  await q('INSERT INTO security_events(uid,event,success,office) VALUES ($1,$2,$3,$4)', [
    uid,
    event,
    ok,
    office ?? null,
  ])
}
