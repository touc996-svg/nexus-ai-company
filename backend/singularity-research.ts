import {createHash} from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'

/** Local, bounded analysis of explicit caller-supplied fixtures. Neither model
 * inference nor retrieval of tenant records is performed by these tools. */
type Tool<T extends z.ZodType>={label:string,capabilityIds:number[],example:z.input<T>,schema:T,execute:(input:unknown,signal?:AbortSignal)=>unknown}
function tool<T extends z.ZodType>(label:string,capabilityIds:number[],schema:T,example:z.input<T>,run:(data:z.output<T>,signal?:AbortSignal)=>unknown):Tool<T>{
 return {label,capabilityIds,schema,example,execute(input,signal){
  check(signal);const data=schema.parse(input);const result=run(data,signal);check(signal);return result
 }}
}
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/)
const text=z.string().trim().min(1).max(2000)
const prob=z.number().finite().min(0).max(1)
const finite=z.number().finite().min(-1e9).max(1e9)
const bit=z.union([z.literal(0),z.literal(1)])
const seed=z.number().int().min(1).max(2147483647)
const instant=z.number().int().min(0).max(8640000000000000)
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const round=(x:number)=>Math.round(x*1e6)/1e6
const check=(signal?:AbortSignal)=>requireAccess(!signal?.aborted,'analysis_cancelled',409)
const validUnique=(ids:string[],code:string)=>requireAccess(new Set(ids).size===ids.length,code,400)
function random(seed:number){
 let state=seed>>>0
 return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
}
function shuffled<T>(items:T[],rng:()=>number){
 const result=[...items]
 for(let i=result.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[result[i],result[j]]=[result[j],result[i]]}
 return result
}
function wilson(numerator:number,denominator:number){
 if(!denominator)return null
 const p=numerator/denominator,z=1.959963984540054,z2=z*z,center=(p+z2/(2*denominator))/(1+z2/denominator)
 const half=z*Math.sqrt(p*(1-p)/denominator+z2/(4*denominator*denominator))/(1+z2/denominator)
 return {lower:round(Math.max(0,center-half)),upper:round(Math.min(1,center+half))}
}
function rate(numerator:number,denominator:number){
 return {numerator,denominator,value:denominator?round(numerator/denominator):null,interval95:wilson(numerator,denominator)}
}

const binaryRow=z.object({id,group:id,label:bit,score:prob}).strict()
const fairnessSchema=z.object({
 rows:z.array(binaryRow).min(2).max(2000),threshold:prob,referenceGroup:id,minimumSample:z.number().int().min(5).max(2000)
}).strict()
type BinaryRow=z.infer<typeof binaryRow>
function confusion(rows:BinaryRow[],threshold:number){
 let tp=0,fp=0,tn=0,fn=0
 for(const x of rows){const positive=x.score>=threshold;if(positive){if(x.label)tp++;else fp++}else if(x.label)fn++;else tn++}
 return {tp,fp,tn,fn,selection:rate(tp+fp,rows.length),accuracy:rate(tp+tn,rows.length),truePositive:rate(tp,tp+fn),falsePositive:rate(fp,fp+tn),falseNegative:rate(fn,tp+fn),precision:rate(tp,tp+fp)}
}
const fairnessExample={rows:[{id:'A1',group:'A',label:1 as const,score:.9},{id:'A2',group:'A',label:0 as const,score:.1},{id:'B1',group:'B',label:1 as const,score:.4},{id:'B2',group:'B',label:0 as const,score:.8}],threshold:.5,referenceGroup:'A',minimumSample:10}
const binaryFairness=tool('Binary classification fairness and uncertainty',[126],fairnessSchema,fairnessExample,(x,signal)=>{
 validUnique(x.rows.map(r=>r.id),'duplicate_case')
 const groups=new Map<string,BinaryRow[]>()
 for(const row of x.rows){check(signal);let group=groups.get(row.group);if(!group){group=[];groups.set(row.group,group)}group.push(row)}
 requireAccess(groups.has(x.referenceGroup)&&groups.size>=2,'invalid_reference_groups',400)
 requireAccess(groups.size<=32,'too_many_groups',400)
 const results=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,rows])=>({group,count:rows.length,smallSample:rows.length<x.minimumSample,...confusion(rows,x.threshold)}))
 const reference=results.find(g=>g.group===x.referenceGroup)!
 const difference=(a:number|null,b:number|null)=>a===null||b===null?null:round(a-b)
 return {
  method:'binary threshold confusion counts and Wilson marginal 95% intervals; reference differences are point estimates',
  threshold:x.threshold,referenceGroup:x.referenceGroup,overall:confusion(x.rows,x.threshold),
  groups:results.map(g=>({...g,selectionDifference:difference(g.selection.value,reference.selection.value),selectionRatio:g.selection.value===null||reference.selection.value===null||reference.selection.numerator===0?null:round(g.selection.numerator*reference.selection.denominator/(g.selection.denominator*reference.selection.numerator)),truePositiveDifference:difference(g.truePositive.value,reference.truePositive.value),falsePositiveDifference:difference(g.falsePositive.value,reference.falsePositive.value),uncertain:g.smallSample||reference.smallSample||g.truePositive.denominator<x.minimumSample||g.falsePositive.denominator<x.minimumSample||reference.truePositive.denominator<x.minimumSample||reference.falsePositive.denominator<x.minimumSample})),
  limitations:'Caller-supplied labels and groups, no representativeness guarantee. Wilson intervals assume independent cases; intervals are marginal, not simultaneous subgroup-difference intervals. Undefined denominators are null. No fairness certification or automatic decision.'
 }
})

const benchmarkSchema=z.object({
 cases:z.array(z.object({id,label:bit,baseline:prob,candidate:prob}).strict()).min(2).max(2000),
 baselineVersion:id,candidateVersion:id,datasetVersion:id,threshold:prob
}).strict()
function metrics(rows:{label:0|1,score:number}[],threshold:number){
 let correct=0,brier=0,logLoss=0
 const bins=Array.from({length:10},(_,i)=>({index:i,count:0,positives:0,scoreSum:0}))
 for(const x of rows){
  if(Number(x.score>=threshold)===x.label)correct++
  brier+=(x.score-x.label)**2
  const p=Math.max(1e-15,Math.min(1-1e-15,x.score))
  logLoss-=x.label===1?Math.log(p):Math.log1p(-p)
  const bin=bins[Math.min(9,Math.floor(x.score*10))];bin.count++;bin.positives+=x.label;bin.scoreSum+=x.score
 }
 let ece=0
 const calibration=bins.map(b=>{if(!b.count)return {bin:b.index,count:0,meanPrediction:null,observedFrequency:null};const confidence=b.scoreSum/b.count,frequency=b.positives/b.count;ece+=b.count*Math.abs(confidence-frequency)/rows.length;return {bin:b.index,count:b.count,meanPrediction:round(confidence),observedFrequency:round(frequency)}})
 return {size:rows.length,accuracy:rate(correct,rows.length),brier:round(brier/rows.length),logLoss:round(logLoss/rows.length),expectedCalibrationError:round(ece),calibration}
}
function exactMcNemar(b:number,c:number){
 const n=b+c;if(!n)return {pValue:1,logPValue:0}
 // Stable accumulation of binomial log-probabilities, avoiding underflow at n>1000.
 let logP=-n*Math.log(2),logTotal=-Infinity
 for(let i=0;i<=Math.min(b,c);i++){
  const m=Math.max(logTotal,logP);logTotal=m+Math.log(Math.exp(logTotal-m)+Math.exp(logP-m))
  if(i<n)logP+=Math.log(n-i)-Math.log(i+1)
 }
 return {pValue:Math.min(1,2*Math.exp(logTotal)),logPValue:Math.min(0,Math.log(2)+logTotal)}
}
const benchmarkComparison=tool('Paired model benchmark and calibration',[75,11,130,148],benchmarkSchema,{
 cases:[{id:'t1',label:1 as const,baseline:.4,candidate:.9},{id:'t2',label:0 as const,baseline:.1,candidate:.2},{id:'t3',label:1 as const,baseline:.7,candidate:.8}],
 baselineVersion:'v1',candidateVersion:'v2',datasetVersion:'heldout-1',threshold:.5
},(x,signal)=>{
 validUnique(x.cases.map(c=>c.id),'duplicate_case')
 requireAccess(x.baselineVersion!==x.candidateVersion,'same_model_version',400)
 const rows=[...x.cases].sort((a,b)=>a.id.localeCompare(b.id))
 let baselineOnly=0,candidateOnly=0
 for(const c of rows){check(signal);const a=Number(c.baseline>=x.threshold)===c.label,b=Number(c.candidate>=x.threshold)===c.label;if(a&&!b)baselineOnly++;if(!a&&b)candidateOnly++}
 const exact=exactMcNemar(baselineOnly,candidateOnly)
 const baseline=metrics(rows.map(r=>({label:r.label,score:r.baseline})),x.threshold),candidate=metrics(rows.map(r=>({label:r.label,score:r.candidate})),x.threshold)
 return {method:'paired held-out score comparison, exact two-sided McNemar test, Brier score and reliability bins',datasetVersion:x.datasetVersion,fixtureHash:digest(rows.map(r=>[r.id,r.label])),predictionHash:digest(rows.map(r=>[r.id,r.baseline,r.candidate])),threshold:x.threshold,baseline:{version:x.baselineVersion,...baseline},candidate:{version:x.candidateVersion,...candidate},paired:{baselineOnly,candidateOnly,accuracyChange:round((candidateOnly-baselineOnly)/rows.length),exactMcNemarPValue:exact.pValue,exactMcNemarLogPValue:exact.logPValue},limitations:'Supplied predictions only; model training, model identity and dataset independence are not verified by this operation. Exact McNemar inference assumes independent paired cases. Small calibration bins are descriptive. No production promotion.'}
})

const datasetRow=z.object({id,group:id,features:z.array(finite).min(1).max(16),label:bit}).strict()
const splitSchema=z.object({rows:z.array(datasetRow).min(2).max(500),seed,holdoutFraction:z.number().finite().min(.1).max(.5)}).strict()
type DatasetRow=z.infer<typeof datasetRow>
function split(x:z.infer<typeof splitSchema>,signal?:AbortSignal){
 validUnique(x.rows.map(r=>r.id),'duplicate_case')
 const rows=[...x.rows].sort((a,b)=>a.id.localeCompare(b.id))
 requireAccess(rows.every(r=>r.features.length===rows[0].features.length),'feature_width_mismatch',400)
 const parents=new Map(rows.map(r=>[r.group,r.group]))
 const root=(g:string):string=>{let p=g;while(parents.get(p)!==p)p=parents.get(p)!;let v=g;while(parents.get(v)!==p){const previous=parents.get(v)!;parents.set(v,p);v=previous}return p}
 const union=(a:string,b:string)=>{a=root(a);b=root(b);if(a!==b){if(a<b)parents.set(b,a);else parents.set(a,b)}}
 const featureMap=new Map<string,DatasetRow>()
 const duplicates:{duplicate:string,retained:string}[]=[]
 for(const row of rows){
  check(signal);const key=JSON.stringify(row.features),old=featureMap.get(key)
  if(old){
   requireAccess(old.label===row.label,'conflicting_duplicate_labels',400)
   union(old.group,row.group);duplicates.push({duplicate:row.id,retained:old.id})
  }else featureMap.set(key,row)
 }
 const components=new Map<string,DatasetRow[]>()
 for(const row of featureMap.values()){
  const key=root(row.group),list=components.get(key)||[];list.push(row);components.set(key,list)
 }
 requireAccess(components.size>=2,'insufficient_independent_groups',400)
 // Group shuffle, then choose the prefix whose size best approximates the requested fraction.
 // Duplicate feature vectors link groups before splitting; a duplicate cannot leak into holdout.
 const ordered=shuffled([...components].sort(([a],[b])=>a.localeCompare(b)),random(x.seed))
 const target=featureMap.size*x.holdoutFraction;let count=0,bestCount=0,bestDiff=Infinity
 for(let i=1;i<ordered.length;i++){check(signal);count+=ordered[i-1][1].length;const d=Math.abs(target-count);if(d<bestDiff){bestDiff=d;bestCount=i}}
 const partition=(part:typeof ordered)=>part.flatMap(([,items])=>items).sort((a,b)=>a.id.localeCompare(b.id))
 const holdout=partition(ordered.slice(0,bestCount)),train=partition(ordered.slice(bestCount))
 const summarize=(rows:DatasetRow[])=>({count:rows.length,positives:rows.filter(r=>r.label===1).length,rows})
 return {method:'seeded grouped split; identical feature vectors deduplicated and connected groups kept together',seed:x.seed,requestedHoldoutFraction:x.holdoutFraction,actualHoldoutFraction:round(holdout.length/featureMap.size),datasetHash:digest(rows),trainHash:digest(train),holdoutHash:digest(holdout),duplicateLineage:duplicates,train:summarize(train),holdout:summarize(holdout),limitations:'Only exact duplicate feature leakage and explicitly supplied group overlap are addressed. No semantic-near duplicate detection, temporal leakage check, stratification guarantee or feature-source privacy validation. Not a production training job.'}
}
const datasetSplit=tool('Grouped dataset split and duplicate lineage',[161,72,122],splitSchema,{
 rows:[{id:'a1',group:'A',features:[1,2],label:0 as const},{id:'a2',group:'A',features:[2,3],label:1 as const},{id:'b1',group:'B',features:[8,1],label:1 as const},{id:'c1',group:'C',features:[9,1],label:0 as const}],seed:42,holdoutFraction:.25
},split)

const retrievalSchema=z.object({
 documents:z.array(z.object({id,text,vector:z.array(finite).min(1).max(64)}).strict()).min(2).max(100),
 queries:z.array(z.object({id,text,vector:z.array(finite).min(1).max(64),relevant:z.array(id).min(1).max(100)}).strict()).min(1).max(25),
 topK:z.number().int().min(1).max(20),embeddingModel:id
}).strict()
const tokens=(value:string)=>value.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]
function cosine(a:number[],b:number[]){
 let dot=0,an=0,bn=0;for(let i=0;i<a.length;i++){dot+=a[i]*b[i];an+=a[i]**2;bn+=b[i]**2}
 requireAccess(an>0&&bn>0,'zero_vector',400);return dot/Math.sqrt(an*bn)
}
const retrievalEvaluation=tool('Labeled lexical and vector retrieval evaluation',[74,120],retrievalSchema,{
 documents:[{id:'a',text:'solar power battery',vector:[1,0]},{id:'b',text:'team vacation plan',vector:[0,1]},{id:'c',text:'battery storage',vector:[.8,.2]}],
 queries:[{id:'q1',text:'renewable battery',vector:[1,0],relevant:['a','c']}],topK:2,embeddingModel:'supplied-fixture-v1'
},(x,signal)=>{
 validUnique(x.documents.map(d=>d.id),'duplicate_document');validUnique(x.queries.map(q=>q.id),'duplicate_query')
 requireAccess(x.topK<=x.documents.length,'invalid_top_k',400)
 const dim=x.documents[0].vector.length,ids=new Set(x.documents.map(d=>d.id))
 requireAccess([...x.documents,...x.queries].every(d=>d.vector.length===dim&&d.vector.some(v=>v!==0)),'invalid_vector_shape_or_norm',400)
 const docs=x.documents.map(d=>{const t=tokens(d.text),counts=new Map<string,number>();for(const term of t)counts.set(term,(counts.get(term)||0)+1);return {...d,length:t.length,counts}})
 const avg=Math.max(1,docs.reduce((s,d)=>s+d.length,0)/docs.length),df=new Map<string,number>()
 for(const d of docs)for(const term of d.counts.keys())df.set(term,(df.get(term)||0)+1)
 const score=(ranking:string[],relevant:Set<string>)=>{const hits=ranking.filter(d=>relevant.has(d)).length,i=ranking.findIndex(d=>relevant.has(d));return {recall:hits/relevant.size,precision:hits/ranking.length,reciprocalRank:i<0?0:1/(i+1)}}
 const details=x.queries.map(q=>{
  check(signal);validUnique(q.relevant,'duplicate_relevance');requireAccess(q.relevant.every(id=>ids.has(id)),'unknown_relevant_document',400)
  const terms=[...new Set(tokens(q.text))],relevant=new Set(q.relevant)
  const lexical=[...docs].map(d=>({id:d.id,score:terms.reduce((sum,t)=>{const n=d.counts.get(t)||0;if(!n)return sum;const f=df.get(t)||0;return sum+Math.log(1+(docs.length-f+.5)/(f+.5))*n*2.2/(n+1.2*(.25+.75*d.length/avg))},0)})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,x.topK).map(d=>d.id)
  const vector=[...docs].map(d=>({id:d.id,score:cosine(q.vector,d.vector)})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,x.topK).map(d=>d.id)
  return {query:q.id,relevant:q.relevant,lexical:{ranking:lexical,...score(lexical,relevant)},vector:{ranking:vector,...score(vector,relevant)}}
 })
 const mean=(method:'lexical'|'vector',key:'recall'|'precision'|'reciprocalRank')=>round(details.reduce((s,d)=>s+d[method][key],0)/details.length)
 return {method:'BM25 (k1=1.2,b=.75) and cosine over explicitly supplied vectors',embeddingModel:x.embeddingModel,dimensions:dim,topK:x.topK,queryCount:details.length,lexical:{recall:mean('lexical','recall'),precision:mean('lexical','precision'),mrr:mean('lexical','reciprocalRank')},vector:{recall:mean('vector','recall'),precision:mean('vector','precision'),mrr:mean('vector','reciprocalRank')},details,fixtureHash:digest(x),limitations:'This operation does not fetch documents or create embeddings. All inputs must be authorized and labeled by the caller. No semantic model, ACL source lookup or production retrieval quality is inferred from fixture scores.'}
})

const factValue=z.union([finite,z.boolean(),z.string().max(160)])
const evidenceSchema=z.object({
 asOf:instant,
 facts:z.array(z.object({source:id,subject:id,predicate:id,value:factValue,validFrom:instant,validTo:instant.nullable()}).strict()).max(500),
 claims:z.array(z.object({id,subject:id,predicate:id,operator:z.enum(['eq','ne','gt','gte','lt','lte']),value:factValue,sources:z.array(id).max(32)}).strict()).min(1).max(100)
}).strict()
function compare(op:z.infer<typeof evidenceSchema>['claims'][number]['operator'],actual:z.infer<typeof factValue>,expected:z.infer<typeof factValue>):boolean|null{
 if(typeof actual!==typeof expected)return null
 if(op==='eq')return actual===expected
 if(op==='ne')return actual!==expected
 if(typeof actual!=='number'||typeof expected!=='number')return null
 switch(op){case'gt':return actual>expected;case'gte':return actual>=expected;case'lt':return actual<expected;case'lte':return actual<=expected}
}
const evidenceVerify=tool('Time-aware structured evidence verification',[9,15,159],evidenceSchema,{
 asOf:10,facts:[{source:'invoice1',subject:'order-1',predicate:'total',value:100,validFrom:0,validTo:null},{source:'ledger1',subject:'order-1',predicate:'total',value:120,validFrom:0,validTo:null}],claims:[{id:'claim1',subject:'order-1',predicate:'total',operator:'eq' as const,value:100,sources:['invoice1','ledger1']}]
},(x,signal)=>{
 validUnique(x.claims.map(c=>c.id),'duplicate_claim')
 for(const f of x.facts)requireAccess(f.validTo===null||f.validTo>f.validFrom,'invalid_validity_interval',400)
 const results=x.claims.map(c=>{
  check(signal);validUnique(c.sources,'duplicate_claim_source')
  const sources=new Set(c.sources),missing=new Set(c.sources),support=new Set<string>(),contradict=new Set<string>(),invalid=new Set<string>()
  const relevant=x.facts.filter(f=>f.subject===c.subject&&f.predicate===c.predicate&&sources.has(f.source)&&f.validFrom<=x.asOf&&(f.validTo===null||f.validTo>x.asOf))
  for(const f of relevant){missing.delete(f.source);const verdict=compare(c.operator,f.value,c.value);(verdict===true?support:verdict===false?contradict:invalid).add(f.source)}
  const status=support.size&&contradict.size?'conflicting':contradict.size?'contradicted':!support.size?'unsupported':missing.size||invalid.size?'partial_support':'supported'
  return {claim:c.id,status,supportingSources:[...support].sort(),contradictingSources:[...contradict].sort(),missingCurrentSources:[...missing].sort(),incompatibleSources:[...invalid].sort()}
 })
 return {method:'explicit typed comparisons against cited, currently valid supplied facts',asOf:x.asOf,results,fixtureHash:digest(x),limitations:'Support means consistency with caller-provided facts, not verified truth. Provenance authenticity, entity resolution, retrieval permissions and source independence are not established by this operation; no uncited claim is accepted.'}
})

const graphSchema=z.object({
 edges:z.array(z.object({id,from:id,to:id,relation:id,source:id,validFrom:instant,validTo:instant.nullable()}).strict()).max(500),
 start:id,target:id.optional(),asOf:instant,maxDepth:z.number().int().min(1).max(6),relations:z.array(id).max(24)
}).strict()
const temporalGraph=tool('Temporal knowledge graph traversal',[121,46],graphSchema,{
 edges:[{id:'e1',from:'a',to:'b',relation:'supplies',source:'fixture-v1',validFrom:0,validTo:20},{id:'e1',from:'a',to:'c',relation:'supplies',source:'fixture-v2',validFrom:20,validTo:null},{id:'e2',from:'b',to:'d',relation:'owns',source:'fixture-v1',validFrom:0,validTo:null}],start:'a',target:'d',asOf:10,maxDepth:3,relations:[]
},(x,signal)=>{
 validUnique(x.relations,'duplicate_relation_filter')
 const versions=new Map<string,typeof x.edges>()
 for(const e of x.edges){check(signal);requireAccess(e.validTo===null||e.validTo>e.validFrom,'invalid_validity_interval',400);const v=versions.get(e.id)||[];v.push(e);versions.set(e.id,v)}
 for(const v of versions.values()){
  v.sort((a,b)=>a.validFrom-b.validFrom)
  for(let i=1;i<v.length;i++)requireAccess(v[i-1].validTo!==null&&v[i-1].validTo!<=v[i].validFrom,'overlapping_edge_versions',400)
 }
 const relationSet=new Set(x.relations)
 const active=x.edges.filter(e=>e.validFrom<=x.asOf&&(e.validTo===null||e.validTo>x.asOf)&&(!relationSet.size||relationSet.has(e.relation))).sort((a,b)=>a.id.localeCompare(b.id))
 const out=new Map<string,typeof active>();for(const e of active){const list=out.get(e.from)||[];list.push(e);out.set(e.from,list)}
 const queue=[{node:x.start,depth:0}],seen=new Map([[x.start,{depth:0,previous:null as null|string,edge:null as null|string}]])
 const examined=new Set<string>()
 for(let i=0;i<queue.length;i++){
  check(signal);const item=queue[i]
  if(item.depth>=x.maxDepth)continue
  for(const e of out.get(item.node)||[]){
   examined.add(e.id)
   if(seen.has(e.to))continue
   seen.set(e.to,{depth:item.depth+1,previous:item.node,edge:e.id});queue.push({node:e.to,depth:item.depth+1})
  }
 }
 const path:string[]=[]
 if(x.target&&seen.has(x.target)){let cur=x.target;while(cur!==x.start){const prev=seen.get(cur)!;path.unshift(prev.edge!);cur=prev.previous!}}
 return {method:'as-of directed breadth-first search over supplied versioned edges',asOf:x.asOf,start:x.start,target:x.target||null,targetReachable:x.target?seen.has(x.target):null,shortestEdgePath:path,nodes:[...seen].map(([id,v])=>({id,depth:v.depth})),examinedEdges:active.filter(e=>examined.has(e.id)),limitations:'Only supplied graph versions, directed edges and relation filters are searched. No database writes, ACL retrieval, implicit facts, geographic constraints or world simulation. Missing path means not found within bounds.'}
})

const bayesSchema=z.object({
 hypotheses:z.array(z.object({id,prior:prob}).strict()).min(2).max(32),
 observations:z.array(z.object({id,likelihoods:z.array(z.object({hypothesis:id,probability:prob}).strict()).min(2).max(32)}).strict()).min(1).max(40)
}).strict()
const bayesianInference=tool('Discrete Bayesian update',[133],bayesSchema,{
 hypotheses:[{id:'A',prior:.2},{id:'B',prior:.8}],observations:[{id:'E1',likelihoods:[{hypothesis:'A',probability:.9},{hypothesis:'B',probability:.1}]}]
},(x,signal)=>{
 validUnique(x.hypotheses.map(h=>h.id),'duplicate_hypothesis');validUnique(x.observations.map(o=>o.id),'duplicate_observation')
 requireAccess(Math.abs(x.hypotheses.reduce((s,h)=>s+h.prior,0)-1)<1e-8,'priors_must_sum_to_one',400)
 const logs=new Map(x.hypotheses.map(h=>[h.id,Math.log(h.prior)]))
 for(const observation of x.observations){
  check(signal);validUnique(observation.likelihoods.map(l=>l.hypothesis),'duplicate_likelihood')
  requireAccess(observation.likelihoods.length===logs.size&&observation.likelihoods.every(l=>logs.has(l.hypothesis)),'likelihood_shape_mismatch',400)
  for(const l of observation.likelihoods)logs.set(l.hypothesis,logs.get(l.hypothesis)!+Math.log(l.probability))
 }
 const maxLog=Math.max(...logs.values())
 requireAccess(Number.isFinite(maxLog),'impossible_observations',400)
 const normalized=[...logs].map(([id,log])=>({id,weight:Math.exp(log-maxLog)})),denominator=normalized.reduce((s,h)=>s+h.weight,0)
 const posterior=normalized.map(h=>({hypothesis:h.id,prior:x.hypotheses.find(v=>v.id===h.id)!.prior,posterior:h.weight/denominator})).sort((a,b)=>b.posterior-a.posterior||a.hypothesis.localeCompare(b.hypothesis))
 return {method:'log-space finite discrete Bayesian update',posterior,posteriorSum:posterior.reduce((s,h)=>s+h.posterior,0),limitations:'Hypotheses must be mutually exclusive and exhaustive; observations conditionally independent given each hypothesis. Priors and likelihoods are caller-supplied, not learned or calibrated. No causal conclusion or medical/financial decision.'}
})

const syntheticSchema=z.object({seed,samples:z.number().int().min(40).max(400),holdoutFraction:z.number().finite().min(.15).max(.4),labelNoise:prob.max(.3),epochs:z.number().int().min(10).max(250),learningRate:z.number().finite().min(.005).max(.5)}).strict()
const syntheticTraining=tool('Seeded synthetic dataset and logistic model experiment',[161,72,71,135],syntheticSchema,{seed:42,samples:100,holdoutFraction:.25,labelNoise:.05,epochs:120,learningRate:.2},(x,signal)=>{
 const rng=random(x.seed),rows:DatasetRow[]=[]
 for(let i=0;i<x.samples;i++){
  check(signal);const a=rng()*2-1,b=rng()*2-1
  const truth=Number(2*a+b>=0) as 0|1,label=(rng()<x.labelNoise?1-truth:truth) as 0|1
  rows.push({id:'synthetic-'+i,group:'group-'+i,features:[a,b],label})
 }
 const partition=split({rows,seed:x.seed,holdoutFraction:x.holdoutFraction},signal),train=partition.train.rows,holdout=partition.holdout.rows
 requireAccess(partition.train.positives>0&&partition.train.positives<train.length,'synthetic_train_missing_class',400)
 let w=[0,0,0]
 const probability=(r:DatasetRow)=>1/(1+Math.exp(-(w[0]+w[1]*r.features[0]+w[2]*r.features[1])))
 const loss=()=>metrics(train.map(r=>({label:r.label,score:probability(r)})),.5).logLoss
 const initialLoss=loss()
 for(let epoch=0;epoch<x.epochs;epoch++){
  check(signal);const g=[0,0,0]
  for(const r of train){const e=probability(r)-r.label;g[0]+=e;g[1]+=e*r.features[0];g[2]+=e*r.features[1]}
  w=w.map((v,i)=>v-x.learningRate*g[i]/train.length)
 }
 const baselineProbability=partition.train.positives/train.length
 return {method:'seeded artificial two-feature dataset and batch logistic regression; fixed training hyperparameters',seed:x.seed,config:{samples:x.samples,holdoutFraction:x.holdoutFraction,labelNoise:x.labelNoise,epochs:x.epochs,learningRate:x.learningRate},dataHash:partition.datasetHash,trainHash:partition.trainHash,holdoutHash:partition.holdoutHash,trainSize:train.length,holdoutSize:holdout.length,initialTrainLogLoss:initialLoss,finalTrainLogLoss:loss(),coefficients:w,modelDigest:digest(w),holdout:{candidate:metrics(holdout.map(r=>({label:r.label,score:probability(r)})),.5),baseline:metrics(holdout.map(r=>({label:r.label,score:baselineProbability})),.5)},dataset:rows,limitations:'Generated numeric artificial features and IDs, not personal records. This is a tiny logistic regression, not foundation-model training, fine-tuning, automatic production selection or claims of generalized model quality. No holdout-driven training or deployment.'}
})



const coordinate=z.object({x:z.number().int().min(0).max(7),y:z.number().int().min(0).max(7)}).strict()
const rlSchema=z.object({
 width:z.number().int().min(3).max(8),height:z.number().int().min(3).max(8),goal:coordinate,walls:z.array(coordinate).max(20),trainStarts:z.array(coordinate).min(1).max(20),testStarts:z.array(coordinate).min(1).max(20),
 seed,episodes:z.number().int().min(20).max(1000),steps:z.number().int().min(5).max(100),alpha:z.number().finite().min(.01).max(1),gamma:z.number().finite().min(.1).max(.99),epsilon:z.number().finite().min(.01).max(.8)
}).strict()
const reinforcementLab=tool('Tabular Q-learning in bounded synthetic grid',[73],rlSchema,{
 width:4,height:4,goal:{x:3,y:3},walls:[{x:1,y:1}],trainStarts:[{x:0,y:0},{x:2,y:0},{x:0,y:3}],testStarts:[{x:1,y:0},{x:2,y:2}],seed:42,episodes:400,steps:30,alpha:.3,gamma:.95,epsilon:.25
},(x,signal)=>{
 const all=[x.goal,...x.walls,...x.trainStarts,...x.testStarts]
 requireAccess(all.every(p=>p.x<x.width&&p.y<x.height),'coordinate_out_of_bounds',400)
 const size=x.width*x.height,pos=(p:z.infer<typeof coordinate>)=>p.y*x.width+p.x,goal=pos(x.goal),walls=new Set(x.walls.map(pos)),train=x.trainStarts.map(pos),holdout=x.testStarts.map(pos)
 requireAccess(walls.size===x.walls.length,'duplicate_wall',400)
 requireAccess(!walls.has(goal)&&[...train,...holdout].every(s=>s!==goal&&!walls.has(s)),'invalid_start_or_goal',400)
 requireAccess(new Set([...train,...holdout]).size===train.length+holdout.length,'overlapping_or_duplicate_starts',400)
 const dirs=[[1,0],[0,1],[-1,0],[0,-1]] as const
 function move(state:number,action:number){
  const [dx,dy]=dirs[action],nx=state%x.width+dx,ny=Math.floor(state/x.width)+dy,next=ny*x.width+nx
  return nx<0||nx>=x.width||ny<0||ny>=x.height||walls.has(next)?state:next
 }
 // Reject unreachable configurations before training.
 const reachable=new Set([goal]),queue=[goal]
 for(let i=0;i<queue.length;i++)for(let a=0;a<4;a++){const n=move(queue[i],a);if(!reachable.has(n)){reachable.add(n);queue.push(n)}}
 requireAccess([...train,...holdout].every(s=>reachable.has(s)),'unreachable_start',400)
 const Q=Array.from({length:size},()=>[0,0,0,0]),rng=random(x.seed)
 function best(state:number){let a=0;for(let i=1;i<4;i++)if(Q[state][i]>Q[state][a])a=i;return a}
 function episode(start:number,mode:'train'|'greedy'|'random',random:()=>number){
  let state=start,rewardTotal=0
  for(let n=1;n<=x.steps;n++){
   check(signal);const a=mode==='random'||mode==='train'&&random()<x.epsilon?Math.floor(random()*4):best(state),next=move(state,a),terminal=next===goal,reward=terminal?1:-.04
   rewardTotal+=reward
   if(mode==='train')Q[state][a]+=x.alpha*(reward+(terminal?0:x.gamma*Math.max(...Q[next]))-Q[state][a])
   state=next;if(terminal)return {reward:round(rewardTotal),success:true,steps:n}
  }
  return {reward:round(rewardTotal),success:false,steps:x.steps}
 }
 const trainResults=[]
 for(let n=0;n<x.episodes;n++)trainResults.push(episode(train[n%train.length],'train',rng))
 const evaluateRandom=random(x.seed^0x5bd1e995),tests=holdout.map(start=>({start:{x:start%x.width,y:Math.floor(start/x.width)},candidate:episode(start,'greedy',evaluateRandom),baseline:episode(start,'random',evaluateRandom)}))
 const summary=(rows:{success:boolean,reward:number,steps:number}[])=>({episodes:rows.length,successes:rows.filter(r=>r.success).length,meanReward:round(rows.reduce((s,r)=>s+r.reward,0)/rows.length),meanSteps:round(rows.reduce((s,r)=>s+r.steps,0)/rows.length)})
 return {method:'tabular off-policy Q-learning; fixed synthetic reward +1 terminal/-0.04 per step',seed:x.seed,configHash:digest(x),policyHash:digest(Q),firstTrainingEpisodes:summary(trainResults.slice(0,Math.min(20,trainResults.length))),lastTrainingEpisodes:summary(trainResults.slice(-20)),holdout:{candidate:summary(tests.map(t=>t.candidate)),randomBaseline:summary(tests.map(t=>t.baseline)),episodes:tests},policy:Q.map((r,i)=>({x:i%x.width,y:Math.floor(i/x.width),q:r.map(round),action:walls.has(i)||i===goal?null:['right','down','left','up'][best(i)]})),limitations:'Synthetic deterministic grid only. Distinct evaluation starts may have been visited during training; not independent unseen state-space generalization. One seeded random baseline rollout per holdout start; no real robot, business mutation, safety claim or autonomous deployment.'}
})

const expertCase=z.object({id,domain:id,label:id,predictions:z.array(z.object({expert:id,predicted:id}).strict()).min(2).max(12)}).strict()
const expertsSchema=z.object({experts:z.array(id).min(2).max(12),train:z.array(expertCase).min(2).max(250),holdout:z.array(expertCase).min(1).max(250)}).strict()
const expertRouting=tool('Offline expert router vs single expert',[158],expertsSchema,{
 experts:['finance','science'],train:[
  {id:'a',domain:'finance',label:'ok',predictions:[{expert:'finance',predicted:'ok'},{expert:'science',predicted:'no'}]},
  {id:'b',domain:'science',label:'ok',predictions:[{expert:'finance',predicted:'no'},{expert:'science',predicted:'ok'}]}
 ],holdout:[
  {id:'c',domain:'finance',label:'ok',predictions:[{expert:'finance',predicted:'ok'},{expert:'science',predicted:'no'}]},
  {id:'d',domain:'science',label:'ok',predictions:[{expert:'finance',predicted:'no'},{expert:'science',predicted:'ok'}]}
 ]
},(x,signal)=>{
 validUnique(x.experts,'duplicate_expert');validUnique([...x.train,...x.holdout].map(c=>c.id),'overlapping_or_duplicate_cases')
 const experts=[...x.experts].sort(),allowed=new Set(experts)
 for(const c of [...x.train,...x.holdout]){
  check(signal);validUnique(c.predictions.map(p=>p.expert),'duplicate_expert_prediction')
  requireAccess(c.predictions.length===experts.length&&c.predictions.every(p=>allowed.has(p.expert)),'invalid_expert_prediction_shape',400)
 }
 const prediction=(c:z.infer<typeof expertCase>,expert:string)=>c.predictions.find(p=>p.expert===expert)!.predicted
 const champion=(cases:z.infer<typeof expertCase>[])=>experts.map(expert=>({expert,correct:cases.filter(c=>prediction(c,expert)===c.label).length})).sort((a,b)=>b.correct-a.correct||a.expert.localeCompare(b.expert))[0].expert
 const fallback=champion(x.train),groups=new Map<string,typeof x.train>()
 for(const c of x.train){const g=groups.get(c.domain)||[];g.push(c);groups.set(c.domain,g)}
 const routes=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([domain,cases])=>({domain,expert:champion(cases),trainingCases:cases.length})),routed=new Map(routes.map(r=>[r.domain,r.expert]))
 const distribution=new Map(experts.map(e=>[e,0]))
 let routeCorrect=0,baselineCorrect=0,unseenDomainCount=0
 const detail=x.holdout.map(c=>{
  check(signal);const route=routed.get(c.domain);if(!route)unseenDomainCount++
  const expert=route||fallback;distribution.set(expert,distribution.get(expert)!+1)
  const candidateCorrect=prediction(c,expert)===c.label,baseCorrect=prediction(c,fallback)===c.label
  if(candidateCorrect)routeCorrect++;if(baseCorrect)baselineCorrect++
  return {id:c.id,domain:c.domain,selectedExpert:expert,candidateCorrect,baselineCorrect:baseCorrect}
 })
 return {method:'select highest training-accuracy expert per domain, lexical ties; fallback to best global training expert',routes,fallback,singleExpert:{correct:baselineCorrect,accuracy:round(baselineCorrect/detail.length)},router:{correct:routeCorrect,accuracy:round(routeCorrect/detail.length)},unseenDomainCount,distribution:[...distribution].map(([expert,cases])=>({expert,cases})),trainHash:digest(x.train),holdoutHash:digest(x.holdout),detail,limitations:'Offline labeled predictions only. No expert inference dispatched, no neural MoE training, no measured compute savings. Input task content is not supplied and semantic/near-duplicate leakage is not ruled out.'}
})

const anomalySchema=z.object({
 events:z.array(z.object({id,timestamp:instant,value:finite,anomaly:bit}).strict()).min(6).max(1500),
 window:z.number().int().min(3).max(100),threshold:z.number().finite().min(1).max(10),minimumStdDev:z.number().finite().min(.000001).max(1e9)
}).strict()
const streamingAnomaly=tool('Ordered event replay and rolling anomaly detection',[24,78],anomalySchema,{
 events:Array.from({length:12},(_,i)=>({id:'e'+i,timestamp:i,value:i===7?20:10,anomaly:(i===7?1:0) as 0|1})),window:5,threshold:3,minimumStdDev:.1
},(x,signal)=>{
 const seen=new Map<string,z.infer<typeof anomalySchema>['events'][number]>(),rolling:number[]=[],scored:{id:string;timestamp:number;value:number;actual:number;alert:boolean;zScore:number}[]=[]
 let last=-1,duplicates=0,warmup=0
 for(const e of x.events){
  check(signal);const prior=seen.get(e.id)
  if(prior){requireAccess(prior.timestamp===e.timestamp&&prior.value===e.value&&prior.anomaly===e.anomaly,'conflicting_event_retry',400);duplicates++;continue}
  requireAccess(e.timestamp>=last,'out_of_order_event',400);last=e.timestamp;seen.set(e.id,e)
  if(rolling.length===x.window){
   const mean=rolling.reduce((s,v)=>s+v,0)/rolling.length,variance=rolling.reduce((s,v)=>s+(v-mean)**2,0)/(rolling.length-1),deviation=Math.max(x.minimumStdDev,Math.sqrt(variance)),zScore=Math.abs(e.value-mean)/deviation
   scored.push({id:e.id,timestamp:e.timestamp,value:e.value,actual:e.anomaly,alert:zScore>=x.threshold,zScore:round(zScore)})
   rolling.shift()
  }else warmup++
  rolling.push(e.value)
 }
 requireAccess(scored.length>0,'insufficient_unique_events',400)
 let tp=0,fp=0,tn=0,fn=0
 for(const e of scored){if(e.alert){if(e.actual)tp++;else fp++}else if(e.actual)fn++;else tn++}
 const episodes:{start:number;delay:number|null}[]=[]
 for(const [i,e] of scored.entries()){
  if(e.actual){
   const prior=scored[i-1]
   if(!prior||!prior.actual)episodes.push({start:e.timestamp,delay:null})
   if(e.alert&&episodes.at(-1)!.delay===null)episodes.at(-1)!.delay=e.timestamp-episodes.at(-1)!.start
  }
 }
 return {method:'fixed rolling window of prior events only, sample standard deviation with explicit floor',warmup,duplicates,uniqueEvents:seen.size,scoredEvents:scored.length,confusion:{tp,fp,tn,fn,precision:rate(tp,tp+fp),recall:rate(tp,tp+fn),falsePositiveRate:rate(fp,fp+tn)},detectedEpisodes:episodes.filter(e=>e.delay!==null).length,episodes,alerts:scored.filter(e=>e.alert),limitations:'Synthetic or caller-supplied ordered replay; not a live streaming broker or global early-warning feed. Exact duplicate IDs are deduplicated; novel out-of-order events are rejected. Warmup excluded, alert data included in subsequent windows. Delay is from first scored labeled anomaly, not a forecast lead.'}
})

export const researchTools={binaryFairness,benchmarkComparison,datasetSplit,retrievalEvaluation,evidenceVerify,temporalGraph,bayesianInference,syntheticTraining,reinforcementLab,expertRouting,streamingAnomaly}
