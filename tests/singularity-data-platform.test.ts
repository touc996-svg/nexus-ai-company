import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dataPlatformTools as t} from '../backend/singularity-data-platform.ts'
test('ETL computes known group sums and stable input lineage, rejects cycles',()=>{
 const r=t.dataPipeline.execute(t.dataPipeline.example)
 const rows=r.table.rows.map(x=>x.values);assert.deepEqual(rows.map(x=>x.totals).sort(),[20,8].sort())
 const input=structuredClone(t.dataPipeline.example);input.sources[0].rows.reverse()
 assert.equal(t.dataPipeline.execute(input).outputDigest,r.outputDigest)
 input.steps[0].input='summary';assert.throws(()=>t.dataPipeline.execute(input),/pipeline_cycle/)
})
test('feature manifest uses training-only statistics and separate unknown category encoding',()=>{
 const r=t.featureParity.execute(t.featureParity.example)
 assert.equal((r.manifest[0] as any).mean,2);assert.equal((r.manifest[0] as any).scale,1)
 assert.equal(r.serving[0].vector[0],3);assert.ok(r.serving[0].unknown.includes('category'))
 assert.throws(()=>t.featureParity.execute({...t.featureParity.example,expectedManifestDigest:'0'.repeat(64)}),/manifest/)
})
test('int8 compression verifies bytes and independently bounded score error on same holdout',()=>{
 const r=t.modelCompression.execute(t.modelCompression.example)
 assert.equal(Buffer.from(r.packedWeightsBase64,'base64').length,3)
 assert.equal(r.holdout.originalAccuracy,1);assert.equal(r.holdout.compressedAccuracy,1);assert.ok(r.holdout.maxAbsoluteScoreError<.05)
})
test('linear attribution reconstructs supplied score and flags inconsistent expected score',()=>{
 const r=t.scoreAttribution.execute(t.scoreAttribution.example);assert.equal(r.reconstructedScore,4);assert.equal(r.consistent,true)
 assert.equal(t.scoreAttribution.execute({...t.scoreAttribution.example,expectedScore:5}).consistent,false)
})
test('synthetic response privacy experiment is reproducible and explicitly not a real private release',()=>{
 const r=t.privacyExperiment.execute(t.privacyExperiment.example)
 assert.ok(Math.abs(r.idealMechanism.maxSingleBitLikelihoodRatio-Math.E)<1e-10)
 assert.deepEqual(r,t.privacyExperiment.execute(t.privacyExperiment.example));assert.match(r.limitations,/NOT a private release/)
})
test('document actions have exact source citations and require consent',()=>{
 const r=t.documentActions.execute(t.documentActions.example)
 assert.equal(r.decisions.length,1);assert.equal(r.actions.length,1);assert.equal(r.unmatched.length,1)
 assert.throws(()=>t.documentActions.execute({...t.documentActions.example,consent:false}),/singularity_invalid_parameters/)
})
test('weighted learning rubric independently computes 40 percent and remediation',()=>{
 const r=t.learningAssessment.execute(t.learningAssessment.example)
 assert.equal(r.scoreBps,4000);assert.equal(r.earned,2);assert.equal(r.possible,5);assert.equal(r.nextTopics.length,1)
})
test('data platform rejects cancellation and extra keys',()=>{
 const c=new AbortController();c.abort()
 for(const x of Object.values(t)){assert.throws(()=>x.execute(x.example,c.signal),/cancelled/);assert.throws(()=>x.execute({...x.example,unexpected:true}),/singularity_invalid_parameters/)}
})
