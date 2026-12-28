import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {requireAccess} from './db.ts'
export type VideoProvider='shotstack'|'magicHour'
export type CloudJob={kind:'aiImage';prompt:string;confirmSynthetic:true}|{kind:'aiVideo';prompt:string;confirmSynthetic:true;videoProvider?:VideoProvider}
export type VideoProgress={generationId:string;assetHost?:string}
export type VideoRecovery={generationId?:string;requestId?:string;progress?:(value:VideoProgress)=>Promise<void>}
export type CloudMedia={mime:string;ext:string;base64:string;bytes:number;sha256:string}
const cap=2097152
export const maxCloudVideoInputBytes=12*1024*1024
const flux='https://api.cloudflare.com/client/v4/accounts/'
const stage='https://api.shotstack.io/edit/stage/generate'
const magic='https://api.magichour.ai/v1'
export function cloudCreative(env:NodeJS.ProcessEnv=process.env,request:typeof fetch=fetch){
 const image=env.NEXUS_CLOUDFLARE_FREE_ONLY==='1'&&/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||'')&&!!env.CLOUDFLARE_API_TOKEN
 const video=env.NEXUS_SHOTSTACK_TRIAL_ONLY==='1'&&!!env.SHOTSTACK_API_KEY
 const creditCap=Number(env.NEXUS_SHOTSTACK_MAX_CREDITS||'0')
 const videoReady=video&&Number.isFinite(creditCap)&&creditCap>0&&creditCap<=2
 const magicCap=Number(env.NEXUS_MAGIC_HOUR_MAX_CREDITS||'0')
 const magicReady=env.NEXUS_MAGIC_HOUR_FREE_ONLY==='1'&&!!env.MAGIC_HOUR_API_KEY&&Number.isSafeInteger(magicCap)&&magicCap>0&&magicCap<=120
 const ready=(kind:CloudJob['kind'],provider:VideoProvider='shotstack')=>kind==='aiImage'?image:provider==='magicHour'?magicReady:videoReady
 const magicAssetHost=(env.NEXUS_MAGIC_HOUR_ASSET_HOST||'').toLowerCase()
 const trustedMagicAsset=(u:URL)=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(
  u.hostname==='d28dkohlqf5vwj.cloudfront.net'||u.hostname.endsWith('.magichour.ai')||
  (u.hostname===magicAssetHost&&/^[a-z0-9-]+\.cloudfront\.net$/.test(u.hostname)))
 const legacyRetry=env.NEXUS_SHOTSTACK_ALLOW_LEGACY_RETRY==='1'
 const approvedHost=(env.NEXUS_SHOTSTACK_ASSET_HOST||'').toLowerCase()
 const ownedBucket=/^shotstack-[a-z0-9-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/
 const outputBucket=/^shotstack-api-(stage|v1|production)-output\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/
 const trustedAsset=(u:URL)=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(
  outputBucket.test(u.hostname)||(u.hostname==='cdn.shotstack.io'&&/^\/au\/(stage|v1)\//.test(u.pathname))||
  (u.hostname===approvedHost&&(ownedBucket.test(u.hostname)||/^[a-z0-9-]+\.shotstack\.io$/.test(u.hostname))))
 async function response(url:string,init:RequestInit,signal:AbortSignal,limit:number){
  requireAccess(!signal.aborted,'studio_cancelled',409)
  const r=await request(url,{...init,redirect:'error',signal})
  requireAccess(r.ok,r.status===429?'studio_provider_quota':r.status===402?'studio_insufficient_credits':'studio_provider_error',502)
  const reader=r.body?.getReader();requireAccess(reader,'studio_provider_error',502)
  const chunks:Uint8Array[]=[];let size=0
  try{while(true){const p=await reader.read();if(p.done)break;size+=p.value.length;requireAccess(size<=limit,'studio_asset_size',413);chunks.push(p.value)}}finally{await reader.cancel().catch(()=>{})}
  return Buffer.concat(chunks)
 }
 async function generate(job:CloudJob,outer:AbortSignal,recovery:VideoRecovery={}):Promise<CloudMedia>{
  requireAccess(ready(job.kind,job.kind==='aiVideo'?job.videoProvider:undefined)&&job.confirmSynthetic===true,'studio_provider_disabled',409)
  const signal=AbortSignal.any([outer,AbortSignal.timeout(100000)])
  let data:Buffer,mime:string,ext:string
  if(job.kind==='aiImage'){
   const value=JSON.parse((await response(flux+env.CLOUDFLARE_ACCOUNT_ID+'/ai/run/@cf/black-forest-labs/flux-1-schnell',{method:'POST',headers:{authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({prompt:job.prompt})},signal,3*1024*1024)).toString())
   requireAccess(value.success===true&&typeof value.result?.image==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(value.result.image),'studio_provider_error',502)
   data=Buffer.from(value.result.image,'base64');ext='jpg';mime='image/jpeg'
   requireAccess(data[0]===255&&data[1]===216&&data.at(-2)===255&&data.at(-1)===217,'studio_asset_invalid',502)
  }else if(job.videoProvider==='magicHour'){
   // Fail closed: explicitly Free account, no subscription or automatic reload, live quote and available credits.
   const headers={authorization:'Bearer '+env.MAGIC_HOUR_API_KEY,'content-type':'application/json',accept:'application/json'}
   const json=async(path:string,init:RequestInit={})=>JSON.parse((await response(magic+path,{...init,headers:{...headers,...init.headers}},signal,32768)).toString())
   const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-z0-9-]{1,80}$/i.test(id)
   let id=recovery.generationId
   if(!id){
    const account=await json('/account')
    requireAccess(account.tier==='free'&&account.subscription===null&&account.auto_reload?.status==='disabled','studio_paid_account_denied',409)
    requireAccess(Number.isSafeInteger(account.credits)&&account.credits>=0,'studio_credit_balance_unknown',409)
    const settings={model:'ltx-2.5',resolution:'480p',end_seconds:5,audio:false}
    const estimate=await json('/estimate/video?'+new URLSearchParams({tool:'text-to-video',model:settings.model,resolution:settings.resolution,end_seconds:String(settings.end_seconds),audio:String(settings.audio)}))
    requireAccess(Number.isSafeInteger(estimate.estimated_credits)&&estimate.estimated_credits>0&&estimate.estimated_credits<=magicCap,'studio_trial_credit_limit',409)
    requireAccess(account.credits>=estimate.estimated_credits,'studio_insufficient_credits',409)
    requireAccess(validId(recovery.requestId),'studio_request_id_required',409)
    const created=await json('/text-to-video',{method:'POST',headers:{'Idempotency-Key':recovery.requestId},body:JSON.stringify({...settings,aspect_ratio:'16:9',style:{prompt:job.prompt}})})
    requireAccess(validId(created.id),'studio_provider_error',502)
    id=String(created.id)
    // Persist the remote ID before checking any post-submission metadata.
    await recovery.progress?.({generationId:id})
    requireAccess(Number.isSafeInteger(created.credits_charged)&&created.credits_charged>=0&&created.credits_charged<=magicCap,'studio_trial_credit_limit',409)
   }
   requireAccess(validId(id),'studio_provider_error',502)
   let status=await json('/video-projects/'+id)
   while(status.status==='queued'||status.status==='rendering'){
    requireAccess(status.id===id,'studio_provider_error',502)
    await sleep(5000,undefined,{signal});status=await json('/video-projects/'+id)
   }
   requireAccess(status.id===id&&status.status==='complete'&&status.enabled===true&&Number.isSafeInteger(status.credits_charged)&&status.credits_charged>=0&&status.credits_charged<=magicCap&&Array.isArray(status.downloads)&&status.downloads.length===1&&typeof status.downloads[0].url==='string','studio_provider_error',502)
   const u=new URL(status.downloads[0].url)
   await recovery.progress?.({generationId:id,assetHost:u.hostname.slice(0,253)})
   requireAccess(trustedMagicAsset(u),'studio_asset_host_denied',502)
   data=await response(u.href,{},signal,maxCloudVideoInputBytes);ext='mp4';mime='video/mp4'
   requireAccess(data.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
  }else{
   const body=JSON.stringify({asset:{type:'video',model:'wan-3.0-prime-text-to-video',prompt:job.prompt,options:{resolution:'480p',aspectRatio:'16:9',generateAudio:false,enhancePrompt:false}},length:4})
   const headers={'x-api-key':env.SHOTSTACK_API_KEY!,'content-type':'application/json',accept:'application/json'}
   const json=async(url:string,init:RequestInit)=>JSON.parse((await response(url,init,signal,32768)).toString())
   let id=recovery.generationId
   let status:any
   if(id){
    requireAccess(/^[a-z0-9-]{1,80}$/i.test(id),'studio_provider_error',502)
    status=await json(stage+'/'+id,{headers})
   }else{
    const quote=await json(stage+'/quote',{method:'POST',headers,body})
    requireAccess(typeof quote.credits==='number'&&quote.credits>=0&&quote.credits<=creditCap,'studio_trial_credit_limit',409)
    // One submission only. An existing generation is recovered with GET, never POST.
    status=await json(stage,{method:'POST',headers,body})
    requireAccess(typeof status.id==='string'&&/^[a-z0-9-]{1,80}$/i.test(status.id),'studio_provider_error',502)
    id=String(status.id)
    await recovery.progress?.({generationId:id})
   }
   while(status.status!=='done'){
    requireAccess(status.status!=='failed','studio_provider_error',502)
    await sleep(5000,undefined,{signal});status=await json(stage+'/'+id,{headers})
    requireAccess(status.id===id,'studio_provider_error',502)
   }
   requireAccess(status.id===id&&typeof status.url==='string','studio_provider_error',502)
   const u=new URL(status.url)
   await recovery.progress?.({generationId:id,assetHost:u.hostname.slice(0,253)})
   requireAccess(trustedAsset(u),'studio_asset_host_denied',502)
   // No API credential is sent to the asset host. No redirects.
   data=await response(u.href,{},signal,maxCloudVideoInputBytes);ext='mp4';mime='video/mp4'
   requireAccess(data.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
  }
  requireAccess(data.length>0&&data.length<=(job.kind==='aiVideo'?maxCloudVideoInputBytes:cap)&&!signal.aborted,'studio_asset_size',413)
  return {mime,ext,base64:data.toString('base64'),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
 }
 return {ready,generate,legacyRetry}
}
