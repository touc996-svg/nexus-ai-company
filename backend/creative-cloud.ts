import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {requireAccess} from './db.ts'
export type CloudJob={kind:'aiImage'|'aiVideo';prompt:string;confirmSynthetic:true}
export type CloudMedia={mime:string;ext:string;base64:string;bytes:number;sha256:string}
const cap=2097152
const flux='https://api.cloudflare.com/client/v4/accounts/'
const stage='https://api.shotstack.io/edit/stage/generate'
export function cloudCreative(env:NodeJS.ProcessEnv=process.env,request:typeof fetch=fetch){
 const image=env.NEXUS_CLOUDFLARE_FREE_ONLY==='1'&&/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||'')&&!!env.CLOUDFLARE_API_TOKEN
 const video=env.NEXUS_SHOTSTACK_TRIAL_ONLY==='1'&&!!env.SHOTSTACK_API_KEY
 const creditCap=Number(env.NEXUS_SHOTSTACK_MAX_CREDITS||'0')
 const videoReady=video&&Number.isFinite(creditCap)&&creditCap>0&&creditCap<=2
 const ready=(kind:CloudJob['kind'])=>kind==='aiImage'?image:videoReady
 async function response(url:string,init:RequestInit,signal:AbortSignal,limit:number){
  requireAccess(!signal.aborted,'studio_cancelled',409)
  const r=await request(url,{...init,redirect:'error',signal})
  requireAccess(r.ok,r.status===429?'studio_provider_quota':'studio_provider_error',502)
  const reader=r.body?.getReader();requireAccess(reader,'studio_provider_error',502)
  const chunks:Uint8Array[]=[];let size=0
  try{while(true){const p=await reader.read();if(p.done)break;size+=p.value.length;requireAccess(size<=limit,'studio_asset_size',413);chunks.push(p.value)}}finally{await reader.cancel().catch(()=>{})}
  return Buffer.concat(chunks)
 }
 async function generate(job:CloudJob,outer:AbortSignal):Promise<CloudMedia>{
  requireAccess(ready(job.kind)&&job.confirmSynthetic===true,'studio_provider_disabled',409)
  const signal=AbortSignal.any([outer,AbortSignal.timeout(100000)])
  let data:Buffer,mime:string,ext:string
  if(job.kind==='aiImage'){
   const value=JSON.parse((await response(flux+env.CLOUDFLARE_ACCOUNT_ID+'/ai/run/@cf/black-forest-labs/flux-1-schnell',{method:'POST',headers:{authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({prompt:job.prompt})},signal,3*1024*1024)).toString())
   requireAccess(value.success===true&&typeof value.result?.image==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(value.result.image),'studio_provider_error',502)
   data=Buffer.from(value.result.image,'base64');ext='jpg';mime='image/jpeg'
   requireAccess(data[0]===255&&data[1]===216&&data.at(-2)===255&&data.at(-1)===217,'studio_asset_invalid',502)
  }else{
   const body=JSON.stringify({asset:{type:'video',model:'wan-3.0-prime-text-to-video',prompt:job.prompt,options:{resolution:'480p',aspectRatio:'16:9',generateAudio:false,enhancePrompt:false}},length:4})
   const headers={'x-api-key':env.SHOTSTACK_API_KEY!,'content-type':'application/json',accept:'application/json'}
   const json=async(url:string,init:RequestInit)=>JSON.parse((await response(url,init,signal,32768)).toString())
   const quote=await json(stage+'/quote',{method:'POST',headers,body})
   requireAccess(typeof quote.credits==='number'&&quote.credits>=0&&quote.credits<=creditCap,'studio_trial_credit_limit',409)
   // One submission only. Do not retry a possibly charged POST.
   let status=await json(stage,{method:'POST',headers,body})
   requireAccess(typeof status.id==='string'&&/^[a-z0-9-]{1,80}$/i.test(status.id),'studio_provider_error',502)
   const id=status.id
   while(status.status!=='done'){
    requireAccess(status.status!=='failed','studio_provider_error',502)
    await sleep(5000,undefined,{signal});status=await json(stage+'/'+id,{headers})
   }
   const u=new URL(status.url)
   requireAccess(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&/^shotstack-api-(stage|v1|production)-output\.s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(u.hostname),'studio_asset_host_denied',502)
   // No API credential is sent to the asset host. No redirects.
   data=await response(u.href,{},signal,cap);ext='mp4';mime='video/mp4'
   requireAccess(data.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
  }
  requireAccess(data.length>0&&data.length<=cap&&!signal.aborted,'studio_asset_size',413)
  return {mime,ext,base64:data.toString('base64'),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
 }
 return {ready,generate}
}
