import type { SQL, Store } from './db.ts'
import { requireAccess, audit, Problem, scope } from './db.ts'
import { token, digest, matches, passwordHash, type Vault } from './security.ts'
import { provider } from '../lib/hub.ts'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'

export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,47}$/)
const password = z.string().min(15).max(160)
export const accountInput = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('register'),
      login: username,
      password,
      name: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .regex(/^[^\x00-\x1f<>]+$/),
    })
    .strict(),
  z.object({ op: z.literal('login'), login: z.union([username,z.email().trim().toLowerCase().max(254)]), password: z.string().min(1).max(160), remember: z.boolean().optional() }).strict(),
  z.object({ op: z.literal('logout') }).strict(),
  z.object({op:z.literal('recover'),login:username,code:z.string().length(43),password}).strict(),
  z.object({op:z.literal('stepUp'),password:z.string().min(1).max(160)}).strict(),
  z.object({op:z.literal('devices')}).strict(),
  z.object({op:z.literal('revokeDevice'),id:z.string().regex(/^[a-f0-9-]{32,36}$/)}).strict(),
  z.object({ op: z.literal('join'), code: z.string().length(43) }).strict(),
  z
    .object({
      op: z.literal('invite'),
      login: username,
      role: z.enum(['customer', 'employee']),
      office: z.string().max(24),
    })
    .strict(),
  z
    .object({ op: z.literal('revoke'), uid: z.number().int().positive(), office: z.string().max(24) })
    .strict(),
])
type Input = z.infer<typeof accountInput>
export const lifetime = 8 * 3600_000
const idle = 30 * 60_000
export const rememberedLifetime = 30 * 24 * 3600_000
const rememberedIdle = 7 * 24 * 3600_000
export async function issue(q: SQL, uid: number, old: string, now: number, strong = false, remember = false, contactAuthenticated = false, deviceId = randomUUID()) {
  const id = token()
  await q('DELETE FROM sessions WHERE digest=$1 OR touched < CASE WHEN remembered THEN $4::bigint ELSE $2::bigint END OR issued < CASE WHEN remembered THEN $5::bigint ELSE $3::bigint END', [
    digest(old),
    now - idle,
    now - lifetime,
    now - rememberedIdle,
    now - rememberedLifetime,
  ])
  await q('INSERT INTO sessions(digest,uid,issued,touched,strong,stepup_at,remembered,contact_authenticated,device_id) VALUES($1,$2,$3,$3,$4,$5,$6,$7,$8)', [
    digest(id),
    uid,
    now,
    strong,
    strong?now:null,
    remember,
    contactAuthenticated,
    deviceId,
  ])
  return id
}
export async function authenticate(
  q: SQL,
  cookie: string,
  now: number,
  write = false,
  challenge = false,
) {
  const [user] = await q(
    `SELECT s.digest,s.issued,s.strong,s.stepup_at,s.remembered,s.contact_authenticated,s.device_id,p.id,p.login,p.protected_login,p.display_box,(p.password_hash IS NOT NULL) AS has_password,(p.oidc_id IS NOT NULL) AS has_sso FROM sessions s
 JOIN people p ON s.uid=p.id WHERE s.digest=$1 AND s.touched>CASE WHEN s.remembered THEN $4::bigint ELSE $2::bigint END AND s.issued>CASE WHEN s.remembered THEN $5::bigint ELSE $3::bigint END AND p.disabled=false
 ${write ? 'FOR UPDATE OF s' : 'FOR SHARE OF s'}`,
    [digest(cookie), now - idle, now - lifetime, now - rememberedIdle, now - rememberedLifetime],
  )
  requireAccess(user, 'signin', 401)
  if (user.protected_login&&!user.strong) requireAccess(challenge&&now-Number(user.issued)<600000,'verification_required',401)
  if (write) await q('UPDATE sessions SET touched=$1 WHERE digest=$2', [now, user.digest])
  return user
}
export function hasRecentStepUp(user:Record<string,unknown>,now:number){
  const latest=Math.max(Number(user.issued),Number(user.stepup_at||0))
  return user.strong===true&&Number.isFinite(latest)&&now-latest<600000
}
export async function membership(q: SQL, uid: number, office: string, strong: boolean) {
  requireAccess(strong && /^[a-z0-9-]{1,24}$/.test(office))
  const [m] = await q('SELECT role FROM members WHERE uid=$1 AND office=$2 AND active FOR SHARE', [
    uid,
    office,
  ])
  requireAccess(m)
  return m.role as 'manager' | 'employee'
}
export async function invite(
  q: SQL,
  office: string,
  role: 'manager' | 'employee' | 'customer',
  login: string,
  now: number,
  issuer?: number,
) {
  requireAccess(provider(office) && (!issuer || role !== 'manager'))
  const [target] = await q('SELECT id FROM people WHERE login=$1 AND disabled=false FOR UPDATE', [username.parse(login)])
  requireAccess(target && target.id !== issuer, 'recipient', 400)
  const code = token()
  await q('UPDATE invites SET used=$1 WHERE office=$2 AND recipient=$3 AND used IS NULL AND role=$4', [
    now,
    office,
    target.id,
    role,
  ])
  await q(
    'INSERT INTO invites(digest,office,role,recipient,issuer,expires) VALUES($1,$2,$3,$4,$5,$6)',
    [digest(code), office, role, target.id, issuer ?? null, now + 86400000],
  )
  await audit(q, issuer ?? null, 'invite.' + role, true, office)
  return code
}
export function accounts(db: Store, v: Vault) {
  async function info(cookie: string, now: number) {
    return db.tx(async (q) => {
      const u = await authenticate(q, cookie, now, true, true)
      if (u.protected_login && !u.strong) {
        await scope(q,u.id)
        const [credential]=await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1 LIMIT 1',[u.id])
        return { challenge: true,id:u.id,passkey:!!credential,contactChannel:(await q('SELECT channel FROM nexus_auth_contacts WHERE uid=$1',[u.id]))[0]?.channel||null }
      }
      const memberships = u.strong
        ? await q('SELECT role,office FROM members WHERE uid=$1 AND active ORDER BY office', [u.id])
        : []
      await scope(q,u.id)
      const [credential]=await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1 LIMIT 1',[u.id])
      return {
        id: u.id,
        passkey:!!credential,
        name: v.open('name:' + u.login, u.display_box),
        login: u.login,
        strong: u.strong,
        contactAuthenticated: u.contact_authenticated,
        passkeyBootstrap: u.has_sso&&!u.has_password&&!u.protected_login&&!credential&&now-Number(u.issued)<600000,
        passwordStepUp: u.has_password&&!u.protected_login&&!credential&&!(await q("SELECT 1 FROM nexus_auth_contacts WHERE uid=$1",[u.id])).length,
        contactChannel: (await q("SELECT channel FROM nexus_auth_contacts WHERE uid=$1",[u.id]))[0]?.channel || null,
        memberships,
      }
    })
  }
  async function passwordLogin(
    c: Extract<Input, { op: 'login' | 'register' }>,
    cookie: string,
    now: number,
  ) {
    if (c.op === 'register') {
      const hash = await passwordHash(c.password)
      return db.tx(async (q) => {
        const [p] = await q(
          'INSERT INTO people(login,display_box,password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
          [c.login, v.seal('name:' + c.login, c.name), hash],
        )
        requireAccess(p, 'unavailable_name', 409)
        await audit(q, p.id, 'register')
        return { cookie: await issue(q, p.id, cookie, now) }
      })
    }
    const [p] = await db.tx((q) => c.login.includes('@')?q('SELECT p.id,p.password_hash FROM nexus_auth_contacts c JOIN people p ON p.id=c.uid WHERE c.lookup=$1 AND p.disabled=false',[v.fingerprint('auth-contact:email',c.login)]):q('SELECT id,password_hash FROM people WHERE login=$1 AND disabled=false',[c.login]))
    const ok = await matches(c.password, p?.password_hash)
    if (!ok) {
      await db.tx((q) => audit(q, p?.id ?? null, 'login', false))
      throw new Problem(401, 'credentials')
    }
    return db.tx(async (q) => {
      const [current]=await q('SELECT id FROM people WHERE id=$1 AND password_hash=$2 AND disabled=false FOR UPDATE',[p.id,p.password_hash])
      requireAccess(current,'credentials',401)
      await audit(q, p.id, 'password')
      return { cookie: await issue(q, p.id, cookie, now, false, c.remember === true),remember:c.remember===true }
    })
  }
  async function act(
    c: Input,
    cookie: string,
    now: number,
    expected?: number,
  ): Promise<{ cookie?: string; body?: object; remember?: boolean }> {
    if (c.op === 'login' || c.op === 'register') return passwordLogin(c, cookie, now)
    if(c.op==='recover'){
      const hash=await passwordHash(c.password)
      return db.tx(async q=>{
        const [u]=await q('SELECT id FROM people WHERE login=$1 AND disabled=false FOR UPDATE',[c.login]);requireAccess(u,'recovery',401)
        const rows=await q('DELETE FROM recovery_codes WHERE uid=$1 AND digest=$2 AND (expires IS NULL OR expires>$3) RETURNING uid',[u.id,digest(c.code),now]);requireAccess(rows.length,'recovery',401)
        await scope(q,u.id)
        const alternate=(await q('SELECT 1 FROM nexus_auth_contacts WHERE uid=$1',[u.id])).length||(await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1',[u.id])).length
        // A saved, high-entropy independent recovery code permits migration of
        // unlinked legacy accounts. Linked accounts still require their existing factor.
        await q('UPDATE people SET password_hash=$1,protected_login=protected_login AND $3::boolean WHERE id=$2',[hash,u.id,!!alternate])
        await q('DELETE FROM sessions WHERE uid=$1',[u.id]);await q('DELETE FROM phone_sessions WHERE uid=$1',[u.id]);await q('DELETE FROM nexus_auth_challenges WHERE uid=$1',[u.id])
        await audit(q,u.id,'account.recovered');return {cookie:await issue(q,u.id,cookie,now)}
      })
    }
    if (c.op === 'logout') {
      await db.tx(async (q) => {
        const [s] = await q('DELETE FROM sessions WHERE digest=$1 RETURNING uid', [digest(cookie)])
        if (s) { await q('DELETE FROM phone_sessions WHERE uid=$1',[s.uid]); await audit(q, s.uid, 'logout') }
      })
      return { cookie: '' }
    }
    return db.tx(async (q) => {
      const u = await authenticate(q, cookie, now, true)
      requireAccess(u.id === expected, 'signin', 401)
      if(c.op==='devices'){
        const rows=await q('SELECT device_id,issued,touched,remembered,strong,contact_authenticated,digest FROM sessions WHERE uid=$1 ORDER BY touched DESC LIMIT 100',[u.id])
        return {body:{devices:rows.filter(x=>x.device_id).map(x=>({id:x.device_id,issued:Number(x.issued),lastSeen:Number(x.touched),remembered:x.remembered,current:x.digest===u.digest}))}}
      }
      if(c.op==='revokeDevice'){
        const [target]=await q('SELECT digest,strong FROM sessions WHERE uid=$1 AND device_id=$2 FOR UPDATE',[u.id,c.id])
        requireAccess(target,'device_missing',404)
        if(target.digest!==u.digest)requireAccess(hasRecentStepUp(u,now),'reauth',403)
        const [removed]=await q('DELETE FROM sessions WHERE uid=$1 AND device_id=$2 RETURNING digest',[u.id,c.id])
        requireAccess(removed,'device_missing',404)
        await audit(q,u.id,'session.revoked')
        return {body:{ok:true},...(removed.digest===u.digest?{cookie:''}:{})}
      }
      if(c.op==='stepUp'){
        await scope(q,u.id)
        const [p]=await q('SELECT password_hash,protected_login FROM people WHERE id=$1 AND disabled=false FOR UPDATE',[u.id])
        requireAccess(p&&await matches(c.password,p.password_hash),'credentials',401)
        // Password reauthentication is deliberately limited to accounts without
        // a previously enrolled independent factor. Never downgrade protected users.
        requireAccess(!p.protected_login&&!(await q('SELECT 1 FROM nexus_auth_contacts WHERE uid=$1',[u.id])).length&&!(await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1',[u.id])).length,'mfa_required',403)
        const id=token()
        await q('DELETE FROM sessions WHERE digest=$1',[u.digest])
        await q('INSERT INTO sessions(digest,uid,issued,touched,strong,stepup_at,remembered,contact_authenticated,device_id) VALUES($1,$2,$3,$4,true,$4,$5,$6,$7)',[digest(id),u.id,u.issued,now,u.remembered,u.contact_authenticated,u.device_id||randomUUID()])
        await audit(q,u.id,'auth.password_stepup')
        return {cookie:id,remember:u.remembered===true}
      }
      if (c.op === 'join') {
        const [i] = await q(
          'SELECT * FROM invites WHERE digest=$1 AND recipient=$2 AND used IS NULL AND expires>$3 FOR UPDATE',
          [digest(c.code), u.id, now],
        )
        requireAccess(i, 'invitation')
        if (i.issuer) requireAccess((await membership(q, i.issuer, i.office, true)) === 'manager')
        if (i.role === 'customer') {
          await q("SELECT set_config('nexus.uid',$1,true)", [String(u.id)])
          await q('INSERT INTO connections(office,uid) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
            i.office,
            u.id,
          ])
          await q('UPDATE people SET revision=revision+1 WHERE id=$1', [u.id])
        } else {
          requireAccess(u.strong, 'mfa_required')
          const rows = await q(
            `INSERT INTO members(office,uid,role) VALUES($1,$2,$3) ON CONFLICT(office,uid) DO UPDATE SET role=EXCLUDED.role,active=true WHERE NOT members.active RETURNING uid`,
            [i.office, u.id, i.role],
          )
          requireAccess(rows.length, 'already_member', 409)
          await q('UPDATE organizations SET revision=revision+1 WHERE id=$1', [i.office])
        }
        await q('UPDATE invites SET used=$1 WHERE digest=$2', [now, i.digest])
        await audit(q, u.id, 'join.' + i.role, true, i.office)
        return { body: { office: i.office, role: i.role } }
      }
      if(c.op==='invite'||c.op==='revoke')requireAccess(hasRecentStepUp(u,now),'reauth',403)
      requireAccess((await membership(q, u.id, c.office, u.strong)) === 'manager')
      if (c.op === 'invite')
        return { body: { code: await invite(q, c.office, c.role, c.login, now, u.id) } }
      await scope(q, u.id, c.office)
      await q('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [c.office])
      const [revoked] = await q(
        "UPDATE members SET active=false WHERE uid=$1 AND office=$2 AND role='employee' AND active RETURNING uid",
        [c.uid, c.office],
      )
      requireAccess(revoked)
      await q('UPDATE bookings SET assignee=NULL WHERE office=$1 AND assignee=$2', [c.office, c.uid])
      await q(
        "UPDATE invites SET used=$1 WHERE recipient=$2 AND office=$3 AND used IS NULL AND role='employee'",
        [now, c.uid, c.office],
      )
      await q('UPDATE organizations SET revision=revision+1 WHERE id=$1', [c.office])
      await audit(q, u.id, 'revoke.employee', true, c.office)
      await audit(q, c.uid, 'membership.removed', true, c.office)
      return {}
    })
  }
  return { info, act }
}
