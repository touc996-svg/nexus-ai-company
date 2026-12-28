import {encryptLegacyMemories} from './memory.ts'
import type {Vault} from './security.ts'
import { readFileSync, mkdirSync, realpathSync, rmdirSync, writeFileSync, unlinkSync } from 'node:fs'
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

export async function openStore(url?: string, dir = '.nexus', migrate = false, memoryVault?:Vault): Promise<Store> {
  let embedded: PGlite | undefined
  let pool: Pool | undefined
  let unlock: (()=>void)|undefined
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
    if (dir !== ':memory:') {
      mkdirSync(dir,{recursive:true,mode:0o700})
      dir=realpathSync(dir)
      const lock=dir+'/.embedded-open'
      try{mkdirSync(lock,{mode:0o700})}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')throw Error('Embedded database already open or stale startup lock; stop the owner before recovery.');throw e}
      try{writeFileSync(lock+'/owner',String(process.pid),{mode:0o600,flag:'wx'})}catch(e){rmdirSync(lock);throw e}
      unlock=()=>{unlinkSync(lock+'/owner');rmdirSync(lock)}
    }
    try{
      embedded = new PGlite(dir === ':memory:' ? 'memory://' : dir + '/pg')
      await embedded.waitReady
    }catch(e){if(embedded)await embedded.close();unlock?.();throw e}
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
    if (embedded) {await embedded.close();unlock?.();unlock=undefined}
  }
  try {
    if (migrate || embedded)
      await run(async (q, script) => {
        if (pool) await q('SELECT pg_advisory_xact_lock(54472010)')
        if (!(await q("SELECT to_regclass('public.nexus_version') AS installed"))[0].installed) {
          await script(readFileSync('schema.sql', 'utf8'))
        }
        const [v] = await q('SELECT max(version) AS n FROM nexus_version')
        requireAccess(v.n === 1 || v.n === 2 || v.n === 3 || v.n === 4 || v.n === 5 || v.n === 6 || v.n === 7 || v.n === 8 || v.n === 9 || v.n === 10 || v.n === 11 || v.n === 12 || v.n === 13 || v.n === 14 || v.n === 15 || v.n === 16 || v.n === 17 || v.n === 18 || v.n === 19 || v.n === 20 || v.n === 21 || v.n === 22 || v.n === 23 || v.n === 24 || v.n === 25 || v.n === 26 || v.n === 27 || v.n === 28 || v.n === 29 || v.n === 30 || v.n === 31 || v.n === 32 || v.n === 33 || v.n === 34 || v.n === 35 || v.n === 36 || v.n === 37 || v.n === 38, 'unsupported_schema', 503)
        if(v.n===1)await script(readFileSync('migrations/002_platform.sql','utf8'))
        const [next] = await q('SELECT max(version) AS n FROM nexus_version')
        if(next.n===2)await script(readFileSync('migrations/003_intelligence.sql','utf8'))
        const [enterprise] = await q('SELECT max(version) AS n FROM nexus_version')
        if(enterprise.n===3)await script(readFileSync('migrations/004_enterprise.sql','utf8'))
        const [passkeys] = await q('SELECT max(version) AS n FROM nexus_version')
        if(passkeys.n===4)await script(readFileSync('migrations/005_passkeys.sql','utf8'))
        const [disabled] = await q('SELECT max(version) AS n FROM nexus_version')
        if(disabled.n===5)await script(readFileSync('migrations/006_account_disable.sql','utf8'))
        const [agents] = await q('SELECT max(version) AS n FROM nexus_version')
        if(agents.n===6)await script(readFileSync('migrations/007_agent_marketplace.sql','utf8'))
        const [learning] = await q('SELECT max(version) AS n FROM nexus_version')
        if(learning.n===7)await script(readFileSync('migrations/008_learning_automation.sql','utf8'))
        const [replay] = await q('SELECT max(version) AS n FROM nexus_version')
        if(replay.n===8)await script(readFileSync('migrations/009_event_replay.sql','utf8'))
        const [costs] = await q('SELECT max(version) AS n FROM nexus_version')
        if(costs.n===9)await script(readFileSync('migrations/010_cost_enforcement.sql','utf8'))
        const [otel] = await q('SELECT max(version) AS n FROM nexus_version')
        if(otel.n===10)await script(readFileSync('migrations/011_otel_export.sql','utf8'))
        const [knowledge] = await q('SELECT max(version) AS n FROM nexus_version')
        if(knowledge.n===11)await script(readFileSync('migrations/012_knowledge_versions.sql','utf8'))
        const [agentUsage] = await q('SELECT max(version) AS n FROM nexus_version')
        if(agentUsage.n===12)await script(readFileSync('migrations/013_agent_usage.sql','utf8'))
        const [receptionist] = await q('SELECT max(version) AS n FROM nexus_version')
        if(receptionist.n===13)await script(readFileSync('migrations/014_receptionist.sql','utf8'))
        const [automation] = await q('SELECT max(version) AS n FROM nexus_version')
        if(automation.n===14)await script(readFileSync('migrations/015_workflow_actions.sql','utf8'))
        const [runtime] = await q('SELECT max(version) AS n FROM nexus_version')
        if(runtime.n===15)await script(readFileSync('migrations/016_agent_runtime.sql','utf8'))
        const [authorization] = await q('SELECT max(version) AS n FROM nexus_version')
        if(authorization.n===16)await script(readFileSync('migrations/017_agent_authorization.sql','utf8'))
        const [revocation] = await q('SELECT max(version) AS n FROM nexus_version')
        if(revocation.n===17)await script(readFileSync('migrations/018_immutable_revocation.sql','utf8'))
        const [crmVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(crmVersion.n===18)await script(readFileSync('migrations/019_crm.sql','utf8'))
        const [marketingVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(marketingVersion.n===19)await script(readFileSync('migrations/020_marketing.sql','utf8'))
        const [customVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(customVersion.n===20)await script(readFileSync('migrations/021_custom_agents.sql','utf8'))
        const [mcpVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(mcpVersion.n===21)await script(readFileSync('migrations/022_mcp.sql','utf8'))
        const [batch8Version] = await q('SELECT max(version) AS n FROM nexus_version')
        if(batch8Version.n===22)await script(readFileSync('migrations/023_batch8.sql','utf8'))
        const [productionVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(productionVersion.n===23)await script(readFileSync('migrations/024_production.sql','utf8'))
        const [sessionVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(sessionVersion.n===24)await script(readFileSync('migrations/025_sessions.sql','utf8'))
        const [omegaVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(omegaVersion.n===25)await script(readFileSync('migrations/026_omega.sql','utf8'))
        const [contactVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(contactVersion.n===26)await script(readFileSync('migrations/027_contact_auth.sql','utf8'))
        const [passkeyLoginVersion] = await q('SELECT max(version) AS n FROM nexus_version')
        if(passkeyLoginVersion.n===27)await script(readFileSync('migrations/028_passkey_login.sql','utf8'))
        const [authRetirement]=await q('SELECT max(version) AS n FROM nexus_version')
        if(authRetirement.n===28)await script(readFileSync('migrations/029_auth_retirement.sql','utf8'))
        const [singularity]=await q('SELECT max(version) AS n FROM nexus_version')
        if(singularity.n===29)await script(readFileSync('migrations/030_singularity_analysis.sql','utf8'))
        const [branding]=await q('SELECT max(version) AS n FROM nexus_version')
        if(branding.n===30)await script(readFileSync('migrations/031_workspace_brand.sql','utf8'))
        const [memoryVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(memoryVersion.n===31)await script(readFileSync('migrations/032_live_memory.sql','utf8'))
        const [industryVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(industryVersion.n===32)await script(readFileSync('migrations/033_industry_operations.sql','utf8'))
        const [journeyVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(journeyVersion.n===33)await script(readFileSync('migrations/034_industry_journeys.sql','utf8'))
        const [studioVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(studioVersion.n===34)await script(readFileSync('migrations/035_creative_studio.sql','utf8'))
        const [synapseVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(synapseVersion.n===35)await script(readFileSync('migrations/036_search_index.sql','utf8'))
        const [lifecycleVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(lifecycleVersion.n===36)await script(readFileSync('migrations/037_memory_lifecycle.sql','utf8'))
        const [creativeCloudVersion]=await q('SELECT max(version) AS n FROM nexus_version')
        if(creativeCloudVersion.n===37)await script(readFileSync('migrations/038_creative_cloud.sql','utf8'))
        if(memoryVault){
          const [legacy]=await q('SELECT id FROM nexus_memories WHERE content_box IS NULL LIMIT 1')
          if(legacy){const [key]=await q('SELECT sentinel FROM key_check WHERE id');requireAccess(key&&memoryVault.open('config',key.sentinel)==='nexus','wrong_key');await encryptLegacyMemories(q,memoryVault)}
        }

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
  if(process.env.NEXUS_LOG_EVENTS==='1')console.log(JSON.stringify({event,account:uid,organization:office,success:ok,time:new Date().toISOString()}))
  await q('INSERT INTO security_events(uid,event,success,office) VALUES ($1,$2,$3,$4)', [
    uid,
    event,
    ok,
    office ?? null,
  ])
}
