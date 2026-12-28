import {randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {authenticate,hasRecentStepUp,issue} from './accounts.ts'
import {audit,Problem,requireAccess,type Store,type SQL} from './db.ts'
import {authDeliveryEnabled,sender,type DeliveryConfig,type Sender} from './delivery.ts'
import {digest,matches,passwordHash,type Vault} from './security.ts'

const channel=z.enum(['email','sms'])
const intent=z.enum(['register','login','recover','bind','stepup'])
const address=z.string().trim().min(3).max(254)
const password=z.string().min(15).max(160)
const start=z.object({op:z.literal('start'),purpose:intent,channel,address,password:z.string().min(1).max(160).optional()}).strict()
const finish=z.object({op:z.literal('finish'),purpose:intent,channel,address,id:z.uuid(),code:z.string().regex(/^\d{6}$/),password:z.string().min(1).max(160).optional(),recoveryCode:z.string().length(43).optional(),name:z.string().trim().min(1).max(60).regex(/^[^\x00-\x1f<>]+$/).optional(),remember:z.boolean().optional()}).strict()
export const contactAuthInput=z.discriminatedUnion('op',[start,finish])
type Input=z.infer<typeof contactAuthInput>
export function normalizeAddress(kind:'email'|'sms',value:string){
 const result=value.trim()
 if(kind==='sms'){requireAccess(/^\+[1-9]\d{7,14}$/.test(result),'invalid',400);return result}
 const lower=result.toLowerCase()
 requireAccess(z.email().safeParse(lower).success&&lower.length<=254,'invalid',400)
 return lower
}
const equal=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const fiveMinutes=300000, hour=3600000, cooldown=60000
type Result={body:object;cookie?:string;remember?:boolean}
export function contactAuth(db:Store,box:Vault,settings:DeliveryConfig,send:Sender=sender(settings,fetch,true)){
 // Keep in-flight sends bounded even in local mode; each challenge is otherwise
 // durable. Never resend uncertain provider calls automatically.
 let active=0
 const dispatch=async(kind:'email'|'sms',destination:string,lookup:string,id:string,code:string)=>{
  active++
  let state='failed'
  try{
   const receipt=await send(kind,destination,'Your Nexus account verification code is '+code+'. It expires in five minutes. Never share this code.',id)
   if(typeof receipt==='string'&&receipt.length>0)state='sent'
  }catch{/* Provider errors may contain destinations or secrets; never log them. */}
  try{await db.tx(async q=>{await q("UPDATE nexus_auth_challenges SET state=$1 WHERE lookup=$2 AND id=$3 AND state='pending'",[state,lookup,id]);await audit(q,null,state==='sent'?'auth.delivery_accepted':'auth.delivery_failed',state==='sent')})}catch{/* no retry after an uncertain send */}finally{active--}
 }
 async function bindPrincipal(q:SQL,cookie:string,uid:number,now:number,password?:string){
  const u=await authenticate(q,cookie,now,true)
  requireAccess(u.id===uid,'signin',401)
  // Linking an identity is not the same as changing notification preferences.
  // It requires the current password AND recent MFA whenever MFA is enrolled.
  await q("SELECT set_config('nexus.uid',$1,true)",[String(uid)])
  const [passkey]=await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1 LIMIT 1',[uid])
  if(u.protected_login||passkey)requireAccess(hasRecentStepUp(u,now),'reauth',403)
  else requireAccess(now-Number(u.issued)<600000,'reauth',403)
  if(password!==undefined){
   const [p]=await q('SELECT password_hash FROM people WHERE id=$1',[uid])
   requireAccess(await matches(password,p?.password_hash),'credentials',401)
  }
  return u
 }
 return async function run(c:Input,cookie:string,uid:number,now:number):Promise<Result>{
  const destination=normalizeAddress(c.channel,c.address)
  const lookup=box.fingerprint('auth-contact:'+c.channel,destination)
  if(c.op==='start'){
   requireAccess(authDeliveryEnabled(settings,c.channel),'delivery_unconfigured',503)
   const id=randomUUID(),code=String(randomInt(0,1000000)).padStart(6,'0'),codeTag=box.fingerprint('auth-code:'+id,code)
   const prepared=await db.tx(async q=>{
    // Retain the hour-long throttle even after use/expiry, and bound stale storage.
    await q('DELETE FROM nexus_auth_challenges WHERE window_start<$1',[now-hour])
    let principal:number|null=null,sessionDigest:string|null=null
    if(c.purpose==='stepup'){
     const u=await authenticate(q,cookie,now,true,true)
     requireAccess(u.id===uid&&c.password,'signin',401)
     const [p]=await q('SELECT password_hash FROM people WHERE id=$1',[uid])
     requireAccess(await matches(c.password,p?.password_hash),'credentials',401)
     principal=uid;sessionDigest=u.digest
    }
    if(c.purpose==='bind'){
     requireAccess(c.password,'credentials',401)
     const u=await bindPrincipal(q,cookie,uid,now,c.password)
     principal=uid;sessionDigest=u.digest
    }
    const [existing]=await q('SELECT c.uid,p.disabled,p.password_hash FROM nexus_auth_contacts c JOIN people p ON p.id=c.uid WHERE c.lookup=$1',[lookup])
    let eligible=false
    if(c.purpose==='register')eligible=!existing
    else if(c.purpose==='bind'){
     const [bound]=await q('SELECT uid FROM nexus_auth_contacts WHERE uid=$1',[uid])
     eligible=!existing&&!bound
    }else if(c.purpose==='stepup'){
     eligible=!!existing&&!existing.disabled&&Number(existing.uid)===uid
    }else{
     eligible=!!existing&&!existing.disabled&&(c.purpose!=='recover'||!!existing.password_hash)
     principal=eligible?Number(existing.uid):null
    }
    const [record]=await q(`INSERT INTO nexus_auth_challenges(lookup,id,purpose,channel,uid,session_digest,code_tag,issued,expires,window_start,send_count,state)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,1,$10)
     ON CONFLICT(lookup) DO UPDATE SET id=EXCLUDED.id,purpose=EXCLUDED.purpose,channel=EXCLUDED.channel,uid=EXCLUDED.uid,
      session_digest=EXCLUDED.session_digest,code_tag=EXCLUDED.code_tag,issued=EXCLUDED.issued,expires=EXCLUDED.expires,attempts=0,
      window_start=CASE WHEN nexus_auth_challenges.window_start<=$8-$11 THEN $8 ELSE nexus_auth_challenges.window_start END,
      send_count=CASE WHEN nexus_auth_challenges.window_start<=$8-$11 THEN 1 ELSE nexus_auth_challenges.send_count+1 END,state=EXCLUDED.state
     WHERE nexus_auth_challenges.issued<=$8-$12 AND (nexus_auth_challenges.window_start<=$8-$11 OR nexus_auth_challenges.send_count<5)
     RETURNING id`,[lookup,id,c.purpose,c.channel,principal,sessionDigest,codeTag,now,now+fiveMinutes,eligible&&active<8?'pending':'failed',hour,cooldown])
    if(!record){
     const [old]=await q('SELECT id,purpose,session_digest FROM nexus_auth_challenges WHERE lookup=$1',[lookup])
     return {id:old?.purpose===c.purpose&&old?.session_digest===sessionDigest?old.id:id,send:false}
    }
    return {id,send:eligible&&active<8}
   })
   // No result differentiates unknown accounts, throttling or provider rejection.
   // The code is not returned, logged, persisted in plaintext or kept in an outbox.
   if(prepared.send)void dispatch(c.channel,destination,lookup,id,code)
   return {body:{accepted:true,id:prepared.id,expiresIn:300,resendAfter:60}}
  }
  if(c.purpose==='register')requireAccess(c.password&&password.safeParse(c.password).success&&c.name,'invalid',400)
  if(c.purpose==='recover')requireAccess(c.password&&password.safeParse(c.password).success,'invalid',400)
  const result=await db.tx(async q=>{
   const [r]=await q('SELECT * FROM nexus_auth_challenges WHERE lookup=$1 AND id=$2 FOR UPDATE',[lookup,c.id])
   if(!r||r.purpose!==c.purpose||r.channel!==c.channel||r.state!=='sent'||Number(r.expires)<=now||r.attempts>=5)return null
   if(c.purpose==='stepup'){
    const u=await authenticate(q,cookie,now,true,true)
    if(u.id!==uid||Number(r.uid)!==uid||r.session_digest!==u.digest)return null
   }
   if(c.purpose==='bind'){
    const u=await bindPrincipal(q,cookie,uid,now)
    if(r.uid!==uid||r.session_digest!==u.digest)return null
   }
   if(!equal(r.code_tag,box.fingerprint('auth-code:'+r.id,c.code))){
    await q('UPDATE nexus_auth_challenges SET attempts=attempts+1 WHERE lookup=$1',[lookup])
    await audit(q,r.uid,'auth.code_rejected',false)
    return null
   }
   // Successful codes are consumed even if the verified contact is no longer eligible.
   await q("UPDATE nexus_auth_challenges SET state='used' WHERE lookup=$1",[lookup])
   const [contact]=await q('SELECT uid FROM nexus_auth_contacts WHERE lookup=$1',[lookup])
   if(c.purpose==='register'){
    if(contact)return null
    const login='contact-'+randomBytes(16).toString('hex')
    const [p]=await q('INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,$3) RETURNING id',[login,box.seal('name:'+login,c.name),await passwordHash(c.password!)])
    await q('INSERT INTO nexus_auth_contacts(uid,channel,lookup,address_box,verified_at) VALUES($1,$2,$3,$4,$5)',[p.id,c.channel,lookup,box.seal('auth-contact:'+p.id+':'+c.channel,destination),now])
    await audit(q,p.id,'auth.contact_registered')
    return {body:{ok:true},cookie:await issue(q,p.id,cookie,now,false,c.remember===true,true),remember:c.remember===true}
   }
   if(c.purpose==='bind'){
    const [p]=await q('SELECT id FROM people WHERE id=$1 AND disabled=false FOR UPDATE',[uid])
    if(!p||contact||(await q('SELECT uid FROM nexus_auth_contacts WHERE uid=$1',[uid])).length)return null
    const [bound]=await q('INSERT INTO nexus_auth_contacts(uid,channel,lookup,address_box,verified_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING uid',[uid,c.channel,lookup,box.seal('auth-contact:'+uid+':'+c.channel,destination),now])
    if(!bound)return null
    await audit(q,uid,'auth.contact_bound')
    return {body:{ok:true}}
   }
   if(!contact||contact.uid!==r.uid)return null
   const [p]=await q('SELECT id,password_hash,protected_login FROM people WHERE id=$1 AND disabled=false FOR UPDATE',[contact.uid])
   if(!p)return null
   if(c.purpose==='stepup'){
    const u=await authenticate(q,cookie,now,true,true)
    if(u.id!==uid||!p.password_hash)return null
    const fresh=randomBytes(32).toString('base64url')
    await q('DELETE FROM sessions WHERE digest=$1',[u.digest])
    await q('INSERT INTO sessions(digest,uid,issued,touched,strong,stepup_at,remembered,contact_authenticated,device_id) VALUES($1,$2,$3,$4,true,$4,$5,true,$6)',[digest(fresh),uid,u.issued,now,u.remembered,u.device_id||randomUUID()])
    await audit(q,uid,'auth.password_contact_stepup')
    return {body:{ok:true},cookie:fresh,remember:u.remembered===true}
   }
   if(c.purpose==='recover'){
    if(!p.password_hash)return null
    // Resetting the password via the same channel used for MFA would collapse
    // both factors. Require independently issued, single-use recovery proof
    // for team members and accounts with an enrolled security factor.
    await q("SELECT set_config('nexus.uid',$1,true)",[String(p.id)])
    const [passkey]=await q('SELECT 1 FROM nexus_passkeys WHERE uid=$1 LIMIT 1',[p.id])
    const [member]=await q('SELECT 1 FROM members WHERE uid=$1 AND active LIMIT 1',[p.id])
    if(p.protected_login||passkey||member){
     if(!c.recoveryCode)return null
     const [consumed]=await q('DELETE FROM recovery_codes WHERE uid=$1 AND digest=$2 AND (expires IS NULL OR expires>$3) RETURNING uid',[p.id,digest(c.recoveryCode),now])
     if(!consumed)return null
    }
    await q('UPDATE people SET password_hash=$1 WHERE id=$2',[await passwordHash(c.password!),p.id])
    await q('DELETE FROM sessions WHERE uid=$1',[p.id]);await q('DELETE FROM phone_sessions WHERE uid=$1',[p.id])
    await q("UPDATE nexus_auth_challenges SET state='used' WHERE uid=$1",[p.id])
    await audit(q,p.id,'auth.contact_recovered')
    // Never clear passkeys or mint a strong session during recovery.
    return {body:{ok:true},cookie:''}
   }
   // Legacy OTP-only sign-in remains personal-only. A password presented
   // alongside the verified code establishes independent administrative proof.
   const strong=c.password!==undefined
   if(p.protected_login&&!strong)return null
   if(strong&&(!p.password_hash||!await matches(c.password!,p.password_hash)))return null
   await audit(q,p.id,strong?'auth.password_contact_login':'auth.contact_login')
   return {body:{ok:true},cookie:await issue(q,p.id,cookie,now,strong,c.remember===true,true),remember:c.remember===true}
  })
  if(!result)throw new Problem(401,'invalid_code')
  return result
 }
}
