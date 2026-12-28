import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {issue} from '../backend/accounts.ts'
import {openStore,scope,type Store} from '../backend/db.ts'
import {storeKnowledgeVersion} from '../backend/knowledge.ts'
import {rotateRecords} from '../backend/maintenance.ts'
import {vault,type Vault} from '../backend/security.ts'
import {synapse,searchVectorPurpose} from '../backend/synapse.ts'
import type {AIConfig} from '../backend/ai.ts'
const now=Date.parse('2026-12-26T15:00:00Z')
async function actor(db:Store,office:string,role:'manager'|'employee'|'customer'){
 return db.tx(async q=>{const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
 await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office])
 const uid=Number(p.id);await scope(q,uid)
 if(role==='customer')await q('INSERT INTO connections(office,uid) VALUES($1,$2)',[office,uid])
 else await q('INSERT INTO members(office,uid,role) VALUES($1,$2,$3)',[office,uid,role])
 return {uid,office,cookie:await issue(q,uid,'',now,role!=='customer')}})
}
async function knowledge(db:Store,box:Vault,owner:{uid:number;office:string},id:string,text:string,audience:'staff'|'customer',version=1){
 return db.tx(async q=>{await scope(q,owner.uid,owner.office)
 const p={id,title:id,audience,payload:box.seal('knowledge:'+id,text),version}
 await q('INSERT INTO knowledge(id,office,title,audience,payload,updated,version) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET title=$3,audience=$4,payload=$5,updated=$6,version=$7',[id,owner.office,id,audience,p.payload,now+version,version])
 await storeKnowledgeVersion(q,box,owner.office,owner.uid,p,now)
 })
}
const config:AIConfig={provider:'none',model:'',url:'',embeddingModel:'fixture-model-v1'}
test('Synapse current source receipts, graph/lexical retrieval, labeled evaluation and encrypted local indexing remain permission scoped',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),calls:string[][]=[]
 const request:typeof fetch=async(url,init)=>{
  assert.equal(url,'http://127.0.0.1:11434/api/embed');assert.equal(init?.redirect,'error')
  const input=JSON.parse(String(init?.body));assert.equal(input.model,config.embeddingModel);calls.push(input.input)
  // Explicit deterministic provider fixture: no live model capability or semantic accuracy is inferred.
  return Response.json({embeddings:input.input.map((x:string)=>/pool|aqua/i.test(x)?[1,0]:[0,1])})
 }
 const api=synapse(db,box,config,request)
 try{
  const m=await actor(db,'synapse-a','manager'),c=await actor(db,m.office,'customer'),staff=await actor(db,m.office,'employee'),other=await actor(db,'synapse-b','manager')
  const call=(who:typeof m,input:unknown,office=who.office)=>api(who.cookie,who.uid,office,now,input) as Promise<any>
  await knowledge(db,box,m,'publicdoc','Pool membership includes lap swimming and lockers. The WELLNESS TEAM manages access.','customer')
  await knowledge(db,box,m,'staffdoc','classifiedpayroll internal employee budgets are confidential.','staff')
  await knowledge(db,box,other,'otherdoc','Pool luxury access for a separate organization.','customer')
  const initial=await call(m,{op:'status'});assert.equal(initial.sources,2);assert.equal(initial.indexedChunks,0)
  const initialSearch=await call(c,{op:'search',query:'pool'});assert.equal(initialSearch.results[0].id,'publicdoc');assert.equal(initialSearch.denseAvailable,false);assert.equal(calls.length,0)
  const {id,version,excerpt,sha256}=initialSearch.results[0],citation={id,version,excerpt,sha256}
  assert.equal((await call(c,{op:'verify',citation})).verified,true)
  assert.equal((await call(c,{op:'verify',citation:{...citation,excerpt:excerpt+' invented evidence'}})).verified,false)
  assert.equal((await call(c,{op:'search',query:'classifiedpayroll'})).results.length,0)
  assert.equal((await call(staff,{op:'search',query:'classifiedpayroll'})).results[0].id,'staffdoc')
  await assert.rejects(call(other,{op:'search',query:'pool'},m.office),/connect_first/)
  await assert.rejects(call(c,{op:'index',confirmLocal:true}),/manager_required/)
  await assert.rejects(call(m,{op:'search',query:'pool',extra:'disallowed'}),/invalid/)
  const evaluation=await call(m,{op:'evaluate',cases:[{query:'classifiedpayroll',relevant:['staffdoc']},{query:'pool',relevant:['publicdoc']}],topK:1})
  assert.equal(evaluation.caseCount,2);assert.equal(evaluation.recall,1);assert.equal(evaluation.mrr,1);assert.equal(evaluation.precisionAtK,1)
  await assert.rejects(call(m,{op:'evaluate',cases:[{query:'pool',relevant:['otherdoc']}]}),/unknown_or_duplicate_label/)
  const indexed=await call(m,{op:'index',confirmLocal:true});assert.equal(indexed.indexed,2);assert.equal(indexed.remaining,0)
  assert.equal(calls.length,1);assert.equal((await call(m,{op:'index',confirmLocal:true})).indexed,0);assert.equal(calls.length,1)
  const dense=await call(c,{op:'search',query:'aqua',useLocalVectors:true});assert.equal(dense.results[0].id,'publicdoc');assert.equal(dense.denseAvailable,true);assert.equal(calls.length,2)
  await db.tx(async q=>{await scope(q,c.uid,m.office);const rows=await q('SELECT * FROM nexus_search_vectors WHERE office=$1',[m.office]);assert.equal(rows.length,1);assert.equal(rows[0].source_id,'publicdoc');assert.notEqual(rows[0].vector_box,'[1,0]');assert.deepEqual(box.open(searchVectorPurpose(rows[0] as any),rows[0].vector_box),[1,0])})
  await knowledge(db,box,m,'publicdoc','Pool membership has changed; new hours apply.','customer',2)
  assert.equal((await call(c,{op:'verify',citation})).verified,false);assert.equal((await call(c,{op:'status'})).indexedChunks,0)
  assert.equal((await call(m,{op:'index',confirmLocal:true})).indexed,1)
  await db.tx(async q=>{await scope(q,m.uid,m.office);assert.equal((await q("SELECT id FROM nexus_search_vectors WHERE source_id='publicdoc' AND version=1")).length,0)})
  const unavailable=synapse(db,box,config,async()=>{throw Error('offline')})
  const fallback=await unavailable(m.cookie,m.uid,m.office,now,{op:'search',query:'pool',useLocalVectors:true}) as any
  assert.equal(fallback.denseAvailable,false);assert.equal(fallback.vectorState,'local_embedding_unavailable');assert.equal(fallback.results[0].id,'publicdoc')
  const controller=new AbortController();controller.abort()
  await assert.rejects(api(m.cookie,m.uid,m.office,now,{op:'search',query:'pool'},controller.signal),/cancelled/)
 }finally{await db.close()}
})
test('encrypted derived search vectors participate in actual key rotation',async()=>{
 const db=new PGlite(),before=vault(randomBytes(32)),after=vault(randomBytes(32))
 try{
  await db.exec(readFileSync('schema.sql','utf8'))
  for(const file of readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)&&Number(f.slice(0,3))<=36).sort())await db.exec(readFileSync('migrations/'+file,'utf8'))
  await db.query('INSERT INTO key_check VALUES(true,$1)',[before.seal('config','nexus')])
  await db.query("INSERT INTO organizations(id) VALUES('synapse-rotation')")
  await db.query("INSERT INTO knowledge(id,office,title,audience,payload,updated,version) VALUES('rot-doc','synapse-rotation','Fixture','staff',$1,1,1)",[before.seal('knowledge:rot-doc','Fixture source text')])
  const row={id:'rot-vector',office:'synapse-rotation'},purpose=searchVectorPurpose(row)
  await db.query("INSERT INTO nexus_search_vectors(id,office,source_id,version,chunk_index,model,vector_box,created_at) VALUES($1,$2,'rot-doc',1,0,'fixture-model',$3,1)",[row.id,row.office,before.seal(purpose,[0.5,0.5])])
  await db.transaction(tx=>rotateRecords(async(sql,args)=>(await tx.query<any>(sql,args)).rows,before,after))
  const [rotated]=(await db.query<any>('SELECT vector_box FROM nexus_search_vectors')).rows
  assert.deepEqual(after.open(purpose,rotated.vector_box),[0.5,0.5]);assert.throws(()=>before.open(purpose,rotated.vector_box))
 }finally{await db.close()}
})
