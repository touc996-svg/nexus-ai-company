import { test } from 'node:test'
import assert from 'node:assert/strict'
import { engineeringTools as tools } from '../backend/singularity-engineering.ts'

test('bounded authorization state model verifies legitimate transitions and finds concrete counterexamples for each injected defect',()=>{
  const good=tools.formalModel.execute({budget:2})
  assert.equal(good.verified,true)
  assert.ok(good.statesExplored>10)
  assert.equal(good.transitionsChecked,good.statesExplored*5)
  for(const [fault,violation,action] of [
    ['ignore_revocation','no execution after revocation or disable','revoke'],
    ['ignore_consumed_grant','one-shot grant consumed at most once','execute'],
    ['ignore_budget','execution count within budget','issue']
  ] as const){
    const r=tools.formalModel.execute({budget:fault==='ignore_consumed_grant'?2:1,fault})
    assert.equal(r.verified,false)
    assert.ok(r.violations?.includes(violation))
    assert.ok(r.counterexample?.includes(action))
    assert.equal(r.counterexample?.at(-1),'execute')
  }
})
test('supplied SBOM risk traverses transitive dependents, detects cycles and matches only exact advisory versions',()=>{
  const input={components:[
    {id:'app',name:'fixture-app',version:'1',digest:'f'.repeat(64)},
    {id:'bridge',name:'fixture-bridge',version:'1'},
    {id:'shared',name:'fixture-shared',version:'1'},
    {id:'fresh',name:'fixture-shared',version:'2'}
  ],dependencies:[{from:'app',to:'bridge'},{from:'bridge',to:'shared'},{from:'shared',to:'bridge'},{from:'app',to:'fresh'}],
  advisories:[{id:'adv',name:'fixture-shared',version:'1',severity:'critical'}]}
  const r=tools.dependencyRisk.execute(input)
  assert.deepEqual(r.matches,[{component:'shared',advisory:'adv',severity:'critical',affectedDependents:['app','bridge']}])
  assert.deepEqual(r.cyclicComponents,['bridge','shared'])
  assert.deepEqual(r.missingDigests,['bridge','fresh','shared'])
  assert.equal(r.manifestSha256,tools.dependencyRisk.execute({...input,components:[...input.components].reverse(),dependencies:[...input.dependencies].reverse()}).manifestSha256)
  assert.throws(()=>tools.dependencyRisk.execute({...input,dependencies:[{from:'app',to:'missing'}]}),/unknown_dependency_component/)
  assert.throws(()=>tools.dependencyRisk.execute({...input,components:[...input.components,input.components[0]]}),/duplicate_component/)
})
test('synthetic schema conversion preserves row identity, counts and deterministic digests with renamed/defaulted fields',()=>{
  const r=tools.migrationDryRun.execute(tools.migrationDryRun.example)
  assert.equal(r.valid,true)
  assert.deepEqual(r.manifest.changes,[{table:'widgets',removed:['label'],added:['title','active'],changed:[],beforeRows:1,afterRows:1}])
  assert.match(r.manifestSha256,/^[a-f0-9]{64}$/)
  assert.notEqual(r.manifest.sourceSha256,r.manifest.targetSha256)
  assert.deepEqual(r,tools.migrationDryRun.execute(tools.migrationDryRun.example))
  assert.throws(()=>tools.migrationDryRun.execute({...tools.migrationDryRun.example,mapping:tools.migrationDryRun.example.mapping.map(m=>m.targetColumn==='id'?{table:'widgets',targetColumn:'id',defaultValue:42}:m)}),/entity_identity_changed/)
  assert.throws(()=>tools.migrationDryRun.execute({...tools.migrationDryRun.example,syntheticFixture:false}),/invalid_engineering_input/)
})
test('schema conversion rejects duplicate primary keys, bad mapping and credential-looking columns',()=>{
  const valid=tools.migrationDryRun.example
  assert.throws(()=>tools.migrationDryRun.execute({...valid,rows:[...valid.rows,...valid.rows]}),/duplicate_primary_key/)
  assert.throws(()=>tools.migrationDryRun.execute({...valid,mapping:valid.mapping.slice(1)}),/missing_column_mapping/)
  assert.throws(()=>tools.migrationDryRun.execute({...valid,mapping:valid.mapping.map(m=>m.targetColumn==='active'?{table:'widgets',targetColumn:'active',defaultValue:'yes'}:m)}),/invalid_row_schema/)
  assert.throws(()=>tools.migrationDryRun.execute({...valid,source:[{...valid.source[0],columns:[...valid.source[0].columns,{name:'password',type:'text'}]}]}),/credential_field_not_allowed/)
})
test('schema dry run validates declared foreign keys both before and after conversion',()=>{
  const tables=[{name:'parents',primaryKey:'id',columns:[{name:'id',type:'integer'}]},{name:'children',primaryKey:'id',columns:[{name:'id',type:'integer'},{name:'parentId',type:'integer'}]}]
  const references=[{table:'children',column:'parentId',target:'parents'}]
  const rows=[{table:'parents',fields:[{name:'id',value:1}]},{table:'children',fields:[{name:'id',value:2},{name:'parentId',value:1}]}]
  const mapping=[{table:'parents',targetColumn:'id',sourceColumn:'id'},{table:'children',targetColumn:'id',sourceColumn:'id'},{table:'children',targetColumn:'parentId',sourceColumn:'parentId'}]
  const valid={syntheticFixture:true,source:tables,target:tables,sourceReferences:references,targetReferences:references,rows,mapping}
  const r=tools.migrationDryRun.execute(valid)
  assert.equal(r.manifest.sourceSha256,r.manifest.targetSha256)
  assert.throws(()=>tools.migrationDryRun.execute({...valid,mapping:[...mapping.slice(0,2),{table:'children',targetColumn:'parentId',defaultValue:9}]}),/referential_integrity_violation/)
  assert.throws(()=>tools.migrationDryRun.execute({...valid,rows:rows.slice(1)}),/referential_integrity_violation/)
})
test('tenant-scoped LRU cache replay separates identical keys, evicts LRU, expires TTL and fails closed during simulated outage',()=>{
  const r=tools.cacheReplay.execute({capacity:2,events:[
    {op:'set',timeMs:0,tenant:'a',key:'same',ttlMs:10},
    {op:'get',timeMs:1,tenant:'b',key:'same'},
    {op:'set',timeMs:2,tenant:'b',key:'same',ttlMs:10},
    {op:'get',timeMs:3,tenant:'a',key:'same'},
    {op:'set',timeMs:4,tenant:'a',key:'another',ttlMs:20},
    {op:'get',timeMs:5,tenant:'b',key:'same'},
    {op:'get',timeMs:10,tenant:'a',key:'same'},
    {op:'outage',timeMs:11},
    {op:'set',timeMs:12,tenant:'a',key:'same',ttlMs:10},
    {op:'get',timeMs:13,tenant:'a',key:'same'},
    {op:'restore',timeMs:14},
    {op:'get',timeMs:15,tenant:'a',key:'another'}
  ]})
  assert.equal(r.hits,1)
  assert.equal(r.misses,4)
  assert.equal(r.evictions,1)
  assert.equal(r.expirations,1)
  assert.equal(r.unavailable,2)
  assert.equal(r.entries,0)
  assert.throws(()=>tools.cacheReplay.execute({capacity:2,events:[{op:'restore',timeMs:3},{op:'outage',timeMs:2}]}),/event_time_order/)
})
test('service-level analysis derives exact threshold decision, p95 and burn rate from observations',()=>{
  const r=tools.slaAnalysis.execute({targetBps:9000,latencyThresholdMs:100,observations:Array.from({length:20},(_,i)=>({success:i<18,latencyMs:i*10}))})
  assert.equal(r.availabilityRatio,.9)
  assert.equal(r.availabilityBreached,false)
  assert.equal(r.p95Ms,180)
  assert.equal(r.latencyBreached,true)
  assert.deepEqual(r.errorBudget,{allowedRequests:2,remainingRequests:0,burnRatio:1})
  const perfect=tools.slaAnalysis.execute({targetBps:10000,latencyThresholdMs:1,observations:[{success:true,latencyMs:1}]})
  assert.equal(perfect.availabilityBreached,false)
  assert.equal(perfect.errorBudget.burnRatio,null)
})
test('measured algorithm comparison verifies search outputs and reproducible comparison counts across trials and seeds',()=>{
  for(const seed of [1,123,2147483647]){
    const input={seed,size:300,queries:50,trials:2}
    const a=tools.algorithmBenchmark.execute(input),b=tools.algorithmBenchmark.execute(input)
    assert.equal(a.resultsEqual,true)
    assert.equal(a.trials.length,4)
    assert.ok(a.trials.every(t=>t.comparisons>0&&Number.isFinite(t.elapsedMs)&&t.elapsedMs>=0))
    assert.equal(new Set(a.trials.map(t=>t.checksum)).size,1)
    assert.deepEqual(a.trials.map(t=>[t.checksum,t.comparisons]),b.trials.map(t=>[t.checksum,t.comparisons]))
  }
})
test('all engineering operations fail closed for unknown fields, pre-abort and resource bounds',()=>{
  const controller=new AbortController();controller.abort()
  for(const t of Object.values(tools)){
    assert.throws(()=>t.execute(t.example,controller.signal),/cancelled/)
    assert.throws(()=>t.execute({...t.example,arbitraryCommand:'do not execute'}),/invalid_engineering_input/)
  }
  assert.throws(()=>tools.algorithmBenchmark.execute({seed:1,size:1e9,queries:100}),/invalid_engineering_input/)
  assert.throws(()=>tools.cacheReplay.execute({capacity:1e6,events:[]}),/invalid_engineering_input/)
  assert.throws(()=>tools.formalModel.execute({budget:1000}),/invalid_engineering_input/)
})

test('synthetic accelerator scheduling respects memory, horizon, deadline, non-overlap and declared budget without allocating real resources',()=>{
  const input={syntheticFixture:true,horizonMinutes:30,budgetMilliCredits:100,devices:[
    {id:'small',memoryMiB:1024,costMilliCreditsPerMinute:2},{id:'large',memoryMiB:8192,costMilliCreditsPerMinute:3}
  ],jobs:[
    {id:'a',arrivalMinute:0,durationMinutes:10,memoryMiB:512},
    {id:'b',arrivalMinute:0,durationMinutes:10,memoryMiB:8192},
    {id:'c',arrivalMinute:1,durationMinutes:5,memoryMiB:8192,deadlineMinute:7},
    {id:'d',arrivalMinute:2,durationMinutes:5,memoryMiB:9000},
    {id:'e',arrivalMinute:10,durationMinutes:20,memoryMiB:8192},
    {id:'f',arrivalMinute:10,durationMinutes:10,memoryMiB:8192}
  ]}
  const r=tools.capacityPlanning.execute(input)
  assert.deepEqual(r.assignments.map(a=>[a.job,a.device,a.startMinute,a.endMinute]),[['a','small',0,10],['b','large',0,10],['f','large',10,20]])
  assert.deepEqual(r.rejected,[{job:'c',reason:'deadline_or_horizon'},{job:'d',reason:'insufficient_declared_memory'},{job:'e',reason:'declared_budget'}])
  assert.equal(r.spentMilliCredits,80)
  assert.equal(r.remainingMilliCredits,20)
  assert.equal(r.devices.find(d=>d.id==='large')?.utilizationRatio,20/30)
  assert.deepEqual(r,tools.capacityPlanning.execute(input))
  assert.throws(()=>tools.capacityPlanning.execute({...input,jobs:[...input.jobs,input.jobs[0]]}),/duplicate_capacity_job/)
  assert.throws(()=>tools.capacityPlanning.execute({...input,jobs:[{id:'outside',arrivalMinute:31,durationMinutes:1,memoryMiB:1}]}),/invalid_capacity_window/)
})
