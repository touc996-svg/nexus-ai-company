import {test} from 'node:test'
import assert from 'node:assert/strict'
import {semantics,SemanticEndpoint,SpeculativePreparation} from '../lib/voice-semantics.ts'
import {createVoicePreview} from '../backend/voice-preview.ts'
import {openStore,scope} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {randomBytes,randomUUID} from 'node:crypto'
import {voiceConversation} from '../backend/batch8-voice.ts'

const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
function frames(e:SemanticEndpoint,rms:number,milliseconds:number){for(let i=0;i<milliseconds;i+=50)e.frame(rms,50)}
test('incremental hypotheses preserve alternative action/question, corrections and constraints',()=>{
 const a=semantics('Can you cancel the appointment and')
 assert.equal(a.incomplete,true);assert.ok(a.hypotheses.some(h=>h.intent==='action'))
 const b=semantics('Can you cancel the appointment and actually do not cancel it', 'Can you cancel the appointment and',2)
 assert.equal(b.corrected,true);assert.ok(b.constraints.some(c=>c.startsWith('not')));assert.equal(b.revision,2)
 assert.ok(semantics('What is the revenue growth').hypotheses.some(h=>h.intent==='calculation'))
 const languages=semantics('Mwen vle konnen kijan ou calculate the revenue with the new amount')
 assert.ok(languages.languageHints.includes('ht'));assert.ok(languages.languageHints.includes('en'))
 assert.equal(semantics('I want to know because').incomplete,true)
 assert.equal(semantics('I want to know, that is all').explicitEnd,true)
})
test('energy and adaptive semantic endpoint respect natural pauses and resumed speech',()=>{
 const fixtures=[
  {text:'I need to explain because',wait:1800,complete:false},
  {text:'Je voudrais expliquer parce que',wait:1800,complete:false},
  {text:'Quiero explicar pero',wait:1800,complete:false},
  {text:'Mwen vle pale paske',wait:1800,complete:false},
  {text:'Please explain our revenue',wait:1800,complete:true},
  {text:'That is all',wait:1000,complete:true},
 ]
 for(const f of fixtures){const e=new SemanticEndpoint();frames(e,.003,300);frames(e,.05,600);e.transcript(f.text);frames(e,.003,f.wait);assert.equal(e.endpoint(),f.complete,f.text)}
 const e=new SemanticEndpoint();frames(e,.05,500);e.transcript('I need to explain because');frames(e,.002,2000);frames(e,.05,500);e.transcript('I need to explain because the meeting has changed');frames(e,.002,900);assert.equal(e.endpoint(),false);frames(e,.002,1800);assert.equal(e.endpoint(),true)
 assert.equal(e.review('I need to explain because',false),true);assert.equal(e.review('Hello',true),true);assert.equal(e.review('complete answer',false,.2),true)
 const noise=new SemanticEndpoint();frames(noise,.004,500);frames(noise,.06,50);frames(noise,.004,3000);assert.equal(noise.heard,false)
})
test('long synthetic speech is not cut off by old 12-second threshold',()=>{
 const e=new SemanticEndpoint();for(let i=0;i<40;i++){frames(e,.06,750);frames(e,.003,250);assert.equal(e.endpoint(),false)}
 e.transcript('I finished the statement that is all');frames(e,.003,1000);assert.equal(e.endpoint(),true);assert.ok(e.durationMs>40000)
})
test('speculation is cancellable, only exact confirmed text commits and late results cannot replace newer revisions',async()=>{
 const calls:{text:string;signal:AbortSignal;resolve:(value:string)=>void}[]=[]
 const p=new SpeculativePreparation<string>((text,signal)=>new Promise(resolve=>calls.push({text,signal,resolve})),undefined,1)
 p.update('Please cancel the meeting');await delay(15);assert.equal(calls.length,1)
 p.update('Please do not cancel the meeting');assert.equal(calls[0].signal.aborted,true);await delay(15);assert.equal(calls.length,2)
 calls[0].resolve('wrong');calls[1].resolve('right');await delay(1)
 assert.equal(p.confirm('Please do not cancel the meeting'),'right')
 p.update('What is the final result');await delay(15);calls[2].resolve('old');await delay(1)
 assert.equal(p.confirm('What is the final result after tax'),undefined)
 p.cancel()
})
test('preview is read-only, tenant isolated, exact and one-use; changed versions cannot be reused',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),preview=createVoicePreview(db,box)
 const make=async(office:string)=>db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id]);const uid=Number(p.id),cookie=await issue(q,uid,'',Date.now(),true),id=randomUUID(),doc=randomUUID();await scope(q,uid,office);await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'browser','connected','en-US',$4)",[id,office,uid,Date.now()]);await q("INSERT INTO knowledge(id,office,title,audience,payload,updated) VALUES($1,$2,'Revenue quarterly projection','staff',$3,$4)",[doc,office,box.seal('knowledge:'+doc,'Revenue quarterly projection detail '+office),Date.now()]);return {uid,cookie,id,office,doc}})
 try{
 const a=await make('preview-a'),b=await make('preview-b'),signal=new AbortController().signal,text='Explain revenue quarterly projection'
 const ticket=await preview.prepare(a.cookie,a.uid,a.office,{id:a.id,text},signal)
 assert.equal(Object.keys(ticket).sort().join(','),'durationMs,prepared,ticket')
 await assert.rejects(preview.prepare(b.cookie,b.uid,b.office,{id:a.id,text},signal))
 const consume=(who:typeof a,t:string,ticketId:string)=>db.tx(async q=>{await scope(q,who.uid,who.office);return preview.consume(q,who.cookie,who.uid,who.office,who.id,t,ticketId)})
 assert.equal((await consume(b,text,ticket.ticket)).matched,false)
 assert.equal((await consume(a,text+' except last month',ticket.ticket)).matched,false)
 const found=await consume(a,text,ticket.ticket);assert.equal(found.documents.length,1);assert.match(found.documents[0].text,/preview-a/);assert.equal((await consume(a,text,ticket.ticket)).matched,false)
 const stale=await preview.prepare(a.cookie,a.uid,a.office,{id:a.id,text},signal);await db.tx(async q=>{await scope(q,a.uid,a.office);await q('UPDATE knowledge SET version=version+1 WHERE office=$1 AND id=$2',[a.office,a.doc])});assert.equal((await consume(a,text,stale.ticket)).documents.length,0)
 const before=await db.tx(async q=>{await scope(q,a.uid,a.office);return q('SELECT id FROM nexus_voice_turns WHERE office=$1',[a.office])});assert.equal(before.length,0)
 const calc='calculate 100 + 25',c=await preview.prepare(a.cookie,a.uid,a.office,{id:a.id,text:calc},signal),events:any[]=[]
 await voiceConversation(db,box,{provider:'none',model:'',url:'',inputPricePerMillion:0,outputPricePerMillion:0},a.cookie,a.uid,a.office,{id:a.id,text:calc,previewId:c.ticket},signal,e=>events.push(e),preview)
 assert.ok(events.some(e=>e.type==='delta'&&/125\.0000/.test(e.text)));assert.ok(events.some(e=>e.type==='done'&&e.deterministic))
 const mem=await db.tx(async q=>{await scope(q,a.uid,a.office);return loadVoiceMemory(q,box,a.office,a.uid,a.id,'calculate',1,60,true,Date.now())})
 assert.equal(mem.recent.length,1)
 const off=await db.tx(async q=>{await scope(q,a.uid,a.office);return loadVoiceMemory(q,box,a.office,a.uid,a.id,'calculate',0,60,true,Date.now())})
 assert.deepEqual(off,{recent:[],older:[]})
 const cross=await db.tx(async q=>{await scope(q,b.uid,b.office);return loadVoiceMemory(q,box,b.office,b.uid,a.id,'calculate',1,60,true,Date.now())})
 assert.deepEqual(cross,{recent:[],older:[]})

 }finally{preview.clear();await db.close()}
})
import {scoreManifest} from '../scripts/voice-evaluate.ts'
test('evaluation scores measured transcript differences without inferring group from speech',()=>{
 const [r]=scoreManifest([{id:'fixture',group:'operator-supplied label',reference:'one two three',hypothesis:'one two four',latencyMs:20}]);assert.equal(r.wer,1/3);assert.ok(r.cer>0);assert.equal(r.meanLatencyMs,20)
})

import {createServer} from 'node:http'
import {inferVoice} from '../backend/voice-inference.ts'
import {loadVoiceMemory,memoryLayers} from '../backend/voice-memory.ts'
import {InterruptionGate,transcriptDisagreement} from '../app/voice-lifecycle.ts'
test('local semantic inference sends provisional context to actual loopback protocol, meters and rejects malformed and remote responses',async()=>{
 const db=await openStore(undefined,':memory:'),office='infer-fixture',calls:any[]=[]
 const d={alternatives:[{intent:'action',interpretation:'May want the meeting moved, not cancelled'}],completion:'unfinished',constraints:['Friday unavailable'],changedMind:true}
 let response:any=d
 const fixture=createServer(async(req,res)=>{let raw='';for await(const p of req)raw+=p;calls.push(JSON.parse(raw));res.end(JSON.stringify({message:{content:JSON.stringify(response)},done:true,prompt_eval_count:12,eval_count:10})+'\n')})
 await new Promise<void>(resolve=>fixture.listen(0,'127.0.0.1',resolve))
 const address=fixture.address();assert.ok(address&&typeof address!=='string')
 try{
  const uid=await db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1)',[office]);await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id]);return Number(p.id)})
  const settings={provider:'ollama' as const,model:'fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0}
  const signal=new AbortController().signal,authorize=()=>Promise.resolve()
  assert.deepEqual(await inferVoice(db,office,settings,'Friday is out, could we maybe','meeting discussed',signal,authorize),d)
  assert.equal(calls[0].format,'json');assert.match(calls[0].messages[1].content,/meeting discussed/)
  response={...d,execute:'forbidden'}
  assert.equal(await inferVoice(db,office,settings,'another partial phrase','',signal,authorize),undefined)
  assert.equal(await inferVoice(db,office,{...settings,url:'https://example.invalid/api/chat'},'another partial phrase','',signal,authorize),undefined)
  const aborted=new AbortController();aborted.abort()
  assert.equal(await inferVoice(db,office,settings,'another partial phrase','',aborted.signal,authorize),undefined)
  assert.equal(calls.length,2)
  const usage=await db.tx(async q=>{await scope(q,uid,office);return q('SELECT id FROM nexus_cost_usage WHERE office=$1',[office])});assert.equal(usage.length,2)
 }finally{fixture.closeAllConnections();fixture.close();await db.close()}
})
test('hierarchical context retains bounded recent and older source-linked excerpts only when enabled',()=>{
 const turns=Array.from({length:20},(_,i)=>({id:String(i),createdAt:20-i,user:i===12?'quarterly target':'other',assistant:'answer'}))
 const layers=memoryLayers(turns,2,'quarterly target',true)
 assert.equal(layers.recent.length,2);assert.equal(layers.older.length,6);assert.ok(layers.older.some(t=>t.sourceTurn==='12'))
 assert.equal(memoryLayers(turns,2,'quarterly target',false).older.length,0)
})
test('model endpoint advice only extends matching revisions and never shortens acoustic silence',()=>{
 const e=new SemanticEndpoint();frames(e,.06,500);e.transcript('I have a question')
 e.modelInference('I have a question','unfinished');frames(e,.002,1800);assert.equal(e.endpoint(),false)
 e.transcript('I have a question about the meeting');e.modelInference('I have a question','unfinished');assert.equal(e.endpoint(),true)
})
test('headset interruption requires non-echo evidence and two advancing partials; ASR disagreement includes small corrections',()=>{
 const gate=new InterruptionGate()
 assert.equal(gate.observe('the next quarterly results','the next quarterly results are ready'),false)
 assert.equal(gate.observe('uh','the next quarterly results are ready'),false)
 assert.equal(gate.observe('I need help','the next quarterly results are ready'),false)
 assert.equal(gate.observe('I need help','the next quarterly results are ready'),false)
 assert.equal(gate.observe('I need help now','the next quarterly results are ready'),true)
 assert.equal(transcriptDisagreement('Send 15 dollars','Send 50 dollars'),true)
 assert.equal(transcriptDisagreement('Do NOT send','Do send'),true)
 assert.equal(transcriptDisagreement('Hello, world!','hello world'),false)
})
