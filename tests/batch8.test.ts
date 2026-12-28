import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {randomBytes,randomUUID,createHmac} from 'node:crypto'
import {openStore,scope} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {createBatch8,a2aCard,a2aRpc,runBatch8Worker} from '../backend/batch8.ts'
import {connectorProviders,connectorTarget,connectorRequest,verifyConnectorWebhook} from '../backend/batch8-connectors.ts'
import {externalJson} from '../backend/batch8-http.ts'
import {streamOllama} from '../backend/batch8-voice.ts'
import type {AIConfig} from '../backend/ai.ts'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
async function fixture(handler:(req:IncomingMessage,res:ServerResponse)=>void){
 const s=createServer(handler);await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();assert.ok(a&&typeof a!=='string')
 return {url:'http://127.0.0.1:'+a.port,close:()=>{s.close();s.closeAllConnections()}}
}
test('Batch 8 custom versions, authenticated A2A tasks, queue claims, department quota, revocation and isolation survive restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'batch8-')),box=vault(randomBytes(32)),now=Date.now()
 let calls=0
 const f=await fixture((_req,res)=>{calls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:{content:JSON.stringify({answer:'Fixture response',citations:[],handoff:false})},prompt_eval_count:10,eval_count:5}))})
 const settings:AIConfig={provider:'ollama',model:'fixture',url:f.url+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 let db=await openStore(undefined,dir)
 try{
  async function person(office:string,role:string){
   return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:p.id,cookie:await issue(q,p.id,'',now,true)}})
  }
  const owner=await person('batch8-one','manager'),other=await person('batch8-two','manager'),employee=await person('batch8-one','employee')
  let api=createBatch8(db,box,settings)
  const call=(input:object)=>api(owner.cookie,owner.uid,'batch8-one',Date.now(),input)
  const conf={name:'Fixture',instructions:'Use approved evidence',responsibilities:'Review',provider:'ollama',model:'fixture',knowledgeSources:[],mcpTools:[],usageLimit:2,costLimitUsd:0,maxTokens:128,timeoutMs:10000}
  await assert.rejects(api(employee.cookie,employee.uid,'batch8-one',now,{op:'list'}),/manager_required/)
  const draft=await call({op:'save',config:conf});await assert.rejects(call({op:'run',id:draft.id,message:'hello',messageId:randomUUID()}),/agent_not_enabled/)
  await call({op:'publish',id:draft.id,versionId:draft.versionId});await call({op:'enable',id:draft.id,enabled:true})
  const newer=await call({op:'save',id:draft.id,config:{...conf,name:'Version two'}})
  await call({op:'publish',id:draft.id,versionId:newer.versionId});await call({op:'publish',id:draft.id,versionId:draft.versionId})
  assert.equal((await call({op:'list'})).agents[0].publishedId,draft.versionId)
  const peer=await call({op:'peer',id:draft.id,name:'fixture',expiresAt:now+600000})
  const auth='Bearer '+peer.token
  assert.equal((await a2aCard(db,box,auth,'https://example.com',now)).protocolVersion,'0.3.0')
  await assert.rejects(a2aCard(db,box,auth.slice(0,-1)+'!', 'https://example.com',now))
  const message={jsonrpc:'2.0',id:1,method:'message/send',params:{message:{kind:'message',role:'user',messageId:randomUUID(),parts:[{kind:'text',text:'Review'}]}}}
  const task=await a2aRpc(db,box,auth,message,now);assert.equal(task.result.status.state,'submitted')
  assert.equal((await a2aRpc(db,box,auth,message,now)).result.id,task.result.id)
  assert.equal((await api(other.cookie,other.uid,'batch8-two',now,{op:'list'})).runs.length,0)
  await db.close();db=await openStore(undefined,dir);api=createBatch8(db,box,settings)
  await Promise.all([runBatch8Worker(db,box,settings),runBatch8Worker(db,box,settings)])
  const completed=await a2aRpc(db,box,auth,{jsonrpc:'2.0',id:2,method:'tasks/get',params:{id:task.result.id}},Date.now())
  assert.equal(completed.result.status.state,'completed');assert.equal(calls,1)
  await call({op:'department',department:'sales',agentId:draft.id,enabled:true,usageLimit:1,costLimitUsd:0,objective:'Review approved evidence'})
  await call({op:'departmentRun',department:'sales',message:'Review',messageId:randomUUID()});await runBatch8Worker(db,box,settings)
  assert.equal(calls,2)
  await call({op:'departmentRun',department:'sales',message:'Review again',messageId:randomUUID()});await runBatch8Worker(db,box,settings)
  assert.equal(calls,2)
  const metrics=(await call({op:'list'})).metrics;assert.ok(metrics.some((m:any)=>m.department==='sales'&&m.status==='completed'))
  await call({op:'peerRevoke',id:peer.id});await assert.rejects(a2aRpc(db,box,auth,message,Date.now()))
  await call({op:'revoke',id:draft.id});await assert.rejects(call({op:'enable',id:draft.id,enabled:true}))
  await assert.rejects(call({op:'run',id:draft.id,message:'No',messageId:randomUUID()}))
 }finally{await db.close();f.close();await rm(dir,{force:true,recursive:true})}
})
test('Batch 8 first provider call is blocked when estimated usage exceeds custom cost ceiling',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),now=Date.now();let calls=0
 const f=await fixture((_req,res)=>{calls++;res.end('{}')})
 const settings:AIConfig={provider:'ollama',model:'fixture',url:f.url,inputPricePerMillion:1,outputPricePerMillion:1}
 try{
  const owner=await db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q("INSERT INTO organizations(id) VALUES('batch8-budget')");await q("INSERT INTO members(office,uid,role,active) VALUES('batch8-budget',$1,'manager',true)",[p.id]);return {uid:p.id,cookie:await issue(q,p.id,'',now,true)}})
  const api=createBatch8(db,box,settings),call=(input:object)=>api(owner.cookie,owner.uid,'batch8-budget',Date.now(),input)
  const draft=await call({op:'save',config:{name:'Budget',instructions:'Test',provider:'ollama',model:'fixture',knowledgeSources:[],mcpTools:[],usageLimit:1,costLimitUsd:0,maxTokens:128,timeoutMs:10000}})
  await call({op:'publish',id:draft.id,versionId:draft.versionId});await call({op:'enable',id:draft.id,enabled:true})
  await call({op:'run',id:draft.id,message:'Review',messageId:randomUUID()});await runBatch8Worker(db,box,settings)
  assert.equal(calls,0);assert.equal((await call({op:'list'})).runs[0].status.state,'failed')
 }finally{await db.close();f.close()}
})
test('all nine connector adapters use fixed API endpoints; outbound HTTP auth, cancellation and SSRF are real',async()=>{
 const hosts=['https://test.my.salesforce.com','https://api.hubapi.com','https://slack.com','https://graph.microsoft.com','https://www.googleapis.com','https://graph.microsoft.com','https://api.github.com','https://test.atlassian.net','https://api.stripe.com']
 for(let i=0;i<connectorProviders.length;i++)assert.ok(connectorTarget(connectorProviders[i],hosts[i],'owner/repo').url.startsWith(hosts[i]+'/'))
 assert.throws(()=>connectorTarget('Stripe','https://attacker.invalid','x'))
 const f=await fixture((req,res)=>{if(req.url==='/slow')return;assert.equal(req.headers.authorization,'Bearer fixture-token');res.end(JSON.stringify({ok:true}))})
 try{
  assert.deepEqual(await externalJson(f.url+'/health','127.0.0.1','GET','fixture-token'),{ok:true})
  const abort=new AbortController();setTimeout(()=>abort.abort(),40)
  await assert.rejects(externalJson(f.url+'/slow','127.0.0.1','GET','fixture-token',undefined,abort.signal))
  await assert.rejects(externalJson('https://10.0.0.1','10.0.0.1','GET',''))
 }finally{f.close()}
})
test('Ollama streaming parses partial deltas and aborts obsolete generations',async()=>{
 const f=await fixture((_req,res)=>{res.setHeader('Content-Type','application/x-ndjson');res.write(JSON.stringify({message:{content:'Bon'}})+'\n');setTimeout(()=>{res.end(JSON.stringify({message:{content:'jou'},done:true,prompt_eval_count:10,eval_count:2})+'\n')},100)})
 try{
  const settings:AIConfig={provider:'ollama',model:'fixture',url:f.url,inputPricePerMillion:0,outputPricePerMillion:0},parts:string[]=[]
  const result=await streamOllama(settings,[{role:'user',content:'Hi'}],new AbortController().signal,t=>parts.push(t));assert.deepEqual(parts,['Bon','jou']);assert.equal(result.answer,'Bonjou')
  const abort=new AbortController();await assert.rejects(streamOllama(settings,[],abort.signal,()=>abort.abort()))
 }finally{f.close()}
})

test('connector fixture authenticates and follows bounded cursors, rejects forged and stale webhook signatures',async()=>{
 let count=0
 const f=await fixture((req,res)=>{assert.equal(req.headers.authorization,'Bearer fixture');count++;res.end(JSON.stringify({ok:true,channels:[{id:String(count)}],response_metadata:{next_cursor:count<3?'cursor-'+count:''}}))})
 try{
  const result=await connectorRequest('Slack','https://slack.com','channel','fixture',undefined,undefined,undefined,(url,_hosts,method,token,body,signal,headers)=>externalJson(f.url+new URL(url).pathname+new URL(url).search,'127.0.0.1',method,token,body,signal,headers))
  assert.equal(count,3);assert.equal(result.pages.length,3)
  const now=Date.now(),stamp=String(Math.floor(now/1000)),raw=Buffer.from(JSON.stringify({id:'evt_fixture'})),secret='fixture'
  const signature=createHmac('sha256',secret).update(stamp+'.').update(raw).digest('hex')
  const headers={'stripe-signature':'t='+stamp+',v1='+signature}
  assert.equal(verifyConnectorWebhook('Stripe',secret,raw,headers,now),'evt_fixture')
  assert.throws(()=>verifyConnectorWebhook('Stripe','wrong',raw,headers,now),/signature/)
  assert.throws(()=>verifyConnectorWebhook('Stripe',secret,raw,headers,now+360000),/timestamp/)
 }finally{f.close()}
})

test('rotation covers all Batch 8 encrypted record classes including old custom agent payloads',async()=>{
 const {PGlite}=await import('@electric-sql/pglite'),{readFileSync,readdirSync}=await import('node:fs'),{rotateRecords}=await import('../backend/maintenance.ts')
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32)),office='rotation-eight'
 const id=()=>randomUUID(),a=id(),v=id(),d=id(),p=id(),r=id(),c=id(),action=id(),dispatch=id(),vs=id(),vt=id()
 const records:{table:string;column:string;id:string;purpose:string}[]=[]
 const seal=(table:string,column:string,id:string,purpose:string)=>{records.push({table,column,id,purpose});return old.seal(purpose,'fixture')}
 try{
  await db.exec(readFileSync('schema.sql','utf8'));for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
  await db.query('INSERT INTO organizations(id) VALUES($1)',[office])
  await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('rotation-eight',$1,'rotation-eight')",[old.seal('name:rotation-eight','fixture')])
  await db.query('INSERT INTO nexus_custom_agents(id,office,payload,created_at) VALUES($1,$2,$3,1)',[a,office,seal('nexus_custom_agents','payload',a,'custom-agent:'+a)])
  await db.query('INSERT INTO nexus_custom_versions(id,office,agent_id,payload,created_at) VALUES($1,$2,$3,$4,1)',[v,office,a,seal('nexus_custom_versions','payload',v,'custom-version:'+office+':'+v)])
  await db.query("INSERT INTO nexus_departments(id,office,department,agent_id,call_limit,cost_limit,objective_box,owner_uid,updated_at) VALUES($1,$2,'sales',$3,1,0,$4,1,1)",[d,office,a,seal('nexus_departments','objective_box',d,'department-objective:'+office+':'+d)])
  await db.query("INSERT INTO nexus_a2a_peers(id,office,agent_id,owner_uid,name,credential_box,expires_at,created_at) VALUES($1,$2,$3,1,'fixture',$4,100,1)",[p,office,a,seal('nexus_a2a_peers','credential_box',p,'a2a-credential:'+office+':'+p)])
  await db.query("INSERT INTO nexus_a2a_dispatches(id,office,peer_id,request_key,request_hash,status,result_box,created_at) VALUES($1,$2,$3,'fixture','hash','completed',$4,1)",[dispatch,office,p,seal('nexus_a2a_dispatches','result_box',dispatch,'a2a-dispatch:'+office+':'+dispatch)])
  await db.query("INSERT INTO nexus_custom_runs(id,office,agent_id,version_id,owner_uid,peer_id,message_id,input_box,result_box,status,created_at,updated_at) VALUES($1,$2,$3,$4,1,$5,'fixture',$6,$7,'completed',1,1)",[r,office,a,v,p,seal('nexus_custom_runs','input_box',r,'custom-input:'+office+':'+r),seal('nexus_custom_runs','result_box',r,'custom-result:'+office+':'+r)])
  await db.query("INSERT INTO nexus_connectors(id,office,provider,endpoint,resource,credential_box,webhook_box,snapshot_box,owner_uid,expires_at,updated_at) VALUES($1,$2,'Slack','https://slack.com','fixture',$3,$4,$5,1,100,1)",[c,office,seal('nexus_connectors','credential_box',c,'connector-credential:'+office+':'+c),seal('nexus_connectors','webhook_box',c,'connector-webhook:'+office+':'+c),seal('nexus_connectors','snapshot_box',c,'connector-snapshot:'+office+':'+c)])
  await db.query("INSERT INTO nexus_connector_actions(id,office,connector_id,action_key,input_box,result_box,status,created_at,updated_at) VALUES($1,$2,$3,'fixture',$4,$5,'completed',1,1)",[action,office,c,seal('nexus_connector_actions','input_box',action,'connector-action:'+office+':'+action),seal('nexus_connector_actions','result_box',action,'connector-result:'+office+':'+action)])
  await db.query("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,1,'browser','connected','en-US',1)",[vs,office])
  await db.query("INSERT INTO nexus_voice_turns(id,office,uid,session_id,input_box,result_box,status,created_at) VALUES($1,$2,1,$3,$4,$5,'completed',1)",[vt,office,vs,seal('nexus_voice_turns','input_box',vt,'voice-input:'+office+':'+vt),seal('nexus_voice_turns','result_box',vt,'voice-result:'+office+':'+vt)])
  const count=await db.transaction(tx=>rotateRecords(async(s,args)=>(await tx.query<any>(s,args)).rows,old,next))
  assert.equal(count,records.length+1)
  for(const entry of records){const row=(await db.query<any>('SELECT '+entry.column+' AS value FROM '+entry.table+' WHERE id=$1',[entry.id])).rows[0];assert.equal(next.open(entry.purpose,row.value),'fixture');assert.throws(()=>old.open(entry.purpose,row.value))}
 }finally{await db.close()}
})
