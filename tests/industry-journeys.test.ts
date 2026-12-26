import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,scope,type Store} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {liveSetup} from '../backend/gemini-live.ts'
import {industryOperations,industryVoiceRead} from '../backend/industry-operations.ts'
const now=Date.parse('2026-12-26T15:00:00Z')
async function actor(db:Store,office?:string){return db.tx(async q=>{
 const [person]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'fixture','hash') RETURNING id",[randomUUID()])
 if(office){await q('INSERT INTO organizations(id) VALUES($1)',[office]);await q("INSERT INTO members(office,uid,role) VALUES($1,$2,'manager')",[office,person.id])}
 return {id:Number(person.id),cookie:await issue(q,person.id,'',now,!!office)}
})}
test('three self-service journeys, anonymous capacity, ledger, reschedule, approval, tenant and account isolation',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),api=industryOperations(db,box)
 try{
  const owner=await actor(db,'journey-owner'),a=await actor(db),b=await actor(db),c=await actor(db)
  const call=(who:typeof a,office:string,body:object,customer=true,at=now)=>api(who.cookie,who.id,office,at,body,customer) as Promise<any>
  const provision=(template:string)=>call(owner,'journey-owner',{op:'provision',template,confirmSynthetic:true},false)
  const f=(await provision('vanterra')).office,d=(await provision('aurelis')).office,h=(await provision('velmont')).office
  assert.deepEqual(liveSetup().setup.tools[0].functionDeclarations.map(x=>x.name),['nexus_compute'])
  assert.deepEqual(liveSetup(true).setup.tools[0].functionDeclarations.map(x=>x.name),['nexus_compute','nexus_catalog','nexus_quote'])
  await db.tx(async q=>{await scope(q,owner.id,h);const preview:any=await industryVoiceRead(q,h,'nexus_quote',{kind:'reservation',item:'family',date:'2026-12-28',endDate:'2026-12-31',guests:4},now);assert.equal(preview.total,104700);assert.equal(preview.remaining,8);assert.equal(preview.readOnly,true);assert.equal((await q('SELECT * FROM nexus_industry_operations WHERE office=$1',[h])).length,0)})
  const enroll=(who:typeof a,office:string)=>call(who,office,{op:'enroll',consent:true})
  const ap=(await enroll(a,f)).profile,dp=(await enroll(a,d)).profile,hp=(await enroll(a,h)).profile,bp=(await enroll(b,h)).profile,cp=(await enroll(c,h)).profile
  assert.equal((await enroll(a,f)).profile,ap)
  const quote=(who:typeof a,office:string,profile:string,fields:object)=>call(who,office,{op:'quote',requestId:randomUUID(),profile,kind:'reservation',extras:[],...fields})
  const m=await quote(a,f,ap,{kind:'membership',item:'premium'});assert.equal(m.amount_cents,12899)
  await call(a,f,{op:'confirm',id:m.id});const paymentId=randomUUID()
  const pay={op:'pay',id:m.id,requestId:paymentId,cents:12899,confirmSynthetic:true}
  assert.equal((await call(a,f,pay)).balance.due,0);assert.equal((await call(a,f,pay)).alreadyExists,true)
  await assert.rejects(call(a,f,{...pay,requestId:randomUUID(),cents:1}),/payment_exceeds_due/)
  await assert.rejects(call(a,f,{op:'renew',id:m.id,requestId:randomUUID()}),/renewal_not_due/)
  await call(a,f,{op:'freeze',id:m.id});await call(a,f,{op:'resume',id:m.id});await call(a,f,{op:'cancel',id:m.id})
  const refund=await call(a,f,{op:'requestRefund',id:m.id,requestId:randomUUID(),cents:12899})
  await assert.rejects(call(a,f,{op:'decide',id:refund.id,approve:true}),/customer_operation_denied/)
  await call(owner,f,{op:'decide',id:refund.id,approve:true},false)
  const v=await call(a,f,{op:'overview'});assert.deepEqual(v.operations[0].balance,{invoice:12899,credit:12899,payment:12899,refund:12899,due:0,netPaid:0})
  await assert.rejects(call(a,f,{op:'decide',id:refund.id,approve:true}),/customer_operation_denied/)
  const ticket=await call(a,f,{op:'support',requestId:randomUUID(),profile:ap,category:'billing'});await call(owner,f,{op:'decide',id:ticket.id,approve:true},false)
  const dentist=await quote(a,d,dp,{item:'exam',date:'2026-12-28',minute:600});await call(a,d,{op:'confirm',id:dentist.id})
  const moved=await call(a,d,{op:'reschedule',id:dentist.id,date:'2026-12-28',minute:660});assert.equal(moved.detail.total,9500)
  await assert.rejects(call(a,h,{op:'cancel',id:dentist.id}),/operation_not_found/)
  const room={item:'presidential',date:'2026-12-28',endDate:'2026-12-31',guests:2}
  const bookings=await Promise.all([quote(a,h,hp,room),quote(b,h,bp,room),quote(c,h,cp,room)])
  const results=await Promise.allSettled([a,b,c].map((who,i)=>call(who,h,{op:'confirm',id:bookings[i].id})))
  assert.equal(results.filter(x=>x.status==='fulfilled').length,2)
  const rejected=results.findIndex(x=>x.status==='rejected'),accepted=results.findIndex(x=>x.status==='fulfilled'),people=[a,b,c]
  await assert.rejects(call(people[rejected],h,{op:'cancel',id:bookings[accepted].id}),/operation_not_found/)
  await call(people[accepted],h,{op:'cancel',id:bookings[accepted].id});await call(people[rejected],h,{op:'confirm',id:bookings[rejected].id})
  await assert.rejects(quote(b,h,hp,room),/profile_not_found/)
  await db.tx(async q=>{await scope(q,b.id,h);assert.equal((await q('SELECT * FROM nexus_industry_operations WHERE profile_id=$1',[hp])).length,0);assert.equal((await q('SELECT * FROM nexus_industry_journal WHERE operation_id=$1',[dentist.id])).length,0)})
 }finally{await db.close()}
})
