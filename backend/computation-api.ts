import {cognitiveRequest} from './cognitive.ts'
import {z} from 'zod'
import {authenticate,membership,hasRecentStepUp} from './accounts.ts'
import {audit,requireAccess,scope,type Store,type SQL} from './db.ts'
import {calculation,executiveCalculation,assertionInput,verifyAssertions,calculationPlan,executeCalculationPlan} from './precision.ts'
import {datasetInput,runDataset,sandboxConfigured} from './python-isolation.ts'
import {existsSync} from 'node:fs'
import type {AIConfig} from './ai.ts'
const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('calculate'),input:calculation}).strict(),
 z.object({op:z.literal('plan'),input:calculationPlan}).strict(),
 z.object({op:z.literal('verify'),input:assertionInput}).strict(),
 z.object({op:z.literal('python'),input:datasetInput}).strict(),
 z.object({op:z.literal('cognitive'),input:z.string().trim().min(1).max(2000)}).strict(),
 z.object({op:z.literal('health')}).strict()
])
export function computationApi(db:Store,ai:AIConfig){
 return async(cookie:string,uid:number,office:string,now:number,raw:unknown,signal:AbortSignal)=>{
  const p=command.safeParse(raw);requireAccess(p.success,'invalid_computation',400);const c=p.data
  const authorize=async(q:SQL)=>{const u=await authenticate(q,cookie,Date.now());requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office);requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required');if(c.op==='python')requireAccess(hasRecentStepUp(u,Date.now()),'reauth')}
  await db.tx(authorize);requireAccess(!signal.aborted,'cancelled',409)
  let ok=false
  try{
   let result:object
   if(c.op==='calculate')result=executiveCalculation(c.input)
   else if(c.op==='cognitive')result=cognitiveRequest(c.input,signal)
   else if(c.op==='plan')result=await executeCalculationPlan(c.input,()=>db.tx(authorize),signal)
   else if(c.op==='verify')result=verifyAssertions(c.input)
   else if(c.op==='python'){
    const controller=new AbortController();const timer=setInterval(()=>void db.tx(authorize).catch(()=>controller.abort()),500);timer.unref()
    try{result=await runDataset(c.input,AbortSignal.any([signal,controller.signal]))}finally{clearInterval(timer)}
   }else{
    let ollama='not configured'
    if(ai.provider==='ollama'){try{const url=new URL(ai.url);requireAccess(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&!url.username&&!url.password,'nonlocal');const r=await fetch(new URL('/api/tags',url),{signal:AbortSignal.any([signal,AbortSignal.timeout(1500)]),redirect:'error'});ollama=r.ok?'responding (model availability not tested)':'unavailable';await r.body?.cancel()}catch{ollama='unavailable'}}
    result={ollama,python:sandboxConfigured()?'configured; execution required to verify namespaces':'disabled or unavailable',kokoro:process.env.NEXUS_KOKORO_PORT&&process.env.NEXUS_KOKORO_TOKEN?'configured; playback not tested':'not configured',sherpa:process.env.NEXUS_SHERPA_PYTHON&&process.env.NEXUS_SHERPA_MODEL?'configured; recognition not tested':'not configured',whisper:process.env.NEXUS_WHISPER_MODEL&&existsSync(process.env.NEXUS_WHISPER_MODEL)?'model path exists':'missing model',resend:process.env.RESEND_API_KEY?.trim()?'key configured; delivery not tested':'not configured'}
   }
   await db.tx(authorize);requireAccess(!signal.aborted,'cancelled',409);ok=true;return result
  }finally{await db.tx(async q=>{await scope(q,uid,office);await audit(q,uid,'computation.'+c.op,ok,office)}).catch(()=>{})}
 }
}
