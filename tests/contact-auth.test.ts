import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import type {AIConfig} from '../backend/ai.ts'
import {once} from 'node:events'
import {readFileSync,readdirSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {contactAuth,contactAuthInput,normalizeAddress} from '../backend/contact-auth.ts'
import {accounts,authenticate,hasRecentStepUp,rememberedLifetime} from '../backend/accounts.ts'
import {openStore,scope,type Store} from '../backend/db.ts'
import {digest,matches,vault} from '../backend/security.ts'
import {rotateRecords} from '../backend/maintenance.ts'
import {config} from '../backend/config.ts'
import type {DeliveryConfig,Sender} from '../backend/delivery.ts'

const settings:DeliveryConfig={live:true,origin:'http://127.0.0.1:31960',emailKey:'fixture-only',emailFrom:'fixture@example.test',twilioSid:'fixture',twilioToken:'fixture',phone:'+12025550101'}
const password='long fixture password 123'
const newPassword='new fixture password 456'
function capture(){
 const records:{channel:string;address:string;code:string;id:string}[]=[]
 let fail=false
 const send:Sender=async(channel,address,text,id)=>{
  const code=/\b\d{6}\b/.exec(text)?.[0];assert.ok(code)
  records.push({channel,address:String(address),code,id})
  if(fail)throw Error('fixture delivery rejected')
  return 'fixture-accepted'
 }
 return {records,send,fail:()=>{fail=true}}
}
async function settled(db:Store,id:string){
 for(let i=0;i<100;i++){
  const [r]=await db.tx(q=>q('SELECT state FROM nexus_auth_challenges WHERE id=$1',[id]))
  if(r&&r.state!=='pending')return r.state
  await new Promise(resolve=>setTimeout(resolve,10))
 }
 throw Error('Fixture send did not settle')
}
function fixture(db:Store,box:ReturnType<typeof vault>,cap= capture()){
 const run=contactAuth(db,box,settings,cap.send)
 let now=Date.now()
 const req=(body:object,cookie='',uid=0)=>run(contactAuthInput.parse(body),cookie,uid,now)
 const begin=async(purpose:string,channel:string,address:string,csrf='',uid=0,extra:object={})=>{
  const r=await req({op:'start',purpose,channel,address,...extra},csrf,uid)
  const id=(r.body as any).id as string;await settled(db,id);return id
 }
 const finish=(purpose:string,channel:string,address:string,id:string,code:string,extra:object={},cookie='',uid=0)=>req({op:'finish',purpose,channel,address,id,code,...extra},cookie,uid)
 const code=(id:string)=>cap.records.find(r=>r.id===id)!.code
 return {req,begin,finish,code,cap,now:()=>now,advance:(ms:number)=>{now+=ms}}
}
test('email and SMS registration, canonical lookup, five-minute OTP expiry, single use, resend cooldown, attempts, and provider failure',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=fixture(db,box)
 try{
  const email='contact@example.test'
  assert.equal(normalizeAddress('email',' CONTACT@example.test '),email)
  assert.throws(()=>normalizeAddress('sms','5551234'),/invalid/)
  const id=await f.begin('register','email',email)
  assert.equal(f.cap.records.length,1)
  const repeated=await f.begin('register','email',email)
  assert.equal(repeated,id);assert.equal(f.cap.records.length,1)
  const code=f.code(id)
  const [stored]=await db.tx(q=>q('SELECT * FROM nexus_auth_challenges WHERE id=$1',[id]))
  assert.equal(stored.code_tag.length,64);assert.notEqual(stored.code_tag,code);assert.equal(Number(stored.expires)-Number(stored.issued),300000)
  assert.ok(!JSON.stringify(stored).includes(email))
  const invalid=code==='000000'?'111111':'000000'
  for(let i=0;i<5;i++)await assert.rejects(f.finish('register','email',email,id,invalid,{name:'Fixture',password}),/invalid_code/)
  await assert.rejects(f.finish('register','email',email,id,code,{name:'Fixture',password}),/invalid_code/)
  f.advance(60001)
  const next=await f.begin('register','email',email)
  const reg=await f.finish('register','email',email,next,f.code(next),{name:'Fixture',password,remember:true})
  assert.ok(reg.cookie);assert.equal(reg.remember,true)
  await assert.rejects(f.finish('register','email',email,next,f.code(next),{name:'Fixture',password}),/invalid_code/)
  const who=await accounts(db,box).info(reg.cookie!,f.now()) as any
  assert.equal(who.contactChannel,'email');assert.equal(who.strong,false);assert.deepEqual(who.memberships,[])
  const passwordLogin=await accounts(db,box).act({op:'login',login:email,password,remember:true},'',f.now())
  const logged=await accounts(db,box).info(passwordLogin.cookie!,f.now()) as any
  assert.equal(logged.id,who.id);assert.equal(logged.strong,false);assert.equal(passwordLogin.remember,true)
  await assert.rejects(accounts(db,box).act({op:'login',login:email,password:'incorrect'},'',f.now()),/credentials/)

  const [row]=await db.tx(q=>q('SELECT * FROM nexus_auth_contacts WHERE uid=$1',[who.id]))
  assert.notEqual(row.lookup,digest(email));assert.ok(!JSON.stringify(row).includes(email));assert.equal(box.open('auth-contact:'+who.id+':email',row.address_box),email)
  // Wrong-purpose code cannot be replayed as a recovery or registration proof.
  const phone='+12025550123',sms=await f.begin('register','sms',phone)
  await assert.rejects(f.finish('recover','sms',phone,sms,f.code(sms),{password:newPassword}),/invalid_code/)
  f.advance(300000)
  await assert.rejects(f.finish('register','sms',phone,sms,f.code(sms),{name:'Expired',password}),/invalid_code/)
  const sms2=await f.begin('register','sms',phone)
  const account=await f.finish('register','sms',phone,sms2,f.code(sms2),{name:'SMS user',password})
  assert.ok(account.cookie);assert.equal((await accounts(db,box).info(account.cookie!,f.now()) as any).contactChannel,'sms')
  const unknown=await f.begin('login','email','unknown@example.test')
  assert.ok(!f.cap.records.some(r=>r.id===unknown))
  // Suppressed registration and unknown login both produce the same shaped generic response.
  const denied=await f.req({op:'start',purpose:'register',channel:'email',address:email})
  assert.deepEqual(Object.keys(denied.body).sort(),['accepted','expiresIn','id','resendAfter'])
  await settled(db,(denied.body as any).id)
  f.cap.fail()
  const failed=await f.begin('register','email','failure@example.test')
  assert.equal(await settled(db,failed),'failed')
  await assert.rejects(f.finish('register','email','failure@example.test',failed,f.code(failed),{name:'No',password}),/invalid_code/)
  const off=contactAuth(db,box,{...settings,live:false},f.cap.send)
  await assert.rejects(off(contactAuthInput.parse({op:'start',purpose:'login',channel:'email',address:email}),'',0,f.now()),/delivery_unconfigured/)
 }finally{await db.close()}
})

test('contact sessions cannot access manager roles, strong step-up rotates, device ownership and recovery preserve MFA',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=fixture(db,box),a=accounts(db,box)
 try{
  const email='manager@example.test'
  const id=await f.begin('register','email',email)
  const reg=await f.finish('register','email',email,id,f.code(id),{name:'Manager',password,remember:true})
  let cookie=reg.cookie!,u=await a.info(cookie,f.now()) as any
  const uid=u.id as number
  await assert.rejects(a.act({op:'stepUp',password},cookie,f.now(),uid),/mfa_required/)
  f.advance(60001)
  const verify=await f.begin('stepup','email',email,cookie,uid,{password})
  cookie=(await f.finish('stepup','email',email,verify,f.code(verify),{},cookie,uid)).cookie!
  await db.tx(async q=>{await q("INSERT INTO organizations(id) VALUES('auth-fixture')");await q("INSERT INTO members(office,uid,role) VALUES('auth-fixture',$1,'manager')",[uid])})
  assert.equal((await a.info(cookie,f.now()) as any).memberships.length,1)
  f.advance(60001)
  const login=await f.begin('login','email',email)
  const weak=(await f.finish('login','email',email,login,f.code(login),{remember:true})).cookie!
  const personal=await a.info(weak,f.now()) as any
  assert.equal(personal.strong,false);assert.deepEqual(personal.memberships,[])
  assert.equal(await db.tx(async q=>hasRecentStepUp(await authenticate(q,weak,f.now()),f.now())),false)
  const devices=await a.act({op:'devices'},weak,f.now(),uid) as any
  assert.equal(devices.body.devices.length,2)
  const other=devices.body.devices.find((d:any)=>!d.current)
  await assert.rejects(a.act({op:'revokeDevice',id:other.id},weak,f.now(),uid),/reauth/)
  // An OTP session cannot claim another account's devices.
  await assert.rejects(a.act({op:'devices'},weak,f.now(),uid+1),/signin/)
  f.advance(60001)
  const step=await f.begin('stepup','email',email,weak,uid,{password})
  const stepped=await f.finish('stepup','email',email,step,f.code(step),{},weak,uid)
  assert.notEqual(stepped.cookie,weak)
  await assert.rejects(a.info(weak,f.now()),/signin/)
  assert.equal((await a.info(stepped.cookie!,f.now()) as any).memberships.length,1)
  await a.act({op:'revokeDevice',id:other.id},stepped.cookie!,f.now(),uid)
  await assert.rejects(a.info(cookie,f.now()),/signin/)
  // Password reset revokes all sessions without deleting strong factors or issuing an authenticated cookie.
  f.advance(60001)
  const recovery=await f.begin('recover','email',email)
  await assert.rejects(f.finish('recover','email',email,recovery,f.code(recovery),{password:newPassword}),/invalid_code/)
  const recoveryCode=randomBytes(32).toString('base64url')
  await db.tx(q=>q('INSERT INTO recovery_codes(uid,digest) VALUES($1,$2)',[uid,digest(recoveryCode)]))
  f.advance(3600001) // previous challenges exhausted the hourly send cap
  const independent=await f.begin('recover','email',email)
  const reset=await f.finish('recover','email',email,independent,f.code(independent),{password:newPassword,recoveryCode})
  assert.equal((await db.tx(q=>q('SELECT 1 FROM recovery_codes WHERE uid=$1',[uid]))).length,0)
  assert.equal(reset.cookie,'')
  await assert.rejects(a.info(stepped.cookie!,f.now()),/signin/)
  const [p]=await db.tx(q=>q('SELECT protected_login,password_hash FROM people WHERE id=$1',[uid]))
  assert.equal(p.protected_login,false);assert.ok(await matches(newPassword,p.password_hash))
  f.advance(60001)
  const again=await f.begin('login','email',email)
  const remembered=(await f.finish('login','email',email,again,f.code(again),{remember:true})).cookie!
  const born=f.now()
  for(let i=0;i<5;i++){f.advance(5*86400000);assert.equal((await a.info(remembered,f.now()) as any).id,uid)}
  f.advance(rememberedLifetime-(f.now()-born)+1)
  await assert.rejects(a.info(remembered,f.now()),/signin/)
 }finally{await db.close()}
})

test('existing password accounts link contact only with password; notification contacts cannot replace authentication contact; concurrent code consumption',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=fixture(db,box),a=accounts(db,box)
 try{
  const legacy=await a.act({op:'register',login:'legacy-link',name:'Legacy',password},'',f.now())
  const cookie=legacy.cookie!,u=await a.info(cookie,f.now()) as any,email='legacy@example.test'
  await assert.rejects(f.req({op:'start',purpose:'bind',channel:'email',address:email,password:'wrong'},cookie,u.id),/credentials/)
  await assert.rejects(f.req({op:'start',purpose:'bind',channel:'email',address:email,password},cookie,u.id+1),/signin/)
  const id=await f.begin('bind','email',email,cookie,u.id,{password})
  const body={password}
  const race=await Promise.allSettled([f.finish('bind','email',email,id,f.code(id),body,cookie,u.id),f.finish('bind','email',email,id,f.code(id),body,cookie,u.id)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  const replacement=await f.begin('bind','sms','+12025550124',cookie,u.id,{password})
  assert.equal(await settled(db,replacement),'failed')
  // A mutable contact used by notification delivery is not consulted by auth.
  const other='not-auth@example.test'
  await db.tx(async q=>{await scope(q,u.id);await q("INSERT INTO contacts(uid,channel,verified,consent,payload,address_hash) VALUES($1,'email',true,true,$2,$3)",[u.id,box.seal('contact:'+u.id+':email',{address:other}),digest(other)])})
  const invalid=await f.begin('recover','email',other)
  assert.equal(await settled(db,invalid),'failed')
  assert.equal(f.cap.records.filter(r=>r.address===other).length,0)
  const [saved]=await db.tx(q=>q('SELECT channel,lookup FROM nexus_auth_contacts WHERE uid=$1',[u.id]))
  assert.equal(saved.channel,'email');assert.equal(saved.lookup,box.fingerprint('auth-contact:email',email))
 }finally{await db.close()}
})

test('027 incremental migration preserves existing 025 remembered sessions, rotates verified contact ciphertext and keyed lookup, invalidates pending codes',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32)),email='rotate@example.test',now=Date.now()
 try{
  await db.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<27).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
  await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('old-session',$1,'fixture')",[old.seal('name:old-session','Old')])
  await db.query("INSERT INTO sessions(digest,uid,issued,touched,strong,remembered) VALUES('old-session',1,$1,$1,true,true)",[now])
  await db.exec(readFileSync('migrations/027_contact_auth.sql','utf8'))
  const [session]=(await db.query<any>('SELECT remembered,contact_authenticated,device_id FROM sessions')).rows
  assert.equal(session.remembered,true);assert.equal(session.contact_authenticated,false);assert.ok(session.device_id)
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,27)
  const lookup=old.fingerprint('auth-contact:email',email)
  await db.query("INSERT INTO nexus_auth_contacts VALUES(1,'email',$1,$2,$3)",[lookup,old.seal('auth-contact:1:email',email),now])
  await db.query("INSERT INTO nexus_auth_challenges(lookup,id,purpose,channel,uid,code_tag,issued,expires,window_start,send_count,state) VALUES($1,'fixture','login','email',1,$2,$3::bigint,$3::bigint+300000,$3::bigint,1,'sent')",[lookup,old.fingerprint('auth-code:fixture','123456'),now])
  await db.transaction(tx=>rotateRecords(async(sql,args)=>(await tx.query<any>(sql,args)).rows,old,next))
  const [contact]=(await db.query<any>('SELECT lookup,address_box FROM nexus_auth_contacts')).rows
  assert.equal(contact.lookup,next.fingerprint('auth-contact:email',email))
  assert.equal(next.open('auth-contact:1:email',contact.address_box),email);assert.throws(()=>old.open('auth-contact:1:email',contact.address_box))
  assert.equal((await db.query<any>('SELECT count(*)::int AS n FROM nexus_auth_challenges')).rows[0].n,0)
 }finally{await db.close()}
})

test('HTTP contact OTP path checks origin, delivers through injected provider fixture, never returns code and sets bounded HttpOnly cookie',async()=>{
 process.env.NODE_ENV='test'
 const {application}=await import('../server.ts')
 const opts=config({NODE_ENV:'test',NEXUS_DATA:':memory:',NEXUS_KEY:randomBytes(32).toString('hex'),PORT:'31960'})
 opts.delivery=settings
 const cap=capture(),app=await application(opts,Date.now,cap.send)
 app.server.listen(opts.port,'127.0.0.1');await once(app.server,'listening')
 const post=(body:object,origin=opts.origin)=>fetch(opts.origin+'/api/contact-auth',{method:'POST',headers:{origin,'Content-Type':'application/json','X-Nexus':'hub'},body:JSON.stringify(body)})
 try{
  const start={op:'start',purpose:'register',channel:'email',address:'http@example.test'}
  assert.equal((await post(start,'https://bad.example')).status,403)
  const response=await post(start);assert.equal(response.status,200)
  const body=await response.json() as any;assert.deepEqual(Object.keys(body).sort(),['accepted','expiresIn','id','resendAfter'])
  await settled(app.db,body.id)
  const submitted=await post({...start,op:'finish',id:body.id,code:cap.records[0].code,name:'HTTP user',password,remember:true})
  assert.equal(submitted.status,200);assert.deepEqual(await submitted.json(),{ok:true})
  assert.match(submitted.headers.get('set-cookie')!,/HttpOnly; SameSite=Lax; Max-Age=2592000/)
  const session=await fetch(opts.origin+'/api/session',{headers:{cookie:submitted.headers.get('set-cookie')!.split(';')[0]}})
  assert.equal((await session.json() as any).user.contactChannel,'email')
  // Server-rendered bundle contains actual UI, never fixture OTPs.
  const bundle=await (await fetch(opts.origin+'/main.js')).text()
  assert.match(bundle,/Sign in with verified contact code/);assert.match(bundle,/Manage signed-in devices/)
 }finally{await app.close()}
})

test('verified contact plus password enables manager onboarding without TOTP; stale enrollment asks for password and uses a fresh challenge',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=fixture(db,box),a=accounts(db,box)
 try{
  const email='manager-no-totp@example.test',id=await f.begin('register','email',email)
  const reg=await f.finish('register','email',email,id,f.code(id),{name:'No TOTP',password})
  const cookie=reg.cookie!,u=await a.info(cookie,f.now()) as any
  f.advance(60001)
  await assert.rejects(f.req({op:'start',purpose:'stepup',channel:'email',address:email,password:'wrong'},cookie,u.id),/credentials/)
  const challenge=await f.begin('stepup','email',email,cookie,u.id,{password})
  const good=await f.finish('stepup','email',email,challenge,f.code(challenge),{},cookie,u.id)
  assert.notEqual(good.cookie,cookie);await assert.rejects(a.info(cookie,f.now()),/signin/)
  assert.equal((await a.info(good.cookie!,f.now()) as any).strong,true)
  await db.tx(async q=>{const p=await authenticate(q,good.cookie!,f.now());assert.equal(hasRecentStepUp(p,f.now()),true);await q("INSERT INTO organizations(id) VALUES('contact-manager')");await q("INSERT INTO members(office,uid,role) VALUES('contact-manager',$1,'manager')",[u.id])})
  assert.equal((await a.info(good.cookie!,f.now()) as any).memberships.length,1)
  f.advance(60001)
  const recovery=await f.begin('recover','email',email)
  await assert.rejects(f.finish('recover','email',email,recovery,f.code(recovery),{password:newPassword}),/invalid_code/)
  f.advance(610000)
  await assert.rejects(a.act({op:'stepUp',password:'wrong'},good.cookie!,f.now(),u.id),/credentials/)
  await assert.rejects(a.act({op:'stepUp',password},good.cookie!,f.now(),u.id),/mfa_required/)
  const alternative=await f.begin('stepup','email',email,good.cookie!,u.id,{password})
  const migrated=await f.finish('stepup','email',email,alternative,f.code(alternative),{},good.cookie!,u.id)
  assert.equal((await a.info(migrated.cookie!,f.now()) as any).strong,true)
  await assert.rejects(a.info(good.cookie!,f.now()),/signin/)
 }finally{await db.close()}
})

test('Resend delivery adapter uses configured sender and secret via HTTP, rejects provider errors',async()=>{
 const {deliveryConfig,sender}=await import('../backend/delivery.ts')
 const c=deliveryConfig('http://localhost:3000',{NODE_ENV:'test',NEXUS_DELIVERY:'live',RESEND_API_KEY:'fixture-secret'})
 assert.equal(c.emailFrom,'onboarding@resend.dev')
 const configured=deliveryConfig('https://example.test',{NODE_ENV:'production',NEXUS_DELIVERY:'live',RESEND_API_KEY:'fixture-secret',EMAIL_FROM:'Nexus <auth@example.test>'})
 assert.equal(configured.emailFrom,'Nexus <auth@example.test>')
 let seen=0
 const transport:typeof fetch=async(url,opts)=>{
  seen++;assert.equal(url,'https://api.resend.com/emails')
  const headers=new Headers(opts?.headers);assert.equal(headers.get('authorization'),'Bearer fixture-secret');assert.equal(headers.get('idempotency-key'),'fixture-id')
  const data=JSON.parse(String(opts?.body));assert.equal(data.from,c.emailFrom);assert.deepEqual(data.to,['fixture@example.test']);assert.match(data.text,/verification code/)
  return new Response(JSON.stringify({id:'provider-receipt'}),{status:200})
 }
 assert.equal(await sender(c,transport)('email','fixture@example.test','Your verification code is fixture','fixture-id'),'provider-receipt');assert.equal(seen,1)
 await assert.rejects(sender(c,async()=>new Response('{}',{status:403}))('email','fixture@example.test','Fixture','fixture-id'),/provider_403/)
})

test('existing TOTP manager can sign in with verified email and password, expire step-up, and resume persistent agent execution without TOTP',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=fixture(db,box),a=accounts(db,box)
 let calls=0
 const provider=createServer((_req,res)=>{calls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:{content:JSON.stringify({answer:'Verified fixture',citations:[],handoff:false})},prompt_eval_count:8,eval_count:4}))})
 provider.listen(0,'127.0.0.1');await once(provider,'listening')
 const addr=provider.address();assert.ok(addr&&typeof addr!=='string')
 const settings:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:'+addr.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 try{
  const email='migration@example.test'
  const legacy=await a.act({op:'register',login:'migrating-manager',name:'Manager',password},'',f.now())
  const uid=(await a.info(legacy.cookie!,f.now()) as any).id
  const enrolled=await a.act({op:'stepUp',password},legacy.cookie!,f.now(),uid)
  const bind=await f.begin('bind','email',email,enrolled.cookie!,uid,{password})
  await f.finish('bind','email',email,bind,f.code(bind),{},enrolled.cookie!,uid)
  await db.tx(q=>q('UPDATE people SET protected_login=true,retired_factor_box=$1 WHERE id=$2',[box.seal('otp:'+uid,'retired-fixture'),uid]))
  const passwordOnly=await a.act({op:'login',login:'migrating-manager',password},'',f.now())
  assert.equal((await a.info(passwordOnly.cookie!,f.now()) as any).challenge,true)
  await assert.rejects(db.tx(q=>authenticate(q,passwordOnly.cookie!,f.now())),/verification_required/)
  await db.tx(async q=>{await q("INSERT INTO organizations(id) VALUES('auth-run'),('auth-other')");await q("INSERT INTO members(office,uid,role) VALUES('auth-run',$1,'manager')",[uid])})
  f.advance(60001)
  const login=await f.begin('login','email',email)
  const wrong=await f.finish('login','email',email,login,f.code(login),{password:'incorrect'}).catch(e=>e)
  assert.match(wrong.message,/invalid_code/)
  f.advance(60001)
  const good=await f.begin('login','email',email)
  let cookie=(await f.finish('login','email',email,good,f.code(good),{password,remember:true})).cookie!
  assert.equal((await a.info(cookie,f.now()) as any).strong,true)
  await assert.rejects(f.finish('login','email',email,good,f.code(good),{password}),/invalid_code/)
  const born=(await db.tx(q=>authenticate(q,cookie,f.now()))).issued
  const api=createBatch8(db,box,settings)
  const call=(input:object)=>api(cookie,uid,'auth-run',f.now(),input)
  const conf={name:'Auth fixture',instructions:'Review evidence',responsibilities:'Review',provider:'ollama',model:'fixture',knowledgeSources:[],mcpTools:[],usageLimit:2,costLimitUsd:0,maxTokens:128,timeoutMs:10000}
  const draft=await call({op:'save',config:conf})
  await call({op:'publish',id:draft.id,versionId:draft.versionId});await call({op:'enable',id:draft.id,enabled:true})
  f.advance(600001)
  const run={op:'run',id:draft.id,message:'Review',messageId:randomUUID()}
  await assert.rejects(call(run),/reauth/)
  assert.equal(calls,0);assert.equal((await call({op:'list'})).runs.length,0)
  const wrongAddress=await f.begin('stepup','email','unverified@example.test',cookie,uid,{password})
  assert.equal(await settled(db,wrongAddress),'failed')
  const step=await f.begin('stepup','email',email,cookie,uid,{password})
  const old=cookie
  cookie=(await f.finish('stepup','email',email,step,f.code(step),{},cookie,uid)).cookie!
  assert.notEqual(cookie,old);await assert.rejects(a.info(old,f.now()),/signin/)
  assert.equal(String((await db.tx(q=>authenticate(q,cookie,f.now()))).issued),String(born))
  await assert.rejects(api(cookie,uid,'auth-other',f.now(),{op:'list'}),/forbidden|manager_required/)
  await call(run);await runBatch8Worker(db,box,settings)
  assert.equal((await call({op:'list'})).runs[0].status.state,'completed')
  assert.equal(calls,1)
 }finally{provider.close();provider.closeAllConnections();await db.close()}
})
