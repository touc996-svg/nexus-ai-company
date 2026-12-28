import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,readdirSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {openStore} from '../backend/db.ts'
import {accounts,authenticate,hasRecentStepUp} from '../backend/accounts.ts'
import {digest,passwordHash,vault} from '../backend/security.ts'
import {authDeliveryEnabled,deliveryConfig,sender} from '../backend/delivery.ts'

test('029 migrates existing protected records without old codes and requires independent recovery instead of a password downgrade',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nexus-auth-migration-')),box=vault(randomBytes(32)),now=Date.now()
 const oldPassword='existing password fixture'
 let old:PGlite|undefined,db:Awaited<ReturnType<typeof openStore>>|undefined
 try{
  old=new PGlite(dir+'/pg');await old.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(n=>/^\d+_.*\.sql$/.test(n)&&Number(n.slice(0,3))<=28).sort())await old.exec(readFileSync('migrations/'+file,'utf8'))
  const encrypted=box.seal('otp:1','historical encrypted fixture')
  await old.query('INSERT INTO people(login,display_box,password_hash,otp_box) VALUES($1,$2,$3,$4)',['legacy-migration',box.seal('name:legacy-migration','Legacy'),await passwordHash(oldPassword),encrypted])
  await old.exec("INSERT INTO organizations(id) VALUES('legacy-office');INSERT INTO members(uid,office,role) VALUES(1,'legacy-office','manager')")
  const recovery=randomBytes(32).toString('base64url')
  await old.query('INSERT INTO recovery_codes(uid,digest) VALUES(1,$1)',[digest(recovery)])
  await old.close();old=undefined
  db=await openStore(undefined,dir);const a=accounts(db,box)
  const [p]=await db.tx(q=>q('SELECT protected_login,retired_factor_box FROM people WHERE id=1'))
  assert.equal(p.protected_login,true);assert.equal(p.retired_factor_box,encrypted)
  const weak=await a.act({op:'login',login:'legacy-migration',password:oldPassword},'',now)
  assert.equal((await a.info(weak.cookie!,now) as any).challenge,true)
  await assert.rejects(db.tx(q=>authenticate(q,weak.cookie!,now)),/verification_required/)
  await assert.rejects(a.act({op:'stepUp',password:oldPassword},weak.cookie!,now,1),/verification_required/)
  await assert.rejects(a.act({op:'recover',login:'legacy-migration',code:randomBytes(32).toString('base64url'),password:oldPassword},'',now),/recovery/)
  const recovered=await a.act({op:'recover',login:'legacy-migration',code:recovery,password:oldPassword},'',now)
  await assert.rejects(a.act({op:'recover',login:'legacy-migration',code:recovery,password:oldPassword},'',now),/recovery/)
  const secured=await a.act({op:'stepUp',password:oldPassword},recovered.cookie!,now,1)
  assert.equal((await a.info(secured.cookie!,now) as any).memberships[0].office,'legacy-office')
  assert.equal(await db.tx(async q=>hasRecentStepUp(await authenticate(q,secured.cookie!,now),now)),true)
 }finally{await old?.close();await db?.close();await rm(dir,{recursive:true,force:true})}
})

test('embedded startup lock rejects a second opener and releases after close',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nexus-lock-'));let first:Awaited<ReturnType<typeof openStore>>|undefined
 try{
  first=await openStore(undefined,dir)
  await assert.rejects(openStore(undefined,dir),/already open or stale startup lock/)
  const competing=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',`import {openStore} from './backend/db.ts';try{const db=await openStore(undefined,process.argv[1]);await db.close();process.exitCode=2}catch(e){if(!String(e).includes('already open or stale startup lock'))process.exitCode=3}`,dir],{encoding:'utf8',timeout:15000})
  assert.equal(competing.status,0,competing.stderr)

  await first.close();first=undefined
  const second=await openStore(undefined,dir);await second.close()
 }finally{await first?.close();await rm(dir,{recursive:true,force:true})}
})

test('Resend auth recognizes exported credentials without enabling notifications or other providers',async()=>{
 const c=deliveryConfig('http://localhost:3000',{RESEND_API_KEY:' fixture-key ',EMAIL_FROM:' sender@example.test '})
 assert.equal(c.live,false);assert.equal(authDeliveryEnabled(c,'email'),true);assert.equal(authDeliveryEnabled(c,'sms'),false)
 assert.equal(authDeliveryEnabled(deliveryConfig(c.origin,{RESEND_API_KEY:'fixture-key',NEXUS_DELIVERY:'off'}),'email'),false)
 let called=0
 const transport:typeof fetch=async(url,init)=>{called++;assert.equal(url,'https://api.resend.com/emails');assert.equal(new Headers(init?.headers).get('authorization'),'Bearer fixture-key');return new Response('{"id":"fixture"}')}
 assert.equal(await sender(c,transport,true)('email','recipient@example.test','Fixture','fixture-id'),'fixture');assert.equal(called,1)
 await assert.rejects(sender(c,transport)('email','recipient@example.test','Fixture','fixture-id'),/delivery_unconfigured/)
})
