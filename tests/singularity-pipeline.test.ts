import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runSingularityAnalysis,singularityCatalog} from '../backend/singularity.ts'
import {executePipeline,pipelineSchema} from '../backend/singularity-pipeline.ts'

test('analysis pipeline produces independently checkable chained outputs and input digests',()=>{
 const t=singularityCatalog().tools.find(t=>t.id==='analysis_pipeline')!
 const out=runSingularityAnalysis({tool:t.id,parameters:t.example}).result
 assert.equal(out.completed,2)
 assert.equal(out.steps[0].result.verified,true)
 assert.equal(out.steps[1].result.verified,true)
 assert.match(out.steps[0].inputDigest,/^[0-9a-f]{64}$/)
 assert.notEqual(out.steps[0].outputDigest,out.steps[1].outputDigest)
})
test('pipeline rejects recursion, forward references, overwritten literals, invalid paths and cancellation',()=>{
 const t=singularityCatalog().tools.find(t=>t.id==='analysis_pipeline')!
 const original=t.example as any
 const run=(parameters:unknown)=>runSingularityAnalysis({tool:t.id,parameters})
 for(const change of [
  (a:any)=>{a.steps[0].tool='analysis_pipeline'},
  (a:any)=>{a.steps[0].bindings=[{target:'extra',step:'continuation',path:['head']}]},
  (a:any)=>{a.steps[1].parameters.anchor='0'.repeat(64)},
  (a:any)=>{a.steps[1].bindings[0].path=['nonexistent']},
  (a:any)=>{a.steps[1].bindings[0].path=['__proto__']},
  (a:any)=>{a.steps[1].id=a.steps[0].id},
 ]){const a=structuredClone(original);change(a);assert.throws(()=>run(a),/pipeline_|singularity_invalid_parameters/)}
 const ctrl=new AbortController();ctrl.abort()
 assert.throws(()=>runSingularityAnalysis({tool:t.id,parameters:original},ctrl.signal),/cancelled/)
})
test('pipeline stops before later steps if a step fails or exceeds bounded output',()=>{
 const plan=pipelineSchema.parse({steps:['one','two'].map(id=>({id,tool:'test',parameters:{},bindings:[]}))})
 let calls=0
 assert.throws(()=>executePipeline(plan,()=>true,()=>{calls++;throw Error('step_failed')}),/step_failed/)
 assert.equal(calls,1)
 calls=0
 assert.throws(()=>executePipeline(plan,()=>true,()=>{calls++;return {tool:'test',capabilityIds:[],durationMs:0,result:'x'.repeat(60000)}}),/pipeline_output_budget/)
 assert.equal(calls,1)
})

test('pipeline explicitly verified output gate stops execution on an incorrect result',()=>{
 const plan=pipelineSchema.parse({steps:[
  {id:'one',tool:'test',parameters:{},bindings:[],expect:[{path:['verified'],equals:true}]},
  {id:'two',tool:'test',parameters:{},bindings:[]}
 ]})
 let calls=0
 assert.throws(()=>executePipeline(plan,()=>true,()=>{calls++;return {tool:'test',capabilityIds:[],durationMs:0,result:{verified:false}}}),/pipeline_expectation_failed/)
 assert.equal(calls,1)
})

test('pipeline records tenant-scoped center activity, supports read-only manager discovery, and retains revoked status',async()=>{
 const {openStore}=await import('../backend/db.ts'),{vault}=await import('../backend/security.ts'),{omega}=await import('../backend/omega.ts'),{issue}=await import('../backend/accounts.ts')
 const {randomBytes,randomUUID}=await import('node:crypto')
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32))
 try{
  async function member(office:string,role:string,strong:boolean){
   const login=randomUUID(),now=Date.now()
   return db.tx(async q=>{
    const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,box.seal('name:'+login,'Fixture')])
    await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office])
    await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role])
    return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',now,strong)}
   })
  }
  const owner=await member('pipeline-owner','manager',true),other=await member('pipeline-other','manager',true),employee=await member(owner.office,'employee',true),weak=await member(owner.office,'manager',false)
  const run=omega(db,box,{provider:'none',model:'',url:''})
  const call=(p:typeof owner,body:object,signal?:AbortSignal)=>run(p.cookie,p.uid,p.office,Date.now(),body,signal)
  const tool=singularityCatalog().tools.find(t=>t.id==='analysis_pipeline')!
  const body={op:'create',name:'Pipeline fixture',document:{kind:'analysis',input:{tool:tool.id,parameters:tool.example}}}
  await assert.rejects(call(employee,{op:'singularityActivity'}),/manager_required/)
  await assert.rejects(call(weak,body))
  const rec=await call(owner,body)
  assert.equal(rec.document.result.result.completed,2)
  const activity=await call(owner,{op:'singularityActivity'})
  assert.equal(activity.counts.recorded,1)
  assert.equal(activity.recent[0].id,rec.id)
  assert.ok(activity.centers.some((c:any)=>c.recorded===1))
  assert.ok(!JSON.stringify(activity).includes('decisionDigest'))
  assert.ok((await call(other,{op:'singularityActivity'})).recent.length===0)
  await call(owner,{op:'revoke',id:rec.id})
  const revoked=await call(owner,{op:'singularityActivity'})
  assert.equal(revoked.counts.revoked,1)
  assert.equal(revoked.recent[0].status,'revoked')
  const snapshot=async()=>call(owner,{op:'create',name:'Actual tenant state',document:{kind:'twin',input:{}}})
  const first=await snapshot()
  assert.equal(first.document.result.entitySets.find((x:any)=>x.kind==='employees').total,1)
  await member(owner.office,'employee',true)
  const second=await snapshot()
  const diff=await call(owner,{op:'compare',first:first.id,second:second.id})
  const employees=diff.entityChanges.find((x:any)=>x.kind==='employees')
  assert.equal(employees.comparable,true);assert.equal(employees.added.length,1);assert.equal(employees.removed.length,0)
  assert.match(employees.added[0],/^[a-f0-9]{64}$/)
  await assert.rejects(call(other,{op:'compare',first:first.id,second:second.id}),/omega_artifact_missing/)
  const controller=new AbortController();controller.abort()
  await assert.rejects(call(owner,{op:'singularityActivity'},controller.signal),/cancelled/)
 }finally{await db.close()}
})
