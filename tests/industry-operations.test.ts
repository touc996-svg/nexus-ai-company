import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {openStore,scope,type Store} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {industryOperations,publicIndustry,industryQuote,peakOverlap} from '../backend/industry-operations.ts'
import {industryTemplates} from '../lib/industry-templates.ts'
import {liveOperationsSnapshot} from '../backend/live-operations.ts'
const fixtureTime=Date.parse('2026-12-26T15:00:00Z')
const [fitness,dental,hotel]=industryTemplates
const base={op:'quote' as const,requestId:randomUUID(),profile:'customer-1',guests:1,extras:[]}
test('industry catalogs preserve explicit prices, itemized exact cents, package inclusions, hours and capacity boundaries',()=>{
 assert.equal(industryTemplates.length,3);assert.equal(industryTemplates.reduce((s,t)=>s+t.customerCount,0),1450)
 assert.equal(industryTemplates.reduce((s,t)=>s+t.staffCount,0),125)
 assert.equal(Object.entries(hotel.resources).filter(([k])=>['queen','king','double','executive','junior','family','presidential','accessible'].includes(k)).reduce((s,[,n])=>s+n,0),120)
 const f=industryQuote(fitness,{...base,kind:'membership',item:'premium',extras:[{item:'training-five',quantity:1}]},fixtureTime)
 assert.equal(f.total,50399);assert.equal(f.lines.length,3)
 const d=industryQuote(dental,{...base,kind:'reservation',item:'exam',date:'2026-12-28',minute:600,extras:[{item:'cleaning',quantity:1},{item:'bitewing',quantity:1}]},fixtureTime)
 assert.equal(d.total,29000);assert.equal(d.end!-d.start!,120)
 assert.throws(()=>industryQuote(dental,{...base,kind:'reservation',item:'new-patient',date:'2026-12-28',minute:600,extras:[{item:'cleaning',quantity:1}]},fixtureTime),/included_or_duplicate/)
 assert.throws(()=>industryQuote(dental,{...base,kind:'reservation',item:'exam',date:'2026-12-27',minute:600},fixtureTime),/outside_business_hours/)
 const h=industryQuote(hotel,{...base,kind:'reservation',item:'family',date:'2026-12-28',endDate:'2026-12-31',guests:4,extras:[{item:'breakfast',quantity:4},{item:'self-parking',quantity:1}]},fixtureTime)
 assert.equal(h.total,143700);assert.equal(h.incidentalAuthorizationCents,30000)
 assert.throws(()=>industryQuote(hotel,{...base,kind:'reservation',item:'family-getaway',date:'2026-12-28',endDate:'2026-12-31',guests:4,extras:[{item:'breakfast',quantity:4}]},fixtureTime),/included/)
 assert.throws(()=>industryQuote(hotel,{...base,kind:'reservation',item:'king',date:'2026-12-28',endDate:'2026-12-31',guests:4},fixtureTime),/occupancy/)
 assert.throws(()=>industryQuote(hotel,{...base,kind:'reservation',item:'king',date:'2027-02-30',endDate:'2027-03-03'},fixtureTime),/invalid_date/)
 assert.equal(peakOverlap([{start_min:1,end_min:3},{start_min:3,end_min:5}],1,5),1)
})
async function actor(db:Store,office:string,role='manager',strong=true,now=fixtureTime){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',now,strong)}})
}
test('real migration 033 provisioning, public catalog, encrypted knowledge, quote confirmation, capacity, career workflow and tenant isolation',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32))
 try{
  const a=await actor(db,'industry-a'),b=await actor(db,'industry-b'),staff=await actor(db,'industry-a','employee'),weak=await actor(db,'industry-a','manager',false)
  const api=industryOperations(db,box),call=(office:string,body:object,who=a,now=fixtureTime)=>api(who.cookie,who.uid,office,now,body) as Promise<any>
  await assert.rejects(call(a.office,{op:'provision',template:'vanterra',confirmSynthetic:true},staff),/manager_required/)
  await assert.rejects(call(a.office,{op:'provision',template:'vanterra',confirmSynthetic:true},weak))
  const f=await call(a.office,{op:'provision',template:'vanterra',confirmSynthetic:true})
  const d=await call(a.office,{op:'provision',template:'aurelis',confirmSynthetic:true})
  const h=await call(a.office,{op:'provision',template:'velmont',confirmSynthetic:true})
  assert.equal(new Set([f.office,d.office,h.office]).size,3)
  const duplicate=await call(a.office,{op:'provision',template:'vanterra',confirmSynthetic:true});assert.equal(duplicate.office,f.office);assert.equal(duplicate.alreadyExists,true)
  const pub=await publicIndustry(db,f.office);assert.equal(pub.catalog.name,fitness.name);assert.doesNotMatch(JSON.stringify(pub),/owner_uid|customer-1|Synthetic Member 0001/)
  const v=await call(f.office,{op:'overview'});assert.equal(v.profiles.length,500);assert.equal(v.staff,35)
  assert.equal((await call(d.office,{op:'overview'})).profiles.length,350)
  assert.equal((await call(h.office,{op:'overview'})).profiles.length,600)
  await db.tx(async q=>{await scope(q,a.uid,f.office);const rows=await q('SELECT * FROM knowledge WHERE office=$1',[f.office]);assert.equal(rows.length,3);assert.ok(rows.every(r=>!r.payload.includes('VANTERRA')&&box.open('knowledge:'+r.id,r.payload).length>50))})
  await assert.rejects(call(f.office,{op:'overview'},b))
  await db.tx(async q=>{await scope(q,b.uid,b.office);assert.equal((await q('SELECT * FROM nexus_industry_people WHERE office=$1',[f.office])).length,0);assert.equal((await q('SELECT * FROM nexus_industry_operations WHERE office=$1',[f.office])).length,0)})
  const m={...base,requestId:randomUUID(),kind:'membership',item:'premium',extras:[{item:'training-five',quantity:1}]}
  const mq=await call(f.office,m);assert.equal(mq.amount_cents,50399)
  assert.equal((await call(f.office,m)).id,mq.id)
  await assert.rejects(call(f.office,{...m,item:'elite'}),/idempotency_conflict/)
  await assert.rejects(call(d.office,{op:'confirm',id:mq.id}),/operation_not_found/)
  await call(f.office,{op:'confirm',id:mq.id});await call(f.office,{op:'freeze',id:mq.id});await call(f.office,{op:'resume',id:mq.id})
  const career=await call(f.office,{op:'apply',requestId:randomUUID(),profile:'customer-1',vacancy:'trainer',confirmSynthetic:true});assert.equal(career.state,'submitted')
  await call(f.office,{op:'review',id:career.id});await call(f.office,{op:'withdraw',id:career.id})
  const dq=await call(d.office,{...base,requestId:randomUUID(),kind:'reservation',item:'exam',date:'2026-12-28',minute:600,extras:[{item:'cleaning',quantity:1},{item:'bitewing',quantity:1}]})
  assert.equal(dq.amount_cents,29000);await call(d.office,{op:'confirm',id:dq.id})
  const booking={...base,kind:'reservation',item:'presidential',date:'2026-12-28',endDate:'2026-12-31',guests:2}
  const qs=await Promise.all([1,2,3].map(i=>call(h.office,{...booking,requestId:randomUUID(),profile:'customer-'+i})))
  const confirmations=await Promise.allSettled(qs.map(x=>call(h.office,{op:'confirm',id:x.id})))
  assert.equal(confirmations.filter(x=>x.status==='fulfilled').length,2);assert.equal(confirmations.filter(x=>x.status==='rejected').length,1)
  const first=qs.find((_,i)=>confirmations[i].status==='fulfilled')!;await call(h.office,{op:'cancel',id:first.id})
  const rejected=qs.find((_,i)=>confirmations[i].status==='rejected')!;assert.equal((await call(h.office,{op:'confirm',id:rejected.id})).state,'confirmed')
  const hview=await call(h.office,{op:'overview'});assert.equal(Number(hview.counts.find((x:any)=>x.kind==='reservation'&&x.state==='confirmed').count),2)
  const live=await db.tx(async q=>{await scope(q,a.uid,h.office);return liveOperationsSnapshot(q,h.office,a.uid,fixtureTime)})
  assert.equal(Number(live.industryOperations.find(x=>x.kind==='reservation'&&x.state==='confirmed')?.count),2)
  await call(f.office,{op:'publication',published:false});await assert.rejects(publicIndustry(db,f.office),/missing/);assert.equal((await call(a.office,{op:'provision',template:'vanterra',confirmSynthetic:true})).office,f.office)
  await call(f.office,{op:'publication',published:true});assert.equal((await publicIndustry(db,f.office)).catalog.name,fitness.name)
 }finally{await db.close()}
})

test('migration 033 upgrades actual 032 without modifying existing protected records',async()=>{
 const db=new PGlite(),box=vault(randomBytes(32))
 try{
  await db.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<33).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,32)
  const encrypted=box.seal('name:fixture','Protected owner')
  await db.query("INSERT INTO people(login,display_box,password_hash) VALUES('fixture',$1,'hash')",[encrypted])
  await db.exec(readFileSync('migrations/033_industry_operations.sql','utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,33)
  assert.equal((await db.query<any>("SELECT display_box FROM people WHERE login='fixture'")).rows[0].display_box,encrypted)
  const rows=(await db.query<any>("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN('nexus_industry_sites','nexus_industry_people','nexus_industry_operations','nexus_industry_events')")).rows
  assert.equal(rows.length,4);assert.ok(rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity))
 }finally{await db.close()}
})
test('served industry workspace and public catalog use actual HTTP authentication and origin checks',async()=>{
 process.env.NODE_ENV='test'
 const {config}=await import('../backend/config.ts'),{application}=await import('../server.ts')
 const settings=config({NODE_ENV:'test',NEXUS_KEY:randomBytes(32).toString('hex'),NEXUS_DATA:':memory:',PORT:'31967',NEXUS_WORKERS:'off'})
 const app=await application(settings)
 try{
  await new Promise<void>((resolve,reject)=>{app.server.once('error',reject);app.server.listen(settings.port,'127.0.0.1',resolve)})
  const owner=await actor(app.db,'industry-http','manager',true,Date.now())
  const headers={'x-nexus':'hub','x-nexus-account':String(owner.uid),'x-nexus-office':owner.office,'content-type':'application/json',cookie:'nexusLocal='+owner.cookie,origin:settings.origin}
  const send=(body:object,override:Record<string,string>={})=>fetch(settings.origin+'/api/industry',{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)})
  const provision={op:'provision',template:'aurelis',confirmSynthetic:true}
  assert.equal((await send(provision,{origin:'https://invalid.example'})).status,403)
  assert.equal((await send(provision,{cookie:''})).status,401)
  const created=await send(provision);assert.equal(created.status,200);const {office}=await created.json() as any
  const pub=await fetch(settings.origin+'/api/industry/public?office='+office);assert.equal(pub.status,200);assert.equal((await pub.json() as any).catalog.name,dental.name)
  const page=await fetch(settings.origin+'/business-site?office='+office);assert.equal(page.status,200);assert.match(await page.text(),/main.js/)
  const bundle=await (await fetch(settings.origin+'/main.js')).text();assert.match(bundle,/Industry templates/);assert.match(bundle,/Services & pricing/)
  const overview=await send({op:'overview'},{'x-nexus-office':office});assert.equal(overview.status,200);assert.equal((await overview.json() as any).profiles.length,350)
  assert.equal((await send({op:'overview'},{'x-nexus-office':'unauthorized'})).status,403)
 }finally{await app.close()}
})
