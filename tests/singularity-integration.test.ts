import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID,randomBytes} from 'node:crypto'
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {PGlite} from '@electric-sql/pglite'
import {openStore,scope,type Store} from '../backend/db.ts'
import {vault,type Vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {omega} from '../backend/omega.ts'
import {rotateRecords} from '../backend/maintenance.ts'
import {runSingularityAnalysis,singularityCatalog} from '../backend/singularity.ts'
const settings={provider:'none' as const,model:'',url:''}
async function member(db:Store,box:Vault,office:string,role='manager',strong=true){
 const login=randomUUID(),now=Date.now()
 return db.tx(async q=>{
  const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,box.seal('name:'+login,'Fixture')])
  await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office])
  await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role])
  return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',now,strong)}
 })
}
test('Singularity exposes the exact 180-objective inventory and executes each real tool example, rejects unknown tools and cancellation',()=>{
 const catalog=singularityCatalog()
 assert.equal(catalog.capabilities.length,180)
 assert.deepEqual(catalog.capabilities.map(c=>c.id),Array.from({length:180},(_,i)=>i+1))
 assert.equal(new Set(catalog.capabilities.map(c=>c.division.id)).size,30)
 assert.equal(catalog.centers.length,25)
 assert.ok(catalog.tools.length>=10)
 assert.equal(new Set(catalog.tools.map(t=>t.id)).size,catalog.tools.length)
 for(const t of catalog.tools){
  assert.ok(t.capabilityIds.every(id=>catalog.capabilities.find(c=>c.id===id)?.tools.includes(t.id)))
  const result=runSingularityAnalysis({tool:t.id,parameters:t.example})
  assert.equal(result.tool,t.id);assert.equal(result.execution,'local_deterministic');assert.ok(result.durationMs>=0)
  assert.notEqual(result.result,undefined)
 }
 assert.throws(()=>runSingularityAnalysis({tool:'__proto__',parameters:{}}),/singularity_tool_unknown|singularity_invalid_request/)
 assert.throws(()=>runSingularityAnalysis({tool:'constructor',parameters:{}}),/singularity_tool_unknown/)
 assert.throws(()=>runSingularityAnalysis({tool:catalog.tools[0].id,parameters:{unexpected:true}}),/singularity_invalid_parameters/)
 const c=new AbortController();c.abort()
 assert.throws(()=>runSingularityAnalysis({tool:catalog.tools[0].id,parameters:catalog.tools[0].example},c.signal),/cancelled/)
})
test('Singularity manager analysis persistence, versions, cross-tenant scope, strong verification, export integrity, authorization and revocation',async()=>{
 const dir=mkdtempSync(tmpdir()+'/singularity-integration-'),box=vault(randomBytes(32));let db=await openStore(undefined,dir)
 const tool=singularityCatalog().tools.find(t=>t.id==='formalModel')||singularityCatalog().tools[0]
 const doc={kind:'analysis',input:{tool:tool.id,parameters:tool.example}}
 try{
  const owner=await member(db,box,'singularity-owner'),other=await member(db,box,'singularity-other'),employee=await member(db,box,owner.office,'employee'),weak=await member(db,box,owner.office,'manager',false)
  const call=(u:typeof owner,body:object,signal?:AbortSignal)=>omega(db,box,settings)(u.cookie,u.uid,u.office,Date.now(),body,signal)
  await assert.rejects(call(employee,{op:'singularityCatalog'}),/manager_required/)
  await assert.rejects(call(weak,{op:'create',name:'Denied',document:doc}))
  const ctrl=new AbortController();ctrl.abort();await assert.rejects(call(owner,{op:'create',name:'Canceled',document:doc},ctrl.signal),/cancelled/)
  const a=await call(owner,{op:'create',name:'Fixture analysis',document:doc});assert.equal(a.status,'recorded');assert.equal(a.document.result.tool,tool.id)
  await assert.rejects(call(other,{op:'get',id:a.id}),/omega_artifact_missing/)
  await assert.rejects(call(other,{op:'exportAnalysis',id:a.id}),/omega_artifact_missing/)
  const exported=await call(owner,{op:'exportAnalysis',id:a.id});assert.equal(exported.format,'nexus.analysis.v1')
  assert.equal(createHash('sha256').update(JSON.stringify(exported.document)).digest('hex'),exported.artifact.digest)
  const b=await call(owner,{op:'create',name:'Next version',document:doc,previous:a.id});assert.equal(b.revision,2)
  await assert.rejects(call(owner,{op:'create',name:'Stale version',document:doc,previous:a.id}),/omega_version_conflict/)
  const second=singularityCatalog().tools.find(t=>t.id!==tool.id)!
  await assert.rejects(call(owner,{op:'create',name:'Wrong lineage',document:{kind:'analysis',input:{tool:second.id,parameters:second.example}},previous:b.id}),/singularity_version_tool_mismatch/)
  await assert.rejects(call(owner,{op:'install',id:a.id}),/omega_install_not_published/)
  await db.tx(async q=>{await scope(q,owner.uid,owner.office);const [stored]=await q('SELECT payload_box FROM nexus_omega_artifacts WHERE id=$1',[a.id]);assert.deepEqual(box.open('omega-artifact:'+owner.office+':'+a.id,stored.payload_box),a.document);assert.notEqual(stored.payload_box,JSON.stringify(a.document))})
  await call(owner,{op:'revoke',id:a.id});await assert.rejects(call(owner,{op:'exportAnalysis',id:a.id}),/singularity_export_unavailable/)
  await assert.rejects(call(owner,{op:'delegate',id:a.id,agentId:randomUUID(),requestId:randomUUID(),objective:'Review revoked evidence'}),/omega_source_not_shareable/)
  await db.close();db=await openStore(undefined,dir);assert.equal((await call(owner,{op:'get',id:b.id})).revision,2)
 }finally{await db.close();rmSync(dir,{recursive:true,force:true})}
})
test('migration 030 upgrades actual 029 database preserving existing ciphertext and RLS; analysis records use key rotation',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32)),office='singularity-migration',id=randomUUID(),newId=randomUUID()
 try{
  await db.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<30).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,29)
  await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
  await db.query('INSERT INTO organizations(id) VALUES($1)',[office])
  await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('fixture',$1,'fixture')",[old.seal('name:fixture','Fixture')])
  const insert=(id:string,kind:string)=>db.query("INSERT INTO nexus_omega_artifacts(id,office,lineage,revision,kind,name,payload_box,digest,status,owner_uid,created_at) VALUES($1,$2,$1,1,$3,'Fixture',$4,$5,'recorded',1,1)",[id,office,kind,old.seal('omega-artifact:'+office+':'+id,{answer:42}),createHash('sha256').update(JSON.stringify({answer:42})).digest('hex')])
  await insert(id,'twin')
  const prior=(await db.query<any>('SELECT payload_box FROM nexus_omega_artifacts WHERE id=$1',[id])).rows[0].payload_box
  await db.exec(readFileSync('migrations/030_singularity_analysis.sql','utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,30)
  assert.equal((await db.query<any>('SELECT payload_box FROM nexus_omega_artifacts WHERE id=$1',[id])).rows[0].payload_box,prior)
  await insert(newId,'analysis')
  const [rls]=(await db.query<any>("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='nexus_omega_artifacts'")).rows
  assert.equal(rls.relrowsecurity,true);assert.equal(rls.relforcerowsecurity,true)
  await db.transaction(tx=>rotateRecords(async(sql,args)=>(await tx.query<any>(sql,args)).rows,old,next))
  for(const artifact of [id,newId]){const row=(await db.query<any>('SELECT payload_box FROM nexus_omega_artifacts WHERE id=$1',[artifact])).rows[0];assert.deepEqual(next.open('omega-artifact:'+office+':'+artifact,row.payload_box),{answer:42});assert.throws(()=>old.open('omega-artifact:'+office+':'+artifact,row.payload_box))}
 }finally{await db.close()}
})

test('served Singularity workbench and actual HTTP catalog/analysis use existing origin and tenant gates',async()=>{
 process.env.NODE_ENV='test'
 const {config}=await import('../backend/config.ts'),{application}=await import('../server.ts')
 const key=randomBytes(32),settings=config({NODE_ENV:'test',NEXUS_KEY:key.toString('hex'),NEXUS_DATA:':memory:',PORT:'31959',NEXUS_WORKERS:'off'})
 const app=await application(settings)
 try{
  await new Promise<void>((resolve,reject)=>{app.server.once('error',reject);app.server.listen(settings.port,'127.0.0.1',resolve)})
  const owner=await member(app.db,vault(key),'singularity-web')
  const headers={'x-nexus':'hub','x-nexus-account':String(owner.uid),'x-nexus-office':owner.office,'content-type':'application/json',cookie:'nexusLocal='+owner.cookie,origin:settings.origin}
  const send=(body:object,override:Record<string,string>={})=>fetch(settings.origin+'/api/omega',{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)})
  const catalog=await send({op:'singularityCatalog'});assert.equal(catalog.status,200);assert.equal((await catalog.json() as any).capabilities.length,180)
  assert.equal((await send({op:'singularityCatalog'},{origin:'https://invalid.example'})).status,403)
  assert.equal((await send({op:'singularityCatalog'},{'x-nexus-office':'unrelated'})).status,403)
  const tool=singularityCatalog().tools.find(t=>t.id==='nearest_facility')!
  const r=await send({op:'create',name:'HTTP analysis',document:{kind:'analysis',input:{tool:tool.id,parameters:tool.example}}})
  assert.equal(r.status,200);const value=await r.json() as any;assert.equal(value.status,'recorded');assert.equal(value.document.result.tool,'nearest_facility')
  const bundle=await (await fetch(settings.origin+'/main.js')).text();assert.match(bundle,/Singularity Intelligence/);assert.match(bundle,/Compute & record/)
 }finally{await app.close()}
})
