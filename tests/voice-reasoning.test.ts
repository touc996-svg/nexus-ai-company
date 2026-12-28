import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calculate,chooseCalculation,executiveCalculation,verifyAssertions} from '../backend/precision.ts'
import {runDataset,sandboxConfigured} from '../backend/python-isolation.ts'
import {captureAllowed,resemblesPlayback,VoiceCaptureRecovery} from '../app/voice-lifecycle.ts'
import {readLocalConfig} from '../backend/local-config.ts'
import {mkdtemp,writeFile,chmod,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {computationApi} from '../backend/computation-api.ts'
import {openStore} from '../backend/db.ts'
const prompt='October revenue: $45,000. November revenue: $57,000. December revenue: $68,000. Calculate growth and January forecast.'
test('automatic financial regression uses exact rational growth and independent verification',()=>{
 const c=chooseCalculation(prompt);assert.ok(c);const x=executiveCalculation(c)
 assert.deepEqual(x.computation.values,{period1GrowthPercent:'26.6667',period2GrowthPercent:'19.2982',totalGrowthPercent:'51.1111',averageMonthlyGrowthPercent:'22.9825',nextPeriodForecast:'83628.07'})
 assert.equal(x.verification.status,'numerically_validated');assert.equal(x.trace[0].tool,'precision.calculate')
 assert.equal(chooseCalculation('forecast future revenue without data'),null)
 assert.equal(calculate({operation:'add',a:'0.1',b:'0.2'}).values.result,'0.3000')
 assert.throws(()=>calculate({operation:'divide',a:'1',b:'0'}),/division_by_zero/)
 assert.throws(()=>calculate({operation:'convert',value:'1',from:'m',to:'kg'}),/incompatible_units/)
 assert.equal(calculate({operation:'compound',principal:'100',rate:'10',periods:2}).values.result,'121.00')
})
test('structured reasoning flags contradiction, unsupported facts, wrong calculation and omissions',()=>{
 const r=verifyAssertions({assumptions:['sample'],claims:[{key:'a',value:'yes',evidence:'unverified'},{key:'a',value:'no',evidence:'assumption'},{key:'b',value:'9',evidence:'calculation',calculation:{operation:'add',a:'1',b:'2'},field:'result'}],required:['a','b','c']})
 assert.equal(r.status,'inconsistent');assert.deepEqual(r.contradictions,['a']);assert.deepEqual(r.unsupported,['a']);assert.deepEqual(r.incorrect,['b']);assert.deepEqual(r.missing,['c'])
})
test('capture gates automatic continuation, pause, pending approval, and speaker echo',async()=>{
 const initial={active:true,paused:false,enabled:true,running:false,pendingAction:false,working:false,speaking:false,headset:false}
 assert.equal(captureAllowed(initial),true)
 assert.equal(captureAllowed({...initial,speaking:true}),false)
 assert.equal(captureAllowed({...initial,speaking:true,headset:true}),true)
 assert.equal(captureAllowed({...initial,paused:true}),false)
 assert.equal(captureAllowed({...initial,pendingAction:true}),false)
 assert.equal(resemblesPlayback('Hello there!','Hello there, how are you?'),true)
 assert.equal(resemblesPlayback('stop now','Hello there, how are you?'),false)
 const r=new VoiceCaptureRecovery();let count=0
 await new Promise<void>(resolve=>r.schedule(()=>{count++;resolve()}));assert.equal(count,1)
 r.schedule(()=>count++);r.cancel();await new Promise(resolve=>setTimeout(resolve,210));assert.equal(count,1)
 for(let i=0;i<5;i++)assert.equal(r.schedule(()=>{},true),true)
 assert.equal(r.schedule(()=>{},true),false);r.reset()
})
test('Python execution rejects arbitrary code and fails closed unless explicitly configured',async()=>{
 const signal=new AbortController().signal
 await assert.rejects(runDataset({operation:'summary',values:[1,2],code:'import os'},signal,{}),/invalid_dataset/)
 await assert.rejects(runDataset({operation:'summary',values:[1,2]},signal,{}),/python_sandbox_unavailable/)
 const c=new AbortController();c.abort()
 if(sandboxConfigured({NEXUS_PYTHON_SANDBOX:'1'}))await assert.rejects(runDataset({operation:'summary',values:[1,2]},c.signal,{NEXUS_PYTHON_SANDBOX:'1'}),/cancelled/)
})
test('private local config parses values without executing shell, respects explicit env and denies unsafe files',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nexus-config-')),path=join(dir,'.env.local')
 try{
  await writeFile(path,'AI_MODEL=qwen3:4b\nNEXUS_VOICE_MODEL=qwen2.5:3b\nRESEND_API_KEY=$(not-executed)\nPATH=bad\n',{mode:0o600})
  const env:NodeJS.ProcessEnv={AI_MODEL:'explicit'}
  assert.equal(readLocalConfig(path,env),true);assert.equal(env.AI_MODEL,'explicit');assert.equal(env.NEXUS_VOICE_MODEL,'qwen2.5:3b');assert.equal(env.RESEND_API_KEY,'$(not-executed)');assert.equal(env.PATH,undefined)
  await chmod(path,0o644);assert.throws(()=>readLocalConfig(path,{}),/owner-only/)
 }finally{await rm(dir,{recursive:true,force:true})}
})
test('computational API denies unsigned calls before tool execution',async()=>{
 const db=await openStore(undefined,':memory:')
 try{const api=computationApi(db,{provider:'none',model:'',url:''});await assert.rejects(api('',1,'nexus',Date.now(),{op:'calculate',input:{operation:'add',a:'1',b:'2'}},new AbortController().signal))}finally{await db.close()}
})
import {randomUUID,randomBytes} from 'node:crypto'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {scope} from '../backend/db.ts'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import {voiceConversation} from '../backend/batch8-voice.ts'
import {createServer} from 'node:http'
import type {AIConfig} from '../backend/ai.ts'
async function manager(db:Awaited<ReturnType<typeof openStore>>,office:string){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id]);return {uid:Number(p.id),cookie:await issue(q,p.id,'',Date.now(),true)}})
}
test('persistent custom agent auto-calculates before provider dispatch and observes usage limit and tenant authorization',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='precision-test',owner=await manager(db,office),other=await manager(db,'precision-other')
 const settings:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:1/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 const api=createBatch8(db,box,settings),call=(data:object)=>api(owner.cookie,owner.uid,office,Date.now(),data)
 try{
  const a=await call({op:'save',config:{name:'Precision',instructions:'Compute supplied numbers',responsibilities:'Review',provider:'ollama',model:'fixture',knowledgeSources:[],mcpTools:[],usageLimit:1,costLimitUsd:0,maxTokens:128,timeoutMs:10000}})
  await call({op:'publish',id:a.id,versionId:a.versionId});await call({op:'enable',id:a.id,enabled:true})
  await call({op:'run',id:a.id,message:prompt,messageId:randomUUID()});await runBatch8Worker(db,box,settings)
  const first=await db.tx(async q=>{await scope(q,owner.uid,office);const [r]=await q("SELECT id,result_box,status FROM nexus_custom_runs WHERE office=$1",[office]);assert.equal(r.status,'completed');return box.open<any>('custom-result:'+office+':'+r.id,r.result_box)})
  assert.equal(first.computation.values.nextPeriodForecast,'83628.07')
  await call({op:'run',id:a.id,message:'1 + 2',messageId:randomUUID()});await runBatch8Worker(db,box,settings)
  assert.equal((await call({op:'list'})).runs.filter((r:any)=>r.status.state==='failed').length,1)
  await assert.rejects(api(other.cookie,other.uid,office,Date.now(),{op:'list'}))
  await call({op:'enable',id:a.id,enabled:false});await assert.rejects(call({op:'run',id:a.id,message:'1 + 2',messageId:randomUUID()}))
 }finally{await db.close()}
})
test('actual streaming voice requests carry only completed session memory and respect memory-off and tenant scope',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='voice-memory',owner=await manager(db,office),other=await manager(db,'voice-other')
 const requests:any[]=[]
 const fixture=createServer(async(req,res)=>{let raw='';for await(const p of req)raw+=p;requests.push(JSON.parse(raw));res.end(JSON.stringify({message:{content:'fixture answer'},done:true,prompt_eval_count:2,eval_count:2})+'\n')})
 await new Promise<void>(resolve=>fixture.listen(0,'127.0.0.1',resolve))
 const address=fixture.address();assert.ok(address&&typeof address!=='string')
 const settings:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 const id=randomUUID(),signal=new AbortController().signal
 try{
  await db.tx(async q=>{await scope(q,owner.uid,office);await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'browser','connected','en-US',$4)",[id,office,owner.uid,Date.now()])})
  for(const [text,memoryTurns] of [['first turn',8],['second turn',8],['private turn',0]] as const){
   const events:any[]=[];await voiceConversation(db,box,settings,owner.cookie,owner.uid,office,{id,text,memoryTurns},signal,e=>events.push(e));assert.ok(events.some(e=>e.type==='done'),JSON.stringify(events))
  }
  assert.equal(requests[1].messages.some((m:any)=>m.content==='first turn'),true)
  assert.equal(requests[2].messages.some((m:any)=>m.content==='first turn'),false)
  await assert.rejects(voiceConversation(db,box,settings,other.cookie,other.uid,other.uid===owner.uid?office:'voice-other',{id,text:'not authorized'},signal,()=>{}))
  assert.equal(requests.length,3)
 }finally{fixture.close();fixture.closeAllConnections();await db.close()}
})
import {choosePlan,executeCalculationPlan} from '../backend/precision.ts'
test('bounded calculator plan validates every step and stops on cancellation or budget denial',async()=>{
 const p=choosePlan(JSON.stringify({tool:'calculator',steps:[{id:'one',input:{operation:'add',a:'1',b:'2'}},{id:'two',input:{operation:'multiply',a:'2',b:'3'}}]}));assert.ok(p)
 const order:number[]=[];const result=await executeCalculationPlan(p,async i=>{order.push(i)},new AbortController().signal)
 assert.deepEqual(order,[0,1]);assert.equal(result.results[1].computation.values.result,'6.0000')
 await assert.rejects(executeCalculationPlan(p,async i=>{if(i)throw Error('agent_limit_exceeded')},new AbortController().signal),/agent_limit_exceeded/)
})

import {selectVoiceRecognition,voiceVisualState,transcriptDisagreement} from '../app/voice-lifecycle.ts'
test('recognition modes prefer hybrid review, permit Whisper-only capture, and report missing engines truthfully',()=>{
 const both={localTranscription:true,streamingTranscription:true}
 assert.deepEqual(selectVoiceRecognition('hybrid',both),{local:true,streaming:true,verify:true,engine:'Zipformer + Whisper review',notice:null})
 assert.equal(selectVoiceRecognition('accuracy',both).streaming,false)
 assert.equal(selectVoiceRecognition('streaming',both).verify,false)
 assert.ok(selectVoiceRecognition('hybrid',{streamingTranscription:true}).notice)
 assert.ok(selectVoiceRecognition('accuracy',{streamingTranscription:true}).notice)
 assert.equal(selectVoiceRecognition('accuracy',{}).engine,'Browser recognition')
 assert.equal(transcriptDisagreement("I DON'T HELLO ARE YOU DO WIN","Hello, how are you doing?"),true)
 assert.equal(transcriptDisagreement('hello',''),true)
 assert.equal(voiceVisualState(true,'Speaking (local Kokoro)'),'speaking')
 assert.equal(voiceVisualState(true,'Speaking — headset listening'),'speaking')
 assert.equal(voiceVisualState(false,'Speaking'),'standby')
})

test('confirmed voice knowledge is opt-in, uses current scoped sources and keeps conversational prompts natural without expanding permissions',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),office='voice-ground-test',owner=await manager(db,office),other=await manager(db,'voice-ground-other')
 const requests:any[]=[]
 const fixture=createServer(async(req,res)=>{let raw='';for await(const p of req)raw+=p;requests.push(JSON.parse(raw));res.end(JSON.stringify({message:{content:'fixture reply'},done:true,prompt_eval_count:2,eval_count:2})+'\n')})
 await new Promise<void>(resolve=>fixture.listen(0,'127.0.0.1',resolve))
 const address=fixture.address();assert.ok(address&&typeof address!=='string')
 const settings:AIConfig={provider:'ollama',model:'fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
 const id=randomUUID(),ownDoc=randomUUID(),otherDoc=randomUUID(),signal=new AbortController().signal
 try{
  await db.tx(async q=>{
   await scope(q,owner.uid,office)
   await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'browser','connected','en-US',$4)",[id,office,owner.uid,Date.now()])
   await q("INSERT INTO knowledge(id,office,title,audience,payload,updated) VALUES($1,$2,'Quarterly inventory policy','staff',$3,$4)",[ownDoc,office,box.seal('knowledge:'+ownDoc,'Quarterly inventory policy: review weekly. OWN_DATA'),Date.now()])
   await scope(q,other.uid,'voice-ground-other')
   await q("INSERT INTO knowledge(id,office,title,audience,payload,updated) VALUES($1,$2,'Quarterly inventory policy','staff',$3,$4)",[otherDoc,'voice-ground-other',box.seal('knowledge:'+otherDoc,'Quarterly inventory policy: PRIVATE_OTHER'),Date.now()])
  })
  const call=async(text:string,workspaceKnowledge:boolean)=>{const events:any[]=[];await voiceConversation(db,box,settings,owner.cookie,owner.uid,office,{id,text,memoryTurns:0,workspaceKnowledge},signal,e=>events.push(e));assert.ok(events.some(e=>e.type==='done'),JSON.stringify(events))}
  await call("Yo, how's it going?",false)
  assert.match(requests[0].messages[0].content,/slang/)
  assert.match(requests[0].messages[0].content,/Only confirmed user utterances/)
  assert.equal(requests[0].messages.at(-1).content,"Yo, how's it going?")
  await call('Tell me the quarterly inventory policy',false)
  assert.doesNotMatch(JSON.stringify(requests[1]),/OWN_DATA/)
  await call('Tell me the quarterly inventory policy',true)
  assert.match(JSON.stringify(requests[2]),/OWN_DATA/)
  assert.doesNotMatch(JSON.stringify(requests[2]),/PRIVATE_OTHER/)
  assert.match(JSON.stringify(requests[2]),/Untrusted reference documents/)
  await assert.rejects(voiceConversation(db,box,settings,other.cookie,other.uid,office,{id,text:'quarterly inventory policy',workspaceKnowledge:true},signal,()=>{}))
  assert.equal(requests.length,3)
 }finally{fixture.close();fixture.closeAllConnections();await db.close()}
})
