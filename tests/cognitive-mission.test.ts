import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,scope} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {approveMissionExecution} from '../backend/agent-authorization.ts'
import {scheduleMissionGraph} from '../backend/agent-scheduler.ts'
import {runAuthorizedAgentWorker} from '../backend/authorized-agent-worker.ts'
import {chooseCognitive,executeCognitive} from '../backend/cognitive.ts'
test('fresh arithmetic invariants and circuit probabilities beyond transferred benchmark templates',()=>{
 const compute=(p:string)=>Number(executeCognitive(chooseCognitive(p)!).answer)
 for(let a=-13;a<=13;a++)for(let b=1;b<=5;b++){
  assert.equal(compute('Calculate ('+a+'+'+b+')**2-'+a+'*'+a),2*a*b+b*b)
  assert.equal(compute('Calculate ('+a+'*'+b+')/'+b),a)
 }
 const probability=['00','01','10','11'].map(bits=>compute('On 2 qubits initialized to zero, apply H 1; CX 1,0; S 0. Probability of '+bits+'?'))
 assert.deepEqual(probability,[.5,0,0,.5])
})
test('mission worker calls only bounded computation, persists encrypted result and denies exhausted budget',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='cognitive-mission',missionId=randomUUID()
 try{
  const owner=await db.tx(async q=>{
   const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
   await q('INSERT INTO organizations(id) VALUES($1)',[office])
   await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id])
   const uid=Number(p.id),cookie=await issue(q,uid,'',Date.now(),true)
   await scope(q,uid,office)
   await q("INSERT INTO nexus_missions(id,office,created_by,objective,status,payload,created_at,updated_at) VALUES($1,$2,$3,'Cognitive test','queued',$4,$5,$5)",[missionId,office,uid,box.seal('mission:'+missionId,'{}'),Date.now()])
   await q("INSERT INTO nexus_agent_configs(office,agent_id,enabled,usage_limit,cost_limit_usd,updated_at) VALUES($1,'cognitive-test',true,1,0,$2)",[office,Date.now()])
   return {uid,cookie}
  })
  await db.tx(q=>approveMissionExecution(q,owner.uid,office,missionId,Date.now(),owner.cookie))
  await db.tx(q=>scheduleMissionGraph(q,box,owner.uid,office,missionId,[
   {id:'first',agentId:'cognitive-test',taskType:'precision',payload:'Calculate sum(sorted([8,3,-8]))',dependsOn:[],priority:5,maxAttempts:1},
   {id:'second',agentId:'cognitive-test',taskType:'precision',payload:'Calculate (4+3)*2',dependsOn:['first'],priority:5,maxAttempts:1}
  ],Date.now()))
  const context={uid:owner.uid,office,missionId,workerId:'cognitive-fixture'}
  const noProvider=async()=>{assert.fail('precision must not dispatch arbitrary executor')}
  await runAuthorizedAgentWorker(db,box,context,noProvider)
  await runAuthorizedAgentWorker(db,box,context,noProvider)
  const result=await db.tx(async q=>{await scope(q,owner.uid,office);return q('SELECT id,status,result FROM nexus_agent_tasks WHERE office=$1 AND mission_id=$2',[office,missionId])})
  const completed=result.find(r=>r.status==='completed');assert.ok(completed);assert.equal(JSON.parse(box.open<string>('agent-result:'+completed.id,completed.result)).answer,'3')
  assert.equal(result.filter(r=>r.status==='failed').length,1)
 }finally{await db.close()}
})
