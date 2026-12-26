import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {authenticate,hasRecentStepUp,membership} from './accounts.ts'
import {hybridRetrieve,type AIConfig} from './ai.ts'
import {audit,requireAccess,scope,type SQL,type Store} from './db.ts'
import {graphRelatedSourceIds} from './graph.ts'
import {digest,type Vault} from './security.ts'
import {semanticChunks} from './text-chunks.ts'

const sourceId=z.string().min(1).max(128)
const question=z.string().trim().min(2).max(400)
const receipt=z.object({id:sourceId,version:z.number().int().positive(),excerpt:z.string().min(1).max(1200).refine(s=>s.trim().length>0),sha256:z.string().regex(/^[0-9a-f]{64}$/)}).strict()
const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('search'),query:question,useLocalVectors:z.boolean().default(false)}).strict(),
 z.object({op:z.literal('index'),confirmLocal:z.literal(true)}).strict(),
 z.object({op:z.literal('status')}).strict(),
 z.object({op:z.literal('verify'),citation:receipt}).strict(),
 z.object({op:z.literal('evaluate'),cases:z.array(z.object({query:question,relevant:z.array(sourceId).min(1).max(20)}).strict()).min(1).max(16),topK:z.number().int().min(1).max(4).default(4)}).strict()
])
const normalize=(s:string)=>s.trim().replace(/\s+/gu,' ')
export const searchVectorPurpose=(row:{office:unknown;id:unknown})=>'search-vector:'+row.office+':'+row.id
export const receiptHash=(office:string,id:string,version:number,excerpt:string)=>digest(JSON.stringify([office,id,version,normalize(excerpt)]))
type Document={id:string;title:string;text:string;version:number}
type Chunk={id:string;sourceId:string;version:number;index:number;text:string}
type VectorRow={id:string;office:string;source_id:string;version:number;chunk_index:number;model:string;vector_box:string}
const MAX_CHUNKS=160, MAX_INDEX_BATCH=24, MAX_RESPONSE=4*1024*1024
const norm=(v:number[])=>Math.sqrt(v.reduce((sum,x)=>sum+x*x,0))
function validVector(v:unknown):v is number[]{return Array.isArray(v)&&v.length>0&&v.length<=4096&&v.every(x=>typeof x==='number'&&Number.isFinite(x))&&Number.isFinite(norm(v))&&norm(v)>0}
function chunks(docs:Document[]):Chunk[]{return docs.flatMap(d=>semanticChunks(d.text).map((text,index)=>({id:d.id+'#'+index,sourceId:d.id,version:d.version,index,text:d.title.slice(0,200)+'\n'+text.slice(0,1200)}))).slice(0,MAX_CHUNKS)}
async function documents(q:SQL,box:Vault,office:string,audience:'staff'|'customer'):Promise<Document[]>{
 // Read the authoritative encrypted payload and version in the same statement.
 // A concurrent replacement cannot mix old text with a new version in a receipt.
 const rows=await q(`SELECT id,title,payload,version FROM knowledge WHERE office=$1 AND ($2<>'customer' OR audience='customer')
 AND length(payload)<=400000 ORDER BY updated DESC,id LIMIT 100`,[office,audience])
 return rows.map(r=>({id:String(r.id),title:String(r.title),version:Number(r.version),text:box.open<string>('knowledge:'+r.id,r.payload).slice(0,24_000)}))
}
async function localEmbed(model:string,items:string[],signal:AbortSignal,request:typeof fetch){
 requireAccess(!signal.aborted,'cancelled',499)
 requireAccess(items.length>0&&items.length<=MAX_INDEX_BATCH,'embedding_limit',400)
 const response=await request('http://127.0.0.1:11434/api/embed',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(7000)]),body:JSON.stringify({model,input:items,truncate:true})})
 requireAccess(response.ok&&response.body,'embedding_unavailable',503)
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let length=0
 try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;requireAccess(length<=MAX_RESPONSE,'embedding_response_limit',503);parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const payload=JSON.parse(Buffer.concat(parts).toString('utf8')) as {embeddings?:unknown}
 const vectors=payload.embeddings
 requireAccess(Array.isArray(vectors)&&vectors.length===items.length&&vectors.every(validVector)&&vectors.every(v=>v.length===vectors[0].length),'embedding_shape',503)
 requireAccess(!signal.aborted,'cancelled',499)
 return vectors as number[][]
}
async function cached(q:SQL,office:string,model:string,docs:Document[]):Promise<VectorRow[]>{
 if(!docs.length)return []
 return await q(`SELECT s.* FROM nexus_search_vectors s JOIN knowledge k ON k.id=s.source_id AND k.office=s.office AND k.version=s.version
 WHERE s.office=$1 AND s.model=$2 AND (s.source_id||'#'||s.chunk_index::text)=ANY($3::text[]) ORDER BY s.source_id,s.chunk_index LIMIT 160`,[office,model,chunks(docs).map(d=>d.id)]) as VectorRow[]
}
async function ranks(q:SQL,box:Vault,office:string,model:string,docs:Document[],query:string,signal:AbortSignal,request:typeof fetch){
 const vectors=await cached(q,office,model,docs),valid=new Set(chunks(docs).map(c=>c.id))
 if(!vectors.length)return {ranks:new Map<string,number>(),indexed:0,reason:'index_empty'}
 try{
  const [queryVector]=await localEmbed(model,[query],signal,request)
  const queryNorm=norm(queryVector)
  const scores:{id:string;score:number}[]=[]
  for(const row of vectors){
   const id=row.source_id+'#'+row.chunk_index;if(!valid.has(id))continue
   const v=box.open<unknown>(searchVectorPurpose(row),row.vector_box)
   if(!validVector(v)||v.length!==queryVector.length)continue
   const score=queryVector.reduce((s,x,i)=>s+x*v[i],0)/(queryNorm*norm(v))
   if(Number.isFinite(score)&&score>0.15)scores.push({id,score})
  }
  scores.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))
  return {ranks:new Map(scores.slice(0,12).map((r,i)=>[r.id,i+1])),indexed:vectors.length,reason:scores.length?'indexed_cosine':'no_positive_cosine_match'}
 }catch(e){requireAccess(!signal.aborted,'cancelled',499);return {ranks:new Map<string,number>(),indexed:vectors.length,reason:'local_embedding_unavailable'}}
}
async function search(q:SQL,box:Vault,office:string,docs:Document[],query:string,model:string|undefined,signal:AbortSignal,request:typeof fetch){
 requireAccess(!signal.aborted,'cancelled',499)
 const graph=await graphRelatedSourceIds(q,office,query,docs.map(d=>d.id))
 const dense=model?await ranks(q,box,office,model,docs,query,signal,request):{ranks:new Map<string,number>(),indexed:0,reason:'not_requested_or_configured'}
 requireAccess(!signal.aborted,'cancelled',499)
 const result=hybridRetrieve(query,docs,graph,dense.ranks)
 return {method:result.method,denseAvailable:result.denseAvailable,vectorState:dense.reason,indexedChunks:dense.indexed,scannedSources:docs.length,
  results:result.documents.map(d=>{const version=docs.find(x=>x.id===d.id)!.version,excerpt=d.text.slice(0,1200);return {id:d.id,title:d.title,version,excerpt,sha256:receiptHash(office,d.id,version,excerpt),graphMention:graph.includes(d.id)}})}
}

export function synapse(db:Store,box:Vault,settings:AIConfig,request:typeof fetch=fetch){return async(cookie:string,uid:number,office:string,now:number,raw:unknown,signal:AbortSignal=AbortSignal.timeout(15000))=>{
 const parsed=command.safeParse(raw);requireAccess(parsed.success,'invalid',400)
 const c=parsed.data;requireAccess(!signal.aborted,'cancelled',499)
 return db.tx(async q=>{
  const user=await authenticate(q,cookie,now,true);requireAccess(Number(user.id)===uid,'signin',401)
  requireAccess(/^[a-z0-9-]{1,24}$/.test(office),'invalid_office',400);await scope(q,uid,office)
  const [member]=await q('SELECT role FROM members WHERE uid=$1 AND office=$2 AND active',[uid,office])
  let role:string
  if(member)role=await membership(q,uid,office,user.strong)
  else{await scope(q,uid);const [connection]=await q('SELECT office FROM connections WHERE uid=$1 AND office=$2',[uid,office]);requireAccess(connection,'connect_first');await scope(q,uid,office);role='customer'}
  const model=settings.embeddingModel?.trim()||undefined
  requireAccess(!model||model.length<=120,'embedding_model_invalid',503)
  const docs=await documents(q,box,office,role==='customer'?'customer':'staff')
  requireAccess(!signal.aborted,'cancelled',499)
  if(c.op==='search')return search(q,box,office,docs,c.query,c.useLocalVectors?model:undefined,signal,request)
  if(c.op==='verify'){
   const d=docs.find(x=>x.id===c.citation.id)
   const current=!!d&&d.version===c.citation.version
   const exact=current&&normalize(d!.text).includes(normalize(c.citation.excerpt))
   const hashMatches=current&&receiptHash(office,c.citation.id,c.citation.version,c.citation.excerpt)===c.citation.sha256
   return {verified:current&&exact&&hashMatches,currentVersion:current,exactExcerpt:exact,hashMatches,limitation:'Verifies current authorized excerpt integrity, not factual truth or entailment; receipts are not digital signatures.'}
  }
  if(c.op==='status'){
   const vectorRows=model?await cached(q,office,model,docs):[]
   return {sources:docs.length,eligibleChunks:chunks(docs).length,indexedChunks:vectorRows.length,model:model||null,storage:'encrypted local cosine cache (no pgvector extension used)',role}
  }
  requireAccess(role==='manager','manager_required')
  if(c.op==='evaluate'){
   const allowed=new Set(docs.map(d=>d.id))
   requireAccess(c.cases.every(x=>new Set(x.relevant).size===x.relevant.length&&x.relevant.every(id=>allowed.has(id))),'unknown_or_duplicate_label',400)
   const details:{query:string;found:string[];precisionAtK:number;recall:number;reciprocalRank:number}[]=[]
   for(const row of c.cases){
    const result=await search(q,box,office,docs,row.query,undefined,signal,request)
    const found=result.results.slice(0,c.topK).map(x=>x.id),relevant=new Set(row.relevant),hits=found.filter(id=>relevant.has(id)).length,first=found.findIndex(id=>relevant.has(id))
    details.push({query:row.query,found,precisionAtK:hits/c.topK,recall:hits/relevant.size,reciprocalRank:first<0?0:1/(first+1)})
   }
   const mean=(k:'precisionAtK'|'recall'|'reciprocalRank')=>details.reduce((s,r)=>s+r[k],0)/details.length
   return {method:'actual lexical/phrase and authorized graph retrieval; no dense provider calls',topK:c.topK,caseCount:details.length,precisionAtK:mean('precisionAtK'),recall:mean('recall'),mrr:mean('reciprocalRank'),details,limitation:'Labels are supplied by the manager; no independent ground truth or model accuracy beyond these cases is implied.'}
  }
  requireAccess(hasRecentStepUp(user,now),'reauth');requireAccess(model,'embedding_model_unconfigured',409)
  // Recompute only missing current-version chunks. Stale derived vectors are removed on the next explicit update.
  await q(`DELETE FROM nexus_search_vectors s WHERE s.office=$1 AND (s.model<>$2 OR NOT ((s.source_id||'#'||s.chunk_index::text)=ANY($3::text[])) OR NOT EXISTS(SELECT 1 FROM knowledge k WHERE k.id=s.source_id AND k.office=s.office AND k.version=s.version))`,[office,model,chunks(docs).map(d=>d.id)])
  const current=await cached(q,office,model,docs),indexed=new Set(current.map(r=>r.source_id+'#'+r.chunk_index))
  const candidates=chunks(docs),missing=candidates.filter(x=>!indexed.has(x.id)).slice(0,MAX_INDEX_BATCH)
  if(!missing.length)return {indexed:0,indexedChunks:current.length,remaining:0,model}
  let vectors:number[][]
  try{vectors=await localEmbed(model,missing.map(x=>x.text),signal,request)}catch{requireAccess(!signal.aborted,'cancelled',499);requireAccess(false,'embedding_unavailable',503)}
  let inserted=0
  for(let i=0;i<missing.length;i++){
   requireAccess(!signal.aborted,'cancelled',499);const chunk=missing[i],id=randomUUID()
   // RLS checks current source version, even if publication changed during embedding.
   const rows=await q(`INSERT INTO nexus_search_vectors(id,office,source_id,version,chunk_index,model,vector_box,created_at)
    SELECT $1,$2,k.id,$4,$5,$6,$7,$8 FROM knowledge k WHERE k.id=$3 AND k.office=$2 AND k.version=$4
    ON CONFLICT(source_id,version,chunk_index,model) DO NOTHING RETURNING id`,[id,office,chunk.sourceId,chunk.version,chunk.index,model,box.seal(searchVectorPurpose({office,id}),vectors[i]),now])
   inserted+=rows.length
  }
  await audit(q,uid,'synapse.indexed',true,office)
  requireAccess(!signal.aborted,'cancelled',499)
  return {indexed:inserted,indexedChunks:current.length+inserted,remaining:Math.max(0,candidates.length-current.length-inserted),model,storage:'encrypted local cosine cache'}
 })
}}
