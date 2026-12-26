import { createHash } from 'node:crypto'
import { z } from 'zod'
import { requireAccess } from './db.ts'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/).refine((v) => !['constructor', 'prototype', '__proto__'].includes(v))
const int = (min: number, max: number) => z.number().int().min(min).max(max)
const sha256 = z.string().regex(/^[a-f0-9]{64}$/i)
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const check = (signal?: AbortSignal) => requireAccess(!signal?.aborted, 'cancelled', 409)
const unique = (values: string[], code: string) => requireAccess(new Set(values).size === values.length, code, 400)
function tool<S extends z.ZodType, R>(label: string, capabilityIds: number[], schema: S, example: z.input<S>, operation: (value: z.output<S>, signal?: AbortSignal) => R) {
  return {label, capabilityIds, schema, example, execute(input: unknown, signal?: AbortSignal) {
    check(signal)
    const value = schema.safeParse(input)
    requireAccess(value.success, 'invalid_engineering_input', 400)
    const result = operation(value.data, signal)
    check(signal)
    return result
  }}
}

/** Exhaustive finite-state exploration of a declared authorization model. No live authorization code is replaced. */
const modelSchema = z.object({
  budget: int(1, 12),
  fault: z.enum(['none','ignore_revocation','ignore_consumed_grant','ignore_budget']).default('none')
}).strict()
type Model = { enabled: boolean; revoked: boolean; grant: 'none'|'ready'|'used'; calls: number }
type Action = 'issue'|'disable'|'enable'|'revoke'|'execute'
const actions: Action[] = ['issue','disable','enable','revoke','execute']
function modelCheck(input: z.output<typeof modelSchema>, signal?: AbortSignal) {
  const start:Model = {enabled:true,revoked:false,grant:'none',calls:0}
  const key = (s:Model) => [s.enabled,s.revoked,s.grant,s.calls].join(':')
  const visited = new Set([key(start)])
  const queue: {state:Model; trace:Action[]}[] = [{state:start,trace:[]}]
  let transitions=0
  for(let cursor=0;cursor<queue.length;cursor++){
    check(signal)
    const {state:s,trace}=queue[cursor]
    for(const a of actions){
      const t={...s}
      if(a==='disable')t.enabled=false
      else if(a==='enable'&&!s.revoked)t.enabled=true
      else if(a==='revoke')t.revoked=true
      else if(a==='issue'&&s.enabled&&!s.revoked&&s.grant!=='ready')t.grant='ready'
      else if(a==='execute'&&s.enabled&&(!s.revoked||input.fault==='ignore_revocation')&&
        (s.grant==='ready'||(s.grant==='used'&&input.fault==='ignore_consumed_grant'))&&
        (s.calls<input.budget||input.fault==='ignore_budget')){
        t.calls++
        t.grant='used'
      }
      transitions++
      const violations:string[]=[]
      if(t.calls>s.calls){
        if(s.revoked||!s.enabled) violations.push('no execution after revocation or disable')
        if(s.grant!=='ready')violations.push('one-shot grant consumed at most once')
        if(t.calls>input.budget)violations.push('execution count within budget')
      }
      if(s.revoked&&!t.revoked) violations.push('irreversible revocation')
      if(violations.length)return {verified:false,model:'finite grant lifecycle',counterexample:[...trace,a],before:s,after:t,violations,statesExplored:visited.size,transitionsChecked:transitions,limitations:'Fault injection is only in the supplied abstract model, not the production authorization implementation.'}
      if(!visited.has(key(t))){visited.add(key(t));queue.push({state:t,trace:[...trace,a]})}
    }
  }
  return {verified:true,model:'finite grant lifecycle',statesExplored:visited.size,transitionsChecked:transitions,invariants:['no execution after revocation or disable','one-shot grants','budget','irreversible revocation'],limitations:'Exhaustive for this abstract finite model only. Not a proof of production code, SQL or distributed interleavings.'}
}

/** Offline supplied dependency inventory and exact-version advisory matching. */
const component=z.object({id,name:z.string().trim().min(1).max(100),version:z.string().trim().min(1).max(80),digest:sha256.optional()}).strict()
const dependencySchema=z.object({
  components:z.array(component).min(1).max(128),
  dependencies:z.array(z.object({from:id,to:id}).strict()).max(600),
  advisories:z.array(z.object({id,name:z.string().trim().min(1).max(100),version:z.string().trim().min(1).max(80),severity:z.enum(['low','medium','high','critical'])}).strict()).max(128)
}).strict()
function dependencyRisk(input:z.output<typeof dependencySchema>,signal?:AbortSignal){
  unique(input.components.map(c=>c.id),'duplicate_component')
  unique(input.advisories.map(a=>a.id),'duplicate_advisory')
  const ids=input.components.map(c=>c.id).sort()
  const members=new Set(ids),edges=new Map(ids.map(k=>[k,[] as string[]])),reverse=new Map(ids.map(k=>[k,[] as string[]]))
  unique(input.dependencies.map(d=>JSON.stringify([d.from,d.to])),'duplicate_dependency')
  for(const edge of input.dependencies){
    check(signal);requireAccess(members.has(edge.from)&&members.has(edge.to),'unknown_dependency_component',400)
    edges.get(edge.from)!.push(edge.to);reverse.get(edge.to)!.push(edge.from)
  }
  const reach=(graph:Map<string,string[]>,root:string)=>{
    const seen=new Set<string>(),pending=[...graph.get(root)!]
    for(let i=0;i<pending.length;i++){check(signal);const x=pending[i];if(seen.has(x))continue;seen.add(x);pending.push(...graph.get(x)!)}
    return seen
  }
  const cycles=ids.filter(k=>reach(edges,k).has(k))
  const components=[...input.components].sort((a,b)=>cmp(a.id,b.id))
  const matches=[]
  for(const c of components)for(const a of input.advisories){
    check(signal)
    if(c.name===a.name&&c.version===a.version)matches.push({component:c.id,advisory:a.id,severity:a.severity,affectedDependents:[...reach(reverse,c.id)].filter(x=>x!==c.id).sort()})
  }
  const manifest={version:1,components,dependencies:[...input.dependencies].sort((a,b)=>cmp(a.from,b.from)||cmp(a.to,b.to))}
  return {manifest,manifestSha256:hash(manifest),cyclicComponents:cycles,missingDigests:components.filter(c=>!c.digest).map(c=>c.id),matches,advisorySource:'caller-supplied exact version records only',limitations:'No vulnerability database, package discovery, signature cryptographic validation or live image scan. A missing match does not establish safety.'}
}

/** Bounded schema conversion preview with unique keys and referential integrity checks. */
const column=z.object({name:id,type:z.enum(['text','integer','boolean']),nullable:z.boolean().default(false)}).strict()
const atom=z.union([z.string().max(120),z.number().int().safe(),z.boolean(),z.null()])
const field=z.object({name:id,value:atom}).strict()
const table=z.object({name:id,primaryKey:id,columns:z.array(column).min(1).max(20)}).strict()
const reference=z.object({table:id,column:id,target:id}).strict()
const migrationSchema=z.object({
  syntheticFixture:z.literal(true),
  source:z.array(table).min(1).max(8),
  target:z.array(table).min(1).max(8),
  sourceReferences:z.array(reference).max(16).default([]),
  targetReferences:z.array(reference).max(16).default([]),
  rows:z.array(z.object({table:id,fields:z.array(field).min(1).max(20)}).strict()).max(200),
  mapping:z.array(z.object({
    table:id,targetColumn:id,sourceColumn:id.optional(),defaultValue:atom.optional()
  }).strict().refine(r=>(r.sourceColumn!==undefined)!==(r.defaultValue!==undefined),'exactly one mapping source')).max(160)
}).strict()
type Table=z.output<typeof table>
type Atom=z.output<typeof atom>
type Row={table:string;fields:Map<string,Atom>}
const secretField=/password|passwd|secret|token|credential|private.?key|api.?key|cookie/i
function checkTables(tables:Table[]){
  unique(tables.map(t=>t.name),'duplicate_table')
  for(const t of tables){
    unique(t.columns.map(c=>c.name),'duplicate_column')
    requireAccess(t.columns.some(c=>c.name===t.primaryKey&&!c.nullable),'invalid_primary_key',400)
    requireAccess(!t.columns.some(c=>secretField.test(c.name)),'credential_field_not_allowed',400)
  }
  return new Map(tables.map(t=>[t.name,t]))
}
function validValue(c:z.output<typeof column>,value:Atom|undefined){
  return value===null?c.nullable:c.type==='text'?typeof value==='string':c.type==='integer'?typeof value==='number':typeof value==='boolean'
}
function checkRows(rows:Row[],tables:Map<string,Table>,refs:z.output<typeof reference>[],signal?:AbortSignal){
  const keys=new Map<string,Set<Atom>>([...tables.keys()].map(t=>[t,new Set()]))
  for(const r of rows){
    check(signal)
    const t=tables.get(r.table);requireAccess(t,'unknown_table',400)
    requireAccess(r.fields.size===t.columns.length&&t.columns.every(c=>validValue(c,r.fields.get(c.name))),'invalid_row_schema',400)
    const v=r.fields.get(t.primaryKey)!
    requireAccess(!keys.get(t.name)!.has(v),'duplicate_primary_key',400);keys.get(t.name)!.add(v)
  }
  for(const ref of refs){
    const t=tables.get(ref.table),target=tables.get(ref.target)
    requireAccess(t&&target&&t.columns.some(c=>c.name===ref.column&&c.type===target.columns.find(d=>d.name===target.primaryKey)?.type),'invalid_foreign_key',400)
    for(const r of rows.filter(r=>r.table===ref.table)){
      check(signal)
      const v=r.fields.get(ref.column)!
      requireAccess(v===null||keys.get(ref.target)!.has(v),'referential_integrity_violation',400)
    }
  }
  return keys
}
function migrationDryRun(input:z.output<typeof migrationSchema>,signal?:AbortSignal){
  const source=checkTables(input.source),target=checkTables(input.target)
  requireAccess(source.size===target.size&&[...source.keys()].every(name=>target.has(name)),'table_set_mismatch',400)
  const rows=input.rows.map(r=>{unique(r.fields.map(f=>f.name),'duplicate_row_field');return {table:r.table,fields:new Map(r.fields.map(f=>[f.name,f.value]))}})
  checkRows(rows,source,input.sourceReferences,signal)
  const mapping=new Map<string,(typeof input.mapping)[number]>()
  for(const m of input.mapping){
    const before=source.get(m.table),after=target.get(m.table)
    requireAccess(before&&after&&after.columns.some(c=>c.name===m.targetColumn)&&(m.sourceColumn===undefined||before.columns.some(c=>c.name===m.sourceColumn)),'invalid_column_mapping',400)
    const k=JSON.stringify([m.table,m.targetColumn]);requireAccess(!mapping.has(k),'duplicate_column_mapping',400);mapping.set(k,m)
  }
  for(const t of target.values())for(const c of t.columns)requireAccess(mapping.has(JSON.stringify([t.name,c.name])),'missing_column_mapping',400)
  const converted:Row[]=rows.map(r=>{
    check(signal)
    const t=target.get(r.table)!
    const fields=new Map<string,Atom>()
    for(const c of t.columns){
      const m=mapping.get(JSON.stringify([t.name,c.name]))!
      fields.set(c.name,m.sourceColumn===undefined?m.defaultValue!:r.fields.get(m.sourceColumn)!)
    }
    return {table:r.table,fields}
  })
  checkRows(converted,target,input.targetReferences,signal)
  for(let i=0;i<rows.length;i++){
    check(signal)
    // A portability conversion must not silently replace entity identity.
    const sourcePk=source.get(rows[i].table)!.primaryKey,targetPk=target.get(converted[i].table)!.primaryKey
    requireAccess(rows[i].fields.get(sourcePk)===converted[i].fields.get(targetPk),'entity_identity_changed',400)
  }
  const canonical=(list:Row[])=>list.map(r=>({table:r.table,fields:[...r.fields.entries()].sort(([a],[b])=>cmp(a,b))})).sort((a,b)=>cmp(JSON.stringify(a),JSON.stringify(b)))
  const changes=[...target.values()].map(t=>{
    const before=source.get(t.name)!
    return {
      table:t.name,
      removed:before.columns.filter(c=>!t.columns.some(d=>d.name===c.name)).map(c=>c.name),
      added:t.columns.filter(c=>!before.columns.some(d=>d.name===c.name)).map(c=>c.name),
      changed:t.columns.filter(c=>before.columns.some(d=>d.name===c.name&&(d.type!==c.type||d.nullable!==c.nullable))).map(c=>c.name),
      beforeRows:rows.filter(r=>r.table===t.name).length,afterRows:converted.filter(r=>r.table===t.name).length
    }
  })
  const manifest={format:'nexus-schema-preview-v1',syntheticFixture:true,sourceRows:rows.length,targetRows:converted.length,sourceSha256:hash(canonical(rows)),targetSha256:hash(canonical(converted)),changes}
  return {valid:true,manifest,manifestSha256:hash(manifest),checks:['source and target schema','primary key uniqueness','declared foreign keys','row identity preserved','row counts'],limitations:'Dry-run caller-provided synthetic data only; no database reads, real migration, rollback, credential export or portable backup. Field-name screening is not general DLP.'}
}

/** Deterministic scoped cache reference model. All state is per invocation. */
const cacheEvent=z.discriminatedUnion('op',[
  z.object({op:z.literal('set'),timeMs:int(0,1e8),tenant:id,key:id,ttlMs:int(1,1e8)}).strict(),
  z.object({op:z.literal('get'),timeMs:int(0,1e8),tenant:id,key:id}).strict(),
  z.object({op:z.literal('invalidate'),timeMs:int(0,1e8),tenant:id,key:id}).strict(),
  z.object({op:z.enum(['outage','restore']),timeMs:int(0,1e8)}).strict()
])
const cacheSchema=z.object({capacity:int(1,64),events:z.array(cacheEvent).min(1).max(500)}).strict()
function cacheReplay(input:z.output<typeof cacheSchema>,signal?:AbortSignal){
  const cache=new Map<string,number>(), trace:{index:number;status:string}[]=[]
  let now=-1,available=true,hits=0,misses=0,unavailable=0,evictions=0,expirations=0
  for(const [index,event] of input.events.entries()){
    check(signal);requireAccess(event.timeMs>=now,'event_time_order',400);now=event.timeMs
    for(const [key,expires] of cache){if(expires<=now){cache.delete(key);expirations++}}
    if(event.op==='outage'||event.op==='restore'){
      if(event.op==='outage'){available=false;cache.clear()}else available=true
      trace.push({index,status:event.op});continue
    }
    // TS cannot narrow z.enum discrimination on all compilers; assert structural variant.
    requireAccess('tenant' in event,'invalid_cache_event',400)
    if(!available){unavailable++;trace.push({index,status:'unavailable'});continue}
    const key=JSON.stringify([event.tenant,event.key])
    if(event.op==='invalidate'){cache.delete(key);trace.push({index,status:'invalidated'});continue}
    if(event.op==='get'){
      const entry=cache.get(key)
      if(entry===undefined){misses++;trace.push({index,status:'miss'})}
      else{hits++;cache.delete(key);cache.set(key,entry);trace.push({index,status:'hit'})}
      continue
    }
    requireAccess(event.op==='set','invalid_cache_event',400)
    cache.delete(key);cache.set(key,now+event.ttlMs)
    while(cache.size>input.capacity){cache.delete(cache.keys().next().value!);evictions++}
    trace.push({index,status:'stored'})
  }
  return {simulation:true,hits,misses,unavailable,evictions,expirations,entries:cache.size,trace,limitations:'Single-process scoped LRU state-machine replay only; no Redis/network calls, real outage injection or production cache changes.'}
}

/** Service-level analysis of supplied complete request observations. No live monitoring mutation. */
const slaSchema=z.object({
  targetBps:int(1,10000),latencyThresholdMs:int(1,600000),
  observations:z.array(z.object({success:z.boolean(),latencyMs:int(0,600000)}).strict()).min(1).max(1000)
}).strict()
function analyzeSla(input:z.output<typeof slaSchema>,signal?:AbortSignal){
  const count=input.observations.length,successes=input.observations.filter(o=>{check(signal);return o.success}).length
  const errors=count-successes,latencies=input.observations.map(o=>o.latencyMs).sort((a,b)=>a-b),p95Ms=latencies[Math.ceil(count*.95)-1]
  const availableBasis=successes*10000,desiredBasis=input.targetBps*count,allowedBasis=(10000-input.targetBps)*count,errorBasis=errors*10000
  const breached=availableBasis<desiredBasis
  return {count,successes,errors,availabilityRatio:successes/count,targetRatio:input.targetBps/10000,availabilityBreached:breached,p95Ms,latencyBreached:p95Ms>input.latencyThresholdMs,errorBudget:{allowedRequests:allowedBasis/10000,remainingRequests:(allowedBasis-errorBasis)/10000,burnRatio:allowedBasis===0?null:errorBasis/allowedBasis},recommendation:breached||p95Ms>input.latencyThresholdMs?'Review supplied incident evidence and escalate under approved SLA procedure.':'No breach in the supplied observations.',limitations:'Only supplied request observations, no proof of completeness or production SLO, no automatic alert or escalation.'}
}

/** Repeatable algorithm comparison; include preprocessing cost and count real comparisons. */
const benchmarkSchema=z.object({seed:int(1,2147483647),size:int(8,2048),queries:int(1,128),trials:int(1,5).default(3)}).strict()
function benchmarkAlgorithms(input:z.output<typeof benchmarkSchema>,signal?:AbortSignal){
  let state=input.seed>>>0
  const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state}
  const data=Array.from({length:input.size},()=>next()%65521)
  const queries=Array.from({length:input.queries},(_,i)=>i%2===0?data[next()%data.length]:next()%65521)
  const trials:{method:string;elapsedMs:number;comparisons:number;checksum:string}[]=[]
  for(let trial=0;trial<input.trials;trial++){
    check(signal)
    let comparisons=0,start=performance.now()
    const linear=queries.map(q=>{check(signal);for(const candidate of data){comparisons++;if(candidate===q)return true}return false})
    trials.push({method:'linear',elapsedMs:performance.now()-start,comparisons,checksum:hash(linear)})
    comparisons=0;start=performance.now()
    const ordered=[...data].sort((a,b)=>{comparisons++;return a-b})
    const indexed=queries.map(q=>{
      check(signal);let lo=0,hi=ordered.length
      while(lo<hi){const mid=(lo+hi)>>1;comparisons++;if(ordered[mid]<q)lo=mid+1;else hi=mid}
      if(lo<ordered.length){comparisons++;return ordered[lo]===q}
      return false
    })
    trials.push({method:'sort+binary',elapsedMs:performance.now()-start,comparisons,checksum:hash(indexed)})
    requireAccess(linear.every((x,i)=>x===indexed[i]),'algorithm_result_mismatch',500)
  }
  const aggregate=(method:string)=>{
    const runs=trials.filter(t=>t.method===method),ms=runs.map(r=>r.elapsedMs).sort((a,b)=>a-b)
    return {method,medianElapsedMs:(ms[Math.floor((ms.length-1)/2)]+ms[Math.floor(ms.length/2)])/2,comparisons:runs[0].comparisons,repeatedComparisons:runs.map(r=>r.comparisons)}
  }
  return {seed:input.seed,size:input.size,queries:input.queries,resultsEqual:true,trials,algorithms:[aggregate('linear'),aggregate('sort+binary')],complexityAssumptions:['Linear: O(n*q) comparisons, O(1) auxiliary storage per lookup.','Sort + binary: O(n log n) sort comparisons assumed, O(q log n) searches; O(n) copied array; JS runtime sort internals not profiled.'],limitations:'Actual local elapsed time varies by runtime, scheduling and warmup; operation counts include sorting. No heap profiler, GPU or claimed production speedup.'}
}

/** Non-preemptive accelerator capacity planning for explicitly synthetic workloads. */
const capacitySchema=z.object({
  syntheticFixture:z.literal(true),
  horizonMinutes:int(1,10080),
  budgetMilliCredits:int(0,1e12),
  devices:z.array(z.object({id,memoryMiB:int(1,262144),costMilliCreditsPerMinute:int(0,1000000)}).strict()).min(1).max(32),
  jobs:z.array(z.object({id,arrivalMinute:int(0,10080),durationMinutes:int(1,1440),memoryMiB:int(1,262144),deadlineMinute:int(1,10080).optional()}).strict()).min(1).max(128)
}).strict()
function capacityPlanning(input:z.output<typeof capacitySchema>,signal?:AbortSignal){
  unique(input.devices.map(d=>d.id),'duplicate_accelerator')
  unique(input.jobs.map(j=>j.id),'duplicate_capacity_job')
  const available=new Map(input.devices.map(d=>[d.id,0])),worked=new Map(input.devices.map(d=>[d.id,0]))
  const assignments:{job:string;device:string;startMinute:number;endMinute:number;waitMinutes:number;costMilliCredits:number}[]=[]
  const rejected:{job:string;reason:string}[]=[]
  let spent=0
  for(const j of [...input.jobs].sort((a,b)=>a.arrivalMinute-b.arrivalMinute||cmp(a.id,b.id))){
    check(signal)
    const deadline=j.deadlineMinute??input.horizonMinutes
    requireAccess(j.arrivalMinute<=input.horizonMinutes&&deadline>=j.arrivalMinute&&deadline<=input.horizonMinutes,'invalid_capacity_window',400)
    const candidates=input.devices.filter(d=>d.memoryMiB>=j.memoryMiB)
    if(!candidates.length){rejected.push({job:j.id,reason:'insufficient_declared_memory'});continue}
    const timed=candidates.map(d=>{const start=Math.max(j.arrivalMinute,available.get(d.id)!);return {device:d.id,startMinute:start,endMinute:start+j.durationMinutes,costMilliCredits:d.costMilliCreditsPerMinute*j.durationMinutes}}).filter(x=>x.endMinute<=deadline)
    if(!timed.length){rejected.push({job:j.id,reason:'deadline_or_horizon'});continue}
    const options=timed.filter(x=>spent+x.costMilliCredits<=input.budgetMilliCredits).sort((a,b)=>a.endMinute-b.endMinute||a.costMilliCredits-b.costMilliCredits||cmp(a.device,b.device))
    if(!options.length){rejected.push({job:j.id,reason:'declared_budget'});continue}
    const a=options[0]
    available.set(a.device,a.endMinute);worked.set(a.device,worked.get(a.device)!+j.durationMinutes);spent+=a.costMilliCredits
    assignments.push({job:j.id,...a,waitMinutes:a.startMinute-j.arrivalMinute})
  }
  for(const a of assignments){
    check(signal)
    const j=input.jobs.find(j=>j.id===a.job)!,d=input.devices.find(d=>d.id===a.device)!
    requireAccess(d.memoryMiB>=j.memoryMiB&&a.startMinute>=j.arrivalMinute&&a.endMinute-a.startMinute===j.durationMinutes&&a.endMinute<=(j.deadlineMinute??input.horizonMinutes),'capacity_invariant',500)
    requireAccess(!assignments.some(b=>b.job!==a.job&&b.device===a.device&&a.startMinute<b.endMinute&&b.startMinute<a.endMinute),'capacity_overlap',500)
  }
  requireAccess(spent<=input.budgetMilliCredits,'capacity_budget_invariant',500)
  return {simulation:true,assignments,rejected,spentMilliCredits:spent,remainingMilliCredits:input.budgetMilliCredits-spent,devices:input.devices.map(d=>({id:d.id,busyMinutes:worked.get(d.id)!,utilizationRatio:worked.get(d.id)!/input.horizonMinutes})),limitations:'FIFO synthetic one-device exclusive allocation model; deterministic heuristic, not globally optimal. Declared cost credits are not measured prices; no GPU execution, provisioning, actual workload predictions or external charges.'}
}

const exampleMigration={
  syntheticFixture:true as const,
  source:[{name:'widgets',primaryKey:'id',columns:[{name:'id',type:'integer' as const},{name:'label',type:'text' as const}]}],
  target:[{name:'widgets',primaryKey:'id',columns:[{name:'id',type:'integer' as const},{name:'title',type:'text' as const},{name:'active',type:'boolean' as const}]}],
  rows:[{table:'widgets',fields:[{name:'id',value:1},{name:'label',value:'Sample'}]}],
  mapping:[{table:'widgets',targetColumn:'id',sourceColumn:'id'},{table:'widgets',targetColumn:'title',sourceColumn:'label'},{table:'widgets',targetColumn:'active',defaultValue:true}]
}

export const engineeringTools={
  formalModel:tool('Finite authorization model verification',[155],modelSchema,{budget:2},modelCheck),
  dependencyRisk:tool('Dependency graph and supplied advisory analysis',[60,90,97],dependencySchema,{components:[{id:'app',name:'fixture-app',version:'2.0'},{id:'lib',name:'fixture-lib',version:'1.0'}],dependencies:[{from:'app',to:'lib'}],advisories:[{id:'fixture-1',name:'fixture-lib',version:'1.0',severity:'high'}]},dependencyRisk),
  migrationDryRun:tool('Synthetic data schema conversion and integrity check',[124,175,176],migrationSchema,exampleMigration,migrationDryRun),
  cacheReplay:tool('Tenant-keyed cache / outage replay',[108,109],cacheSchema,{capacity:2,events:[{op:'set',tenant:'alpha',key:'sample',timeMs:0,ttlMs:20},{op:'get',tenant:'beta',key:'sample',timeMs:1},{op:'get',tenant:'alpha',key:'sample',timeMs:2},{op:'outage',timeMs:3},{op:'get',tenant:'alpha',key:'sample',timeMs:4}]},cacheReplay),
  slaAnalysis:tool('Service-level observation analysis',[88,177],slaSchema,{targetBps:9900,latencyThresholdMs:250,observations:[{success:true,latencyMs:100},{success:true,latencyMs:110},{success:false,latencyMs:300}]},analyzeSla),
  algorithmBenchmark:tool('Measured local search algorithm comparison',[151],benchmarkSchema,{seed:7,size:256,queries:32,trials:3},benchmarkAlgorithms),
  capacityPlanning:tool('Synthetic accelerator workload capacity planning',[111,112],capacitySchema,{syntheticFixture:true,horizonMinutes:60,budgetMilliCredits:500,devices:[{id:'fixture-gpu',memoryMiB:8192,costMilliCreditsPerMinute:10}],jobs:[{id:'sample-1',arrivalMinute:0,durationMinutes:15,memoryMiB:4096},{id:'sample-2',arrivalMinute:5,durationMinutes:20,memoryMiB:8192}]},capacityPlanning)
}
