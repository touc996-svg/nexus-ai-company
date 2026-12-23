import { aiConfig } from './ai.ts'
import { deliveryConfig } from './delivery.ts'
import { integrationConfig } from './integrations.ts'
import type { Identity } from './identity.ts'
export function config(env: NodeJS.ProcessEnv = process.env) {
  const live = env.NODE_ENV === 'production'
  const port = Number(env.PORT || 3000)
  const origin = env.NEXUS_ORIGIN || 'http://127.0.0.1:' + port
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    (!origin.startsWith('https://') &&
      origin !== 'http://127.0.0.1:' + port &&
      origin !== 'http://localhost:' + port)
  )
    throw Error('Invalid NEXUS_ORIGIN')
  const db = env.DATABASE_URL,
    redis = env.REDIS_URL,
    key = env.NEXUS_KEY
  if ((live || url.protocol === 'https:') && !(url.protocol === 'https:' && db && redis && key))
    throw Error('Hosted mode requires HTTPS, PostgreSQL, Redis and an encryption key')
  if (db && !key) throw Error('Set NEXUS_KEY for PostgreSQL')
  if (live) {
    const conn = new URL(db!)
    if (conn.searchParams.get('sslmode') !== 'verify-full' || !redis!.startsWith('rediss://'))
      throw Error('Production requires verified TLS to PostgreSQL and Redis')
  }
  let sso: Identity | undefined
  if (env.OIDC_ISSUER || env.OIDC_CLIENT_ID || env.OIDC_CLIENT_SECRET) {
    if (!env.OIDC_ISSUER?.startsWith('https://') || !env.OIDC_CLIENT_ID || !env.OIDC_CLIENT_SECRET)
      throw Error('Incomplete OpenID Connect configuration')
    sso = { issuer: env.OIDC_ISSUER, client: env.OIDC_CLIENT_ID, secret: env.OIDC_CLIENT_SECRET }
  }
  return {
    ai:aiConfig(env),delivery:deliveryConfig(origin,env),integrations:integrationConfig(env.INTEGRATIONS_JSON||'{}'),
    visionModel:env.NEXUS_VISION_MODEL || '',
    media:{whisperModel:env.NEXUS_WHISPER_MODEL,ffmpegPath:env.NEXUS_FFMPEG_PATH,whisperPath:env.NEXUS_WHISPER_PATH},
    voiceOffice:env.VOICE_OFFICE||'',
    workers:env.NODE_ENV!=='test'&&env.NEXUS_WORKERS!=='off',
    port,
    origin,
    db,
    redis,
    key,
    dir: env.NEXUS_DATA || '.nexus',
    secure: url.protocol === 'https:',
    sso,
  }
}
