import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {authenticate,membership} from './accounts.ts'
import {requireAccess,scope,type SQL,type Store} from './db.ts'
import type {Vault} from './security.ts'
import {chooseCalculation,executiveCalculation} from './precision.ts'
import {inferVoice} from './voice-inference.ts'
import {loadVoiceMemory} from './voice-memory.ts'
import type {AIConfig} from './ai.ts'
import {semantics} from '../lib/voice-semantics.ts'

const input=z.object({id:z.uuid(),text:z.string().trim().min(12).max(2000),memoryTurns:z.number().int().min(0).max(8).default(0),memoryMinutes:z.number().int().min(5).max(60).default(5),hierarchicalMemory:z.boolean().default(false)}).strict()
type Candidate={id:string;version:number}
type Entry={binding:string;expires:number;candidates:Candidate[];calculation?:ReturnType<typeof executiveCalculation>}
const bind=(cookie:string,uid:number,office:string,id:string,text:string)=>createHash('sha256').update(JSON.stringify([cookie,uid,office,id,text])).digest('hex')
function terms(text:string){return new Set((text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>t.length>=4).slice(0,80))}
export function createVoicePreview(db:Store,box:Vault,settings?:AIConfig){
 const entries=new Map<string,Entry>();let running=0
 const authorize=async(q:SQL,cookie:string,uid:number,office:string,id:string)=>{
  const u=await authenticate(q,cookie,Date.now());requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office);await membership(q,uid,office,u.strong)
  const [s]=await q("SELECT id FROM nexus_voice_sessions WHERE office=$1 AND uid=$2 AND id=$3 AND status='connected' AND started_at>$4",[office,uid,id,Date.now()-3600000]);requireAccess(s,'voice_session_inactive')
 }
 return {
 async prepare(cookie:string,uid:number,office:string,raw:unknown,signal:AbortSignal){
  const p=input.safeParse(raw);requireAccess(p.success,'invalid',400)
  requireAccess(!signal.aborted&&running<4,'voice_preview_busy',429);running++
  const started=Date.now(),{id,text}=p.data
  try{
   const retrieval=await db.tx(async q=>{
    await authorize(q,cookie,uid,office,id);requireAccess(!signal.aborted,'voice_interrupted',409)
    const query=terms(text)
    const rows=await q("SELECT id,title,payload,version FROM knowledge WHERE office=$1 AND length(payload)<=100000 ORDER BY updated DESC,id LIMIT 24",[office])
    const ranked=[]
    for(const r of rows){if(signal.aborted||Date.now()-started>3000)break
     const content=box.open<string>('knowledge:'+r.id,r.payload),tokens=terms(String(r.title)+' '+content.slice(0,12000))
     const score=[...query].filter(t=>tokens.has(t)).length
     if(score>=2)ranked.push({id:String(r.id),version:Number(r.version),score})
    }
    return {candidates:ranked.sort((a,b)=>b.score-a.score).slice(0,3).map(({id,version})=>({id,version})),memory:settings?await loadVoiceMemory(q,box,office,uid,id,text,p.data.memoryTurns,p.data.memoryMinutes,p.data.hierarchicalMemory,started):undefined}
   })
   requireAccess(!signal.aborted&&Date.now()-started<=3000,'voice_preview_timeout',409)
   let calculation:Entry['calculation'];const selected=chooseCalculation(text)
   if(selected&&!semantics(text).hypotheses.some(h=>h.intent==='action')){try{calculation=executiveCalculation(selected)}catch{/* invalid hypothesis is not an error for a partial */}}
   const inference=settings?await inferVoice(db,office,settings,text,JSON.stringify(retrieval.memory||{}),signal,()=>db.tx(q=>authorize(q,cookie,uid,office,id))):undefined
   requireAccess(!signal.aborted,'voice_interrupted',409);await db.tx(q=>authorize(q,cookie,uid,office,id))
   const ticket=randomUUID(),now=Date.now()
   for(const [key,value] of entries)if(value.expires<=now)entries.delete(key)
   while(entries.size>=64)entries.delete(entries.keys().next().value!)
   entries.set(ticket,{binding:bind(cookie,uid,office,id,text),expires:now+15000,candidates:retrieval.candidates,calculation});setTimeout(()=>entries.delete(ticket),15000).unref()
   return {ticket,prepared:true,durationMs:now-started,...(settings?{inference:inference||null}:{} )}
  }finally{running--}
 },
 /** Only called inside the authorized confirmed-turn transaction. Reload current
  * record versions under RLS. No cached documents or predicted utterance are trusted. */
 async consume(q:SQL,cookie:string,uid:number,office:string,id:string,text:string,ticket?:string){
  const e=ticket?entries.get(ticket):undefined
  if(!e||e.expires<=Date.now()||e.binding!==bind(cookie,uid,office,id,text))return {matched:false,documents:[],calculation:undefined}
  entries.delete(ticket!)
  await authorize(q,cookie,uid,office,id)
  const documents=[]
  for(const c of e.candidates){const [r]=await q("SELECT id,title,payload FROM knowledge WHERE office=$1 AND id=$2 AND version=$3 AND length(payload)<=100000",[office,c.id,c.version]);if(r)documents.push({id:String(r.id),title:String(r.title).slice(0,200),text:box.open<string>('knowledge:'+r.id,r.payload).slice(0,4000)})}
  return {matched:true,documents,calculation:e.calculation}
 },
 clear(){entries.clear()}
 }
}
export type VoicePreview=ReturnType<typeof createVoicePreview>
