import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'
import {cloudCreative} from '../backend/creative-cloud.ts'
import {creativeStudio,createMedia,ffmpegRunner} from '../backend/creative-studio.ts'
import {buildSourceDocument} from '../backend/creative-documents.ts'
import {extractDocumentText} from '../backend/document-extraction.ts'
import {openStore,scope,type Store} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
const now=Date.now(),src={id:randomUUID(),title:'Catalog excerpt',version:3,excerpt:'Confirmed package price $40, not $400. <script>untrusted text</script>'}
test('source excerpt document exporters produce valid signatures, OOXML ZIP entries, safe cells, source IDs, and extractable text',async()=>{
 for(const format of ['pdf','docx','xlsx','pptx'] as const){
  const r=await buildSourceDocument('Verified export',[src],format,'fixture',randomUUID(),now)
  if(format==='pdf'||format==='docx'){
   const extracted=await extractDocumentText(r.mime,r.data);assert.match(extracted!,/Confirmed package price/);assert.ok(extracted!.includes(src.id))
  }else{
   const zip=await JSZip.loadAsync(r.data,{checkCRC32:true})
   const packageText=await zip.file('[Content_Types].xml')!.async('string')
   assert.match(packageText,/ContentType/)
   const document=await zip.file(format==='xlsx'?'xl/worksheets/sheet1.xml':'ppt/slides/slide2.xml')!.async('string')
   assert.ok(document.includes(src.id));assert.match(document,/&lt;script&gt;/);assert.doesNotMatch(document,/<script>/)
  }
 }
})
let mediaAvailable=false
try{mediaAvailable=execFileSync('ffmpeg',['-filters'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).includes('drawtext')}catch{}
test('real FFmpeg produces valid PNG, MP4, and bounded derived editing outputs',{skip:!mediaAvailable},async()=>{
 const run=ffmpegRunner('ffmpeg'),signal=new AbortController().signal
 const initial=await createMedia({kind:'poster',title:'Brand launch',caption:'Approved campaign',theme:'teal'},'fixture',randomUUID(),now,run,signal)
 assert.equal(initial.mime,'image/png');assert.ok(initial.bytes>100)
 const image=await createMedia({kind:'imageEdit',asset:randomUUID(),style:'square',sourceAsset:initial},'fixture',randomUUID(),now,run,signal)
 assert.equal(Buffer.from(image.base64,'base64').readUInt32BE(16),512);assert.equal(Buffer.from(image.base64,'base64').readUInt32BE(20),512)
 const board=await createMedia({kind:'storyboard',title:'Storyboard',caption:'Two scenes',theme:'wine',scenes:['Product introduction','Call to action']},'fixture',randomUUID(),now,run,signal)
 assert.equal(board.ext,'png')
 const video=await createMedia({kind:'video',title:'Brand launch',caption:'Approved campaign',theme:'midnight',seconds:2},'fixture',randomUUID(),now,run,signal)
 const clipped=await createMedia({kind:'videoEdit',asset:randomUUID(),seconds:1,sourceAsset:video},'fixture',randomUUID(),now,run,signal)
 assert.equal(video.mime,'video/mp4');assert.equal(clipped.mime,'video/mp4');assert.ok(clipped.bytes>100)
})
async function actor(db:Store,office:string,role='manager',strong=true){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',now,strong)}})
}
test('creative studio persists private job history, encrypted source snapshots, completed reports, cancellation and rejects cross-tenant access',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),studio=creativeStudio(db,box)
 try{
  const a=await actor(db,'creative-a'),b=await actor(db,'creative-b'),employee=await actor(db,'creative-a','employee')
  await db.tx(async q=>{await scope(q,a.uid,a.office);await q("INSERT INTO knowledge(id,office,title,audience,payload,updated,version) VALUES($1,$2,$3,'staff',$4,$5,$6)",[src.id,a.office,src.title,box.seal('knowledge:'+src.id,src.excerpt),now,src.version])})
  const call=(who:typeof a,body:object,office=who.office)=>studio.call(who.cookie,who.uid,office,now,body) as Promise<any>
  await assert.rejects(call(employee,{op:'list'}),/manager_required/)
  await assert.rejects(call(b,{op:'list'},a.office))
  const request={op:'enqueue',requestId:randomUUID(),job:{kind:'report',title:'Source evidence',sources:[src.id],format:'docx'}}
  await assert.rejects(call(b,request),/studio_source_unavailable/)
  const queued=await call(a,request);assert.equal(queued.status,'queued')
  assert.equal((await call(a,request)).id,queued.id)
  await assert.rejects(call(a,{...request,job:{...request.job,title:'Changed'}}),/idempotency_conflict/)
  await assert.rejects(call(b,{op:'download',id:queued.id}),/studio_missing/)
  await db.tx(async q=>{await scope(q,a.uid,a.office);const [row]=await q('SELECT input_box FROM nexus_creative_jobs WHERE id=$1',[queued.id]);assert.doesNotMatch(row.input_box,/Confirmed package/);assert.match(JSON.stringify(box.open('creative-input:'+a.office+':'+queued.id,row.input_box)),/Confirmed package/)})
  await call(a,{op:'start',id:queued.id})
  let status=''
  for(let i=0;i<50;i++){const list=await call(a,{op:'list'});status=list.jobs[0].status;if(status!=='running')break;await new Promise(r=>setTimeout(r,20))}
  assert.equal(status,'completed')
  const downloaded=await call(a,{op:'download',id:queued.id});assert.ok(downloaded.media.bytes>0)
  await assert.rejects(call(a,{op:'cancel',id:queued.id}),/studio_terminal/)
  const cancelled=await call(a,{...request,requestId:randomUUID()})
  await call(a,{op:'cancel',id:cancelled.id});await assert.rejects(call(a,{op:'start',id:cancelled.id}),/studio_not_queued/)
  const failureStudio=creativeStudio(db,box,async()=>{throw Error('studio_media_failed')})
  const failureCall=(body:object)=>failureStudio.call(a.cookie,a.uid,a.office,now,body) as Promise<any>
  const visual={op:'enqueue',requestId:randomUUID(),job:{kind:'poster',title:'Title',caption:'Caption',theme:'teal'}}
  const failure=await failureCall(visual);await failureCall({op:'start',id:failure.id})
  for(let i=0;i<50;i++){const list=await failureCall({op:'list'});if(list.jobs.find((j:any)=>j.id===failure.id).status!=='running')break;await new Promise(r=>setTimeout(r,20))}
  assert.equal((await failureCall({op:'list'})).jobs.find((j:any)=>j.id===failure.id).status,'failed')
  await failureStudio.close()
  const cancellable=creativeStudio(db,box,async(_args,signal)=>new Promise<void>((_,reject)=>{if(signal.aborted)reject(Error('cancelled'));else signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true})}))
  const cCall=(body:object)=>cancellable.call(a.cookie,a.uid,a.office,now,body) as Promise<any>
  const work=await cCall({...visual,requestId:randomUUID()});await cCall({op:'start',id:work.id})
  await cCall({op:'cancel',id:work.id});await cancellable.close()
  assert.equal((await cCall({op:'list'})).jobs.find((j:any)=>j.id===work.id).status,'cancelled')
  await assert.rejects(cCall({op:'download',id:work.id}),/studio_unavailable/)

 }finally{await studio.close();await db.close()}
})

test('oversized provider video is recovered by GET and normalized by real FFmpeg within the encrypted asset limit',{skip:!mediaAvailable},async()=>{
 const run=ffmpegRunner('ffmpeg'),signal=new AbortController().signal
 const source=await createMedia({kind:'video',title:'Hotel lobby',caption:'Synthetic clip',theme:'midnight',seconds:4},'fixture',randomUUID(),now,run,signal)
 // A valid ISO-BMFF free atom represents a vendor file exceeding the storage limit.
 const padding=Buffer.alloc(3*1024*1024);padding.writeUInt32BE(padding.length,0);padding.write('free',4)
 const oversized=Buffer.concat([Buffer.from(source.base64,'base64'),padding])
 let reads=0,downloads=0
 const cloud=cloudCreative({SHOTSTACK_API_KEY:'stage-fixture',NEXUS_SHOTSTACK_TRIAL_ONLY:'1',NEXUS_SHOTSTACK_MAX_CREDITS:'2'},async(url,init)=>{
  assert.equal(init?.method,undefined);assert.equal(init?.redirect,'error')
  if(String(url).startsWith('https://api.shotstack.io/')){reads++;return Response.json({id:'existing-clip',status:'done',url:'https://cdn.shotstack.io/au/stage/owner/clip.mp4'})}
  downloads++;assert.equal(String(url),'https://cdn.shotstack.io/au/stage/owner/clip.mp4');assert.equal(init?.headers,undefined);return new Response(oversized)
 })
 const recovered=await createMedia({kind:'aiVideo',prompt:'Fictional hotel lobby',confirmSynthetic:true},'fixture',randomUUID(),now,run,signal,cloud,{generationId:'existing-clip'})
 assert.equal(reads,1);assert.equal(downloads,1);assert.equal(recovered.mime,'video/mp4')
 assert.ok(recovered.bytes>100&&recovered.bytes<=2097152)
 assert.equal(Buffer.from(recovered.base64,'base64').subarray(4,8).toString(),'ftyp')
})
