import assert from 'node:assert/strict'
import {test} from 'node:test'
import {analyticsTools as t} from '../backend/singularity-analytics.ts'

test('all analytics tools expose executable bounded strict examples and JSON-safe results',()=>{
 for(const [name,tool] of Object.entries(t)){
  assert.ok(tool.capabilityIds.length,name)
  const result=tool.execute(tool.example)
  assert.ok(JSON.stringify(result).includes('limitations'),name)
  assert.throws(()=>tool.execute({...tool.example,unapprovedEffect:true}),name)
  const abort=new AbortController();abort.abort()
  assert.throws(()=>tool.execute(tool.example,abort.signal),/cancelled/,name)
 }
})
test('revenue reconciliation distinguishes short billing from unpaid receivables and overpayments exactly',()=>{
 const x=t.revenue_reconciliation.execute({currency:'USD',lines:[
  {id:'a',usageUnits:3,unitPriceCents:1250,billedCents:3000,receivedCents:2500},
  {id:'b',usageUnits:4,unitPriceCents:500,billedCents:2500,receivedCents:3000},
 ]})
 assert.deepEqual(x.totals,{expectedCents:'5750',billedCents:'5500',receivedCents:'5500',underbillingCents:'750',overbillingCents:'500',unpaidCents:'500',overpaymentCents:'500'})
 assert.deepEqual(x.flags,['a','b'])
 assert.throws(()=>t.revenue_reconciliation.execute({currency:'USD',lines:[t.revenue_reconciliation.example.lines[0],t.revenue_reconciliation.example.lines[0]]}),/duplicate_id/)
 const large={id:'big',usageUnits:1_000_000,unitPriceCents:1_000_000_000,billedCents:0,receivedCents:0}
 assert.equal(t.revenue_reconciliation.execute({currency:'USD',lines:Array.from({length:20},(_,i)=>({...large,id:'l'+i}))}).totals.expectedCents,'20000000000000000')
})
test('price policies enforce uniform price, capacity, segment service and compare exact margin with baseline',()=>{
 const x=t.pricing_comparison.execute({...t.pricing_comparison.example,policies:[
  ...t.pricing_comparison.example.policies,
  {id:'too-high',uniformPriceCents:1600,demand:[{segmentId:'A',units:80},{segmentId:'B',units:10}]},
  {id:'ration',uniformPriceCents:1300,demand:[{segmentId:'A',units:95},{segmentId:'B',units:5}]},
  {id:'capacity',uniformPriceCents:1300,demand:[{segmentId:'A',units:80},{segmentId:'B',units:30}]},
 ]})
 assert.equal(x.bestFeasiblePolicy,'alternative')
 assert.equal(x.contributionDeltaCents,'3500') // 25*800+20*700 - (30*600+25*500)
 assert.deepEqual(x.policies.find(p=>p.id==='too-high')?.rejected,['price_bounds'])
 assert.deepEqual(x.policies.find(p=>p.id==='ration')?.rejected,['minimum_service:B'])
 assert.deepEqual(x.policies.find(p=>p.id==='capacity')?.rejected,['capacity'])
})
test('exact allocation beats greedy and matches independent exhaustive reference under both constraints',()=>{
 const data=t.project_allocation.example
 const x=t.project_allocation.execute(data)
 const feasible=[[],[0],[1],[2],[0,1],[0,2],[1,2],[0,1,2]].map(indices=>indices.map(i=>data.projects[i])).filter(ps=>ps.reduce((n,p)=>n+p.cost,0)<=data.budget&&ps.reduce((n,p)=>n+p.risk,0)<=data.riskCapacity)
 assert.equal(x.objective,Math.max(...feasible.map(ps=>ps.reduce((n,p)=>n+p.scenarioValue,0))))
 assert.deepEqual(x.selected,['b','c'])
 assert.equal(x.enumeratedSubsets,8)
 assert.ok(x.cost<=data.budget&&x.risk<=data.riskCapacity)
})
test('inventory rolling holdout cannot look ahead and computes quantity recommendation',()=>{
 const data={...t.inventory_review.example,dailyDemand:Array(14).fill(10)}
 const x=t.inventory_review.execute(data)
 assert.equal(x.rolling7MAE,'0.0000');assert.equal(x.naiveMAE,'0.0000')
 assert.equal(x.reorderPoint,35);assert.equal(x.inventoryPosition,11);assert.equal(x.reorderSuggested,64)
 const drift=t.inventory_review.execute({...data,dailyDemand:[...Array(7).fill(2),...Array(7).fill(9)]})
 assert.equal(drift.holdout[0].rolling7,'2.0000');assert.equal(drift.holdout[0].actual,9)
 assert.throws(()=>t.inventory_review.execute({...data,targetDays:1}),/target_shorter_than_lead/)
})
test('routing finds optimum, honors time windows and capacity, and identifies infeasible route',()=>{
 const data={...t.shipment_route.example,travelMinutes:[[0,20,5],[5,0,20],[20,5,0]]}
 const x=t.shipment_route.execute(data)
 assert.equal(x.baseline?.drivingMinutes,60);assert.equal(x.optimal?.drivingMinutes,15)
 assert.deepEqual(x.optimal?.visits.map(v=>v.id),['B','A']);assert.equal(x.optimal?.visits[0].serviceStart,20)
 assert.equal(x.optimal?.returnMinute,40);assert.equal(x.drivingSavingsMinutes,45);assert.equal(x.enumerated,2)
 assert.equal(t.shipment_route.execute({...data,capacity:1}).feasible,false)
 assert.equal(t.shipment_route.execute({...data,shiftEnd:4}).optimal,null)
 assert.throws(()=>t.shipment_route.execute({...data,travelMinutes:[[0,1],[1,0]]}),/invalid_travel_matrix/)
})
test('quote review ranks only eligible terms, creates an inert human-review draft',()=>{
 const x=t.procurement_review.execute(t.procurement_review.example)
 assert.deepEqual(x.reviewDraft,{quoteId:'vendor-a',requestedUnits:20,totalCents:'11000',status:'human_review_required'})
 assert.equal(x.ranked[0].id,'vendor-b');assert.equal(x.ranked[0].eligible,false)
 assert.equal(t.procurement_review.execute({...t.procurement_review.example,maxLeadDays:0}).reviewDraft,null)
})
test('sensor anomaly threshold uses only earlier clean samples and measures held-out classification',()=>{
 const x=t.sensor_anomaly.execute(t.sensor_anomaly.example)
 assert.equal(x.center,1);assert.equal(x.threshold,1)
 assert.deepEqual(x.metrics,{truePositive:1,falsePositive:0,falseNegative:0,trueNegative:2,precisionPercent:'100.00',recallPercent:'100.00',falsePositiveRatePercent:'0.00'})
 assert.equal(x.firstAlertAt,'2026-01-01T00:06:00Z')
 const mislabeled=t.sensor_anomaly.execute({...t.sensor_anomaly.example,samples:t.sensor_anomaly.example.samples.map(s=>({...s,fault:false}))})
 assert.equal(mislabeled.threshold,x.threshold);assert.equal(mislabeled.metrics.falsePositive,1);assert.equal(mislabeled.metrics.recallPercent,null)
 assert.throws(()=>t.sensor_anomaly.execute({...t.sensor_anomaly.example,samples:[...t.sensor_anomaly.example.samples].reverse()}))
})
test('emissions ledger multiplies exact quantity and factor, discloses incomplete coverage and rejects duplicate IDs',()=>{
 const data=t.sustainability_ledger.example
 const x=t.sustainability_ledger.execute(data)
 assert.equal(x.knownSubtotalKgCO2e,'30.125000')
 assert.equal(x.knownByScopeKgCO2e['2'],'30.125000')
 assert.deepEqual(x.unresolved,[{id:'fuel-1',reason:'missing_factor'}]);assert.equal(x.complete,false)
 const badUnit=t.sustainability_ledger.execute({...data,activities:[{...data.activities[0],unit:'MWh'}]})
 assert.equal(badUnit.complete,false);assert.equal(badUnit.unresolved[0].reason,'unit_mismatch')
})
test('SLI treats successful slow requests as bad; missing requests are unknown; duplicate and out-of-window denied',()=>{
 const data=t.sla_review.example
 const x=t.sla_review.execute(data)
 assert.equal(x.successPercent,'100.00');assert.equal(x.sliPercent,'50.00');assert.equal(x.errorBudgetRemainingBad,-1)
 assert.equal(x.state,'breached');assert.equal(x.reviewRequired,true)
 assert.equal(t.sla_review.execute({...data,events:[]}).state,'unknown')
 assert.throws(()=>t.sla_review.execute({...data,events:[data.events[0],data.events[0]]}),/duplicate_id/)
 assert.throws(()=>t.sla_review.execute({...data,events:[{...data.events[0],at:data.windowEnd}]}),/event_outside_window/)
})
test('cohort uses fixed denominator and marks incomplete weeks unknown; duplicate weeks refused',()=>{
 const data=t.cohort_retention.example
 const x=t.cohort_retention.execute(data)
 assert.equal(x.weeks[0].activePercent,'66.67');assert.equal(x.weeks[1].active,2);assert.equal(x.weeks[2].activePercent,null)
 assert.throws(()=>t.cohort_retention.execute({...data,members:[{id:'x',activeWeeks:[0,0]}]}),/invalid_activity_week/)
})
test('binary probability calibration computes independent Brier score and coverage bins',()=>{
 const x=t.probability_calibration.execute(t.probability_calibration.example)
 assert.equal(x.brierScore,'0.03750000');assert.equal(x.baselineBrierScore,'0.25000000')
 assert.equal(x.bins.reduce((a,b)=>a+b.samples,0),4)
 assert.equal(x.bins[9].meanProbabilityPercent,'90.0000')
 assert.equal(x.bins[9].observedPositivePercent,'100.00')
})
test('critical path detects true precedence bottleneck, slack and cycles',()=>{
 const data=t.project_critical_path.example
 const x=t.project_critical_path.execute(data)
 assert.equal(x.makespan,35);assert.equal(x.deadlineFeasible,true)
 assert.deepEqual(x.criticalTasks,['design','build','test'])
 assert.equal(x.timeline.find(t=>t.id==='docs')?.totalSlack,15)
 assert.equal(t.project_critical_path.execute({...data,deadline:34}).deadlineFeasible,false)
 assert.throws(()=>t.project_critical_path.execute({...data,tasks:[{id:'x',duration:1,dependsOn:['y']},{id:'y',duration:1,dependsOn:['x']}]}),/dependency_cycle/)
})
test('counterparty contagion computes bounded simultaneous default waves and no duplicate exposure loss',()=>{
 const data=t.financial_contagion.example
 const x=t.financial_contagion.execute(data)
 assert.deepEqual(x.rounds.map(r=>r.defaulted),[['a'],['b'],['c']])
 assert.equal(x.rounds[0].creditLosses[0].lossCents,'70.0000')
 assert.equal(x.entities.find(e=>e.id==='c')?.lossCents,'37.5000')
 assert.equal(x.totalDefaulted,3)
 const noShock=t.financial_contagion.execute({...data,entities:data.entities.map(e=>({...e,shockLossCents:0}))})
 assert.equal(noShock.totalDefaulted,0);assert.deepEqual(noShock.rounds,[])
 assert.throws(()=>t.financial_contagion.execute({...data,exposures:[data.exposures[0],data.exposures[0]]}),/duplicate_id/)
})
test('fraud-rule fixture uses chronological prior evidence, reports false positives and not confirmed fraud',()=>{
 const data=t.fraud_review.example
 const x=t.fraud_review.execute({...data,transactions:[...data.transactions].reverse()})
 assert.deepEqual(x.rows[1].supportingPriorIds,['t1'])
 assert.deepEqual(x.rows[1].flags,['repeat_account_merchant_amount'])
 assert.equal(x.rows[0].reviewRequired,false)
 assert.deepEqual(x.rows[2].flags,['high_amount'])
 assert.deepEqual(x.metrics,{truePositive:1,falsePositive:1,falseNegative:0,trueNegative:1,precisionPercent:'50.00',recallPercent:'100.00',falsePositiveRatePercent:'50.00'})
 const relabeled=t.fraud_review.execute({...data,transactions:data.transactions.map(e=>({...e,declaredFraud:true}))})
 assert.deepEqual(relabeled.rows.map(r=>r.flags),x.rows.map(r=>r.flags))
 assert.equal(relabeled.metrics.falseNegative,1)
})
