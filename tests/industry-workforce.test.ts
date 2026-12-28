import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID,randomBytes} from 'node:crypto'
import {openStore,scope,type Store} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {industryOperations} from '../backend/industry-operations.ts'
import {industryWorkforce} from '../backend/industry-workforce.ts'
import {industryEvaluation} from '../backend/industry-evaluation.ts'
import {industryTemplates} from '../lib/industry-templates.ts'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import {liveOperationsSnapshot} from '../backend/live-operations.ts'
import type {AIConfig} from '../backend/ai.ts'

test('750 distinct synthetic quote fixtures independently evaluate prices, durations, package inclusions, hours and eligibility; price corruption detected',()=>{
 let passed=0
 for(const catalog of industryTemplates){
  const report=industryEvaluation(catalog,catalog.id)
  assert.equal(report.cases,250)
  assert.equal(report.failed,0,JSON.stringify(report.failures))
  passed+=report.passed
 }
 assert.equal(passed,750)
 const changed=structuredClone(industryTemplates[0]);changed.plans[0].cents++
 assert.equal(industryEvaluation(changed,changed.id).failed,25)
})
async function actor(db:Store,office:string,role='manager',strong=true){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),cookie:await issue(q,p.id,'',Date.now(),strong)}})
}
test('37 real custom agents, authorized local model fixture dispatch, linked departments, Agent Observatory, evaluation, authorization and revocation',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32))
 let calls=0
 const provider=createServer((req,res)=>{
  let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
   calls++
   const prompt=JSON.parse(JSON.parse(body).messages[1].content);assert.ok(JSON.stringify(prompt).includes('VANTERRA'));assert.ok(prompt.sources.length>=3)
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify({message:{content:JSON.stringify({answer:'Fixture review',citations:[prompt.sources[0].id],handoff:false})},prompt_eval_count:10,eval_count:5}))
  })
 })
 await new Promise<void>(r=>provider.listen(0,'127.0.0.1',r))
 const address=provider.address();assert.ok(address&&typeof address!=='string')
 const local:AIConfig={provider:'ollama',model:'local-fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 try{
  const creator=await actor(db,'workforce-creator'),outsider=await actor(db,'workforce-other')
  const provision=industryOperations(db,box),workforce=industryWorkforce(db,box,local)
  const sites=[]
  for(const template of industryTemplates){
   const provisioned=await provision(creator.cookie,creator.uid,'workforce-creator',Date.now(),{op:'provision',template:template.id,confirmSynthetic:true})
   assert.ok('office' in provisioned)
   const {office}=provisioned
   sites.push(office)
   const call=(input:object)=>workforce(creator.cookie,creator.uid,office,Date.now(),input)
   const employee=await actor(db,office,'employee'),weak=await actor(db,office,'manager',false)
   const initial=await call({op:'list'})
   assert.ok('agents' in initial)
   assert.equal(initial.agents.filter(a=>a.configured).length,0)
   await assert.rejects(workforce(outsider.cookie,outsider.uid,office,Date.now(),{op:'list'}))
   await assert.rejects(workforce(employee.cookie,employee.uid,office,Date.now(),{op:'activate',confirmSynthetic:true}),/manager_required/)
   await assert.rejects(workforce(weak.cookie,weak.uid,office,Date.now(),{op:'activate',confirmSynthetic:true}))
   await assert.rejects(industryWorkforce(db,box,{...local,url:'https://example.invalid'})(creator.cookie,creator.uid,office,Date.now(),{op:'activate',confirmSynthetic:true}),/local_ollama_model_required/)
   const activated=await call({op:'activate',confirmSynthetic:true})
   assert.equal('created'in activated&&activated.created,template.plannedAgents)
   const state=await call({op:'list'})
   assert.ok('agents' in state && 'links' in state)
   assert.equal(state.agents.filter(a=>a.enabled).length,template.plannedAgents)
   assert.ok(state.links.some(l=>l.source==='support'&&l.target==='operations'))
   const result=await call({op:'activate',confirmSynthetic:true})
   assert.equal('created'in result&&result.created,0)
   const evaluation=await call({op:'evaluate'})
   assert.equal('passed'in evaluation&&evaluation.passed,250)
   const observed=await db.tx(async q=>{await scope(q,creator.uid,office);return liveOperationsSnapshot(q,office,creator.uid,Date.now())})
   assert.equal(observed.customAgents.filter(a=>a.enabled).length,template.plannedAgents)
   const controls=createBatch8(db,box,local),existing=await controls(creator.cookie,creator.uid,office,Date.now(),{op:'list'})
   assert.equal(existing.agents.length,template.plannedAgents)
   assert.ok(existing.versions.every((v:any)=>v.config.costLimitUsd===0&&v.config.usageLimit===12&&v.config.mcpTools.length===0&&v.config.knowledgeSources.length===3))
  }
  assert.equal(calls,0,'No model dispatch during activation')
  const office=sites[0],batch=createBatch8(db,box,local),call=(data:object)=>batch(creator.cookie,creator.uid,office,Date.now(),data)
  await call({op:'departmentRun',department:'support',message:'Review our published facility policies',messageId:randomUUID()})
  for(let i=0;i<3;i++)assert.equal(await runBatch8Worker(db,box,local),true)
  assert.equal(calls,3,'Real HTTP protocol fixture executed three linked departments')
  const view=await call({op:'list'})
  assert.equal(view.runs.filter((r:any)=>r.status.state==='completed').length,3)
  const source=view.departments.find((d:any)=>d.department==='support')
  await call({op:'revoke',id:source.agent_id})
  await workforce(creator.cookie,creator.uid,office,Date.now(),{op:'activate',confirmSynthetic:true})
  await assert.rejects(call({op:'run',id:source.agent_id,message:'No',messageId:randomUUID()}),/agent_not_enabled/)
  const state=await workforce(creator.cookie,creator.uid,office,Date.now(),{op:'list'})
  assert.ok('agents'in state&&state.agents.some(a=>a.id===source.agent_id&&a.revoked&&!a.enabled))
  assert.equal(await db.tx(async q=>{await scope(q,creator.uid,office);return (await q('SELECT count(*)::int AS n FROM nexus_agent_usage WHERE office=$1',[office]))[0].n}),6)
 }finally{provider.close();provider.closeAllConnections();await db.close()}
})
