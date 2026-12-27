import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID,randomBytes} from 'node:crypto'
import {WebSocket,WebSocketServer} from 'ws'
import {openStore,scope,type Store} from '../backend/db.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {industryOperations} from '../backend/industry-operations.ts'
import {attachGeminiLive,geminiLiveSettings,liveSetup,LIVE_MODEL} from '../backend/gemini-live.ts'
async function actor(db:Store,office:string,role='manager'){return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]);await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]);await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',Date.now(),true)}})}
const listen=async(s:ReturnType<typeof createServer>)=>{s.listen(0,'127.0.0.1');await once(s,'listening');const a=s.address();assert.ok(a&&typeof a!=='string');return 'http://127.0.0.1:'+a.port}
test('Gemini Live requires explicit local operator opt-in and exposes only a calculation tool',()=>{assert.equal(geminiLiveSettings({GEMINI_API_KEY:'dummy'},'http://localhost:3000'),null);assert.equal(geminiLiveSettings({NEXUS_GEMINI_LIVE_FREE_ONLY:'1',GEMINI_API_KEY:'dummy'},'https://example.com'),null);assert.equal(geminiLiveSettings({NODE_ENV:'production',NEXUS_GEMINI_LIVE_FREE_ONLY:'1',GEMINI_API_KEY:'dummy'},'http://localhost:3000'),null);assert.equal(geminiLiveSettings({NEXUS_GEMINI_LIVE_FREE_ONLY:'1',GEMINI_API_KEY:'dummy'},'http://localhost:3000')?.key,'dummy');assert.equal(liveSetup().setup.model,'models/'+LIVE_MODEL);assert.equal(liveSetup().setup.realtimeInputConfig.activityHandling,'NO_INTERRUPTION');assert.equal(liveSetup(false,true).setup.realtimeInputConfig.activityHandling,'START_OF_ACTIVITY_INTERRUPTS');assert.deepEqual(liveSetup().setup.tools[0].functionDeclarations.map(x=>x.name),['nexus_compute'])})
test('Gemini Live actual websocket proxy streams PCM, interruption and read-only computation; rejects cross-tenant, origin and budget before dispatch',async()=>{
 const db=await openStore(undefined,':memory:'),a=await actor(db,'gemini-alpha'),b=await actor(db,'gemini-beta'),staff=await actor(db,a.office,'employee');const upstreamServer=createServer(),upstreamOrigin=await listen(upstreamServer),upstream=new WebSocketServer({server:upstreamServer});const host=createServer(),origin=await listen(host);let calls=0;const seen:any[]=[];const clients=new Set<WebSocket>();const app=attachGeminiLive(host,db,{provider:'none',model:'',url:''},origin,'nexusLocal',{key:'fixture-secret'},url=>{assert.match(url,/generativelanguage\.googleapis\.com/);calls++;return new WebSocket(upstreamOrigin.replace('http','ws'))});
 upstream.on('connection',ws=>ws.on('message',raw=>{const msg=JSON.parse(raw.toString());seen.push(msg);if(msg.setup)ws.send(JSON.stringify({setupComplete:{}}));if(msg.realtimeInput?.audio){ws.send(JSON.stringify({serverContent:{inputTranscription:{text:'Hello'},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAA='}}]}}}));ws.send(JSON.stringify({serverContent:{interrupted:true}}));ws.send(JSON.stringify({toolCall:{functionCalls:[{id:'call-1',name:'nexus_compute',args:{question:'2 + 2'}}]}}))}if(msg.toolResponse)ws.send(JSON.stringify({serverContent:{outputTranscription:{text:'Four'},turnComplete:true}}))}));
 const connect=async(u:typeof a,office=u.office,requestOrigin=origin)=>{const ws=new WebSocket(origin.replace('http','ws')+'/api/voice/gemini',{origin:requestOrigin,headers:{cookie:'nexusLocal='+u.cookie}});clients.add(ws);const msgs:any[]=[];ws.on('message',r=>msgs.push(JSON.parse(r.toString())));await once(ws,'open');ws.send(JSON.stringify({uid:u.uid,office,consent:true}));return {ws,msgs}}
 const wait=async(predicate:()=>boolean)=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,25))}assert.fail('fixture event missing')}
 try{const denied=await connect(b,a.office);await wait(()=>denied.msgs.some(m=>m.type==='ended'));assert.equal(calls,0);const employee=await connect(staff);await wait(()=>employee.msgs.some(m=>m.type==='ended'));assert.equal(calls,0);await assert.rejects(connect(a,a.office,'http://evil.invalid'));assert.equal(calls,0)
 const {ws,msgs}=await connect(a);await wait(()=>msgs.some(v=>v.type==='ready'));const jpeg='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjaKKK+8OU/9k=';assert.equal(msgs.find(v=>v.type==='ready').visionSupported,true);ws.send(JSON.stringify({type:'vision_frame',data:jpeg}));await wait(()=>msgs.some(v=>v.type==='vision_status'&&v.reason==='inactive'));assert.equal(seen.some(v=>v.realtimeInput?.video),false);ws.send(JSON.stringify({type:'vision_start',source:'screen',consent:true}));await wait(()=>msgs.some(v=>v.type==='vision_status'&&v.active));ws.send(JSON.stringify({type:'vision_frame',data:jpeg}));await wait(()=>seen.some(v=>v.realtimeInput?.video));assert.deepEqual(seen.find(v=>v.realtimeInput?.video).realtimeInput.video,{mimeType:'image/jpeg',data:jpeg});ws.send(JSON.stringify({type:'vision_frame',data:jpeg}));ws.send(JSON.stringify({type:'vision_stop'}));await wait(()=>msgs.some(v=>v.type==='vision_status'&&v.reason==='stopped'));assert.equal(seen.filter(v=>v.realtimeInput?.video).length,1);ws.send(JSON.stringify({type:'vision_frame',data:jpeg}));await wait(()=>msgs.filter(v=>v.type==='vision_status'&&v.reason==='inactive').length===2);assert.equal(seen.filter(v=>v.realtimeInput?.video).length,1);ws.send(Buffer.alloc(3200));await wait(()=>msgs.some(v=>v.type==='computed')&&msgs.some(v=>v.type==='turn_complete'));assert.equal(msgs.find(v=>v.type==='ready').dailyLimit,20);assert.equal(msgs.find(v=>v.type==='ready').dailyRemaining,19);assert.equal(msgs.find(v=>v.type==='ready').seconds,300);assert.ok(msgs.some(v=>v.type==='audio'));assert.ok(msgs.some(v=>v.type==='interrupted'));assert.deepEqual(seen.find(x=>x.realtimeInput?.audio).realtimeInput.audio.mimeType,'audio/pcm;rate=16000');assert.equal(seen.find(x=>x.toolResponse).toolResponse.functionResponses[0].response.computation.values.result,"4.0000");assert.doesNotMatch(JSON.stringify(msgs),/fixture-secret/);ws.close();await once(ws,'close');await wait(()=>calls===1);await db.tx(async q=>{await scope(q,a.uid,a.office);const [row]=await q("SELECT transport FROM nexus_voice_sessions WHERE office=$1 AND uid=$2",[a.office,a.uid]);assert.equal(row.transport,'gemini-live');const [usage]=await q("SELECT cost_usd FROM nexus_cost_usage WHERE office=$1 AND model=$2",[a.office,LIVE_MODEL]);assert.equal(usage.cost_usd,null);const [meter]=await q("SELECT units FROM nexus_plan_usage WHERE office=$1 AND kind='model'",[a.office]);assert.equal(Number(meter.units),8)});
 await db.tx(async q=>{await scope(q,a.uid,a.office);await q('INSERT INTO nexus_tenant_budgets(office,monthly_limit_usd,updated_at,updated_by) VALUES($1,0,$2,$3)',[a.office,Date.now(),a.uid])});const blocked=await connect(a);await wait(()=>blocked.msgs.some(m=>m.type==='ended'));assert.equal(calls,1);assert.match(JSON.stringify(blocked.msgs),/tenant_budget_requires_verified_pricing/)
 }finally{for(const ws of clients)ws.terminate();await app.close();for(const ws of upstream.clients)ws.terminate();upstream.close();upstreamServer.close();host.close();await db.close()}
})

test('Render Live activation requires a canonical hosted HTTPS origin, separate cloud opt-in, free-project attestation and a bounded manager allowlist',()=>{
 const origin='https://nexus-fixture.onrender.com'
 const env={NODE_ENV:'production',RENDER_EXTERNAL_URL:origin,NEXUS_GEMINI_LIVE_CLOUD:'1',NEXUS_GEMINI_LIVE_FREE_ONLY:'1',NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS:'17,23',GEMINI_API_KEY:'fixture'}
 assert.deepEqual(geminiLiveSettings(env,origin),{key:'fixture',cloudManagerIds:new Set([17,23])})
 for(const [key,value] of [['NEXUS_GEMINI_LIVE_CLOUD','0'],['NEXUS_GEMINI_LIVE_FREE_ONLY','0'],['GEMINI_API_KEY',''],['RENDER_EXTERNAL_URL','https://other.onrender.com'],['NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS',''],['NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS','*'],['NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS','17,17'],['NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS','0'],['NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS','9007199254740992'],['NODE_ENV','development']])assert.equal(geminiLiveSettings({...env,[key]:value},origin),null,key+' '+value)
 for(const bad of ['http://nexus-fixture.onrender.com','https://nexus-fixture.onrender.com:444','https://other.example.com','https://nexus-fixture.onrender.com.evil.example','https://nexus-fixture.onrender.com/path','https://user@nexus-fixture.onrender.com'])assert.equal(geminiLiveSettings({...env,RENDER_EXTERNAL_URL:bad},bad),null,bad)
 assert.deepEqual(geminiLiveSettings({NEXUS_GEMINI_LIVE_FREE_ONLY:'1',GEMINI_API_KEY:'fixture'},'http://localhost:3000'),{key:'fixture'})
})

test('Render-style HTTPS reverse-proxy websocket admission enforces secure cookies, exact origin/host, allowlist, existing tenant and manager gates, and budget before provider dispatch',async()=>{
 const db=await openStore(undefined,':memory:'),owner=await actor(db,'cloud-owner'),other=await actor(db,owner.office),foreign=await actor(db,'cloud-other'),employee=await actor(db,owner.office,'employee')
 const upstreamServer=createServer(),upstreamOrigin=await listen(upstreamServer),upstream=new WebSocketServer({server:upstreamServer})
 const host=createServer(),internal=await listen(host),origin='https://nexus-fixture.onrender.com',hostName=new URL(origin).host
 const settings=geminiLiveSettings({NODE_ENV:'production',RENDER_EXTERNAL_URL:origin,NEXUS_GEMINI_LIVE_CLOUD:'1',NEXUS_GEMINI_LIVE_FREE_ONLY:'1',GEMINI_API_KEY:'fixture-cloud-key',NEXUS_GEMINI_LIVE_CLOUD_MANAGER_IDS:[owner.uid,foreign.uid,employee.uid].join(',')},origin)!
 assert.ok(settings?.cloudManagerIds)
 let calls=0;const clients=new Set<WebSocket>()
 const app=attachGeminiLive(host,db,{provider:'none',model:'',url:''},origin,'__Host-nexus',settings,url=>{assert.match(url,/^wss:\/\/generativelanguage\.googleapis\.com\//);calls++;return new WebSocket(upstreamOrigin.replace('http','ws'))})
 upstream.on('connection',ws=>ws.on('message',raw=>{const msg=JSON.parse(raw.toString());if(msg.setup)ws.send(JSON.stringify({setupComplete:{}}));if(msg.realtimeInput?.text)ws.send(JSON.stringify({serverContent:{outputTranscription:{text:'Ready for your request'},turnComplete:true}}))}))
 const connect=async(u:typeof owner,office=u.office,requestOrigin=origin,requestHost=hostName,cookieName='__Host-nexus')=>{
  // Render terminates public TLS before forwarding the same Origin and Host to the HTTP application.
  const ws=new WebSocket(internal.replace('http','ws')+'/api/voice/gemini',{origin:requestOrigin,headers:{host:requestHost,cookie:cookieName+'='+u.cookie}})
  clients.add(ws);const msgs:any[]=[];ws.on('message',r=>msgs.push(JSON.parse(r.toString())));await once(ws,'open');ws.send(JSON.stringify({uid:u.uid,office,consent:true}));return {ws,msgs}
 }
 const wait=async(predicate:()=>boolean)=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,25))}assert.fail('cloud fixture event missing')}
 try{
  await assert.rejects(connect(owner,owner.office,'https://evil.example'));await assert.rejects(connect(owner,owner.office,origin,'evil.example'));await assert.rejects(connect(owner,owner.office,origin,hostName,'nexusLocal'))
  for(const [u,office] of [[other,other.office],[foreign,owner.office],[employee,employee.office]] as const){const blocked=await connect(u,office);await wait(()=>blocked.msgs.some(m=>m.type==='ended'));assert.equal(calls,0)}
  const permitted=await connect(owner);await wait(()=>permitted.msgs.some(m=>m.type==='ready'));permitted.ws.send(JSON.stringify({type:'text',text:'hello'}));await wait(()=>permitted.msgs.some(m=>m.type==='turn_complete'));assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(permitted.msgs),/fixture-cloud-key/)
  permitted.ws.close();await once(permitted.ws,'close')
  await db.tx(async q=>{await scope(q,owner.uid,owner.office);await q('INSERT INTO nexus_tenant_budgets(office,monthly_limit_usd,updated_at,updated_by) VALUES($1,0,$2,$3)',[owner.office,Date.now(),owner.uid])})
  const blocked=await connect(owner);await wait(()=>blocked.msgs.some(m=>m.type==='ended'));assert.equal(calls,1);assert.match(JSON.stringify(blocked.msgs),/tenant_budget_requires_verified_pricing/)
 }finally{for(const ws of clients)ws.terminate();await app.close();for(const ws of upstream.clients)ws.terminate();upstream.close();upstreamServer.close();host.close();await db.close()}
})

test('Live provider receives only the active published synthetic company context and scoped quote tools for all three companies',async()=>{
 const db=await openStore(undefined,':memory:'),owner=await actor(db,'context-owner'),api=industryOperations(db,vault(randomBytes(32)))
 const upstreamServer=createServer(),upstreamOrigin=await listen(upstreamServer),upstream=new WebSocketServer({server:upstreamServer}),host=createServer(),origin=await listen(host)
 const clients=new Set<WebSocket>(),setups:any[]=[],results:any[]=[]
 const app=attachGeminiLive(host,db,{provider:'none',model:'',url:''},origin,'nexusLocal',{key:'fixture-context-key'},()=>new WebSocket(upstreamOrigin.replace('http','ws')))
 const cases=[{id:'vanterra',name:'VANTERRA FITNESS & SPA',item:'premium',cents:7999},{id:'aurelis',name:'AURELIS DENTAL GROUP',item:'exam',cents:9500},{id:'velmont',name:'VELMONT GRAND HOTEL',item:'king',cents:16900}]
 const future=(n:number)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10)
 upstream.on('connection',ws=>ws.on('message',raw=>{
  const msg=JSON.parse(raw.toString())
  if(msg.setup){setups.push(msg.setup);ws.send(JSON.stringify({setupComplete:{}}))}
  if(msg.realtimeInput?.text==='identity')ws.send(JSON.stringify({toolCall:{functionCalls:[{id:'identity',name:'nexus_catalog',args:{section:'identity'}}]}}))
  if(msg.realtimeInput?.text==='quote')ws.send(JSON.stringify({toolCall:{functionCalls:[{id:'price',name:'nexus_quote',args:{kind:'reservation',item:'king',date:future(5),endDate:future(8),guests:2}}]}}))
  if(msg.toolResponse)results.push(msg.toolResponse.functionResponses[0])
 }))
 const wait=async(predicate:()=>boolean)=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,25))}assert.fail('company context event missing')}
 const connect=async(office:string)=>{const ws=new WebSocket(origin.replace('http','ws')+'/api/voice/gemini',{origin,headers:{cookie:'nexusLocal='+owner.cookie}});clients.add(ws);const msgs:any[]=[];ws.on('message',r=>msgs.push(JSON.parse(r.toString())));await once(ws,'open');ws.send(JSON.stringify({uid:owner.uid,office,consent:true}));await wait(()=>msgs.some(x=>x.type==='ready'));return {ws,msgs}}
 try{
  for(const c of cases){
   const provisioned=await api(owner.cookie,owner.uid,owner.office,Date.now(),{op:'provision',template:c.id,confirmSynthetic:true}) as {office:string}
   const office=provisioned.office
   const {ws,msgs}=await connect(office)
   const setup=setups.at(-1),context=JSON.parse(setup.systemInstruction.parts[1].text.split('): ')[1])
   assert.equal(context.name,c.name);assert.equal(context.revision,1);assert.equal(context.synthetic,true)
   assert.equal([...context.services,...context.plans].find(x=>x.id===c.item).cents,c.cents)
   assert.doesNotMatch(setup.systemInstruction.parts[0].text,/Only the read-only calculation tool is available/)
   for(const other of cases.filter(x=>x!==c))assert.ok(!JSON.stringify(setup).includes(other.name))
   for(const secret of [owner.cookie,office,'fixture-context-key','profile_id','customerCount','staffCount','Synthetic Member 0001'])assert.ok(!JSON.stringify(setup).includes(secret),secret)
   assert.deepEqual(msgs.find(x=>x.type==='ready').companyContext,{name:c.name,revision:1})
   ws.send(JSON.stringify({type:'text',text:'identity'}));await wait(()=>results.filter(x=>x.id==='identity').length===setups.length)
   assert.equal(results.at(-1).response.company,c.name)
   if(c.id==='velmont'){
    ws.send(JSON.stringify({type:'text',text:'quote'}));await wait(()=>msgs.some(x=>x.type==='quote_preview'))
    const p=msgs.find(x=>x.type==='quote_preview').preview
    assert.equal(p.total,50700);assert.equal(p.readOnly,true);assert.equal(p.confirmationRequired,true)
    await db.tx(async q=>{await scope(q,owner.uid,office);assert.equal((await q('SELECT id FROM nexus_industry_operations WHERE office=$1',[office])).length,0)})
   }
   ws.close();await once(ws,'close')
   if(c.id==='velmont'){
    await api(owner.cookie,owner.uid,office,Date.now(),{op:'publication',published:false})
    const hidden=await connect(office);assert.equal(hidden.msgs.find(x=>x.type==='ready').companyContext,null)
    assert.deepEqual(setups.at(-1).tools[0].functionDeclarations.map((x:any)=>x.name),['nexus_compute'])
    assert.ok(!JSON.stringify(setups.at(-1)).includes(c.name))
    hidden.ws.close();await once(hidden.ws,'close')
   }
  }
 }finally{for(const ws of clients)ws.terminate();await app.close();for(const ws of upstream.clients)ws.terminate();upstream.close();upstreamServer.close();host.close();await db.close()}
})
