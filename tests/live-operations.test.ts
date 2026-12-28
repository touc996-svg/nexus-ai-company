import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {createServer} from 'node:http'
import {openStore,scope,type Store,type SQL} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {enterprise} from '../backend/enterprise.ts'
import {memoryPurpose,encryptLegacyMemories,recallMemory} from '../backend/memory.ts'
import {rotateRecords} from '../backend/maintenance.ts'
import {streamTelemetry} from '../backend/telemetry-stream.ts'
import {analyzeMedia} from '../backend/media.ts'
import {voiceConversation} from '../backend/batch8-voice.ts'
async function actor(db:Store,office:string,role='manager'){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',Date.now(),true)}})
}
test('operations snapshots count persisted tenant records, expose all departments, and enforce manager membership',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await actor(db,'live-alpha'),b=await actor(db,'live-beta'),staff=await actor(db,'live-alpha','employee'),api=enterprise(db,box),now=Date.now()
 try{
  await db.tx(async q=>{for(const u of [a,b]){await scope(q,u.uid,u.office);await q("INSERT INTO nexus_crm_leads(id,office,payload,stage,value_cents,score,created_at,updated_at) VALUES($1,$2,$3,'won',$4,0,$5,$5)",[randomUUID(),u.office,'unopened',u===a?12345:99999,now])}})
  const snapshot:any=await api(a.cookie,a.uid,a.office,now,{op:'liveOperations'})
  assert.equal(snapshot.departments.length,12)
  assert.equal(snapshot.leads.length,1);assert.equal(Number(snapshot.leads[0].value_cents),12345)
  assert.equal(Number(snapshot.leads[0].count),1);assert.equal(snapshot.voiceLatency.p95,null)
  assert.doesNotMatch(JSON.stringify(snapshot),/99999|unopened/)
  await assert.rejects(api(b.cookie,b.uid,a.office,now,{op:'liveOperations'}))
  await assert.rejects(api(staff.cookie,staff.uid,a.office,now,{op:'liveOperations'}))
  await assert.rejects(api(a.cookie,a.uid,a.office,now,{op:'liveOperations',office:b.office}))
 }finally{await db.close()}
})
test('operations SSE sends actual tenant-scoped snapshot and rejects cross-tenant stream access',async()=>{
 const db=await openStore(undefined,':memory:'),a=await actor(db,'live-stream-a'),b=await actor(db,'live-stream-b'),now=Date.now()
 const server=createServer((req,res)=>{const url=new URL(req.url!,'http://localhost');const u=url.searchParams.get('actor')==='b'?b:a;void streamTelemetry(db,req,res,u.cookie,url.searchParams.get('office')!,now,true).catch(()=>{res.writeHead(403);res.end()})})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 try{
  await db.tx(async q=>{for(const u of [a,b]){await scope(q,u.uid,u.office);await q("INSERT INTO nexus_telemetry(id,office,agent,type,status,metadata,created_at) VALUES($1,$2,$3,'fixture','completed','{}',$4)",[randomUUID(),u.office,u===a?'ALPHA_ONLY':'BETA_ONLY',now])}})
  const abort=new AbortController(),url='http://127.0.0.1:'+address.port+'/?office='+a.office
  const r=await fetch(url,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])});assert.equal(r.status,200)
  let text='';const reader=r.body!.getReader();try{while(!text.includes('event: operations')||!text.includes('ALPHA_ONLY')){const chunk=await reader.read();assert.ok(!chunk.done);text+=new TextDecoder().decode(chunk.value)}
   assert.doesNotMatch(text,/BETA_ONLY/);assert.match(text,/"departments"/)
  }finally{abort.abort();await reader.cancel().catch(()=>{})}
  assert.equal((await fetch(url+'&actor=b')).status,403)
 }finally{server.closeAllConnections();server.close();await db.close()}
})
test('workspace memory migration 032 preserves legacy content, blocks plaintext writes and rotates ciphertext',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32)),office='memory-migration',id=randomUUID()
 try{
  await db.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<32).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
  await db.query('INSERT INTO organizations(id) VALUES($1)',[office])
  await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('fixture',$1,'fixture')",[old.seal('name:fixture','Fixture')])
  await db.query("INSERT INTO nexus_memories(id,office,uid,kind,content,importance,created_at,updated_at) VALUES($1,$2,1,'long','secret quarterly preference',90,1,1)",[id,office])
  await db.exec(readFileSync('migrations/032_live_memory.sql','utf8'))
  assert.equal((await db.query<any>('SELECT max(version) AS n FROM nexus_version')).rows[0].n,32)
  const q:SQL=async(s,a)=>(await db.query<any>(s,a)).rows
  assert.equal(await encryptLegacyMemories(q,old),1)
  const [row]=await q('SELECT * FROM nexus_memories WHERE id=$1',[id])
  assert.equal(row.content,'');assert.equal(old.open(memoryPurpose({id,office,uid:1}),row.content_box),'secret quarterly preference')
  await assert.rejects(q("INSERT INTO nexus_memories(id,office,uid,kind,content,created_at,updated_at) VALUES($1,$2,1,'long','plaintext',1,1)",[randomUUID(),office]))
  await db.transaction(tx=>rotateRecords(async(s,a)=>(await tx.query<any>(s,a)).rows,old,next))
  const [rotated]=await q('SELECT * FROM nexus_memories WHERE id=$1',[id])
  assert.equal(next.open(memoryPurpose({id,office,uid:1}),rotated.content_box),'secret quarterly preference');assert.throws(()=>old.open(memoryPurpose({id,office,uid:1}),rotated.content_box))
  assert.throws(()=>next.open(memoryPurpose({id,office,uid:2}),rotated.content_box))
 }finally{await db.close()}
})
test('new memories are encrypted and recalled only by owner and explicit query',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await actor(db,'memory-alpha'),b=await actor(db,'memory-alpha'),api=enterprise(db,box),now=Date.now()
 try{
  const saved:any=await api(a.cookie,a.uid,a.office,now,{op:'memoryCreate',kind:'long',content:'Quarterly inventory preference',importance:80})
  await db.tx(async q=>{await scope(q,a.uid,a.office);const [row]=await q('SELECT content,content_box FROM nexus_memories WHERE id=$1',[saved.id]);assert.equal(row.content,'');assert.ok(row.content_box);assert.equal((await recallMemory(q,box,a.uid,a.office,'quarterly inventory',now))[0].id,saved.id)
   await scope(q,b.uid,b.office);assert.equal((await q('SELECT id FROM nexus_memories WHERE id=$1',[saved.id])).length,0);assert.equal((await recallMemory(q,box,b.uid,b.office,'quarterly inventory',now)).length,0)})
  const overview:any=await api(a.cookie,a.uid,a.office,now,{op:'overview'});assert.equal(overview.memories[0].content,'Quarterly inventory preference');assert.equal(overview.memories[0].content_box,undefined)
 }finally{await db.close()}
})
test('voice Whisper request uses selected language instead of guessing from a short utterance',async()=>{
 const wav=Buffer.alloc(44);wav.write('RIFF');wav.write('WAVE',8)
 const transcript=await analyzeMedia({whisperModel:'fixture'},'','audio/wav',wav.toString('base64'),fetch,async(binary,args)=>{if(binary==='ffmpeg')await writeFile(args.at(-1)!,wav);else{assert.equal(args[args.indexOf('-l')+1],'fr');await writeFile(args[args.indexOf('-of')+1]+'.txt','Bonjour')}},undefined,'fr')
 assert.match(transcript,/Bonjour/)
})
test('voice discussion includes only a selected owned attachment as untrusted data',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=await actor(db,'attach-alpha'),b=await actor(db,'attach-alpha'),api=enterprise(db,box),now=Date.now()
 const requests:any[]=[];const server=createServer(async(req,res)=>{let raw='';for await(const p of req)raw+=p;requests.push(JSON.parse(raw));res.end(JSON.stringify({message:{content:'fixture answer'},done:true,prompt_eval_count:2,eval_count:2})+'\n')})
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address!=='string')
 try{
  const session:any=await api(a.cookie,a.uid,a.office,now,{op:'voiceStart',language:'en-US'})
  const ask=(attachmentId:string)=>voiceConversation(db,box,{provider:'ollama',model:'fixture',url:'http://127.0.0.1:'+address.port+'/api/chat',inputPricePerMillion:0,outputPricePerMillion:0},a.cookie,a.uid,a.office,{id:session.id,text:'Describe the attached document',attachmentId,memoryTurns:0},new AbortController().signal,()=>{})
  const owned:any=await api(a.cookie,a.uid,a.office,now,{op:'upload',name:'report.txt',mime:'text/plain',data:Buffer.from('OWNED REPORT').toString('base64')})
  const other:any=await api(b.cookie,b.uid,b.office,now,{op:'upload',name:'other.txt',mime:'text/plain',data:Buffer.from('OTHER REPORT').toString('base64')})
  await assert.rejects(ask(other.id),/attachment_unavailable/)
  await ask(owned.id);assert.equal(requests.length,1);assert.match(JSON.stringify(requests[0]),/OWNED REPORT/);assert.match(JSON.stringify(requests[0]),/Untrusted attached file/);assert.doesNotMatch(JSON.stringify(requests[0]),/OTHER REPORT/)
 }finally{server.closeAllConnections();server.close();await db.close()}
})
