import {test} from 'node:test'
import assert from 'node:assert/strict'
import {governanceTools as tools} from '../backend/singularity-governance.ts'
test('receipt chains detect digest edits and broken links relative to the supplied anchor',()=>{
 const fixture=tools.receipt_chain.example
 assert.equal(tools.receipt_chain.execute(fixture).verified,true)
 const modified={...fixture,receipts:[{...fixture.receipts[0],decisionDigest:'f'.repeat(64)}]}
 assert.equal(tools.receipt_chain.execute(modified).verified,false)
 assert.equal(tools.receipt_chain.execute({...fixture,anchor:'a'.repeat(64)}).verified,false)
})
test('obligations respect UTC dates, lateness, invalid dates and future completion',()=>{
 const fixture=tools.obligation_calendar.example
 assert.equal(tools.obligation_calendar.execute(fixture).upcoming,1)
 assert.equal(tools.obligation_calendar.execute({...fixture,asOf:'2027-01-01'}).overdue,1)
 assert.throws(()=>tools.obligation_calendar.execute({...fixture,asOf:'2026-02-30'}))
 assert.throws(()=>tools.obligation_calendar.execute({...fixture,obligations:[{...fixture.obligations[0],completed:'2027-01-01'}]}),/future_completion/)
})
test('retention flags overdue review but preserves hold, does not delete',()=>{
 const r=tools.retention_review.execute(tools.retention_review.example)
 assert.equal(r.eligibleForReview,1);assert.equal(r.held,1);assert.deepEqual(r.items.map(x=>x.disposition),['eligible_for_human_review','hold_no_action'])
})
test('geospatial distances match approximate equator distance and reject invalid or unconsented coordinates',()=>{
 const fixture=tools.nearest_facility.example
 const r=tools.nearest_facility.execute(fixture);assert.ok(Math.abs(r.points[0].nearest.distanceKm-111.195)<.01);assert.equal(r.points[0].withinRadius.length,1)
 assert.throws(()=>tools.nearest_facility.execute({...fixture,consentedOrSynthetic:false}))
 assert.throws(()=>tools.nearest_facility.execute({...fixture,points:[{id:'bad',coordinate:{latitude:91,longitude:0}}]}))
})
test('workload review detects overlap and excess demand and rejects unknown assignees',()=>{
 const fixture=tools.workload_review.example,r=tools.workload_review.execute(fixture)
 assert.deepEqual(r.people[0].conflicts,[['review-1','review-2']]);assert.equal(r.people[0].assignedMinutes,80);assert.equal(r.people[0].overCapacity,true)
 assert.throws(()=>tools.workload_review.execute({...fixture,assignments:[{...fixture.assignments[0],assignee:'unknown'}]}),/invalid_assignment/)
 const c=new AbortController();c.abort();assert.throws(()=>tools.workload_review.execute(fixture,c.signal),/cancelled/)
})
