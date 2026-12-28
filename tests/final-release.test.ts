import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,scope} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {intelligence} from '../backend/intelligence.ts'
import {enterprise} from '../backend/enterprise.ts'
test('release migration, duplicate active mission prevention and same-ID retry without provider',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='release-test',now=Date.now()
 try{
  const owner=await db.tx(async q=>{
   const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
   await q('INSERT INTO organizations(id) VALUES($1)',[office])
   await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id])
   return {uid:Number(p.id),cookie:await issue(q,Number(p.id),'',now,true)}
  })
  const api=intelligence(db,box),call=(input:unknown)=>api(owner.cookie,owner.uid,office,now,input)
  const created=await call({op:'create',objective:'Analyze revenue'});assert.equal(created.status,'queued')
  await assert.rejects(call({op:'create',objective:'analyze revenue'}),/duplicate_active_mission/)
  const retried=await call({op:'retryQueued',id:created.id});assert.equal(retried.id,created.id)
  await db.tx(async q=>{await scope(q,owner.uid,office);const rows=await q('SELECT id FROM nexus_missions WHERE office=$1',[office]);assert.equal(rows.length,1)})
  await call({op:'cancel',id:created.id})
  await assert.rejects(call({op:'retryQueued',id:created.id}),/mission_not_runnable/)
 }finally{await db.close()}
})

test('owner memory lifecycle deletes only selected preferences and closed local turns',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='memory-release',now=Date.now()
 try{
  const users=await db.tx(async q=>{
   await q('INSERT INTO organizations(id) VALUES($1)',[office])
   const rows=[]
   for(let i=0;i<2;i++){const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id]);rows.push({uid:Number(p.id),cookie:await issue(q,Number(p.id),'',now,true)})}
   return rows
  })
  for(const user of users)await db.tx(async q=>{
   await scope(q,user.uid,office)
   for(const status of ['connected','ended']){
    const id=randomUUID()
    await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'local',$4,'en',$5)",[id,office,user.uid,status,now])
    await q("INSERT INTO nexus_voice_turns(id,office,uid,session_id,input_box,status,created_at) VALUES($1,$2,$3,$4,'encrypted-fixture','completed',$5)",[randomUUID(),office,user.uid,id,now])
   }
  })
  const api=enterprise(db,box),call=(input:unknown,who=users[0])=>api(who.cookie,who.uid,office,now,input)
  await call({op:'memoryCreate',kind:'long',content:'Owned preference'})
  await call({op:'memoryCreate',kind:'short',content:'Expired preference',expiresAt:now-1})
  const before=await call({op:'memoryLifecycle'});assert.ok('preferences' in before&&'expired' in before&&'voiceHistory' in before);assert.equal(before.preferences,2);assert.equal(before.expired,1);assert.equal(before.voiceHistory,1)
  await assert.rejects(call({op:'memoryPurge',target:'expired',confirm:false}))
  const expired=await call({op:'memoryPurge',target:'expired',confirm:true});assert.ok('deleted' in expired);assert.equal(expired.deleted,1)
  const history=await call({op:'memoryPurge',target:'voiceHistory',confirm:true});assert.ok('deleted' in history);assert.equal(history.deleted,1)
  const after=await call({op:'memoryLifecycle'});assert.ok('voiceHistory' in after);assert.equal(after.voiceHistory,0)
  const other=await call({op:'memoryLifecycle'},users[1]);assert.ok('voiceHistory' in other);assert.equal(other.voiceHistory,1)
  await db.tx(async q=>{await scope(q,users[0].uid,office);const rows=await q('SELECT id FROM nexus_voice_turns WHERE office=$1 AND uid=$2',[office,users[0].uid]);assert.equal(rows.length,1)})
 }finally{await db.close()}
})
