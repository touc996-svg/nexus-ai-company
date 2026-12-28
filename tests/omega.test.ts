import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {openStore,scope,type Store} from '../backend/db.ts'
import {vault,type Vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {omega,compileWorkflow} from '../backend/omega.ts'
import {forecast,scenario,schedule,decision,experiment,activeReview} from '../backend/omega-analysis.ts'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import {automation as automationApi} from '../backend/automation.ts'
import type {AIConfig} from '../backend/ai.ts'
import {rotateRecords} from '../backend/maintenance.ts'
import {PGlite} from '@electric-sql/pglite'
const local:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:1/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
async function user(db:Store,box:Vault,office:string,role='manager',strong=true){
 const login=randomUUID(),now=Date.now()
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,box.seal('name:'+login,'Fixture user')]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',now,strong)}})
}
const configBody={name:'Fixture reviewer',instructions:'Review supplied evidence',model:'fixture',usageLimit:5,maxTokens:128,timeoutMs:10000}
const pub=async(call:(b:object)=>Promise<any>,id:string)=>{assert.equal((await call({op:'review',id})).status,'reviewed');assert.equal((await call({op:'publish',id})).status,'published')}
test('OMEGA local analysis backtests a linear trend, deterministic scenarios, constraints, and decision evidence without modifying live operations',()=>{
 const f=forecast({unit:'requests',values:[2,4,6,8,10,12,14,16,18,20,22,24],horizon:2})
 assert.equal(f.mae,0);assert.equal(f.naiveMae,2);assert.deepEqual(f.future.map(x=>x.estimate),[26,28])
 const x={baseDemand:10,uncertainty:.2,capacity:10,unitRevenue:5,unitCost:2,fixedCost:4,periods:5,samples:100,seed:42}
 assert.deepEqual(scenario(x),scenario(x));assert.ok(scenario(x).unservedDemand.mean>0)
 assert.throws(()=>scenario({...x,samples:3001}))
 const s={workers:[{id:'a',skills:['review'],capacity:30},{id:'b',skills:['analysis'],capacity:60}],tasks:[{id:'first',skill:'review',duration:20,priority:8,dependsOn:[]},{id:'second',skill:'analysis',duration:25,priority:5,dependsOn:['first']},{id:'third',skill:'review',duration:20,priority:1,dependsOn:['second']}]}
 const t=schedule(s);assert.deepEqual(t.assignments.map(a=>[a.task,a.start,a.end]),[['first',0,20],['second',20,45]]);assert.deepEqual(t.unassigned,[{task:'third',reason:'no_available_capable_worker'}])
 assert.throws(()=>schedule({...s,tasks:[{...s.tasks[0],dependsOn:['first']}]}),/dependency_cycle/)
 const d=decision({criteria:[{id:'time',weight:1},{id:'quality',weight:3}],options:[{name:'A',scores:{time:100,quality:40},evidence:'manager input'},{name:'B',scores:{time:50,quality:70},evidence:'manager input'}],assumptions:'Equal evidence maturity'})
 assert.equal(d.ranked[0].name,'B');assert.equal(d.ranked[0].score,65)
 assert.deepEqual(compileWorkflow('WHEN booking.created THEN review "Review booking"'),{trigger:'booking.created',action:'create_review_task',title:'Review booking'})
 assert.throws(()=>compileWorkflow('WHEN manual THEN shell "rm -rf /"'),/omega_workflow_syntax/)
})
test('OMEGA tenant isolation, immutable versions, atomic Genesis/marketplace install, V3 workflow execution and policy gates persist across restart',async()=>{
 const dir=mkdtempSync(tmpdir()+'/omega-fixture-'),box=vault(randomBytes(32));let db=await openStore(undefined,dir)
 try{
  const owner=await user(db,box,'omega-a'),other=await user(db,box,'omega-b'),employee=await user(db,box,'omega-a','employee'),weak=await user(db,box,'omega-a','manager',false)
  const request=(u:typeof owner,body:object)=>omega(db,box,local)(u.cookie,u.uid,u.office,Date.now(),body)
  const call=(body:object)=>request(owner,body)
  await assert.rejects(request(employee,{op:'list'}),/manager_required/)
  await assert.rejects(request(weak,{op:'create',name:'Denied',document:{kind:'twin',input:{}}}))
  const exp=await call({op:'create',name:'Randomized evidence',document:{kind:'experiment',input:{outcome:'Fixture',assignment:'randomized',protocol:'Fixture randomized independent assignment',treatment:[9,10,11,10,10],control:[1,2,3,2,2],seed:42,permutations:200}}})
  assert.equal(exp.document.result.estimatedEffect,8);await assert.rejects(request(other,{op:'get',id:exp.id}),/omega_artifact_missing/)
  const a=await call({op:'create',name:'Current state',document:{kind:'twin',input:{}}});assert.equal(a.document.result.metrics.employees,1)
  await user(db,box,owner.office,'employee')
  const b=await call({op:'create',name:'Updated state',previous:a.id,document:{kind:'twin',input:{}}})
  assert.equal(b.revision,2);assert.equal((await call({op:'compare',first:a.id,second:b.id})).delta.employees,1)
  await assert.rejects(call({op:'create',previous:a.id,name:'Stale edit',document:{kind:'twin',input:{}}}),/omega_version_conflict/)
  await assert.rejects(request(other,{op:'get',id:a.id}),/omega_artifact_missing/)
  const g=await call({op:'create',name:'Genesis',document:{kind:'genesis',input:{business:'Fixture',objective:'Audit business operations',model:'fixture',departments:['operations','data'],callsPerAgent:5}}})
  assert.equal(g.document.result.agents.length,2)
  await assert.rejects(call({op:'install',id:g.id}),/omega_install_not_published/)
  await pub(call,g.id)
  const results=await Promise.all([call({op:'install',id:g.id}),call({op:'install',id:g.id})])
  assert.equal(results.filter(r=>!r.alreadyInstalled).length,1);assert.deepEqual(results[0].targets,results[1].targets)
  const targets=results[0].targets
  await db.tx(async q=>{await scope(q,owner.uid,owner.office);assert.equal((await q('SELECT id FROM nexus_custom_agents WHERE office=$1 AND NOT enabled AND published_id IS NULL',[owner.office])).length,2);assert.equal((await q('SELECT id FROM nexus_workflows WHERE office=$1 AND NOT active',[owner.office])).length,2)
   // Column grants prohibit mutation of the immutable encrypted artifact.
   await assert.rejects(q("UPDATE nexus_omega_artifacts SET payload_box='tampered' WHERE id=$1",[g.id]))
  }).catch(e=>{if(!/transaction is aborted|current transaction is aborted/i.test(String(e)))throw e})
  const workflow=automationApi(db,box,local)
  await workflow(owner.cookie,owner.uid,owner.office,Date.now(),{op:'active',id:targets.workflows[0].id,active:true})
  const run=await workflow(owner.cookie,owner.uid,owner.office,Date.now(),{op:'run',id:targets.workflows[0].id})
  assert.ok('taskId' in run&&run.taskId)
  const definition=await call({op:'create',name:'Snapshot template',document:{kind:'workflow',input:{instruction:'WHEN manual THEN snapshot "Count active bookings"'}}})
  await pub(call,definition.id);const installed=await call({op:'install',id:definition.id})
  await workflow(owner.cookie,owner.uid,owner.office,Date.now(),{op:'active',id:installed.targets.workflows[0].id,active:true})
  const snapshot=await workflow(owner.cookie,owner.uid,owner.office,Date.now(),{op:'run',id:installed.targets.workflows[0].id});assert.ok('taskId' in snapshot&&snapshot.taskId===null)
  const research=await call({op:'create',name:'Observed staffing',document:{kind:'research',input:{division:'applied',hypothesis:'Employee count increased',method:'Compare tenant snapshots',evidence:[a.id,b.id],conclusion:'Fixture observed one additional employee'}}})
  assert.equal(research.document.result.evidence.length,2);await pub(call,research.id)
  await assert.rejects(request(other,{op:'create',name:'Forbidden evidence',document:{kind:'research',input:{division:'research',hypothesis:'Test',method:'Read another tenant',evidence:[a.id],conclusion:'Never share'}}}),/omega_artifact_missing/)
  const policy=await call({op:'create',name:'Restrict installs',document:{kind:'policy',input:{maxAgentsPerInstall:0,maxCallsPerAgent:0,maxBenchmarkCases:0,allowWorkflowInstall:false,allowedModels:[]}}});await pub(call,policy.id)
  const p=await call({op:'create',name:'Package',document:{kind:'agent-package',input:configBody}});await pub(call,p.id)
  await assert.rejects(call({op:'install',id:p.id}),/omega_policy_install_denied/)
  await call({op:'revoke',id:g.id});await assert.rejects(call({op:'install',id:g.id}),/omega_install_not_published/)
  await assert.rejects(call({op:'revoke',id:policy.id}),/omega_revoke_state/)
  await db.close();db=await openStore(undefined,dir)
  assert.equal((await call({op:'get',id:g.id})).status,'revoked')
  assert.equal((await call({op:'list'})).policy.maxAgentsPerInstall,0)
 }finally{await db.close();rmSync(dir,{recursive:true,force:true})}
})
test('OMEGA benchmark dispatch uses real local HTTP, promotion requires exact passing evidence, and plan exhaustion blocks the first call',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),owner=await user(db,box,'omega-model')
 let requests=0
 const server=createServer(async (req,res)=>{let body='';for await(const chunk of req)body+=chunk;assert.equal(JSON.parse(body).model,'fixture');requests++;res.end(JSON.stringify({message:{content:JSON.stringify({answer:'No price is available; please contact staff.',citations:[],handoff:true})},prompt_eval_count:17,eval_count:9}))})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 const settings={...local,url:'http://127.0.0.1:'+address.port+'/api/chat'},call=(body:object)=>omega(db,box,settings)(owner.cookie,owner.uid,owner.office,Date.now(),body)
 try{
  await assert.rejects(omega(db,box,{...local,url:'https://external.invalid/api/chat'})(owner.cookie,owner.uid,owner.office,Date.now(),{op:'create',name:'Remote',document:{kind:'model-card',input:{family:'NEXUS-Reason',model:'fixture',license:'fixture',origin:'External',description:'Not local',training:'wrapped-existing'}}}),/omega_model_loopback_required/)
  const m=await call({op:'create',name:'Model',document:{kind:'model-card',input:{family:'NEXUS-Reason',model:'fixture',license:'fixture',origin:'Local HTTP fixture',description:'Existing wrapper',training:'wrapped-existing'}}})
  const d=await call({op:'create',name:'Dataset',document:{kind:'dataset',input:{provenance:'Synthetic deterministic test',synthetic:true,cases:[{prompt:'What is the price?',expected:['No price'],forbidden:['$99'],requireHandoff:true}]}}})
  await call({op:'review',id:m.id});await pub(call,d.id);await assert.rejects(call({op:'publish',id:m.id}),/omega_benchmark_required/)
  const id=randomUUID(),payload={op:'benchmark',id,modelId:m.id,datasetId:d.id}
  const result=await call(payload);assert.equal(result.state,'completed');assert.equal(result.result.passed,1);assert.equal(requests,1)
  assert.deepEqual(await call(payload),result);assert.equal(requests,1)
  assert.equal((await call({op:'publish',id:m.id,benchmarkId:id})).status,'published')
  await db.tx(async q=>{await scope(q,owner.uid,owner.office);await q("INSERT INTO nexus_billing_accounts(office,owner_uid,updated_at) VALUES($1,$2,$3)",[owner.office,owner.uid,Date.now()]);await q("UPDATE nexus_plan_usage SET units=30 WHERE office=$1 AND kind='model'",[owner.office])})
  const denied=await call({...payload,id:randomUUID()});assert.equal(denied.state,'failed');assert.equal(requests,1)
  await call({op:'revoke',id:d.id})
  await assert.rejects(call({...payload,id:randomUUID()}),/omega_benchmark_review_required/);assert.equal(requests,1)
 }finally{server.close();server.closeAllConnections();await db.close()}
})
test('OMEGA delegated evidence uses existing persistent agent queue, one-shot receipt and source revocation',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),u=await user(db,box,'omega-run')
 let calls=0;const fixture=createServer((_req,res)=>{calls++;res.end(JSON.stringify({message:{content:JSON.stringify({answer:'Review complete',citations:[],handoff:false})},prompt_eval_count:10,eval_count:5}))})
 await new Promise<void>(r=>fixture.listen(0,'127.0.0.1',r));const address=fixture.address();assert.ok(address&&typeof address!=='string')
 const settings={...local,url:'http://127.0.0.1:'+address.port+'/api/chat'},call=(b:object)=>omega(db,box,settings)(u.cookie,u.uid,u.office,Date.now(),b),agent=(b:object)=>createBatch8(db,box,settings)(u.cookie,u.uid,u.office,Date.now(),b)
 try{
  const a=await agent({op:'save',config:{...configBody,provider:'ollama',costLimitUsd:0,knowledgeSources:[],mcpTools:[]}})
  await agent({op:'publish',id:a.id,versionId:a.versionId});await agent({op:'enable',id:a.id,enabled:true})
  const source=await call({op:'create',name:'Evidence',document:{kind:'twin',input:{}}})
  const req={op:'delegate',id:source.id,agentId:a.id,requestId:randomUUID(),objective:'Review observed metrics'}
  const r=await call(req);assert.equal((await call(req)).runId,r.runId)
  await runBatch8Worker(db,box,settings);assert.equal(calls,1)
  const second=await call({...req,requestId:randomUUID()});await call({op:'revoke',id:source.id})
  await runBatch8Worker(db,box,settings);assert.equal(calls,1)
  const list=await agent({op:'list'});assert.equal(list.runs.find((x:any)=>x.id===second.runId).status.state,'canceled')
  await assert.rejects(call({...req,requestId:randomUUID()}),/omega_source_not_shareable/)
 }finally{fixture.close();fixture.closeAllConnections();await db.close()}
})
test('migration 026 upgrades 025 without resetting data and rotates all three new encrypted record types',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32)),office='omega-rotation',model=randomUUID(),dataset=randomUUID(),benchmark=randomUUID()
 try{
  await db.exec(readFileSync('schema.sql','utf8'));for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<26).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS version FROM nexus_version')).rows[0].version,25)
  await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')]);await db.query('INSERT INTO organizations(id) VALUES($1)',[office]);await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('omega-rotation',$1,'omega-rotation')",[old.seal('name:omega-rotation','Fixture')])
  await db.exec(readFileSync('migrations/026_omega.sql','utf8'));assert.equal((await db.query<any>('SELECT max(version) AS version FROM nexus_version')).rows[0].version,26)
  for(const [id,kind] of [[model,'model-card'],[dataset,'dataset']])await db.query("INSERT INTO nexus_omega_artifacts(id,office,lineage,revision,kind,name,payload_box,digest,status,owner_uid,created_at) VALUES($1,$2,$1,1,$3,'Fixture',$4,$5,'published',1,1)",[id,office,kind,old.seal('omega-artifact:'+office+':'+id,'fixture'),createHash('sha256').update(JSON.stringify('fixture')).digest('hex')])
  await db.query('INSERT INTO nexus_omega_installations(artifact_id,office,owner_uid,targets_box,created_at) VALUES($1,$2,1,$3,1)',[model,office,old.seal('omega-installation:'+office+':'+model,'fixture')])
  await db.query("INSERT INTO nexus_omega_benchmarks(id,office,model_id,dataset_id,owner_uid,state,created_at,updated_at,result_box) VALUES($1,$2,$3,$4,1,'completed',1,1,$5)",[benchmark,office,model,dataset,old.seal('omega-benchmark:'+office+':'+benchmark,'fixture')])
  const count=await db.transaction(tx=>rotateRecords(async(sql,args)=>(await tx.query<any>(sql,args)).rows,old,next));assert.equal(count,5)
  for(const [table,column,key,id,context] of [['nexus_omega_artifacts','payload_box','id',model,'omega-artifact'],['nexus_omega_artifacts','payload_box','id',dataset,'omega-artifact'],['nexus_omega_installations','targets_box','artifact_id',model,'omega-installation'],['nexus_omega_benchmarks','result_box','id',benchmark,'omega-benchmark']]){
   const v=(await db.query<any>('SELECT '+column+' AS value FROM '+table+' WHERE '+key+'=$1',[id])).rows[0].value
   assert.equal(next.open(context+':'+office+':'+id,v),'fixture');assert.throws(()=>old.open(context+':'+office+':'+id,v))
  }
 }finally{await db.close()}
})

test('OMEGA served HTTP API protects origin, account and tenant and serves the integrated workspace bundle',async()=>{
 process.env.NODE_ENV='test'
 const {config}=await import('../backend/config.ts'),{application}=await import('../server.ts')
 const key=randomBytes(32),settings=config({NODE_ENV:'test',NEXUS_KEY:key.toString('hex'),NEXUS_DATA:':memory:',PORT:'31958',NEXUS_WORKERS:'off'})
 const app=await application(settings);app.server.listen(settings.port,'127.0.0.1');await once(app.server,'listening')
 try{
  const owner=await user(app.db,vault(key),'omega-web')
  const headers={'x-nexus':'hub','x-nexus-account':String(owner.uid),'x-nexus-office':owner.office,'content-type':'application/json',cookie:'nexusLocal='+owner.cookie,origin:settings.origin}
  assert.equal((await fetch(settings.origin+'/api/omega')).status,401)
  const body=JSON.stringify({op:'create',name:'HTTP twin',document:{kind:'twin',input:{}}})
  assert.equal((await fetch(settings.origin+'/api/omega',{method:'POST',headers:{...headers,origin:'https://invalid.example'},body})).status,403)
  const response=await fetch(settings.origin+'/api/omega',{method:'POST',headers,body});assert.equal(response.status,200);const value=await response.json() as any;assert.equal(value.status,'recorded')
  assert.equal((await fetch(settings.origin+'/api/omega',{headers:{...headers,'x-nexus-office':'clip'}})).status,403)
  const bundle=await (await fetch(settings.origin+'/main.js')).text();assert.match(bundle,/OMEGA Command Center/)
 }finally{await app.close()}
})


test('OMEGA randomized experiment and active review rank real supplied data without claiming observational causality or training',()=>{
 const design={outcome:'Requests',assignment:'randomized',protocol:'Fixture randomized independent assignment',treatment:[9,10,11,10,10],control:[1,2,3,2,2],seed:42,permutations:2000}
 const estimated=experiment(design);assert.equal(estimated.estimatedEffect,8);assert.ok(estimated.randomizationPValue<.05);assert.deepEqual(estimated,experiment(design))
 assert.throws(()=>experiment({...design,assignment:'observational'}))
 const review={labels:['yes','no'],capacity:2,maxPerGroup:1,provenance:'Fixture supplied model probability estimates',candidates:[{id:'a',group:'x',probabilities:{yes:.5,no:.5}},{id:'b',group:'x',probabilities:{yes:.6,no:.4}},{id:'c',group:'y',probabilities:{yes:.8,no:.2}}]}
 assert.deepEqual(activeReview(review).selected.map(r=>r.id),['a','c'])
 assert.throws(()=>activeReview({...review,candidates:[{id:'a',group:'x',probabilities:{yes:.4,no:.4}}]}),/invalid_probabilities/)
})
