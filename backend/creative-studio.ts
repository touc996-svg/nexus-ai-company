import {cloudCreative,maxCloudVideoInputBytes,type VideoRecovery,type VideoProgress} from './creative-cloud.ts'
import {randomUUID,createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {mkdtemp,writeFile,readFile,stat,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {z} from 'zod'
import {authenticate,membership} from './accounts.ts'
import {audit,requireAccess,scope,type Store,type SQL} from './db.ts'
import type {Vault} from './security.ts'
import {buildSourceDocument,type Source} from './creative-documents.ts'

const key=z.string().uuid()
const text=z.string().trim().min(1).max(100).regex(/^[^\x00-\x1f\x7f]+$/u)
const color=z.enum(['teal','midnight','wine'])
const visual={title:text.max(40),caption:text.max(65),theme:color}
const job=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('aiImage'),prompt:z.string().trim().min(5).max(500),confirmSynthetic:z.literal(true)}).strict(),
 z.object({kind:z.literal('aiVideo'),prompt:z.string().trim().min(5).max(500),confirmSynthetic:z.literal(true),videoProvider:z.enum(['shotstack','magicHour']).optional()}).strict(),
 z.object({kind:z.literal('poster'),...visual}).strict(),
 z.object({kind:z.literal('storyboard'),...visual,scenes:z.array(text.max(60)).min(2).max(3)}).strict(),
 z.object({kind:z.literal('video'),...visual,seconds:z.number().int().min(2).max(10)}).strict(),
 z.object({kind:z.literal('imageEdit'),asset:key,style:z.enum(['square','grayscale'])}).strict(),
 z.object({kind:z.literal('videoEdit'),asset:key,seconds:z.number().int().min(1).max(9)}).strict(),
 z.object({kind:z.literal('report'),title:text,sources:z.array(z.string().min(1).max(128)).min(1).max(5),format:z.enum(['pdf','docx','xlsx','pptx'])}).strict(),
])
type Job=z.infer<typeof job>
const input=z.discriminatedUnion('op',[
 z.object({op:z.literal('list')}).strict(),
 z.object({op:z.literal('enqueue'),requestId:key,job}).strict(),
 z.object({op:z.literal('start'),id:key}).strict(),
 z.object({op:z.literal('recover'),id:key}).strict(),
 z.object({op:z.literal('cancel'),id:key}).strict(),
 z.object({op:z.literal('download'),id:key}).strict(),
])
type Row=Record<string,any>
type Media={mime:string;base64:string;ext:string;sha256:string;bytes:number}
type Snapshot=Job&{sourceRows?:Source[];sourceAsset?:Media;providerGenerationId?:string;providerAssetHost?:string;recoveries?:number}
const purpose=(office:string,id:string,kind:'input'|'result')=>'creative-'+kind+':'+office+':'+id
const maxBytes=2097152,maxActive=16,maxJobs=80
const themes={teal:['0x0b2b34','0x2dd4bf'],midnight:['0x15213f','0x8db9fe'],wine:['0x391d35','0xf6b6cc']}
const interrupted=(signal:AbortSignal)=>requireAccess(!signal.aborted,'studio_cancelled',409)
type Runner=(args:string[],signal:AbortSignal)=>Promise<void>

export function ffmpegRunner(binary:string):Runner{return (args,signal)=>new Promise((resolve,reject)=>{
 execFile(binary,['-nostdin','-hide_banner','-loglevel','error','-threads','1','-filter_threads','1','-filter_complex_threads','1',...args],{timeout:24000,signal,maxBuffer:32*1024,killSignal:'SIGKILL',windowsHide:true},err=>err?reject(Error('studio_media_failed')):resolve())
})}
export async function createMedia(snapshot:Snapshot,office:string,id:string,now:number,run:Runner,signal:AbortSignal,cloud=cloudCreative(),recovery:VideoRecovery={}):Promise<Media>{
 interrupted(signal)
 let data:Buffer,mime:string,ext:string
 if(snapshot.kind==='aiImage'||snapshot.kind==='aiVideo'){
  const raw=await cloud.generate(snapshot,signal,recovery)
  if(snapshot.kind==='aiImage'||raw.bytes<=maxBytes)return raw
  // The provider's high-bitrate video is temporary; only a bounded local derivative enters the database.
  requireAccess(raw.mime==='video/mp4'&&raw.bytes<=maxCloudVideoInputBytes,'studio_asset_size',413)
  const dir=await mkdtemp(join(tmpdir(),'nexus-creative-normalize-'))
  try{
   const source=join(dir,'source.mp4'),target=join(dir,'result.mp4')
   const bytes=Buffer.from(raw.base64,'base64')
   requireAccess(bytes.length===raw.bytes&&bytes.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
   await writeFile(source,bytes,{mode:0o600})
   interrupted(signal)
   await run(['-max_alloc','67108864','-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-i',source,'-map','0:v:0','-an','-sn','-dn','-t','5','-vf','scale=854:480:force_original_aspect_ratio=decrease,pad=854:480:(ow-iw)/2:(oh-ih)/2,setsar=1','-r','24','-c:v','libx264','-preset','fast','-b:v','1200k','-maxrate','1500k','-bufsize','1500k','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart','-fs',String(maxBytes*2),'-y',target],signal)
   const size=(await stat(target)).size
   requireAccess(size>0&&size<=maxBytes,'studio_asset_size',413)
   data=await readFile(target)
   requireAccess(data.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
   interrupted(signal)
   return {base64:data.toString('base64'),mime:'video/mp4',ext:'mp4',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
  }finally{await rm(dir,{recursive:true,force:true})}
 }
 if(snapshot.kind==='report'){
  const result=await buildSourceDocument(snapshot.title,snapshot.sourceRows||[],snapshot.format,office,id,now)
  ;({data,mime,ext}=result)
 }else{
  const dir=await mkdtemp(join(tmpdir(),'nexus-creative-'))
  try{
   const target=join(dir,'result.'+(['video','videoEdit'].includes(snapshot.kind)?'mp4':'png'))
   let args:string[]
   if(snapshot.kind==='imageEdit'||snapshot.kind==='videoEdit'){
    const asset=snapshot.sourceAsset;requireAccess(asset&&asset.bytes<=maxBytes,'studio_source_unavailable',409)
    const src=join(dir,'source.'+(snapshot.kind==='imageEdit'?'png':'mp4'))
    await writeFile(src,Buffer.from(asset.base64,'base64'),{mode:0o600})
    if(snapshot.kind==='imageEdit')args=['-protocol_whitelist','file,pipe','-f','image2','-i',src,'-vf',snapshot.style==='square'?'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black':'format=gray','-frames:v','1','-threads','1']
    else args=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-i',src,'-t',String(snapshot.seconds),'-an','-vf','scale=640:360','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart']
   }else{
    const [bg,accent]=themes[snapshot.theme]
    const titleFile=join(dir,'title.txt'),captionFile=join(dir,'caption.txt')
    // textfiles, expansion disabled: user text cannot change process args or filters.
    await writeFile(titleFile,snapshot.title,{mode:0o600})
    await writeFile(captionFile,snapshot.caption,{mode:0o600})
    const escapeFile=(f:string)=>f.replaceAll('\\','\\\\').replaceAll(':','\\:').replaceAll("'", "\\'")
    const draw=(file:string,y:number,size:number)=>`drawtext=textfile='${escapeFile(file)}':expansion=none:fontsize=${size}:fontcolor=white:x=32:y=${y}`
    const layout=[`drawbox=x=24:y=24:w=592:h=4:color=${accent}:t=fill`,draw(titleFile,62,18),draw(captionFile,106,13),`drawbox=x=24:y=146:w=592:h=2:color=${accent}:t=fill`]
    if(snapshot.kind==='storyboard'){
     for(const [i,scene] of snapshot.scenes.entries()){
      const file=join(dir,'scene-'+i+'.txt');await writeFile(file,(i+1)+'. '+scene,{mode:0o600})
      layout.push(`drawbox=x=24:y=${165+i*52}:w=592:h=42:color=white@0.1:t=fill`,draw(file,178+i*52,12))
     }
    }else layout.push(`drawbox=x=24:y=180:w=180:h=130:color=${accent}@0.22:t=fill`,`drawbox=x=216:y=180:w=400:h=130:color=${accent}@0.10:t=fill`)
    args=['-protocol_whitelist','file,pipe','-f','lavfi','-i',`color=c=${bg}:s=640x360:r=24`,'-vf',layout.join(',')]
    if(snapshot.kind==='video')args.push('-t',String(snapshot.seconds),'-an','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart')
    else args.push('-frames:v','1','-threads','1')
   }
   interrupted(signal)
   await run([...args,'-fs',String(maxBytes),'-y',target],signal)
   const s=await stat(target);requireAccess(s.size>0&&s.size<=maxBytes,'studio_asset_size',413)
   data=await readFile(target)
   ext=target.endsWith('.png')?'png':'mp4';mime=ext==='png'?'image/png':'video/mp4'
   requireAccess(ext==='png'?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):data.subarray(4,8).toString()==='ftyp','studio_asset_invalid',502)
  }finally{await rm(dir,{recursive:true,force:true})}
 }
 interrupted(signal)
 requireAccess(data.length>0&&data.length<=maxBytes,'studio_asset_size',413)
 return {base64:data.toString('base64'),mime,ext,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
}
export function creativeStudio(db:Store,box:Vault,run:Runner=ffmpegRunner('ffmpeg'),clock:()=>number=Date.now,cloud=cloudCreative()){
 const active=new Map<string,{controller:AbortController,promise:Promise<void>}>()
 async function authorize(q:SQL,cookie:string,uid:number,office:string,now:number){
  const u=await authenticate(q,cookie,now,true);requireAccess(u.id===uid,'signin',401)
  await scope(q,uid,office);requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required')
 }
 function decrypt(row:Row,kind:'input'|'result'){return box.open<any>(purpose(row.office,row.id,kind),row[kind+'_box'])}
 async function execute(row:Row,snapshot:Snapshot,controller:AbortController){
  let output:Media|undefined,reason='studio_media_failed'
  async function progress(value:VideoProgress){
   await db.tx(async q=>{
    await scope(q,row.owner_uid,row.office)
    const [current]=await q('SELECT status,run_token FROM nexus_creative_jobs WHERE id=$1 AND office=$2 FOR UPDATE',[row.id,row.office])
    requireAccess(current?.status==='running'&&current.run_token===row.run_token&&!controller.signal.aborted,'studio_cancelled',409)
    snapshot.providerGenerationId=value.generationId
    if(value.assetHost)snapshot.providerAssetHost=value.assetHost
    await q('UPDATE nexus_creative_jobs SET input_box=$3 WHERE office=$1 AND id=$2',[row.office,row.id,box.seal(purpose(row.office,row.id,'input'),snapshot)])
   })
  }
  try{output=await createMedia(snapshot,row.office,row.id,Number(row.updated_at),run,controller.signal,cloud,{generationId:snapshot.providerGenerationId,requestId:row.id,progress})}catch(e){reason=controller.signal.aborted?'studio_cancelled':typeof (e as any)?.message==='string'&&/^studio_[a-z_]+$/.test((e as any).message)?(e as any).message:'studio_media_failed'}
  await db.tx(async q=>{
   await scope(q,row.owner_uid,row.office)
   const [current]=await q('SELECT status,run_token FROM nexus_creative_jobs WHERE id=$1 AND office=$2 FOR UPDATE',[row.id,row.office])
   if(current?.status!=='running'||current.run_token!==row.run_token)return
   const [owner]=await q('SELECT id FROM people WHERE id=$1 AND disabled=false',[row.owner_uid])
   if(!owner){await q("UPDATE nexus_creative_jobs SET status='cancelled',error='studio_owner_revoked',run_token=NULL,updated_at=$3 WHERE office=$1 AND id=$2",[row.office,row.id,clock()]);return}
   if(controller.signal.aborted||!output){
    await q("UPDATE nexus_creative_jobs SET status=$3,error=$4,updated_at=$5,run_token=NULL WHERE office=$1 AND id=$2",[row.office,row.id,controller.signal.aborted?'cancelled':'failed',reason,clock()])
   }else{
    await q("UPDATE nexus_creative_jobs SET status='completed',mime=$3,byte_count=$4,result_box=$5,updated_at=$6,run_token=NULL WHERE office=$1 AND id=$2",[row.office,row.id,output.mime,output.bytes,box.seal(purpose(row.office,row.id,'result'),output),clock()])
   }
  })
 }
 async function call(cookie:string,uid:number,office:string,now:number,raw:unknown){
  const parsed=input.safeParse(raw);requireAccess(parsed.success,'invalid',400)
  const a=parsed.data
  const result=await db.tx(async q=>{
   await authorize(q,cookie,uid,office,now)
   if(a.op==='list'){
    const jobs=await q('SELECT id,kind,status,mime,byte_count,created_at,updated_at,error,owner_uid,input_box FROM nexus_creative_jobs WHERE office=$1 ORDER BY created_at DESC LIMIT 80',[office])
    const sources=await q('SELECT id,title,version FROM knowledge WHERE office=$1 ORDER BY title LIMIT 100',[office])
    const safeJobs=jobs.map(({input_box,owner_uid,...j})=>{
     if(j.kind!=='aiVideo')return j
     const snap=decrypt({...j,input_box,office},'input') as Snapshot
     const labeled={...j,videoProvider:snap.kind==='aiVideo'?(snap.videoProvider||'shotstack'):undefined}
     if(Number(owner_uid)!==uid)return labeled
     return {...labeled,providerAssetHost:snap.providerAssetHost||null,providerGenerationId:snap.providerGenerationId||null,recoveryAvailable:!!snap.providerGenerationId&&j.status==='failed'&&(snap.recoveries||0)<3}
    })
    return {jobs:safeJobs,sources,provider:'local-deterministic',externalUsage:false,externalProviders:cloud.ready('aiImage')||cloud.ready('aiVideo')||cloud.ready('aiVideo','magicHour')?'opt-in':'disabled',cloudImage:cloud.ready('aiImage'),cloudVideo:cloud.ready('aiVideo'),cloudMagicVideo:cloud.ready('aiVideo','magicHour')} as any
   }
   if(a.op==='enqueue'){
    // Cross-process serialize against organization row for per-tenant bounds.
    await q('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[office])
    const [prior]=await q('SELECT * FROM nexus_creative_jobs WHERE office=$1 AND owner_uid=$2 AND request_id=$3',[office,uid,a.requestId])
    if(prior){const original=job.safeParse(Object.fromEntries(Object.entries(decrypt(prior,'input')).filter(([k])=>!['sourceRows','sourceAsset','providerGenerationId','providerAssetHost','recoveries'].includes(k))));requireAccess(original.success&&JSON.stringify(original.data)===JSON.stringify(a.job),'idempotency_conflict',409);return {id:prior.id,status:prior.status}}
    const [counts]=await q("SELECT count(*) AS total, count(*) FILTER(WHERE status IN ('queued','running')) AS waiting FROM nexus_creative_jobs WHERE office=$1",[office])
    requireAccess(Number(counts.total)<maxJobs&&Number(counts.waiting)<maxActive,'studio_quota',429)
    if(a.job.kind==='aiImage'||a.job.kind==='aiVideo'){
     requireAccess(cloud.ready(a.job.kind,a.job.kind==='aiVideo'?a.job.videoProvider:undefined),'studio_provider_disabled',409)
     const [site]=await q('SELECT office FROM nexus_industry_sites WHERE office=$1 AND synthetic AND published',[office]);requireAccess(site,'studio_synthetic_only',403)
     if(a.job.kind==='aiVideo'){
      // Same job kind and encryption purpose preserve migration-038 compatibility.
      // Separate provider quotas without interpreting historical Shotstack IDs as Magic Hour IDs.
      const provider=a.job.videoProvider||'shotstack'
      const rows=await q("SELECT id,office,owner_uid,status,error,created_at,input_box FROM nexus_creative_jobs WHERE office=$1 AND kind='aiVideo'",[office])
      const ownProvider=rows.map(row=>({row,snap:decrypt(row,'input') as Snapshot})).filter(({snap})=>snap.kind==='aiVideo'&&(snap.videoProvider||'shotstack')===provider)
      const recent=ownProvider.filter(({row})=>Number(row.created_at)>now-86400000)
      if(provider==='magicHour'){
       // Count every admitted attempt, even rejected quotes and uncertain outcomes.
       requireAccess(recent.length<3,'studio_provider_quota',429)
      }else{
       const counted=ownProvider.filter(({row})=>Number(row.created_at)>0&&!(row.status==='failed'&&row.error==='studio_trial_credit_limit'))
       const legacy=cloud.legacyRetry&&counted.length===1&&counted.some(({row,snap})=>row.status==='failed'&&row.error==='studio_asset_host_denied'&&Number(row.owner_uid)===uid&&!snap.providerGenerationId)
       requireAccess(legacy||counted.length<1,'studio_provider_quota',429)
       requireAccess(recent.length<3,'studio_provider_quota',429)
      }
     }else{
      const [count]=await q("SELECT count(*) AS n FROM nexus_creative_jobs WHERE office=$1 AND kind='aiImage' AND created_at>$2",[office,now-86400000])
      requireAccess(Number(count.n)<3,'studio_provider_quota',429)
     }
    }
    const snapshot:Snapshot={...a.job}
    if(a.job.kind==='report'){
     const sourceIDs=a.job.sources;requireAccess(new Set(sourceIDs).size===sourceIDs.length,'studio_duplicate_source',400)
     const sources=await q('SELECT id,title,version,payload FROM knowledge WHERE office=$1 AND id=ANY($2::text[])',[office,sourceIDs])
     requireAccess(sources.length===sourceIDs.length,'studio_source_unavailable',404)
     snapshot.sourceRows=sourceIDs.map(id=>{const s=sources.find(r=>r.id===id)!;const value=box.open('knowledge:'+id,s.payload);return {id,title:s.title,version:Number(s.version),excerpt:String(value).slice(0,1500)}})
    }else if(a.job.kind==='imageEdit'||a.job.kind==='videoEdit'){
     const [source]=await q("SELECT * FROM nexus_creative_jobs WHERE office=$1 AND id=$2 AND status='completed'",[office,a.job.asset])
     requireAccess(source&&source.mime===(a.job.kind==='imageEdit'?'image/png':'video/mp4'),'studio_source_unavailable',404)
     snapshot.sourceAsset=decrypt(source,'result')
    }
    const id=randomUUID()
    await q("INSERT INTO nexus_creative_jobs(id,office,owner_uid,request_id,kind,status,input_box,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'queued',$6,$7,$7)",[id,office,uid,a.requestId,a.job.kind,box.seal(purpose(office,id,'input'),snapshot),now])
    await audit(q,uid,'studio.queued',true,office);return {id,status:'queued'}
   }
   if(a.op==='start'||a.op==='recover')await q('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[office])
   const [row]=await q('SELECT * FROM nexus_creative_jobs WHERE office=$1 AND id=$2 FOR UPDATE',[office,a.id])
   requireAccess(row,'studio_missing',404)
   if(a.op==='download'){requireAccess(row.status==='completed'&&row.result_box,'studio_unavailable',409);return {media:decrypt(row,'result')}}
   if(a.op==='cancel'){
    requireAccess(['queued','running'].includes(row.status),'studio_terminal',409)
    await q("UPDATE nexus_creative_jobs SET status='cancelled',run_token=NULL,updated_at=$3 WHERE office=$1 AND id=$2",[office,a.id,now])
    await audit(q,uid,'studio.cancelled',true,office);return {id:a.id,status:'cancelled',cancel:true}
   }
   requireAccess(row.owner_uid===uid,'studio_owner_required')
   // Old in-flight jobs are explicitly failed, not silently replayed after process crash.
   if(row.status==='running'&&now-Number(row.updated_at)>120000){
    await q("UPDATE nexus_creative_jobs SET status='failed',error='studio_interrupted',run_token=NULL,updated_at=$3 WHERE office=$1 AND id=$2",[office,a.id,now])
    return {id:a.id,status:'failed'}
   }
   const snapshot=decrypt(row,'input') as Snapshot
   if(a.op==='recover'){
    requireAccess(row.kind==='aiVideo'&&row.status==='failed'&&snapshot.providerGenerationId&&(snapshot.recoveries||0)<3,'studio_recovery_unavailable',409)
    snapshot.recoveries=(snapshot.recoveries||0)+1
   }else requireAccess(row.status==='queued','studio_not_queued',409)
   if(row.kind==='aiImage'||row.kind==='aiVideo'){
    requireAccess(cloud.ready(row.kind,snapshot.kind==='aiVideo'?snapshot.videoProvider:undefined),'studio_provider_disabled',409)
    const [site]=await q('SELECT office FROM nexus_industry_sites WHERE office=$1 AND synthetic AND published',[office]);requireAccess(site,'studio_synthetic_only',403)
   }
   const [running]=await q("SELECT count(*) AS n FROM nexus_creative_jobs WHERE office=$1 AND status='running'",[office])
   requireAccess(active.size<2&&Number(running.n)<2,'studio_busy',429)
   const token=randomUUID()
   await q("UPDATE nexus_creative_jobs SET status='running',run_token=$3,updated_at=$4,input_box=$5,error=NULL WHERE office=$1 AND id=$2",[office,a.id,token,now,box.seal(purpose(office,a.id,'input'),snapshot)])
   await audit(q,uid,'studio.started',true,office)
   return {id:a.id,status:'running',work:{row:{...row,run_token:token,updated_at:now},snapshot}}
  })
  if(result.cancel)active.get(result.id)?.controller.abort()
  if(result.work){const controller=new AbortController();const promise=execute(result.work.row,result.work.snapshot,controller).catch(()=>{}).finally(()=>active.delete(result.id));active.set(result.id,{controller,promise})}
  const {work:_,cancel:__,...response}=result
  return response
 }
 return {call,async close(){const jobs=[...active.values()];for(const a of jobs)a.controller.abort();await Promise.allSettled(jobs.map(j=>j.promise))}}
}
