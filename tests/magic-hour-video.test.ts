import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cloudCreative,type CloudJob} from '../backend/creative-cloud.ts'

const env={MAGIC_HOUR_API_KEY:'fixture-not-a-credential',NEXUS_MAGIC_HOUR_FREE_ONLY:'1',NEXUS_MAGIC_HOUR_MAX_CREDITS:'120'}
const job:CloudJob={kind:'aiVideo',videoProvider:'magicHour',prompt:'Fictional luxury hotel interior',confirmSynthetic:true}
const account={tier:'free',subscription:null,auto_reload:{status:'disabled'},credits:300}
const id='cuid-example'
const asset='https://d28dkohlqf5vwj.cloudfront.net/video.mp4'
const done={id,status:'complete',enabled:true,credits_charged:120,downloads:[{url:asset}]}
const requestId='aabbccdd-1234-1234-1234-123456789012'
const mp4=Buffer.concat([Buffer.alloc(4),Buffer.from('ftyp'),Buffer.alloc(8)])
const signal=new AbortController().signal
function fixture(options:{account?:unknown;estimate?:unknown;status?:unknown;created?:unknown}={}){
 const calls:{url:string;init?:RequestInit}[]=[]
 const fake:typeof fetch=async(url,init)=>{
  const u=new URL(String(url));calls.push({url:u.href,init});assert.equal(init?.redirect,'error')
  if(u.hostname==='api.magichour.ai'){
   const headers=new Headers(init?.headers);assert.equal(headers.get('authorization'),'Bearer '+env.MAGIC_HOUR_API_KEY)
   if(u.pathname==='/v1/account')return Response.json(options.account??account)
   if(u.pathname==='/v1/estimate/video'){
    assert.equal(u.searchParams.get('tool'),'text-to-video');assert.equal(u.searchParams.get('end_seconds'),'5')
    assert.equal(u.searchParams.get('resolution'),'480p');assert.equal(u.searchParams.get('model'),'ltx-2.5');assert.equal(u.searchParams.get('audio'),'false')
    return Response.json(options.estimate??{estimated_credits:120})
   }
   if(u.pathname==='/v1/text-to-video'){
    assert.equal(init?.method,'POST');assert.equal(headers.get('idempotency-key'),requestId)
    assert.deepEqual(JSON.parse(String(init?.body)),{model:'ltx-2.5',resolution:'480p',end_seconds:5,audio:false,aspect_ratio:'16:9',style:{prompt:job.prompt}})
    return Response.json(options.created??{id,credits_charged:120})
   }
   if(u.pathname==='/v1/video-projects/'+id){assert.notEqual(init?.method,'POST');return Response.json(options.status??done)}
  }
  assert.equal(u.href,asset);assert.equal(init?.headers,undefined)
  return new Response(mp4)
 }
 return {calls,provider:cloudCreative(env,fake)}
}
test('Magic Hour is opt-in and rejects unsafe or unconfigured credit caps',()=>{
 for(const e of [{},{...env,NEXUS_MAGIC_HOUR_FREE_ONLY:'0'},{...env,NEXUS_MAGIC_HOUR_MAX_CREDITS:'121'},{...env,NEXUS_MAGIC_HOUR_MAX_CREDITS:'1.5'}])assert.equal(cloudCreative(e).ready('aiVideo','magicHour'),false)
 assert.equal(cloudCreative(env).ready('aiVideo','magicHour'),true)
 assert.equal(cloudCreative(env).ready('aiVideo'),false)
})
test('Magic Hour verifies live account and quote, submits exact model once, stores ID, then downloads without authorization',async()=>{
 const {provider,calls}=fixture();const progress:unknown[]=[]
 const output=await provider.generate(job,signal,{requestId,progress:async p=>{progress.push(p)}})
 assert.equal(output.mime,'video/mp4');assert.equal(output.base64,mp4.toString('base64'));assert.equal(output.bytes,mp4.length)
 assert.equal(calls.length,5);assert.deepEqual(progress,[{generationId:id},{generationId:id,assetHost:new URL(asset).hostname}])
})
test('Magic Hour fails before submission on paid account, auto reload, invalid balance, or excessive quote',async()=>{
 for(const [options,message,count] of [
  [{account:{...account,tier:'pro'}},/studio_paid_account_denied/,1],
  [{account:{...account,subscription:{status:'past_due'}}},/studio_paid_account_denied/,1],
  [{account:{...account,auto_reload:{status:'active'}}},/studio_paid_account_denied/,1],
  [{account:{...account,auto_reload:null}},/studio_paid_account_denied/,1],
  [{account:{...account,credits:'300'}},/studio_credit_balance_unknown/,1],
  [{account:{...account,credits:119}},/studio_insufficient_credits/,2],
  [{estimate:{estimated_credits:121}},/studio_trial_credit_limit/,2],
  [{estimate:{}},/studio_trial_credit_limit/,2]
 ] as const){
  const {provider,calls}=fixture(options)
  await assert.rejects(provider.generate(job,signal,{requestId}),message);assert.equal(calls.length,count)
  assert.equal(calls.some(c=>c.init?.method==='POST'),false)
 }
})
test('Magic Hour recovery only polls and downloads an existing project, never submits again',async()=>{
 const {provider,calls}=fixture();await provider.generate(job,signal,{generationId:id})
 assert.equal(calls.length,2);assert.equal(calls.some(c=>c.init?.method==='POST'),false)
})
test('Magic Hour rejects cross-host output, incorrect project ID, unexpected charge and pre-aborted requests',async()=>{
 for(const [options,message,count] of [
  [{status:{...done,downloads:[{url:'https://localhost/video.mp4'}]}},/studio_asset_host_denied/,1],
  [{status:{...done,id:'wrong'}},/studio_provider_error/,1],
  [{status:{...done,credits_charged:121}},/studio_provider_error/,1]
 ] as const){
  const {provider,calls}=fixture(options);await assert.rejects(provider.generate(job,signal,{generationId:id}),message);assert.equal(calls.length,count)
 }
 const {provider,calls}=fixture();const controller=new AbortController();controller.abort()
 await assert.rejects(provider.generate(job,controller.signal,{requestId}),/studio_cancelled/);assert.equal(calls.length,0)
})

test('studio keeps Magic Hour quota separate from prior Shotstack work, persists provider choice and isolates tenants',async()=>{
 const {openStore,scope}=await import('../backend/db.ts')
 const {vault}=await import('../backend/security.ts')
 const {issue}=await import('../backend/accounts.ts')
 const {creativeStudio}=await import('../backend/creative-studio.ts')
 const {randomUUID,randomBytes}=await import('node:crypto')
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),now=Date.now()
 const cloud=cloudCreative({...env,SHOTSTACK_API_KEY:'fixture',NEXUS_SHOTSTACK_TRIAL_ONLY:'1',NEXUS_SHOTSTACK_MAX_CREDITS:'2'})
 const studio=creativeStudio(db,box,undefined,()=>now,cloud)
 try{
  async function actor(office:string){
   return db.tx(async q=>{
    const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
    const uid=Number(p.id)
    await q('INSERT INTO organizations(id) VALUES($1)',[office])
    await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,uid])
    const cookie=await issue(q,uid,'',now,true)
    await scope(q,uid,office)
    await q("INSERT INTO nexus_industry_sites(office,owner_uid,template_id,revision,catalog,published,synthetic,created_at) VALUES($1,$2,'velmont',1,'{}',true,true,$3)",[office,uid,now])
    return {uid,cookie,office}
   })
  }
  const a=await actor('magic-fixture-a'),b=await actor('magic-fixture-b')
  const call=(who:typeof a,body:object,office=who.office)=>studio.call(who.cookie,who.uid,office,now,body) as Promise<any>
  const enqueue=(who:typeof a,j:CloudJob)=>call(who,{op:'enqueue',requestId:randomUUID(),job:j})
  const old=await enqueue(a,{...job,videoProvider:'shotstack'})
  await call(a,{op:'cancel',id:old.id})
  const jobs:string[]=[]
  for(let n=0;n<3;n++){const j=await enqueue(a,job);jobs.push(j.id);await call(a,{op:'cancel',id:j.id})}
  await assert.rejects(enqueue(a,job),/studio_provider_quota/)
  await assert.rejects(enqueue(a,{...job,videoProvider:'shotstack'}),/studio_provider_quota/)
  await assert.rejects(call(b,{op:'list'},a.office))
  const separate=await enqueue(b,job);assert.ok(separate.id)
  const listed=await call(a,{op:'list'})
  assert.equal(listed.cloudMagicVideo,true);assert.equal(listed.jobs.filter((j:any)=>j.videoProvider==='magicHour').length,3)
  assert.equal(listed.jobs.find((j:any)=>j.id===old.id).videoProvider,'shotstack')
  assert.ok(!listed.jobs.some((j:any)=>j.id===separate.id))
  await db.tx(async q=>{await scope(q,a.uid,a.office);const [row]=await q('SELECT input_box FROM nexus_creative_jobs WHERE id=$1',[jobs[0]]);assert.doesNotMatch(row.input_box,/Fictional luxury hotel/);assert.equal(box.open<any>('creative-input:'+a.office+':'+jobs[0],row.input_box).videoProvider,'magicHour')})
 }finally{await studio.close();await db.close()}
})
