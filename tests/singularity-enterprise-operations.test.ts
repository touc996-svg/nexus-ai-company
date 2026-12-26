import {test} from 'node:test'
import assert from 'node:assert/strict'
import {enterpriseOperationsTools as t} from '../backend/singularity-enterprise-operations.ts'
test('paired randomization enumerates all eight assignments and computes exact two-sided p',()=>{
 const r=t.matched_pair_randomization.execute(t.matched_pair_randomization.example)
 assert.equal(r.meanPairedEffect,'2.000000');assert.equal(r.exactTwoSidedRandomizationP.assignments,8);assert.equal(Number(r.exactTwoSidedRandomizationP.pValue),.25)
})
test('queue counterfactual calculates identical workload with lower wait for two workers',()=>{
 const r=t.controlled_queue_counterfactual.execute(t.controlled_queue_counterfactual.example)
 assert.equal(r.outcomes[0].predictedTotalWaitMinutes,31);assert.equal(r.outcomes[1].predictedTotalWaitMinutes,9)
 assert.equal(r.outcomes[1].versusBaseline.totalWaitMinutes,-22)
})
test('negotiation excludes out-of-reservation offer; no binding acceptance',()=>{
 const r=t.negotiation_review.execute(t.negotiation_review.example)
 assert.equal(r.offers.find(x=>x.id==='outside')?.eligible,false); assert.ok(!r.feasibleParetoOfferIds.includes('outside'));assert.equal(r.status,'human_review_required')
})
test('continuity replay measures verified recovery and recovery point, not declared recovery alone',()=>{
 const r=t.continuity_tabletop.execute(t.continuity_tabletop.example)
 assert.equal(r.services[0].rtoMinute,45);assert.equal(r.services[0].rpoMinute,3)
 const input=structuredClone(t.continuity_tabletop.example);input.events=input.events.filter(e=>e.phase!=='verify')
 const missing=t.continuity_tabletop.execute(input);assert.equal(missing.services[0].rtoMet,null)
})
test('collective review does not round 2/3 up to 66.67 percent support threshold',()=>{
 const r=t.collective_review.execute(t.collective_review.example)
 assert.equal(r.thresholdMet,false);assert.equal(r.reviewCandidate,null);assert.equal(r.dissent.length,3)
})
test('opportunity ranking gates unsupported evidence and calculates supplied-label precision',()=>{
 const r=t.opportunity_ranking.execute(t.opportunity_ranking.example)
 assert.equal(r.ranking[0].rank,6500);assert.equal(r.ranking[1].eligible,false);assert.equal(r.metrics.truePositive,1);assert.equal(r.metrics.trueNegative,1)
})
test('enterprise operations reject cancellation and extra schema fields',()=>{
 const c=new AbortController();c.abort()
 for(const x of Object.values(t)){assert.throws(()=>x.execute(x.example,c.signal),/cancelled/);assert.throws(()=>x.execute({...x.example,unexpected:true}))}
})
