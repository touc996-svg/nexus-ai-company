import * as oidc from 'openid-client'
import { digest, token, type Vault } from './security.ts'
import { type Store, requireAccess, audit } from './db.ts'
import { issue } from './accounts.ts'
export type Identity = { issuer: string; client: string; secret: string }
type Challenge = { state: string; nonce: string; verifier: string }

export function singleSignOn(
  db: Store,
  vault: Vault,
  origin: string,
  settings: Identity,
  options?: oidc.DiscoveryRequestOptions,
) {
  const redirect = origin + '/auth/callback'
  let config: oidc.Configuration | undefined
  const discover = async () =>
    (config ??= await oidc.discovery(
      new URL(settings.issuer),
      settings.client,
      settings.secret,
      undefined,
      options,
    ))
  return {
    async begin(now: number) {
      const client = await discover()
      const id = token()
      const c = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        verifier: oidc.randomPKCECodeVerifier(),
      }
      const url = oidc.buildAuthorizationUrl(client, {
        response_type: 'code',
        redirect_uri: redirect,
        scope: 'openid',
        state: c.state,
        nonce: c.nonce,
        code_challenge_method: 'S256',
        code_challenge: await oidc.calculatePKCECodeChallenge(c.verifier),
      })
      await db.tx(async (q) => {
        await q('DELETE FROM sso_flows WHERE expires<=$1', [now])
        await q('INSERT INTO sso_flows VALUES ($1,$2,$3)', [
          digest(id),
          vault.seal('flow:' + digest(id), c),
          now + 300000,
        ])
      })
      return { id, url: url.href }
    },
    async complete(now: number, flow: string, previous: string, callback: URL) {
      requireAccess(flow && callback.origin === origin && callback.pathname === '/auth/callback')
      const [row] = await db.tx((q) =>
        q('DELETE FROM sso_flows WHERE digest=$1 AND expires>$2 RETURNING sealed', [digest(flow), now]),
      )
      requireAccess(row, 'sso')
      const c = vault.open<Challenge>('flow:' + digest(flow), row.sealed)
      const client = await discover()
      const result = await oidc.authorizationCodeGrant(client, callback, {
        pkceCodeVerifier: c.verifier,
        expectedNonce: c.nonce,
        expectedState: c.state,
        idTokenExpected: true,
      })
      const claims = result.claims()
      requireAccess(claims?.sub && claims.iss === client.serverMetadata().issuer, 'sso')
      const key = digest(JSON.stringify([claims.iss, claims.sub]))
      // A provider identity never takes over a password account, even if email matches.
      const login = 'sso-' + key.slice(0, 24)
      return db.tx(async (q) => {
        const [u] = await q(
          'INSERT INTO people (login,display_box,oidc_id) VALUES($1,$2,$3) ON CONFLICT(oidc_id) DO UPDATE SET oidc_id=EXCLUDED.oidc_id RETURNING id',
          [login, vault.seal('name:' + login, 'Member ' + key.slice(0, 6)), key],
        )
        await audit(q, u.id, 'sso')
        return issue(q, u.id, previous, now)
      })
    },
  }
}
