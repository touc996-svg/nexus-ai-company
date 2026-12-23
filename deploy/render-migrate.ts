import { Pool } from 'pg'
import { config } from '../backend/config.ts'
import { openStore } from '../backend/db.ts'
import { loadKey } from '../backend/security.ts'

async function migrate() {
  const settings = config() // Keep normal production HTTPS and verified TLS requirements.
  loadKey(settings.dir,settings.key)
  if (!settings.db) throw Error('Dedicated PostgreSQL database required')
  const pool = new Pool({connectionString:settings.db,max:1,connectionTimeoutMillis:10000})
  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(54472010)')
    // Managed Postgres owners are not superusers. The normal application
    // migration creates the non-login RLS role; ensure its owner can SET ROLE.
    await client.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='nexus_client') THEN
        CREATE ROLE nexus_client NOLOGIN NOSUPERUSER NOBYPASSRLS;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='nexus_client' AND (rolsuper OR rolbypassrls OR rolcanlogin)) THEN
        RAISE EXCEPTION 'Unsafe nexus_client role';
      END IF;
      IF NOT pg_has_role(current_user,'nexus_client','SET') THEN
        EXECUTE format('GRANT nexus_client TO %I WITH SET TRUE',current_user);
      END IF;
    END $$`)
    await client.query('SET LOCAL ROLE nexus_client')
    await client.query('RESET ROLE')
    await client.query('COMMIT')
  } catch(error) {
    if(client)await client.query('ROLLBACK').catch(()=>{})
    throw error
  } finally {
    client?.release()
    await pool.end()
  }
  const store = await openStore(settings.db,settings.dir,true)
  await store.close()
  console.log('Nexus demo database migrated.')
}
migrate().catch(error=>{
  // Do not log connection strings or credentials.
  const code=(error as {code?:unknown})?.code
  console.error('Nexus Render migration failed. Check TLS URLs, database role permissions and environment secrets.',typeof code==='string'&&/^[A-Z0-9]{5}$/.test(code)?code:'')
  process.exitCode=1
})
