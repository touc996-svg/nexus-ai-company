import {createHash} from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'

/** Local fixture execution only. No filesystem, network, provider dispatch, or production writes. */
function check(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(data:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){
  check(signal);const p=schema.safeParse(raw);requireAccess(p.success,'singularity_invalid_parameters',400);const result=run(p.data,signal);check(signal);return result
 }}
}
const key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
const field=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/).refine(v=>!['constructor','prototype','__proto__'].includes(v))
const text=z.string().trim().min(1).max(500)
const finite=z.number().finite().min(-1e9).max(1e9)
const scalar=z.union([finite,z.string().max(120),z.boolean(),z.null()])
const seed=z.number().int().min(1).max(2147483647)
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const round=(v:number)=>Math.round(v*1e6)/1e6
function unique(v:string[],code='duplicate_id'){requireAccess(new Set(v).size===v.length,code,400)}

// Bounded, typed ETL graph. The source digest encodes rows sorted by ID and
// explicitly ordered columns, independent of JSON object-property insertion.
const col=z.object({name:field,kind:z.enum(['number','text','boolean']),nullable:z.boolean()}).strict()
const row=z.object({id:key,values:z.record(field,scalar)}).strict()
const source=z.object({id:key,version:key,columns:z.array(col).min(1).max(12),rows:z.array(row).max(128)}).strict()
const step=z.discriminatedUnion('op',[
 z.object({id:key,op:z.literal('filter'),input:key,field,operator:z.enum(['eq','ne','gt','gte','lt','lte']),value:scalar}).strict(),
 z.object({id:key,op:z.literal('project'),input:key,fields:z.array(field).min(1).max(12)}).strict(),
 z.object({id:key,op:z.literal('derive'),input:key,output:field,left:field,right:field,operator:z.enum(['add','sub','mul','div'])}).strict(),
 z.object({id:key,op:z.literal('join'),input:key,rightInput:key,leftKey:field,rightKey:field,rightFields:z.array(field).min(1).max(11)}).strict(),
 z.object({id:key,op:z.literal('groupSum'),input:key,groupField:field,sumField:field,output:field}).strict()
])
const pipelineSchema=z.object({sources:z.array(source).min(1).max(6),steps:z.array(step).min(1).max(14),output:key}).strict()
type Column=z.infer<typeof col>
type Row=z.infer<typeof row>
type Table={columns:Column[],rows:Row[]}
function matches(v:z.infer<typeof scalar>,c:Column){
 return v===null?c.nullable:c.kind==='text'?typeof v==='string':typeof v===c.kind
}
function validateTable(t:Table){
 requireAccess(t.columns.length>0&&t.columns.length<=12&&t.rows.length<=128,'pipeline_table_limit',400)
 unique(t.columns.map(c=>c.name),'duplicate_column');unique(t.rows.map(r=>r.id),'duplicate_row')
 for(const r of t.rows){
  requireAccess(Object.keys(r.values).length===t.columns.length&&t.columns.every(c=>Object.hasOwn(r.values,c.name)&&matches(r.values[c.name],c)),'pipeline_schema_mismatch',400)
 }
}
function tableDigest(t:Table){
 return digest({columns:t.columns,rows:[...t.rows].sort((a,b)=>a.id.localeCompare(b.id)).map(r=>[r.id,...t.columns.map(c=>r.values[c.name])])})
}
function requireColumn(t:Table,name:string){const c=t.columns.find(c=>c.name===name);requireAccess(c,'unknown_pipeline_column',400);return c}
function valueCompare(a:z.infer<typeof scalar>,b:z.infer<typeof scalar>,op:z.infer<typeof step>&{op:'filter'}){
 if(op.operator==='eq')return a===b
 if(op.operator==='ne')return a!==b
 if(a===null||b===null)return false
 requireAccess(typeof a==='number'&&typeof b==='number','pipeline_numeric_comparator_required',400)
 switch(op.operator){case'gt':return a>b;case'gte':return a>=b;case'lt':return a<b;case'lte':return a<=b}
}
const dataPipeline=tool('Typed ETL DAG, joins, reconciliation and lineage',[77,81],pipelineSchema,{
 sources:[{id:'orders',version:'v1',columns:[{name:'sku',kind:'text' as const,nullable:false},{name:'units',kind:'number' as const,nullable:false}],rows:[{id:'o1',values:{sku:'A',units:2}},{id:'o2',values:{sku:'A',units:3}},{id:'o3',values:{sku:'B',units:1}}]},
 {id:'prices',version:'v1',columns:[{name:'sku',kind:'text' as const,nullable:false},{name:'price',kind:'number' as const,nullable:false}],rows:[{id:'p1',values:{sku:'A',price:4}},{id:'p2',values:{sku:'B',price:8}}]}],
 steps:[{id:'joined',op:'join' as const,input:'orders',rightInput:'prices',leftKey:'sku',rightKey:'sku',rightFields:['price']},{id:'revenue',op:'derive' as const,input:'joined',output:'total',left:'units',right:'price',operator:'mul' as const},{id:'summary',op:'groupSum' as const,input:'revenue',groupField:'sku',sumField:'total',output:'totals'}],output:'summary'
},(x,signal)=>{
 const nodes=new Map<string,Table>(),lineage:{id:string;kind:string;parents:string[];inputDigests:string[];outputDigest:string;rows:number;inputRows:number[];version?:string;definitionDigest:string;droppedRows?:number}[]=[]
 unique([...x.sources.map(s=>s.id),...x.steps.map(s=>s.id)],'duplicate_node')
 for(const s of x.sources){check(signal);validateTable(s);const t={columns:s.columns,rows:[...s.rows].sort((a,b)=>a.id.localeCompare(b.id))};nodes.set(s.id,t);lineage.push({id:s.id,kind:'source',parents:[],inputDigests:[],outputDigest:tableDigest(t),rows:t.rows.length,inputRows:[],version:s.version,definitionDigest:digest(s.columns)})}
 const pending=new Map(x.steps.map(s=>[s.id,s])),known=new Set([...nodes.keys(),...pending.keys()])
 for(const s of x.steps)requireAccess(known.has(s.input)&&(s.op!=='join'||known.has(s.rightInput)),'pipeline_missing_dependency',400)
 requireAccess(known.has(x.output),'pipeline_missing_output',400)
 while(pending.size){
  check(signal);const ready=[...pending.values()].filter(s=>nodes.has(s.input)&&(s.op!=='join'||nodes.has(s.rightInput))).sort((a,b)=>a.id.localeCompare(b.id))
  requireAccess(ready.length>0,'pipeline_cycle',400)
  for(const s of ready){
   check(signal);const t=nodes.get(s.input)!,parents=[s.input];let result:Table,droppedRows:number|undefined
   if(s.op==='filter'){
    const c=requireColumn(t,s.field)
    requireAccess(s.value===null||matches(s.value,c),'pipeline_filter_type_mismatch',400)
    requireAccess(['eq','ne'].includes(s.operator)||c.kind==='number'&&typeof s.value==='number','pipeline_numeric_comparator_required',400)
    const rows=t.rows.filter(r=>valueCompare(r.values[s.field],s.value,s));result={columns:t.columns,rows};droppedRows=t.rows.length-rows.length
   }else if(s.op==='project'){
    unique(s.fields,'duplicate_project_field');result={columns:s.fields.map(f=>requireColumn(t,f)),rows:t.rows.map(r=>({...r,values:Object.fromEntries(s.fields.map(f=>[f,r.values[f]]))}))}
   }else if(s.op==='derive'){
    requireAccess(!t.columns.some(c=>c.name===s.output)&&requireColumn(t,s.left).kind==='number'&&requireColumn(t,s.right).kind==='number','invalid_derive_columns',400)
    result={columns:[...t.columns,{name:s.output,kind:'number',nullable:false}],rows:t.rows.map(r=>{
     check(signal);const a=r.values[s.left],b=r.values[s.right];requireAccess(typeof a==='number'&&typeof b==='number','null_numeric_operand',400);requireAccess(s.operator!=='div'||b!==0,'division_by_zero',400)
     const v=s.operator==='add'?a+b:s.operator==='sub'?a-b:s.operator==='mul'?a*b:a/b
     requireAccess(Number.isFinite(v)&&Math.abs(v)<=1e9,'pipeline_numeric_range',400);return {...r,values:{...r.values,[s.output]:v}}
    })}
   }else if(s.op==='join'){
    const right=nodes.get(s.rightInput)!;parents.push(s.rightInput)
    const a=requireColumn(t,s.leftKey),b=requireColumn(right,s.rightKey);requireAccess(a.kind===b.kind,'join_key_type_mismatch',400)
    unique(s.rightFields,'duplicate_join_field');requireAccess(s.rightFields.every(f=>!t.columns.some(c=>c.name===f)),'join_column_collision',400)
    const index=new Map<unknown,Row>();for(const r of right.rows){const v=r.values[s.rightKey];requireAccess(v!==null&&!index.has(v),'join_right_key_not_unique_or_null',400);index.set(v,r)}
    const rows:Row[]=[];for(const r of t.rows){check(signal);const lookup=index.get(r.values[s.leftKey]);if(lookup)rows.push({...r,values:{...r.values,...Object.fromEntries(s.rightFields.map(f=>[f,lookup.values[f]]))}})}
    result={columns:[...t.columns,...s.rightFields.map(f=>requireColumn(right,f))],rows};droppedRows=t.rows.length-rows.length
   }else{
    const group=requireColumn(t,s.groupField),sum=requireColumn(t,s.sumField)
    requireAccess(sum.kind==='number'&&s.groupField!==s.output&&s.groupField!=='row_count'&&s.output!=='row_count','invalid_group_columns',400)
    const groups=new Map<z.infer<typeof scalar>,{value:number;count:number}>()
    for(const r of t.rows){check(signal);const v=r.values[s.groupField],n=r.values[s.sumField];requireAccess(typeof n==='number','null_sum_operand',400);const previous=groups.get(v)||{value:0,count:0};previous.value+=n;previous.count++;requireAccess(Number.isFinite(previous.value)&&Math.abs(previous.value)<=1e9,'pipeline_numeric_range',400);groups.set(v,previous)}
    const rows=[...groups].sort(([a],[b])=>JSON.stringify(a).localeCompare(JSON.stringify(b))).map(([value,g],i)=>({id:'group-'+i,values:{[s.groupField]:value,[s.output]:g.value,row_count:g.count}}))
    result={columns:[group,{name:s.output,kind:'number',nullable:false},{name:'row_count',kind:'number',nullable:false}],rows}
   }
   validateTable(result);nodes.set(s.id,result);pending.delete(s.id)
   lineage.push({id:s.id,kind:s.op,parents,inputDigests:parents.map(id=>tableDigest(nodes.get(id)!)),outputDigest:tableDigest(result),inputRows:parents.map(id=>nodes.get(id)!.rows.length),rows:result.rows.length,definitionDigest:digest(s),...(droppedRows!==undefined?{droppedRows}:{})})
  }
 }
 const output=nodes.get(x.output)!
 return {method:'deterministic typed ETL DAG; exact-key many-to-one inner joins; row-count reconciliation',output:x.output,outputDigest:tableDigest(output),lineage,table:output,limitations:'Caller-supplied in-memory tables only; no storage engine, persistent catalog, source authenticity, distributed processing, autonomous scheduling or external writes. Arithmetic uses bounded finite JavaScript numbers, not an accounting decimal engine; null arithmetic rejects rather than imputing.'}
})

// Training-only feature fitting. The same fitted manifest encodes both splits.
const featureSchema=z.object({
 version:key,features:z.array(z.object({name:field,kind:z.enum(['numeric','categorical'])}).strict()).min(1).max(12),
 train:z.array(row).min(2).max(120),serving:z.array(row).min(1).max(120),expectedManifestDigest:z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict()
const featureParity=tool('Training-only feature manifest and serving parity',[80],featureSchema,{
 version:'v1',features:[{name:'value',kind:'numeric' as const},{name:'category',kind:'categorical' as const}],train:[{id:'t1',values:{value:1,category:'a'}},{id:'t2',values:{value:3,category:'b'}}],serving:[{id:'s1',values:{value:5,category:'unseen'}}]
},(x,signal)=>{
 unique(x.features.map(f=>f.name),'duplicate_feature');unique([...x.train,...x.serving].map(r=>r.id),'overlapping_or_duplicate_record')
 for(const r of [...x.train,...x.serving])requireAccess(Object.keys(r.values).length===x.features.length&&x.features.every(f=>Object.hasOwn(r.values,f.name)&&(r.values[f.name]===null||typeof r.values[f.name]===(f.kind==='numeric'?'number':'string'))),'feature_schema_mismatch',400)
 const sortedTrain=[...x.train].sort((a,b)=>a.id.localeCompare(b.id))
 const manifest=x.features.map(f=>{
  check(signal)
  if(f.kind==='numeric'){
   const values=sortedTrain.map(r=>r.values[f.name]).filter((v):v is number=>typeof v==='number');requireAccess(values.length>0,'feature_training_values_missing',400)
   const mean=values.reduce((a,b)=>a+b,0)/values.length,std=Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/values.length)
   return {name:f.name,kind:'numeric' as const,mean,scale:std||1,constant:std===0,encoding:['standardized','missing_flag']}
  }
  const vocabulary=[...new Set(sortedTrain.map(r=>r.values[f.name]).filter((v):v is string=>typeof v==='string'))].sort();requireAccess(vocabulary.length<=20,'feature_vocabulary_limit',400)
  return {name:f.name,kind:'categorical' as const,vocabulary,encoding:[...vocabulary.map((_,i)=>'category_'+i),'unknown','missing']}
 })
 const manifestDigest=digest({version:x.version,manifest}),width=manifest.reduce((sum,f)=>sum+f.encoding.length,0)
 requireAccess(width<=64&&width*(x.train.length+x.serving.length)<=1800,'feature_output_limit',400)
 requireAccess(!x.expectedManifestDigest||x.expectedManifestDigest===manifestDigest,'feature_manifest_mismatch',400)
 function encode(rows:Row[]){return rows.map(r=>{
  check(signal);const vector:number[]=[],missing:string[]=[],unknown:string[]=[]
  for(const f of manifest){const v=r.values[f.name]
   if(f.kind==='numeric'){const n=v===null?0:((v as number)-f.mean)/f.scale;requireAccess(Number.isFinite(n),'nonfinite_feature',400);vector.push(n,v===null?1:0)}
   else{const index=typeof v==='string'?f.vocabulary.indexOf(v):-1;vector.push(...f.vocabulary.map((_,i)=>Number(i===index)),Number(v!==null&&index===-1),Number(v===null));if(v!==null&&index===-1)unknown.push(f.name)}
   if(v===null)missing.push(f.name)
  }return {id:r.id,vector,missing,unknown}
 })}
 return {version:x.version,method:'training-only standardization (mean/SD), explicit numeric missing flags and frozen categorical vocabulary',manifest,manifestDigest,width,trainingDigest:digest(sortedTrain.map(r=>[r.id,...x.features.map(f=>r.values[f.name])])),train:encode(x.train),serving:encode(x.serving),expectedManifestMatched:x.expectedManifestDigest?true:null,limitations:'Manifest hash compares caller-supplied configurations, not an approved persistent production registry. No guarantee against semantic duplicate leakage, source skew outside these schemas, fairness, or production promotion.'}
})

// A real per-tensor symmetric int8 parameter packing, tested on the same heldout rows.
const compressSchema=z.object({weights:z.array(finite).min(1).max(64),bias:finite,threshold:finite,holdout:z.array(z.object({id:key,features:z.array(finite).min(1).max(64),label:z.union([z.literal(0),z.literal(1)])}).strict()).min(2).max(120)}).strict()
const modelCompression=tool('Linear weight int8 compression and same-holdout comparison',[76],compressSchema,{
 weights:[.1,2.5,-.9],bias:.1,threshold:0,holdout:[{id:'a',features:[1,1,0],label:1 as const},{id:'b',features:[0,0,2],label:0 as const},{id:'c',features:[2,-1,-1],label:0 as const}]
},(x,signal)=>{
 unique(x.holdout.map(r=>r.id));requireAccess(x.holdout.every(r=>r.features.length===x.weights.length),'feature_width_mismatch',400)
 const w=Float32Array.from(x.weights),bias=Math.fround(x.bias),max=w.reduce((m,v)=>Math.max(m,Math.abs(v)),0),scale=max===0?1:Math.fround(max/127)
 requireAccess(scale>0&&Number.isFinite(scale),'int8_scale_underflow',400)
 const packed=Int8Array.from(w,v=>Math.max(-127,Math.min(127,Math.round(v/scale)))),reconstructed=Array.from(packed,v=>v*scale)
 let sumError=0,maxError=0,originalCorrect=0,compressedCorrect=0,changed=0
 const results=x.holdout.map(r=>{check(signal);let baseline=bias,compressed=bias;for(let i=0;i<w.length;i++){baseline+=w[i]*r.features[i];compressed+=reconstructed[i]*r.features[i]}
  const error=Math.abs(baseline-compressed),a=Number(baseline>=x.threshold),b=Number(compressed>=x.threshold);sumError+=error;maxError=Math.max(maxError,error);if(a===r.label)originalCorrect++;if(b===r.label)compressedCorrect++;if(a!==b)changed++
  return {id:r.id,label:r.label,baselineScore:baseline,compressedScore:compressed,absoluteError:error,baselinePrediction:a,compressedPrediction:b}
 })
 return {method:'symmetric per-tensor int8 weights, zero point 0, one float32 scale and unquantized float32 bias',packedWeightsBase64:Buffer.from(packed.buffer).toString('base64'),scale,bias,storage:{float32ParameterBytes:w.byteLength+4,compressedParameterBytes:packed.byteLength+8},holdout:{cases:results.length,originalAccuracy:originalCorrect/results.length,compressedAccuracy:compressedCorrect/results.length,meanAbsoluteScoreError:sumError/results.length,maxAbsoluteScoreError:maxError,changedPredictions:changed,results},limitations:'Only a supplied small linear score model. Baseline weights are actual float32, accumulation uses JavaScript numeric arithmetic. Raw parameter-byte counts exclude JSON/container metadata and runtime overhead. No device, speed, energy, neural model, kernel acceleration or deployment claim.'}
})

const attributionSchema=z.object({intercept:finite,expectedScore:finite,tolerance:z.number().finite().min(0).max(.01),features:z.array(z.object({name:field,value:finite,weight:finite,sourceRef:key}).strict()).min(1).max(64)}).strict()
const scoreAttribution=tool('Source-linked additive score attribution and reconstruction',[125],attributionSchema,{
 intercept:1,expectedScore:4,tolerance:1e-8,features:[{name:'units',value:2,weight:3,sourceRef:'fixture-1'},{name:'cost',value:1,weight:-3,sourceRef:'fixture-2'}]
},(x,signal)=>{
 unique(x.features.map(f=>f.name),'duplicate_feature')
 const contributions=x.features.map(f=>{check(signal);return {feature:f.name,sourceRef:f.sourceRef,value:f.value,weight:f.weight,contribution:f.value*f.weight}})
 const score=x.intercept+contributions.reduce((s,c)=>s+c.contribution,0),error=Math.abs(score-x.expectedScore)
 return {method:'exact additive linear-score decomposition in supplied feature space',intercept:x.intercept,expectedScore:x.expectedScore,reconstructedScore:score,absoluteError:error,tolerance:x.tolerance,consistent:error<=x.tolerance,features:contributions.sort((a,b)=>Math.abs(b.contribution)-Math.abs(a.contribution)||a.feature.localeCompare(b.feature)),limitations:'Arithmetic decomposition of an explicitly supplied linear model, not a causal explanation, neural attribution, Shapley value, source authentication, general reasoning, or disclosure of private model chain-of-thought.'}
})

// Randomized response is demonstrated on wholly artificial binary populations;
// seeded PRNG makes the experiment reproducible, NOT suitable for a real DP release.
const privacySchema=z.object({seed,population:z.number().int().min(20).max(1000),syntheticPositiveCount:z.number().int().min(0).max(1000),trials:z.number().int().min(20).max(500),epsilon:z.number().finite().min(.05).max(5)}).strict()
const privacyExperiment=tool('Synthetic randomized-response privacy/utility experiment',[127],privacySchema,{
 seed:42,population:100,syntheticPositiveCount:30,trials:200,epsilon:1
},(x,signal)=>{
 requireAccess(x.syntheticPositiveCount<=x.population,'invalid_synthetic_count',400)
 let state=x.seed>>>0;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
 const p=Math.exp(x.epsilon)/(1+Math.exp(x.epsilon)),q=1-p,truth=x.syntheticPositiveCount/x.population
 let mae=0,mse=0,sum=0,onesFromOne=0,onesFromZero=0,min=Infinity,max=-Infinity
 for(let i=0;i<x.trials;i++){
  check(signal);let reported=0
  for(let j=0;j<x.population;j++){const positive=j<x.syntheticPositiveCount,b=random()<(positive?p:q)?1:0;reported+=b;if(positive)onesFromOne+=b;else onesFromZero+=b}
  const estimate=(reported/x.population-q)/(p-q);sum+=estimate;const error=estimate-truth;mae+=Math.abs(error);mse+=error*error;min=Math.min(min,estimate);max=Math.max(max,estimate)
 }
 return {method:'seeded synthetic binary randomized response; analytical debiasing, no clamping',epsilon:x.epsilon,syntheticPopulation:x.population,syntheticTruth:truth,trials:x.trials,idealMechanism:{truthfulProbability:p,oppositeProbability:q,maxSingleBitLikelihoodRatio:p/q,formula:'For independent ideal randomization, one binary bit contributes at most epsilon under bit-flip adjacency.'},utility:{unperturbedBaselineAbsoluteError:0,meanDebiasedEstimate:sum/x.trials,meanAbsoluteError:mae/x.trials,rmse:Math.sqrt(mse/x.trials),minDebiasedEstimate:min,maxDebiasedEstimate:max},observedOutputOneGivenInputOne:x.syntheticPositiveCount?onesFromOne/(x.syntheticPositiveCount*x.trials):null,observedOutputOneGivenInputZero:x.population>x.syntheticPositiveCount?onesFromZero/((x.population-x.syntheticPositiveCount)*x.trials):null,limitations:'Public artificial distribution only. Seeded noncryptographic PRNG, fixed seed and published truth mean this tool is NOT a private release and gives no actual data privacy guarantee. Ideal epsilon statement assumes independent secure randomness and one contribution per individual; repeated release composition, budget enforcement, threat modeling and independent library audit remain unimplemented.'}
})

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const n=Date.parse(v+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v})
const transcriptSchema=z.object({source:key,consent:z.literal(true),segments:z.array(z.object({id:key,locator:text,speaker:key.optional(),text:z.string().max(2000)}).strict()).min(1).max(80)}).strict()
const documentActions=tool('Evidence-linked explicit decision and action extraction',[104,141],transcriptSchema,{
 source:'synthetic-meeting',consent:true,segments:[{id:'t1',locator:'turn 1',speaker:'chair',text:'DECISION: Review the prototype next week.'},{id:'t2',locator:'turn 2',speaker:'lead',text:'ACTION [owner=lead] [due=2026-12-30]: Prepare the report.'},{id:'t3',locator:'turn 3',text:'A discussion without an explicit marker.'}]
},(x,signal)=>{
 unique(x.segments.map(s=>s.id));const decisions:unknown[]=[],actions:unknown[]=[],unmatched:unknown[]=[],invalid:unknown[]=[]
 for(const s of x.segments){
  check(signal);const lines=s.text.split(/\r?\n/)
  for(let i=0;i<lines.length;i++){
   const line=lines[i].trim();if(!line)continue;requireAccess(decisions.length+actions.length+unmatched.length+invalid.length<250,'document_line_limit',400)
   const evidence={source:x.source,segment:s.id,locator:s.locator,line:i+1,...(s.speaker?{speaker:s.speaker}:{})};const decision=/^DECISION:\s+(.+)$/u.exec(line)
   if(decision&&decision[1].length<=500){decisions.push({summary:decision[1],evidence});continue}
   const action=/^ACTION \[owner=([A-Za-z0-9][A-Za-z0-9._-]{0,79})\] \[due=(\d{4}-\d{2}-\d{2})\]:\s+(.+)$/u.exec(line)
   if(action&&day.safeParse(action[2]).success&&action[3].length<=500){actions.push({owner:action[1],due:action[2],description:action[3],evidence,status:'draft'});continue}
   if(/^(?:ACTION|DECISION)\b/.test(line))invalid.push({evidence,reason:'missing_or_invalid_explicit_fields'})
   else unmatched.push(evidence)
  }
 }
 return {method:'explicit marker extraction with source segment and relative line provenance',sourceDigest:digest(x),decisions,actions,unmatched,invalid,limitations:'Consent is caller-asserted; only source-provided speaker labels and explicit uppercase markers are recognized. Not an OCR, speaker-identification, transcript-generation or implicit intent model. Unmatched text may contain decisions. Source authenticity not independently verified; no calendar entries, reminders, assignments or communications created.'}
})

const assessmentSchema=z.object({lesson:key,masteryThresholdBps:z.number().int().min(1).max(10000),questions:z.array(z.object({id:key,topic:key,acceptedAnswers:z.array(text).min(1).max(8),weight:z.number().int().min(1).max(100),evidenceRef:key,remediationRef:key}).strict()).min(1).max(100),responses:z.array(z.object({question:key,answer:z.string().max(500)}).strict()).max(100)}).strict()
const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').trim().replace(/\s+/g,' ')
const learningAssessment=tool('Synthetic learning rubric and next-topic review',[174],assessmentSchema,{
 lesson:'fixture-lesson',masteryThresholdBps:8000,questions:[{id:'q1',topic:'arithmetic',acceptedAnswers:['four','4'],weight:2,evidenceRef:'lesson-1',remediationRef:'practice-1'},{id:'q2',topic:'arithmetic',acceptedAnswers:['nine','9'],weight:3,evidenceRef:'lesson-2',remediationRef:'practice-2'}],responses:[{question:'q1',answer:'4'},{question:'q2',answer:'8'}]
},(x,signal)=>{
 unique(x.questions.map(q=>q.id),'duplicate_question');unique(x.responses.map(r=>r.question),'duplicate_response')
 const ids=new Set(x.questions.map(q=>q.id)),responses=new Map(x.responses.map(r=>[r.question,r.answer]))
 requireAccess(x.responses.every(r=>ids.has(r.question)),'unknown_question',400)
 const topics=new Map<string,{possible:number;earned:number;remediation:Set<string>}>()
 const results=x.questions.map(q=>{check(signal);const answer=responses.get(q.id),correct=answer!==undefined&&q.acceptedAnswers.some(a=>normalize(a)===normalize(answer)),t=topics.get(q.topic)||{possible:0,earned:0,remediation:new Set<string>()};t.possible+=q.weight;if(correct)t.earned+=q.weight;else t.remediation.add(q.remediationRef);topics.set(q.topic,t);return {question:q.id,topic:q.topic,status:answer===undefined?'missing':correct?'correct':'incorrect',earned:correct?q.weight:0,possible:q.weight,evidenceRef:q.evidenceRef,remediationRef:correct?null:q.remediationRef}})
 const earned=results.reduce((n,r)=>n+r.earned,0),possible=results.reduce((n,r)=>n+r.possible,0)
 const perTopic=[...topics].map(([topic,t])=>({topic,earned:t.earned,possible:t.possible,scoreBps:Math.floor(t.earned*10000/t.possible),mastered:t.earned*10000>=x.masteryThresholdBps*t.possible,remediationRefs:[...t.remediation].sort()})).sort((a,b)=>a.scoreBps-b.scoreBps||a.topic.localeCompare(b.topic))
 return {method:'normalized exact accepted-answer matching and weighted topic mastery',lesson:x.lesson,rubricDigest:digest(x.questions),earned,possible,scoreBps:Math.floor(earned*10000/possible),masteryThresholdBps:x.masteryThresholdBps,topics:perTopic,nextTopics:perTopic.filter(t=>!t.mastered).map(t=>({topic:t.topic,remediationRefs:t.remediationRefs})),results,limitations:'Objective synthetic items only; answer equivalence is exact after normalization, not semantic grading. User-supplied rubric and lesson references are not independently verified, and no student record, course accreditation or consequential education decision is made.'}
})

export const dataPlatformTools={dataPipeline,featureParity,modelCompression,scoreAttribution,privacyExperiment,documentActions,learningAssessment}
