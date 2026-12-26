import { Pool } from 'pg'
import { config } from '../backend/config.ts'
import { openStore } from '../backend/db.ts'
import { loadKey } from '../backend/security.ts'

let stage = 'configuration'

async function migrate() {
  const settings = config() // Keep normal production HTTPS and verified TLS requirements.
  stage = 'encryption-key-validation'
  loadKey(settings.dir,settings.key)
  stage = 'postgres-configuration'
  if (!settings.db) throw Error('Dedicated PostgreSQL database required')
  const pool = new Pool({connectionString:settings.db,max:1,connectionTimeoutMillis:10000})
  let client
  try {
    stage = 'postgres-connect'
    client = await pool.connect()
    stage = 'role-transaction'
    await client.query('BEGIN')
    stage = 'migration-lock'
    await client.query('SELECT pg_advisory_xact_lock(54472010)')
    stage = 'role-policy'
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
    stage = 'role-isolation-check'
    await client.query('SET LOCAL ROLE nexus_client')
    await client.query('RESET ROLE')
    stage = 'role-commit'
    await client.query('COMMIT')
  } catch(error) {
    if(client)await client.query('ROLLBACK').catch(()=>{})
    throw error
  } finally {
    client?.release()
    await pool.end()
  }
  stage = 'schema-upgrade-and-isolation-check'
  const store = await openStore(settings.db,settings.dir,true)
  stage = 'schema-store-close'
  await store.close()
  console.log('Nexus demo database migrated.')
}
migrate().catch(error=>{
  // Report only static diagnostics: never serialize Error, stack, env values or URLs.
  const code = (error as {code?:unknown})?.code
  const message = error instanceof Error ? error.message : ''
  const knownCodes = new Set([
    'ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENOTFOUND','EAI_AGAIN',
    'ERR_INVALID_URL','ERR_TLS_CERT_ALTNAME_INVALID','CERT_HAS_EXPIRED',
    'SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'ERR_CRYPTO_INVALID_KEYLEN','ENOENT','EACCES'
  ])
  let reason = 'unclassified'
  if (stage === 'configuration' && message === 'Production requires verified TLS to PostgreSQL and Redis') {
    let databaseTls = false
    try { databaseTls = new URL(process.env.DATABASE_URL || '').searchParams.get('sslmode') === 'verify-full' } catch {}
    const redisTls = !!process.env.REDIS_URL?.startsWith('rediss://')
    reason = !databaseTls && !redisTls ? 'postgres-and-redis-tls-required' :
      !databaseTls ? 'postgres-sslmode-verify-full-required' : 'redis-rediss-required'
  } else if (message === 'Hosted mode requires HTTPS, PostgreSQL, Redis and an encryption key') {
    reason = 'required-hosted-configuration-missing'
  } else if (message === 'NEXUS_KEY must be 32 bytes in hex') {
    reason = 'invalid-encryption-key-format'
  } else if (message === 'Invalid NEXUS_ORIGIN') {
    reason = 'invalid-origin'
  } else if (message === 'unsupported_schema' || message === 'unsafe_database_role') {
    reason = message
  } else if (/timeout|timed out/i.test(message)) {
    reason = 'timeout'
  } else if (/password must be a string|password must be a non-empty string/i.test(message)) {
    reason = 'postgres-password-missing'
  } else if (code === '28P01') {
    reason = 'postgres-authentication-failed'
  } else if (code === '42501') {
    reason = 'postgres-permission-denied'
  }
  const safeCode = typeof code === 'string' && (/^[A-Z0-9]{5}$/.test(code) || knownCodes.has(code)) ? code : 'none'
  console.error('Nexus Render migration failed.', JSON.stringify({stage, reason, code:safeCode}))
  process.exitCode=1
})
