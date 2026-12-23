import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { authenticate, hasRecentStepUp } from './accounts.ts'
import { audit, requireAccess, scope, type Store } from './db.ts'
import { digest } from './security.ts'

const registrationResponse = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: z.string().min(1).max(8192),
    attestationObject: z.string().min(1).max(32768),
    transports: z.array(z.string().max(32)).max(8).optional(),
  }).passthrough(),
  clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
}).passthrough()
const authenticationResponse = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: z.string().min(1).max(8192),
    authenticatorData: z.string().min(1).max(8192),
    signature: z.string().min(1).max(8192),
    userHandle: z.string().max(2048).nullable().optional(),
  }).passthrough(),
  clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
}).passthrough()
const request = z.discriminatedUnion('op',[
  z.object({op:z.literal('registerOptions')}).strict(),
  z.object({op:z.literal('registerVerify'),response:registrationResponse}).strict(),
  z.object({op:z.literal('authenticateOptions')}).strict(),
  z.object({op:z.literal('authenticateVerify'),response:authenticationResponse}).strict(),
  z.object({op:z.literal('revoke'),credentialId:z.string().min(1).max(2048)}).strict(),
  z.object({op:z.literal('list')}).strict(),
])

export function passkeys(db:Store,origin:string){
  const url=new URL(origin)
  const rpID=url.hostname
  async function run(cookie:string,uid:number,now:number,input:unknown){
    const parsed=request.safeParse(input)
    requireAccess(parsed.success,'invalid',400)
    const operation=parsed.data
    return db.tx(async q=>{
      const user=await authenticate(q,cookie,now,true,true)
      requireAccess(user.id===uid,'signin',401)
      await scope(q,uid)
      if(operation.op==='list'){
        const entries=await q('SELECT credential_id,created_at,last_used FROM nexus_passkeys WHERE uid=$1 ORDER BY created_at',[uid])
        return {credentials:entries.map(entry=>({id:entry.credential_id.slice(0,12)+'…',credentialId:entry.credential_id,createdAt:entry.created_at,lastUsed:entry.last_used}))}
      }
      if(operation.op==='revoke'){
        requireAccess(hasRecentStepUp(user,now),'reauth',403)
        const removed=await q('DELETE FROM nexus_passkeys WHERE credential_id=$1 AND uid=$2 RETURNING credential_id',[operation.credentialId,uid])
        requireAccess(removed.length===1,'passkey_unknown',404)
        await audit(q,uid,'passkey.revoked')
        return {ok:true}
      }
      if(operation.op==='registerOptions'){
        requireAccess(user.strong&&user.otp_box&&now-Number(user.issued)<600000,'reauth',403)
        const registered=await q('SELECT credential_id,transports FROM nexus_passkeys WHERE uid=$1',[uid])
        const options=await generateRegistrationOptions({
          rpName:'NEXUS AI COMPANY',rpID,userName:user.login,userID:Buffer.from(String(uid)),
          userDisplayName:user.login,attestationType:'none',timeout:60000,
          authenticatorSelection:{residentKey:'preferred',userVerification:'required'},
          excludeCredentials:registered.map(item=>({id:item.credential_id,transports:JSON.parse(item.transports)})),
        })
        await q(`INSERT INTO nexus_passkey_challenges(session_digest,uid,purpose,challenge,expires)
          VALUES($1,$2,'register',$3,$4)
          ON CONFLICT(session_digest,purpose) DO UPDATE SET uid=EXCLUDED.uid,challenge=EXCLUDED.challenge,expires=EXCLUDED.expires`,
        [digest(cookie),uid,options.challenge,now+300000])
        return options
      }
      if(operation.op==='registerVerify'){
        requireAccess(user.strong&&user.otp_box&&now-Number(user.issued)<600000,'reauth',403)
        const [challenge]=await q(`SELECT challenge FROM nexus_passkey_challenges
          WHERE session_digest=$1 AND uid=$2 AND purpose='register' AND expires>$3 FOR UPDATE`,
        [digest(cookie),uid,now])
        requireAccess(challenge,'passkey_challenge',400)
        const verification=await verifyRegistrationResponse({
          response:operation.response as RegistrationResponseJSON,
          expectedChallenge:challenge.challenge,expectedOrigin:origin,expectedRPID:rpID,
          requireUserVerification:true,
        })
        requireAccess(verification.verified&&verification.registrationInfo,'passkey_invalid',400)
        const credential=verification.registrationInfo.credential
        await q(`INSERT INTO nexus_passkeys(credential_id,uid,public_key,counter,transports,created_at)
          VALUES($1,$2,$3,$4,$5,$6)`,
        [credential.id,uid,Buffer.from(credential.publicKey).toString('base64url'),credential.counter,
          JSON.stringify(credential.transports||[]),now])
        await q(`DELETE FROM nexus_passkey_challenges WHERE session_digest=$1 AND purpose='register'`,[digest(cookie)])
        return {ok:true}
      }
      if(operation.op==='authenticateOptions'){
        const credentials=await q('SELECT credential_id,transports FROM nexus_passkeys WHERE uid=$1',[uid])
        requireAccess(credentials.length>0,'passkey_missing',404)
        const options=await generateAuthenticationOptions({
          rpID,userVerification:'required',timeout:60000,
          allowCredentials:credentials.map(item=>({id:item.credential_id,transports:JSON.parse(item.transports)})),
        })
        await q(`INSERT INTO nexus_passkey_challenges(session_digest,uid,purpose,challenge,expires)
          VALUES($1,$2,'authenticate',$3,$4)
          ON CONFLICT(session_digest,purpose) DO UPDATE SET uid=EXCLUDED.uid,challenge=EXCLUDED.challenge,expires=EXCLUDED.expires`,
        [digest(cookie),uid,options.challenge,now+300000])
        return options
      }
      const [challenge]=await q(`SELECT challenge FROM nexus_passkey_challenges
        WHERE session_digest=$1 AND uid=$2 AND purpose='authenticate' AND expires>$3 FOR UPDATE`,
      [digest(cookie),uid,now])
      requireAccess(challenge,'passkey_challenge',400)
      const [stored]=await q(`SELECT credential_id,public_key,counter,transports FROM nexus_passkeys
        WHERE credential_id=$1 AND uid=$2 FOR UPDATE`,
      [operation.response.id,uid])
      requireAccess(stored,'passkey_unknown',401)
      const verification=await verifyAuthenticationResponse({
        response:operation.response as AuthenticationResponseJSON,
        expectedChallenge:challenge.challenge,expectedOrigin:origin,expectedRPID:rpID,
        requireUserVerification:true,
        credential:{
          id:stored.credential_id,publicKey:Buffer.from(stored.public_key,'base64url'),
          counter:Number(stored.counter),transports:JSON.parse(stored.transports),
        },
      })
      requireAccess(verification.verified,'passkey_invalid',401)
      await q('UPDATE nexus_passkeys SET counter=$1,last_used=$2 WHERE credential_id=$3 AND uid=$4',
        [verification.authenticationInfo.newCounter,now,stored.credential_id,uid])
      await q(`DELETE FROM nexus_passkey_challenges WHERE session_digest=$1 AND purpose='authenticate'`,[digest(cookie)])
      await q('UPDATE sessions SET strong=true,stepup_at=$1,touched=$1 WHERE digest=$2 AND uid=$3',[now,digest(cookie),uid])
      return {ok:true,verified:true}
    })
  }
  return run
}
