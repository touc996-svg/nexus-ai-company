import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {chooseCognitive,executeCognitive,cognitiveRequest} from '../backend/cognitive.ts'
import {benchmark} from '../scripts/cognitive-benchmark.ts'
import {openStore,scope} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {computationApi} from '../backend/computation-api.ts'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import {voiceConversation} from '../backend/batch8-voice.ts'
import {loadVoiceMemory} from '../backend/voice-memory.ts'
import type {AIConfig} from '../backend/ai.ts'
import {createServer} from 'node:http'
const signal=new AbortController().signal
const settings:AIConfig={provider:'none',model:'',url:''}
function evaluate(prompt:string){const selected=chooseCognitive(prompt);assert.ok(selected,prompt);return executeCognitive(selected,signal)}
test('V0.10 challenge and generalization references reproduce 500/500 without a model',()=>{
 const rows=benchmark();assert.equal(rows.reduce((s,r)=>s+r.total,0),500);for(const row of rows)assert.deepEqual(row.failures,[])
})
test('composition, exact fractions, linear substitution, legacy operations and circuit interference',()=>{
 const samples=[
  ['Calculate (0.1+0.2)*3','0.9'],['Calculate -2**2','-4'],['Calculate 2**3**2','512'],
  ['Calculate -19 % 4','1'],['Calculate -19 // 4','-5'],['Calculate mean([4,8,12])*sqrt(81)','72'],
  ['What does Python len(set([1,1,2,3])) return?','3'],['What does Python list(range(2,10,3)) return?','[2, 5, 8]'],
  ['Solve for x in 3x - 2 = 10.','4'],['What is the determinant of [[2,3],[4,5]]?','-2'],
  ['Convert 0.1 mm to km','0.0000001'],['On 1 qubits initialized to zero, apply H 0; H 0. Probability of 0?','1'],
  ['On 1 qubits initialized to zero, apply H 0; S 0; Z 0; S 0; H 0. Probability of 0?','1'],
  ['Item 1 has code A. Item 2 has code B. Update only item 2 to C. Return item 1 code.','A']
 ]
 for(const [prompt,expected] of samples)assert.equal(evaluate(prompt).answer,expected,prompt)
 assert.deepEqual(evaluate('Calculate (1/3)').computation.exact,{numerator:'1',denominator:'3'})
 assert.equal(cognitiveRequest('October revenue: $45,000. November revenue: $57,000. December revenue: $68,000. Calculate growth and January forecast.').answer.includes('83628.07'),true)
 assert.equal(cognitiveRequest('What is the capital of Haiti?').verification.status,'unsupported')
})
test('hostile code, excessive resources, invalid math, mismatched dimensions and cancellation fail closed',()=>{
 for(const prompt of [
  'Python: what is __import__(os)?','Calculate 2**1000000000','Calculate 1/(2-2)',
  'Calculate '+ '('.repeat(40)+'1'+')'.repeat(40),'Calculate sum(range(1000000000))',
  'Calculate sorted([1,2]).constructor','Calculate 999999999999999**12','Calculate sqrt(-1)',
  'Convert 1 kg to m','Find x if 0x + 2 = 3.','On 11 qubits initialized to zero, apply H 0. Probability of 00000000000?',
  'On 2 qubits initialized to zero, apply CX 0,0. Probability of 00?',
  'On 1 qubits initialized to zero, apply '+Array(65).fill('H 0').join('; ')+'. Probability of 0?'
 ])assert.throws(()=>evaluate(prompt),prompt)
 const c=new AbortController();c.abort();assert.throws(()=>executeCognitive(chooseCognitive('Calculate (2+3)*5')!,c.signal),/cancelled/)
 assert.throws(()=>evaluate('Calculate 2+3 and send money'))
})
async function member(db:Awaited<ReturnType<typeof openStore>>,office:string,role='manager'){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),cookie:await issue(q,p.id,'',Date.now(),true)}})
}
test('manager computation API authenticates and scopes, rejects unauthorized or canceled calls',async()=>{
 const db=await openStore(undefined,':memory:'),office='cognitive-api'
 try{
 const owner=await member(db,office),other=await member(db,'cognitive-other'),customer=await member(db,office,'employee')
 const api=computationApi(db,settings),input={op:'cognitive',input:'Calculate sum(sorted([7,4,-7]))'}
 const r=await api(owner.cookie,owner.uid,office,Date.now(),input,signal);assert.ok('answer' in r);assert.equal(r.answer,'4')
 await assert.rejects(api(other.cookie,other.uid,office,Date.now(),input,signal))
 await assert.rejects(api(customer.cookie,customer.uid,office,Date.now(),input,signal))
 const abort=new AbortController();abort.abort();await assert.rejects(api(owner.cookie,owner.uid,office,Date.now(),input,abort.signal),/cancelled/)
 }finally{await db.close()}
})
test('persistent custom agent uses cognitive kernel before model dispatch and enforces first-call budget and disable',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='cognitive-agent',owner=await member(db,office)
 let calls=0;const fixture=createServer((req,res)=>{calls++;res.writeHead(500);res.end()});await new Promise<void>(r=>fixture.listen(0,'127.0.0.1',r))
 const address=fixture.address();assert.ok(address&&typeof address!=='string')
 const ai:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 const api=createBatch8(db,box,ai),call=(data:object)=>api(owner.cookie,owner.uid,office,Date.now(),data)
 try{
  const a=await call({op:'save',config:{name:'Cognitive',instructions:'Compute supplied numbers',responsibilities:'Review',provider:'ollama',model:'fixture',knowledgeSources:[],mcpTools:[],usageLimit:1,costLimitUsd:0,maxTokens:128,timeoutMs:10000}})
  await call({op:'publish',id:a.id,versionId:a.versionId});await call({op:'enable',id:a.id,enabled:true})
  for(let i=0;i<2;i++){await call({op:'run',id:a.id,message:'Calculate sum(sorted([7,4,-7]))',messageId:randomUUID()});await runBatch8Worker(db,box,ai)}
  const runs=await db.tx(async q=>{await scope(q,owner.uid,office);return q('SELECT id,status,result_box FROM nexus_custom_runs WHERE office=$1',[office])})
  assert.equal(runs.filter(r=>r.status==='completed').length,1);assert.equal(runs.filter(r=>r.status==='failed').length,1)
  const r=runs.find(r=>r.status==='completed')!;assert.equal(box.open<any>('custom-result:'+office+':'+r.id,r.result_box).answer,'4');assert.equal(calls,0)
  await call({op:'enable',id:a.id,enabled:false});await assert.rejects(call({op:'run',id:a.id,message:'Calculate (1+2)*3',messageId:randomUUID()}))
 }finally{fixture.close();fixture.closeAllConnections();await db.close()}
})
test('confirmed voice cognition works without Ollama, persists encrypted session memory and rejects cross-tenant session',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='cognitive-voice',owner=await member(db,office),other=await member(db,'cognitive-other'),id=randomUUID()
 try{
  await db.tx(async q=>{await scope(q,owner.uid,office);await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'browser','connected','en-US',$4)",[id,office,owner.uid,Date.now()])})
  const events:any[]=[];const prompt='Calculate sum(sorted([7,4,-7]))'
  await voiceConversation(db,box,settings,owner.cookie,owner.uid,office,{id,text:prompt},signal,e=>events.push(e))
  assert.equal(events.find(e=>e.type==='delta')?.text,'4');assert.equal(events.find(e=>e.type==='done')?.verification.status,'computed_from_supplied_inputs')
  const memory=await db.tx(async q=>{await scope(q,owner.uid,office);return loadVoiceMemory(q,box,office,owner.uid,id,'calculate',8,60,true,Date.now())})
  assert.ok(JSON.stringify(memory).includes(prompt));assert.ok(JSON.stringify(memory).includes('4'))
  await assert.rejects(voiceConversation(db,box,settings,other.cookie,other.uid,'cognitive-other',{id,text:prompt},signal,()=>{}))
 }finally{await db.close()}
})
