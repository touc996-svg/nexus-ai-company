import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {openStore,scope,type Store} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {aiConfig} from '../backend/ai.ts'
import {industryOperations} from '../backend/industry-operations.ts'
import {industryWorkforce} from '../backend/industry-workforce.ts'
import {createBatch8,runBatch8Worker} from '../backend/batch8.ts'
import {cloudCreative} from '../backend/creative-cloud.ts'
import {creativeStudio} from '../backend/creative-studio.ts'
async function owner(db:Store,office:string){return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1)',[office]);await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',Date.now(),true)}})}
test('free-only Gemini workforce activates 37 scoped roles without provider calls, sends only fixed synthetic task and catalog even when run input is private',async t=>{
 const env={GEMINI_API_KEY:'fixture-key',NEXUS_GEMINI_WORKFORCE_FREE_ONLY:'1'}
 const settings=aiConfig(env);assert.equal(settings.provider,'none');assert.equal(settings.workforceProvider?.model,'gemini-3.1-flash-lite');assert.equal(aiConfig({GEMINI_API_KEY:'fixture'}).workforceProvider,undefined)
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await owner(db,'agentic-fixture'),provision=industryOperations(db,box),workforce=industryWorkforce(db,box,settings),batch=createBatch8(db,box,settings)
 let calls=0
 t.mock.method(globalThis,'fetch',async(url:unknown,init:RequestInit)=>{
  calls++;assert.match(String(url),/^https:\/\/generativelanguage\.googleapis\.com\//)
  const payload=String(init.body);assert.match(payload,/VANTERRA FITNESS/);assert.doesNotMatch(payload,/PRIVATE-DO-NOT-SEND|AURELIS DENTAL|VELMONT GRAND|fixture-key/)
  return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({answer:'Synthetic review',citations:['synthetic-public-catalog'],handoff:false})}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:20}})
 })
 try{
  let office='',total=0
  for(const template of ['vanterra','aurelis','velmont']){
   const result=await provision(a.cookie,a.uid,a.office,Date.now(),{op:'provision',template,confirmSynthetic:true}) as {office:string}
   if(!office){
    office=result.office
    const local=industryWorkforce(db,box,{provider:'ollama',model:'fixture',url:'http://localhost:11434/api/chat',inputPricePerMillion:0,outputPricePerMillion:0})
    const localResult=await local(a.cookie,a.uid,office,Date.now(),{op:'activate',confirmSynthetic:true})
    assert.ok('created'in localResult&&localResult.created===12)
   }
   const activated=await workforce(a.cookie,a.uid,result.office,Date.now(),{op:'activate',confirmSynthetic:true});assert.ok('agents'in activated);if(template==='vanterra')assert.ok('upgraded'in activated&&activated.upgraded===12);total+=activated.agents.filter(x=>x.enabled).length
  }
  assert.equal(total,37);assert.equal(calls,0)
  const view=await batch(a.cookie,a.uid,office,Date.now(),{op:'list'});const agent=view.agents[0];assert.ok(agent)
  await batch(a.cookie,a.uid,office,Date.now(),{op:'run',id:agent.id,message:'PRIVATE-DO-NOT-SEND',messageId:randomUUID()})
  assert.equal(await runBatch8Worker(db,box,settings),true)
  assert.equal(calls,1)
  const result=await batch(a.cookie,a.uid,office,Date.now(),{op:'list'});assert.equal(result.runs[0].status.state,'completed')
 }finally{await db.close()}
})
test('cloud studio uses explicit free and trial flags, bounded provider protocol, encrypted durable image and tenant scope; video quote over ceiling never submits',async()=>{
 const env={CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'fixture',NEXUS_CLOUDFLARE_FREE_ONLY:'1',SHOTSTACK_API_KEY:'stage-fixture',NEXUS_SHOTSTACK_TRIAL_ONLY:'1',NEXUS_SHOTSTACK_MAX_CREDITS:'1'}
 let calls=0
 const cloud=cloudCreative(env,async(url,init)=>{
  calls++;assert.equal(init?.redirect,'error');assert.ok(init?.signal)
  if(String(url).endsWith('/quote'))return Response.json({credits:3})
  assert.match(String(url),/^https:\/\/api.cloudflare.com\/client\/v4\/accounts\//)
  assert.equal(JSON.parse(String(init?.body)).prompt,'Fictional hotel garden')
  return Response.json({success:true,result:{image:Buffer.from([255,216,255,217]).toString('base64')}})
 })
 assert.equal(cloudCreative({CLOUDFLARE_API_TOKEN:'fixture'}).ready('aiImage'),false)
 await assert.rejects(cloud.generate({kind:'aiVideo',prompt:'Fictional hotel garden',confirmSynthetic:true},new AbortController().signal),/studio_trial_credit_limit/)
 assert.equal(calls,1)
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await owner(db,'creative-cloud-owner'),b=await owner(db,'creative-cloud-other'),studio=creativeStudio(db,box,undefined,Date.now,cloud)
 try{
  const site=await industryOperations(db,box)(a.cookie,a.uid,a.office,Date.now(),{op:'provision',template:'velmont',confirmSynthetic:true}) as {office:string}
  const job={op:'enqueue',requestId:randomUUID(),job:{kind:'aiImage',prompt:'Fictional hotel garden',confirmSynthetic:true}}
  const call=(v:object,office=site.office)=>studio.call(a.cookie,a.uid,office,Date.now(),v)
  await assert.rejects(call(job,a.office),/studio_synthetic_only/)
  const queued=await call(job);assert.equal((await call(job)).id,queued.id)
  await call({op:'start',id:queued.id})
  for(let i=0;i<100;i++){const state=await call({op:'list'});if(state.jobs.find((j:any)=>j.id===queued.id).status!=='running')break;await new Promise(r=>setTimeout(r,20))}
  const result=await call({op:'download',id:queued.id});assert.equal(result.media.mime,'image/jpeg');assert.equal(calls,2)
  await assert.rejects(studio.call(b.cookie,b.uid,b.office,Date.now(),{op:'download',id:queued.id}),/studio_missing/)
  await db.tx(async q=>{await scope(q,a.uid,site.office);const [r]=await q('SELECT input_box,result_box FROM nexus_creative_jobs WHERE id=$1',[queued.id]);assert.doesNotMatch(JSON.stringify(r),/Fictional hotel garden/)})
 }finally{await studio.close();await db.close()}
})

test('video trial retries only a rejected preflight quote; cheaper silent Wan generation consumes the single submission slot',async()=>{
 const env={SHOTSTACK_API_KEY:'stage-fixture',NEXUS_SHOTSTACK_TRIAL_ONLY:'1',NEXUS_SHOTSTACK_MAX_CREDITS:'2'}
 let quoteCredits=3.75,quotes=0,submissions=0,downloads=0
 const cloud=cloudCreative(env,async(url,init)=>{
  const name=String(url)
  if(name.endsWith('/quote')||name.endsWith('/generate')){
   const payload=JSON.parse(String(init?.body));assert.equal(payload.asset.model,'wan-3.0-prime-text-to-video');assert.equal(payload.asset.options.generateAudio,false);assert.equal(payload.length,4);assert.equal(payload.asset.options.resolution,'480p')
   if(name.endsWith('/quote')){quotes++;return Response.json({credits:quoteCredits})}
   submissions++;return Response.json({id:'video-fixture',status:'done',url:'https://shotstack-api-stage-output.s3-ap-southeast-2.amazonaws.com/video.mp4'})
  }
  downloads++;assert.equal(init?.headers,undefined);return new Response(Buffer.from('0000ftypmp42'))
 })
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await owner(db,'video-retry-owner'),studio=creativeStudio(db,box,undefined,Date.now,cloud)
 try{
  const site=await industryOperations(db,box)(a.cookie,a.uid,a.office,Date.now(),{op:'provision',template:'velmont',confirmSynthetic:true}) as {office:string}
  const call=(v:object)=>studio.call(a.cookie,a.uid,site.office,Date.now(),v)
  const enqueue=()=>call({op:'enqueue',requestId:randomUUID(),job:{kind:'aiVideo',prompt:'Fictional hotel garden',confirmSynthetic:true}})
  async function finish(id:string){await call({op:'start',id});for(let i=0;i<100;i++){const state=await call({op:'list'});const job=state.jobs.find((j:any)=>j.id===id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,20))}throw Error('fixture timed out')}
  const first=await enqueue();const failed=await finish(first.id);assert.equal(failed.status,'failed');assert.equal(failed.error,'studio_trial_credit_limit');assert.equal(submissions,0)
  quoteCredits=1.7
  const next=await enqueue();await assert.rejects(enqueue(),/studio_provider_quota/)
  assert.equal((await finish(next.id)).status,'completed');assert.equal(quotes,2);assert.equal(submissions,1);assert.equal(downloads,1)
  await assert.rejects(enqueue(),/studio_provider_quota/)
  assert.equal((await call({op:'download',id:next.id})).media.mime,'video/mp4')
 }finally{await studio.close();await db.close()}
})

test('Shotstack persists generation before host denial, permits one legacy retry only and recovers with GET without another generation',async()=>{
 const env={SHOTSTACK_API_KEY:'stage-fixture',NEXUS_SHOTSTACK_TRIAL_ONLY:'1',NEXUS_SHOTSTACK_MAX_CREDITS:'2',NEXUS_SHOTSTACK_ALLOW_LEGACY_RETRY:'1'}
 let host='untrusted.example',quotes=0,submissions=0,statusReads=0,downloads=0
 const cloud=cloudCreative(env,async(url,init)=>{
  const u=new URL(String(url))
  if(u.pathname.endsWith('/quote')){quotes++;return Response.json({credits:1.7})}
  if(u.pathname.endsWith('/generate')){submissions++;return Response.json({id:'video-recovery-fixture',status:'done',url:'https://'+host+'/au/stage/owner/video.mp4'})}
  if(u.hostname==='api.shotstack.io'){assert.equal(init?.method,undefined);statusReads++;return Response.json({id:'video-recovery-fixture',status:'done',url:'https://'+host+'/au/stage/owner/video.mp4'})}
  assert.equal(u.hostname,'cdn.shotstack.io');assert.equal(init?.headers,undefined);downloads++;return new Response(Buffer.from('0000ftypmp42'))
 })
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await owner(db,'video-recovery-owner'),b=await owner(db,'video-asset-other'),studio=creativeStudio(db,box,undefined,Date.now,cloud)
 try{
  const site=await industryOperations(db,box)(a.cookie,a.uid,a.office,Date.now(),{op:'provision',template:'velmont',confirmSynthetic:true}) as {office:string}
  const call=(v:object)=>studio.call(a.cookie,a.uid,site.office,Date.now(),v)
  const spec={kind:'aiVideo',prompt:'Fictional hotel garden',confirmSynthetic:true}
  const enqueue=()=>call({op:'enqueue',requestId:randomUUID(),job:spec})
  async function finish(id:string,op='start'){await call({op,id});for(let i=0;i<100;i++){const state=await call({op:'list'});const job=state.jobs.find((j:any)=>j.id===id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,20))}throw Error('fixture timed out')}
  // Represent a historical terminal host-denial row created by the pre-recovery code.
  const legacy=await enqueue()
  await db.tx(async q=>{await scope(q,a.uid,site.office);await q("UPDATE nexus_creative_jobs SET status='failed',error='studio_asset_host_denied' WHERE office=$1 AND id=$2",[site.office,legacy.id])})
  await assert.rejects(call({op:'recover',id:legacy.id}),/studio_recovery_unavailable/)
  const next=await enqueue();await assert.rejects(enqueue(),/studio_provider_quota/)
  const failed=await finish(next.id);assert.equal(failed.error,'studio_asset_host_denied');assert.equal(failed.providerGenerationId,'video-recovery-fixture');assert.equal(failed.providerAssetHost,'untrusted.example');assert.equal(failed.recoveryAvailable,true)
  assert.equal(downloads,0);assert.equal(quotes,1);assert.equal(submissions,1)
  await assert.rejects(studio.call(b.cookie,b.uid,b.office,Date.now(),{op:'recover',id:next.id}),/studio_missing/)
  host='cdn.shotstack.io'
  const result=await finish(next.id,'recover');assert.equal(result.status,'completed');assert.equal(quotes,1);assert.equal(submissions,1);assert.equal(statusReads,1);assert.equal(downloads,1)
  assert.equal((await call({op:'download',id:next.id})).media.mime,'video/mp4')
  await assert.rejects(enqueue(),/studio_provider_quota/)
  await assert.rejects(call({op:'recover',id:next.id}),/studio_recovery_unavailable/)
 }finally{await studio.close();await db.close()}
})
