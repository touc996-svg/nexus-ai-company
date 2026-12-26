import test from 'node:test'
import assert from 'node:assert/strict'
import {SemanticEndpoint} from '../lib/voice-semantics.ts'
import {joinVoiceDraft,VoiceCaptureRecovery,captureAllowed} from '../app/voice-lifecycle.ts'
function frames(endpoint:SemanticEndpoint,rms:number,duration:number){
 for(let i=0;i<duration;i+=50)endpoint.frame(rms,50)
}
test('patient capture waits through long pauses and corrections during a minute of speech',()=>{
 const e=new SemanticEndpoint(1,'patient')
 for(let turn=0;turn<12;turn++){
  frames(e,.04,2500)
  e.transcript(turn%2?'I mean the next meeting because':'I need to explain the next meeting')
  frames(e,.003,2500)
  assert.equal(e.endpoint(),false)
 }
 assert.equal(e.durationMs,60000)
 frames(e,.04,500);e.transcript('I need to explain that the next meeting is not cancelled')
 frames(e,.003,1000);assert.equal(e.endpoint(),false)
 frames(e,.003,5500);assert.equal(e.endpoint(),true)
})
test('patient local capture without partials protects thinking pauses; model cannot shorten them',()=>{
 const e=new SemanticEndpoint(1,'patient')
 frames(e,.05,500);frames(e,.002,2000)
 assert.equal(e.endpoint(),false)
 e.transcript('Please explain the financial results')
 e.modelInference('Please explain the financial results','possibly_complete')
 assert.equal(e.endpoint(),false)
 frames(e,.002,4500);assert.equal(e.endpoint(),true)
 const f=new SemanticEndpoint(1,'patient')
 frames(f,.05,500);f.transcript('Please explain the results because')
 f.modelInference('Please explain the results because','unfinished')
 assert.equal(f.review('Please explain the financial results'),false)
})
test('continued transcripts preserve corrections and flag oversize instead of truncating',()=>{
 assert.deepEqual(joinVoiceDraft('Book on Friday,','no, book on Monday.'),{text:'Book on Friday, no, book on Monday.',overflow:false})
 assert.deepEqual(joinVoiceDraft('abcdef','yes',4),{text:'abcdef yes',overflow:true})
})
test('recovery cancellation prevents stale microphone restarts and capture respects pause and approval',async()=>{
 const recovery=new VoiceCaptureRecovery();let starts=0
 recovery.schedule(()=>starts++);recovery.cancel()
 await new Promise(resolve=>setTimeout(resolve,220));assert.equal(starts,0)
 const state={active:true,paused:false,enabled:true,running:false,pendingAction:false,working:false,speaking:false,headset:false}
 assert.equal(captureAllowed(state),true)
 assert.equal(captureAllowed({...state,paused:true}),false)
 assert.equal(captureAllowed({...state,pendingAction:true,headset:true}),false)
 assert.equal(captureAllowed({...state,speaking:true}),false)
})

test('local capture uses patient VAD, explicit finish, stops tracks and drops cancelled transcription results',async()=>{
 const {localRecognition}=await import('../app/local-voice.ts')
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 const audio=Object.getOwnPropertyDescriptor(globalThis,'AudioContext')
 let stops=0,processor:any,transcriptionCount=0
 const node=()=>({connect(){},disconnect(){}})
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{async getUserMedia(){return {getTracks:()=>[{stop(){stops++}}]}}}}})
 Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:class {
  sampleRate=16000;destination={};state='running'
  createMediaStreamSource(){return node()}
  createScriptProcessor(){processor={...node(),onaudioprocess:null};return processor}
  createGain(){return {...node(),gain:{value:1}}}
  async resume(){}async close(){this.state='closed'}
 }})
 try{
  const next=()=>new Promise<void>(r=>setImmediate(r))
  let complete:(text:string)=>void=()=>{},signal:AbortSignal|undefined
  const local=localRecognition(async (_data,s)=>{transcriptionCount++;signal=s;return new Promise(resolve=>{complete=resolve})})
  const finals:string[]=[]
  local.onresult=(event:any)=>finals.push(event.results[0][0].transcript)
  const send=(rms:number,n:number)=>{for(let i=0;i<n;i++)processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>Float32Array.from({length:800},()=>rms)}})}
  local.start();await next()
  send(.05,10);send(.002,40)
  assert.equal(transcriptionCount,0,'2-second pause was not submitted')
  local.finishTurn();assert.equal(transcriptionCount,1);complete('A complete thought');await next()
  assert.deepEqual(finals,['A complete thought']);assert.equal(stops,1)
  local.start();await next();send(.05,10);local.finishTurn()
  assert.equal(transcriptionCount,2);local.abort();assert.equal(signal?.aborted,true);complete('Obsolete response');await next()
  assert.deepEqual(finals,['A complete thought']);assert.equal(stops,2)
 }finally{
  if(nav)Object.defineProperty(globalThis,'navigator',nav);else Reflect.deleteProperty(globalThis,'navigator')
  if(audio)Object.defineProperty(globalThis,'AudioContext',audio);else Reflect.deleteProperty(globalThis,'AudioContext')
 }
})
