import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {authenticate,membership,hasRecentStepUp} from './accounts.ts'
import {requireAccess,scope,audit,type Store,type SQL} from './db.ts'
import {hub,envelope} from './hub.ts'
import {persistAuthorizedHandoff} from './ai.ts'
import {createCrmLead} from './crm.ts'
import type {Vault} from './security.ts'

export type VoiceAction={kind:'lead';name:string}|{kind:'handoff';message:string}|{kind:'assign';id:string;employee:number}|{kind:'eta';id:string;at:number}|{kind:'move';id:string;slot:number}|{kind:'cancel';id:string}
export function parseVoiceAction(raw:string):VoiceAction|null{
 const text=raw.trim()
 let m=/^(?:create lead|créer prospect|crear contacto|kreye lead):\s*(.{1,120})$/iu.exec(text)
 if(m)return {kind:'lead',name:m[1].trim()}
 m=/^(?:handoff|human support|assistance humaine|asistencia humana|sipò imen):\s*(.{1,1000})$/iu.exec(text)
 if(m)return {kind:'handoff',message:m[1].trim()}
 m=/^assign appointment:\s*([A-Za-z0-9_-]{1,100})\s+to\s+(\d{1,10})$/i.exec(text)
 if(m&&Number(m[2])>0&&Number(m[2])<=2147483647)return {kind:'assign',id:m[1],employee:Number(m[2])}
 m=/^appointment eta:\s*([A-Za-z0-9_-]{1,100})\s+(\S+)$/i.exec(text)
 if(m&&z.iso.datetime({offset:true}).safeParse(m[2]).success)return {kind:'eta',id:m[1],at:Date.parse(m[2])}
 m=/^reschedule appointment:\s*([A-Za-z0-9_-]{1,24})\s+(\S+)$/i.exec(text)
 if(m&&z.iso.datetime({offset:true}).safeParse(m[2]).success)return {kind:'move',id:m[1],slot:Date.parse(m[2])}
 m=/^cancel appointment:\s*([A-Za-z0-9_-]{1,24})$/i.exec(text)
 if(m)return {kind:'cancel',id:m[1]}
 return null
}
async function voicePrincipal(q:SQL,cookie:string,uid:number,office:string,sessionId:string,now:number,write:boolean){
 const u=await authenticate(q,cookie,now,write);requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
 const role=await membership(q,uid,office,u.strong)
 const [s]=await q("SELECT * FROM nexus_voice_sessions WHERE id=$1 AND office=$2 AND uid=$3 AND status='connected' AND started_at>$4 FOR SHARE",[sessionId,office,uid,now-3600000]);requireAccess(s,'voice_session_inactive')
 return {u,role,session:s}
}
const actionCommand=z.discriminatedUnion('op',[
 z.object({op:z.literal('prepare'),sessionId:z.uuid(),text:z.string().max(2000)}).strict(),
 z.object({op:z.literal('confirm'),sessionId:z.uuid(),id:z.uuid()}).strict(),
 z.object({op:z.literal('reject'),sessionId:z.uuid(),id:z.uuid()}).strict(),
 z.object({op:z.literal('appointments'),sessionId:z.uuid()}).strict(),
])
export function voiceActions(db:Store,box:Vault){
 return async(cookie:string,uid:number,office:string,now:number,input:unknown)=>db.tx(async q=>{
  const parsed=actionCommand.safeParse(input);requireAccess(parsed.success,'invalid',400);const c=parsed.data
  const {u,role}=await voicePrincipal(q,cookie,uid,office,c.sessionId,now,c.op!=='appointments')
  if(c.op==='appointments'){
   const rows=await q('SELECT id,slot,assignee FROM bookings WHERE office=$1 AND active AND ($2=\'manager\' OR assignee=$3) ORDER BY slot LIMIT 50',[office,role,uid]);return {appointments:rows}
  }
  if(c.op==='prepare'){
   const action=parseVoiceAction(c.text)
   if(!action)return {matched:false}
   requireAccess(!['lead','assign','move','cancel'].includes(action.kind)||role==='manager','manager_required')
   requireAccess(hasRecentStepUp(u,now),'reauth')
   const [active]=await q("SELECT count(*)::int AS count FROM nexus_voice_actions WHERE office=$1 AND uid=$2 AND session_id=$3 AND status='pending' AND expires_at>$4",[office,uid,c.sessionId,now]);requireAccess(active.count<5,'voice_pending_limit',429)
   let revision:number|undefined
   if(action.kind==='assign'||action.kind==='eta'||action.kind==='move'||action.kind==='cancel'){
    const [b]=await q('SELECT id FROM bookings WHERE id=$1 AND office=$2 AND active AND ($3=\'manager\' OR assignee=$4)',[action.id,office,role,uid]);requireAccess(b,'booking_not_authorized')
    const [o]=await q('SELECT revision FROM organizations WHERE id=$1',[office]);revision=Number(o.revision)
    if(action.kind==='eta')requireAccess(action.at>now,'invalid_eta',400)
   }
   const id=randomUUID()
   await q("INSERT INTO nexus_voice_actions(id,office,uid,session_id,action_box,status,created_at,expires_at) VALUES($1,$2,$3,$4,$5,'pending',$6,$7)",[id,office,uid,c.sessionId,box.seal('voice-action:'+office+':'+id,{action,revision}),now,now+120000])
   await audit(q,uid,'voice.action_prepared',true,office);return {matched:true,id,action,expiresAt:now+120000}
  }
  const [row]=await q('SELECT * FROM nexus_voice_actions WHERE office=$1 AND uid=$2 AND id=$3 AND session_id=$4 FOR UPDATE',[office,uid,c.id,c.sessionId]);requireAccess(row,'voice_action_missing',404)
  if(row.status==='completed')return {status:'completed',result:box.open('voice-action-result:'+office+':'+row.id,row.result_box)}
  requireAccess(row.status==='pending'&&Number(row.expires_at)>now,'voice_action_expired',409)
  if(c.op==='reject'){await q("UPDATE nexus_voice_actions SET status='rejected' WHERE id=$1",[row.id]);return {status:'rejected'}}
  requireAccess(hasRecentStepUp(u,now),'reauth')
  const {action,revision}=box.open<{action:VoiceAction;revision?:number}>('voice-action:'+office+':'+row.id,row.action_box)
  let result:unknown
  if(action.kind==='lead'){requireAccess(role==='manager','manager_required');result=await createCrmLead(q,box,uid,office,now,{name:action.name,email:'',company:'',notes:'',interest:0,budgetConfirmed:false,decisionMaker:false},0)}
  else if(action.kind==='handoff')result=await persistAuthorizedHandoff(q,box,uid,office,action.message,now)
  else {
   requireAccess(action.kind==='eta'||role==='manager','manager_required')
   const body=envelope.parse({revision,command:action.kind==='assign'?{op:'assign',id:action.id,employee:action.employee}:action.kind==='move'?{op:'move',id:action.id,slot:action.slot}:action.kind==='cancel'?{op:'cancel',id:action.id}:{op:'eta',id:action.id,at:action.at}})
   const applied=await hub(q,box,{cookie,uid,office,now,body})
   requireAccess(!applied.error,'appointment_action_rejected',409);result={id:action.id,applied:true}
  }
  await q("UPDATE nexus_voice_actions SET status='completed',result_box=$1 WHERE id=$2 AND status='pending'",[box.seal('voice-action-result:'+office+':'+row.id,result),row.id]);await audit(q,uid,'voice.action_completed',true,office);return {status:'completed',result}
 })
}
export type KokoroConfig={url:string;token:string}
export function kokoroSettings(env=process.env):KokoroConfig|null{
 if(!env.NEXUS_KOKORO_PORT&&!env.NEXUS_KOKORO_TOKEN)return null
 const port=Number(env.NEXUS_KOKORO_PORT),token=env.NEXUS_KOKORO_TOKEN||''
 requireAccess(Number.isInteger(port)&&port>=1024&&port<=65535&&/^[A-Za-z0-9_-]{24,128}$/.test(token),'kokoro_configuration',503)
 return {url:'http://127.0.0.1:'+port+'/tts',token}
}
export async function requestKokoro(config:KokoroConfig,language:string,text:string,signal:AbortSignal,request:typeof fetch=fetch){
 requireAccess(/^http:\/\/127\.0\.0\.1:\d{4,5}\/tts$/.test(config.url)&&/^[A-Za-z0-9_-]{24,128}$/.test(config.token),'kokoro_configuration')
 requireAccess(['en-US','fr-FR','es-ES','es-US'].includes(language)&&text.trim()&&text.length<=480,'kokoro_language_or_text_unsupported',400)
 const r=await request(config.url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+config.token},body:JSON.stringify({text,language}),signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),redirect:'error'})
 requireAccess(r.ok&&r.headers.get('content-type')?.includes('audio/wav')&&r.body,'kokoro_unavailable',502)
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let bytes=0
 try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;requireAccess(bytes<=2*1024*1024,'kokoro_audio_limit',413);chunks.push(part.value)}}finally{await reader.cancel().catch(()=>{})}
 const audio=Buffer.concat(chunks);requireAccess(audio.length>=44&&audio.subarray(0,4).toString()==='RIFF'&&audio.subarray(8,12).toString()==='WAVE','kokoro_invalid_audio',502);return audio
}
export async function voiceTts(db:Store,config:KokoroConfig|null,cookie:string,uid:number,office:string,now:number,input:unknown,signal:AbortSignal){
 requireAccess(config,'kokoro_not_configured',503)
 const c=z.object({sessionId:z.uuid(),text:z.string().trim().min(1).max(480)}).strict().safeParse(input);requireAccess(c.success,'invalid',400)
 const s=await db.tx(q=>voicePrincipal(q,cookie,uid,office,c.data.sessionId,now,false))
 const audio=await requestKokoro(config,s.session.language,c.data.text,signal)
 await db.tx(q=>voicePrincipal(q,cookie,uid,office,c.data.sessionId,Date.now(),false))
 return audio
}
