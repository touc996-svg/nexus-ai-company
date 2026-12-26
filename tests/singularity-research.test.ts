import {test} from 'node:test'
import assert from 'node:assert/strict'
import {researchTools} from '../backend/singularity-research.ts'

const run=(name:keyof typeof researchTools,input?:unknown,signal?:AbortSignal)=>researchTools[name].execute(input??researchTools[name].example,signal) as any

test('binary fairness reports denominators, confusion, Wilson uncertainty and undefined rates accurately',()=>{
 const data={rows:[
  {id:'a1',group:'A',label:1,score:.9},{id:'a2',group:'A',label:0,score:.1},
  {id:'b1',group:'B',label:1,score:.1},{id:'b2',group:'B',label:0,score:.9},
  {id:'c1',group:'C',label:0,score:.1}
 ],threshold:.5,referenceGroup:'A',minimumSample:10}
 const result=run('binaryFairness',data),[a,b,c]=result.groups
 assert.deepEqual([a.tp,a.fp,a.tn,a.fn],[1,0,1,0])
 assert.deepEqual([b.tp,b.fp,b.tn,b.fn],[0,1,0,1])
 assert.deepEqual(a.truePositive,{numerator:1,denominator:1,value:1,interval95:{lower:.206549,upper:1}})
 assert.equal(b.truePositiveDifference,-1);assert.equal(b.falsePositiveDifference,1)
 assert.equal(c.truePositive.denominator,0);assert.equal(c.truePositive.value,null);assert.equal(c.truePositive.interval95,null)
 assert.ok(result.groups.every((g:any)=>g.uncertain))
 assert.throws(()=>run('binaryFairness',{...data,referenceGroup:'missing'}),/invalid_reference_groups/)
 assert.throws(()=>run('binaryFairness',{...data,rows:[...data.rows,data.rows[0]]}),/duplicate_case/)
})

test('paired benchmark records exact disagreement test and calibrated scores for common fixtures',()=>{
 const payload={cases:[{id:'1',label:1,baseline:.4,candidate:.9},{id:'2',label:0,baseline:.7,candidate:.1},{id:'3',label:1,baseline:.8,candidate:.8}],baselineVersion:'v1',candidateVersion:'v2',datasetVersion:'d1',threshold:.5}
 const result=run('benchmarkComparison',payload)
 assert.equal(result.paired.baselineOnly,0);assert.equal(result.paired.candidateOnly,2);assert.equal(result.paired.exactMcNemarPValue,.5)
 assert.equal(result.candidate.accuracy.value,1);assert.equal(result.candidate.brier,.02)
 assert.equal(result.candidate.expectedCalibrationError,.133333)
 const reordered=run('benchmarkComparison',{...payload,cases:[...payload.cases].reverse()})
 assert.deepEqual(reordered,result)
 assert.throws(()=>run('benchmarkComparison',{...payload,candidateVersion:'v1'}),/same_model_version/)
})

test('dataset splitting links duplicate features across groups and rejects conflicting labels',()=>{
 const data={rows:[
  {id:'a',group:'A',features:[1],label:1},{id:'b',group:'B',features:[1],label:1},
  {id:'c',group:'B',features:[2],label:0},{id:'d',group:'C',features:[3],label:1},
  {id:'e',group:'D',features:[4],label:0},{id:'f',group:'D',features:[5],label:0}
 ],seed:23,holdoutFraction:.4}
 const result=run('datasetSplit',data)
 const train=result.train.rows.map((r:any)=>r.id),test=result.holdout.rows.map((r:any)=>r.id)
 assert.equal(result.train.count+result.holdout.count,5)
 assert.deepEqual(result.duplicateLineage,[{duplicate:'b',retained:'a'}])
 assert.equal(train.includes('a'),train.includes('c'));assert.equal(test.includes('a'),test.includes('c'))
 assert.equal(train.includes('e'),train.includes('f'))
 assert.ok(train.every((r:string)=>!test.includes(r)))
 assert.deepEqual(run('datasetSplit',{...data,rows:[...data.rows].reverse()}),result)
 const bad={...data,rows:data.rows.map(r=>r.id==='b'?{...r,label:0}:r)}
 assert.throws(()=>run('datasetSplit',bad),/conflicting_duplicate_labels/)
 assert.throws(()=>run('datasetSplit',{...data,rows:data.rows.map(r=>({...r,group:'same'}))}),/insufficient_independent_groups/)
})

test('retrieval evaluation calculates independently labeled BM25 and vector ranking scores; rejects unknown IDs or dimensions',()=>{
 const result=run('retrievalEvaluation')
 assert.deepEqual(result.lexical,{recall:1,precision:1,mrr:1})
 assert.deepEqual(result.vector,{recall:1,precision:1,mrr:1})
 assert.deepEqual(result.details[0].vector.ranking,['a','c'])
 const example=researchTools.retrievalEvaluation.example
 assert.throws(()=>run('retrievalEvaluation',{...example,queries:[{...example.queries[0],relevant:['missing']}]}),/unknown_relevant_document/)
 assert.throws(()=>run('retrievalEvaluation',{...example,queries:[{...example.queries[0],vector:[1,0,0]}]}),/invalid_vector_shape_or_norm/)
 assert.throws(()=>run('retrievalEvaluation',{...example,queries:[{...example.queries[0],vector:[0,0]}]}),/invalid_vector_shape_or_norm/)
})

test('structured evidence reports conflicts, expiry, unsupported claims and incompatible facts without inventing provenance',()=>{
 const facts=[{source:'S1',subject:'A',predicate:'cost',value:10,validFrom:0,validTo:null},{source:'S2',subject:'A',predicate:'cost',value:20,validFrom:0,validTo:null},{source:'S3',subject:'A',predicate:'cost',value:10,validFrom:0,validTo:10},{source:'S4',subject:'A',predicate:'cost',value:'10',validFrom:0,validTo:null}]
 const c={subject:'A',predicate:'cost',operator:'eq',value:10}
 const result=run('evidenceVerify',{asOf:10,facts,claims:[{...c,id:'conflict',sources:['S1','S2']},{...c,id:'partial',sources:['S1','S3','S4']},{...c,id:'unsupported',sources:['S3']},{...c,id:'contradicted',sources:['S2']},{...c,id:'uncited',sources:[]},{...c,id:'supported',sources:['S1']}]})
 assert.deepEqual(result.results.map((r:any)=>r.status),['conflicting','partial_support','unsupported','contradicted','unsupported','supported'])
 assert.deepEqual(result.results[1].missingCurrentSources,['S3']);assert.deepEqual(result.results[1].incompatibleSources,['S4'])
 assert.throws(()=>run('evidenceVerify',{asOf:10,facts:[{...facts[0],validTo:0}],claims:[{...c,id:'c',sources:['S1']}]}),/invalid_validity_interval/)
})

test('temporal graph queries half-open validity, shortest paths and bounded cycles; ambiguous versions rejected',()=>{
 const example=researchTools.temporalGraph.example
 const before=run('temporalGraph',example)
 assert.equal(before.targetReachable,true);assert.deepEqual(before.shortestEdgePath,['e1','e2'])
 const after=run('temporalGraph',{...example,asOf:20})
 assert.equal(after.targetReachable,false);assert.deepEqual(after.nodes.map((n:any)=>n.id),['a','c'])
 assert.equal(run('temporalGraph',{...example,maxDepth:1}).targetReachable,false)
 const cycle={id:'e3',from:'d',to:'a',relation:'owns',source:'cycle',validFrom:0,validTo:null}
 assert.equal(run('temporalGraph',{...example,edges:[...example.edges,cycle]}).nodes.length,3)
 assert.throws(()=>run('temporalGraph',{...example,edges:[...example.edges,{...example.edges[1],validFrom:10}]}),/overlapping_edge_versions/)
})

test('discrete Bayesian update normalizes tiny likelihoods in log space and rejects impossible or malformed evidence',()=>{
 const standard=run('bayesianInference')
 assert.ok(Math.abs(standard.posterior.find((p:any)=>p.hypothesis==='A').posterior-9/13)<1e-12)
 assert.ok(Math.abs(standard.posteriorSum-1)<1e-12)
 const hypotheses=[{id:'A',prior:.5},{id:'B',prior:.5}]
 const observations=Array.from({length:40},(_,i)=>({id:'e'+i,likelihoods:[{hypothesis:'A',probability:1e-100},{hypothesis:'B',probability:2e-100}]}))
 const tiny=run('bayesianInference',{hypotheses,observations})
 assert.ok(Math.abs(tiny.posteriorSum-1)<1e-12);assert.ok(tiny.posterior[0].posterior>.999999)
 assert.throws(()=>run('bayesianInference',{hypotheses,observations:[{id:'e',likelihoods:[{hypothesis:'A',probability:0},{hypothesis:'B',probability:0}]}]}),/impossible_observations/)
 assert.throws(()=>run('bayesianInference',{hypotheses:[{id:'A',prior:.2},{id:'B',prior:.2}],observations}),/priors_must_sum_to_one/)
})

test('synthetic training runs reproducibly, reduces training loss, reports untouched holdout and baseline metrics',()=>{
 const example=researchTools.syntheticTraining.example
 const a=run('syntheticTraining',example),b=run('syntheticTraining',example)
 assert.deepEqual(a,b)
 assert.ok(a.finalTrainLogLoss<a.initialTrainLogLoss)
 assert.equal(a.holdoutSize+a.trainSize,example.samples)
 assert.notEqual(a.trainHash,a.holdoutHash)
 assert.equal(a.holdout.candidate.size,a.holdoutSize)
 assert.ok(a.holdout.candidate.accuracy.value>a.holdout.baseline.accuracy.value)
 assert.notEqual(run('syntheticTraining',{...example,seed:99}).dataHash,a.dataHash)
 assert.throws(()=>run('syntheticTraining',{...example,samples:401}))
})

test('research tools parse strict inputs and honor pre-aborted cancellation for every operation',()=>{
 const controller=new AbortController();controller.abort()
 for(const [name,t] of Object.entries(researchTools)){
  assert.throws(()=>t.execute({...t.example,unexpected:true}),name)
  assert.throws(()=>t.execute(t.example,controller.signal),/analysis_cancelled/,name)
  assert.doesNotThrow(()=>t.execute(t.example),name)
 }
})

test('tabular Q-learning learns a reproducible policy and evaluates distinct held-out starting conditions',()=>{
 const example=researchTools.reinforcementLab.example,r=run('reinforcementLab')
 assert.deepEqual(r,run('reinforcementLab'))
 assert.equal(r.holdout.candidate.successes,r.holdout.candidate.episodes)
 assert.equal(r.holdout.candidate.episodes,2)
 assert.ok(r.holdout.candidate.meanSteps<r.holdout.randomBaseline.meanSteps)
 assert.ok(r.lastTrainingEpisodes.meanReward>r.firstTrainingEpisodes.meanReward)
 assert.throws(()=>run('reinforcementLab',{...example,testStarts:[example.trainStarts[0]]}),/overlapping_or_duplicate_starts/)
 assert.throws(()=>run('reinforcementLab',{...example,walls:[...example.walls,{x:3,y:2},{x:2,y:3}]}),/unreachable_start/)
})

test('offline expert router learns domain assignments from training only and rejects overlapping case IDs',()=>{
 const example=researchTools.expertRouting.example,r=run('expertRouting')
 assert.equal(r.router.accuracy,1);assert.equal(r.singleExpert.accuracy,.5)
 assert.deepEqual(r.distribution,[{expert:'finance',cases:1},{expert:'science',cases:1}])
 assert.deepEqual(r.detail.map((d:any)=>d.baselineCorrect),[true,false])
 assert.throws(()=>run('expertRouting',{...example,holdout:[example.train[0]]}),/overlapping_or_duplicate_cases/)
 const unknown=run('expertRouting',{...example,holdout:[{...example.holdout[0],domain:'unknown'}]})
 assert.equal(unknown.unseenDomainCount,1);assert.equal(unknown.detail[0].selectedExpert,'finance')
})

test('ordered anomaly replay detects changes against prior-only windows, deduplicates retry events, and rejects conflicts',()=>{
 const example=researchTools.streamingAnomaly.example,r=run('streamingAnomaly')
 assert.deepEqual([r.confusion.tp,r.confusion.fp,r.confusion.tn,r.confusion.fn],[1,0,6,0])
 assert.deepEqual(r.episodes,[{start:7,delay:0}]);assert.equal(r.alerts[0].id,'e7')
 const duplicate=run('streamingAnomaly',{...example,events:[...example.events,example.events[7]]})
 assert.equal(duplicate.duplicates,1);assert.deepEqual(duplicate.confusion,r.confusion)
 assert.throws(()=>run('streamingAnomaly',{...example,events:[...example.events,{...example.events[7],value:99}]}),/conflicting_event_retry/)
 assert.throws(()=>run('streamingAnomaly',{...example,events:[...example.events,{...example.events[7],id:'late'}]}),/out_of_order_event/)
})
