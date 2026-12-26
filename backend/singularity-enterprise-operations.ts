/** Deterministic, bounded enterprise decision support. These are synthetic or
 * supplied-data computations; no production state, personnel, agreement,
 * transaction, customer record, queue or recovery system is changed. */
import {z} from 'zod'
import {requireAccess} from './db.ts'
import {Fraction} from './precision.ts'

const id=z.string().regex(/^[A-Za-z0-9_-]{1,48}$/)
const text=z.string().trim().min(1).max(240)
const amount=z.number().int().min(0).max(1_000_000_000)
const minute=z.number().int().min(0).max(10080)
const score=z.number().int().min(0).max(100)
const outcome=z.number().int().min(-1_000_000).max(1_000_000)
const f=(n:number|bigint)=>new Fraction(BigInt(n))
const fmt=(n:number,d:number)=>d?f(n).div(f(d)).format(4):null
const tie=(a:string,b:string)=>a<b?-1:a>b?1:0
const cmp=(a:Fraction,b:Fraction)=>a.n*b.d===b.n*a.d?0:a.n*b.d<b.n*a.d?-1:1
function checkpoint(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
function unique(ids:string[]){requireAccess(new Set(ids).size===ids.length,'duplicate_id',400)}
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(x:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){checkpoint(signal);const result=run(schema.parse(raw),signal);checkpoint(signal);return result}}
}

const pairedSchema=z.object({experimentId:id,hypothesis:text,outcomeUnit:text,design:z.literal('randomized_within_pairs'),pairs:z.array(z.object({id,treatmentOutcome:outcome,controlOutcome:outcome}).strict()).min(3).max(16)}).strict()
const matchedPair=tool('Paired randomized effect and exact randomization test',[13,16,67,116],pairedSchema,{experimentId:'trial1',hypothesis:'The new process increases completed cases',outcomeUnit:'completed cases',design:'randomized_within_pairs',pairs:[{id:'p1',treatmentOutcome:13,controlOutcome:10},{id:'p2',treatmentOutcome:14,controlOutcome:12},{id:'p3',treatmentOutcome:9,controlOutcome:8}]},(x,signal)=>{
 unique(x.pairs.map(p=>p.id))
 const d=x.pairs.map(p=>p.treatmentOutcome-p.controlOutcome),total=d.reduce((a,b)=>a+b,0),n=d.length
 const mean=total/n,assignmentCount=2**n
 let asExtreme=0
 for(let mask=0;mask<assignmentCount;mask++){
  checkpoint(signal)
  let sum=0
  for(let i=0;i<n;i++)sum+=(mask&(1<<i))?d[i]:-d[i]
  if(Math.abs(sum)>=Math.abs(total))asExtreme++
 }
 const sampleVariance=d.reduce((s,v)=>s+(v-mean)**2,0)/(n-1),se=Math.sqrt(sampleVariance/n)
 return {experimentId:x.experimentId,hypothesis:x.hypothesis,outcomeUnit:x.outcomeUnit,pairCount:n,pairDifferences:x.pairs.map((p,i)=>({pairId:p.id,difference:d[i]})),meanPairedEffect:f(total).div(f(n)).format(6),sampleStandardError:se,exactTwoSidedRandomizationP:{assignments:assignmentCount,asExtreme,pValue:f(asExtreme).div(f(assignmentCount)).format(8)},method:'Enumerate every within-pair sign assignment under the sharp no-effect null; absolute paired sum statistic includes ties.',assumptions:'Caller declares an independently randomized, exchangeable treatment assignment within each matched pair, aligned measurements and no interference or missing pairs.',limitations:'Randomization and provenance are not independently verified. The test is valid for its sharp null and design only; not an observational causal claim or confidence interval. Small samples have coarse p-values; this is not proof of product efficacy or autonomous scientific discovery.'}
})

const queueSchema=z.object({experimentId:id,horizonMinute:z.number().int().min(1).max(10080),waitTargetMinute:minute,workerMinuteCostCents:amount,baselineId:id,jobs:z.array(z.object({id,arrivalMinute:minute,serviceMinutes:z.number().int().min(1).max(1440)}).strict()).min(1).max(500),scenarios:z.array(z.object({id,workers:z.number().int().min(1).max(20)}).strict()).min(2).max(12)}).strict()
const queueStudy=tool('Controlled process capacity and counterfactual queue comparison',[12,19,28,38,149],queueSchema,{experimentId:'queue-study',horizonMinute:60,waitTargetMinute:5,workerMinuteCostCents:40,baselineId:'current',jobs:[{id:'a',arrivalMinute:0,serviceMinutes:12},{id:'b',arrivalMinute:1,serviceMinutes:10},{id:'c',arrivalMinute:2,serviceMinutes:5}],scenarios:[{id:'current',workers:1},{id:'extra',workers:2}]},(x,signal)=>{
 unique(x.jobs.map(j=>j.id));unique(x.scenarios.map(s=>s.id))
 requireAccess(x.scenarios.some(s=>s.id===x.baselineId)&&x.jobs.every(j=>j.arrivalMinute<x.horizonMinute),'invalid_baseline_or_arrival_window',400)
 const jobs=[...x.jobs].sort((a,b)=>a.arrivalMinute-b.arrivalMinute||tie(a.id,b.id))
 const outcomes=x.scenarios.map(s=>{
  checkpoint(signal)
  const nextFree=Array(s.workers).fill(0) as number[],rows=[]
  let wait=0,maxWait=0,finished=0,waitTarget=0
  for(const job of jobs){
   checkpoint(signal);let worker=0
   for(let i=1;i<s.workers;i++)if(nextFree[i]<nextFree[worker])worker=i
   const start=Math.max(nextFree[worker],job.arrivalMinute),end=start+job.serviceMinutes,delay=start-job.arrivalMinute
   nextFree[worker]=end;wait+=delay;maxWait=Math.max(maxWait,delay)
   if(end<=x.horizonMinute)finished++;if(delay<=x.waitTargetMinute)waitTarget++
   rows.push({id:job.id,worker:worker+1,startMinute:start,finishMinute:end,waitMinute:delay})
  }
  return {id:s.id,workers:s.workers,predictedTotalWaitMinutes:wait,predictedMeanWaitMinutes:fmt(wait,jobs.length),predictedMaxWaitMinutes:maxWait,withinWaitTarget:waitTarget,completedByHorizon:finished,unfinishedAtHorizon:jobs.length-finished,lastCompletionMinute:Math.max(...nextFree),horizonLaborCostCents:BigInt(s.workers)*BigInt(x.horizonMinute)*BigInt(x.workerMinuteCostCents),rows}
 })
 const baseline=outcomes.find(o=>o.id===x.baselineId)!
 return {experimentId:x.experimentId,baselineId:x.baselineId,jobCount:jobs.length,outcomes:outcomes.map(o=>({...o,horizonLaborCostCents:o.horizonLaborCostCents.toString(),versusBaseline:{totalWaitMinutes:o.predictedTotalWaitMinutes-baseline.predictedTotalWaitMinutes,completedByHorizon:o.completedByHorizon-baseline.completedByHorizon,horizonLaborCostCents:(o.horizonLaborCostCents-baseline.horizonLaborCostCents).toString()}})),assumptions:'Every scenario receives the identical supplied arrival times and work durations; FIFO, non-preemptive, continuously available identical workers, stable ID tie breaks. Cost is scheduled capacity only through the stated horizon; modeled queue may finish after the horizon.',limitations:'Controlled counterfactual simulation, not causal identification, staffing recommendation or real measured process. Overtime, breaks, skill mix, abandonment and external demand changes are not modeled. No staffing or production activation.'}
})

const offerSchema=z.object({id,priceCents:amount,deliveryDay:z.number().int().min(0).max(365)}).strict()
const negotiationSchema=z.object({caseId:id,currency:z.string().regex(/^[A-Z]{3}$/),buyer:z.object({openingPriceCents:amount,maxPriceCents:amount,openingDeliveryDay:z.number().int().min(0).max(365),latestDeliveryDay:z.number().int().min(0).max(365),priceWeight:score}).strict(),seller:z.object({openingPriceCents:amount,minPriceCents:amount,openingDeliveryDay:z.number().int().min(0).max(365),earliestDeliveryDay:z.number().int().min(0).max(365),priceWeight:score}).strict(),offers:z.array(offerSchema).min(1).max(100)}).strict()
const negotiation=tool('Negotiation feasible offers and Pareto concessions',[21,28],negotiationSchema,{caseId:'sourcing',currency:'USD',buyer:{openingPriceCents:700,maxPriceCents:1200,openingDeliveryDay:2,latestDeliveryDay:12,priceWeight:60},seller:{openingPriceCents:1400,minPriceCents:800,openingDeliveryDay:15,earliestDeliveryDay:3,priceWeight:70},offers:[{id:'fast',priceCents:1100,deliveryDay:3},{id:'cheap',priceCents:850,deliveryDay:10},{id:'outside',priceCents:1300,deliveryDay:4}]},(x,signal)=>{
 unique(x.offers.map(o=>o.id))
 const b=x.buyer,s=x.seller
 requireAccess(b.openingPriceCents<=b.maxPriceCents&&b.openingDeliveryDay<=b.latestDeliveryDay&&s.openingPriceCents>=s.minPriceCents&&s.openingDeliveryDay>=s.earliestDeliveryDay,'invalid_negotiation_opening',400)
 // Utility equals 1 at or better than each opening, 0 at reservation bound.
 const utility=(v:number,preferred:number,reservation:number,lowerIsBetter:boolean)=>{
  const numerator=lowerIsBetter?reservation-v:v-reservation,denominator=Math.abs(reservation-preferred)
  return denominator===0?f(1):f(Math.max(0,Math.min(denominator,numerator))).div(f(denominator))
 }
 const offers=x.offers.map(o=>{
  checkpoint(signal);const conflicts=[]
  if(o.priceCents>b.maxPriceCents)conflicts.push('buyer_price')
  if(o.priceCents<s.minPriceCents)conflicts.push('seller_price')
  if(o.deliveryDay>b.latestDeliveryDay)conflicts.push('buyer_delivery')
  if(o.deliveryDay<s.earliestDeliveryDay)conflicts.push('seller_delivery')
  const buyer=utility(o.priceCents,b.openingPriceCents,b.maxPriceCents,true).mul(f(b.priceWeight)).add(utility(o.deliveryDay,b.openingDeliveryDay,b.latestDeliveryDay,true).mul(f(100-b.priceWeight))).div(f(100))
  const seller=utility(o.priceCents,s.openingPriceCents,s.minPriceCents,false).mul(f(s.priceWeight)).add(utility(o.deliveryDay,s.openingDeliveryDay,s.earliestDeliveryDay,false).mul(f(100-s.priceWeight))).div(f(100))
  return {...o,eligible:!conflicts.length,conflicts,buyer,seller}
 })
 const eligible=offers.filter(o=>o.eligible),frontier=eligible.filter(o=>{
  checkpoint(signal);return !eligible.some(p=>cmp(p.buyer,o.buyer)>=0&&cmp(p.seller,o.seller)>=0&&(cmp(p.buyer,o.buyer)>0||cmp(p.seller,o.seller)>0))
 }).sort((a,b)=>cmp(b.buyer.mul(b.seller),a.buyer.mul(a.seller))||tie(a.id,b.id))
 return {caseId:x.caseId,currency:x.currency,offers:offers.map(o=>({id:o.id,priceCents:o.priceCents,deliveryDay:o.deliveryDay,eligible:o.eligible,conflicts:o.conflicts,buyerUtility:o.eligible?o.buyer.format(6):null,sellerUtility:o.eligible?o.seller.format(6):null,buyerConcessionCents:o.priceCents-b.openingPriceCents,sellerConcessionCents:s.openingPriceCents-o.priceCents,buyerConcessionDays:o.deliveryDay-b.openingDeliveryDay,sellerConcessionDays:s.openingDeliveryDay-o.deliveryDay})),feasibleParetoOfferIds:frontier.map(o=>o.id),firstReviewCandidate:frontier[0]?.id??null,status:'human_review_required',assumptions:'Declared price/delivery reservation bounds and opening preferences, linear utility clipped to [0,1], user-declared weights. Pareto frontier over supplied offers only; ranked by exact product of utilities, deterministic ID tie break.',limitations:'No complete negotiation space, inferred hidden preference, independent supplier verification, contractual advice, agreement, purchase, or external negotiation.'}
})

const phase=z.enum(['detect','acknowledge','escalate','restore','verify'])
const incidentSchema=z.object({drillId:id,incidentMinute:minute,observationEndMinute:minute,services:z.array(z.object({id,ownerActorId:id,rtoMinute:minute,rpoMinute:minute,escalateWithinMinute:minute}).strict()).min(1).max(20),actors:z.array(z.object({id,roles:z.array(z.enum(['observer','owner','responder','reviewer'])).min(1).max(4)}).strict()).min(1).max(30),events:z.array(z.object({id,serviceId:id,actorId:id,minute,phase,evidenceId:id,recoveredCheckpointMinute:minute.optional()}).strict()).max(300)}).strict()
const incident=tool('Accountable incident and continuity tabletop replay',[59,70,88],incidentSchema,{drillId:'drill-1',incidentMinute:10,observationEndMinute:100,services:[{id:'checkout',ownerActorId:'lead',rtoMinute:50,rpoMinute:5,escalateWithinMinute:15}],actors:[{id:'lead',roles:['owner','observer']},{id:'engineer',roles:['responder']},{id:'auditor',roles:['reviewer']}],events:[{id:'e1',serviceId:'checkout',actorId:'lead',minute:15,phase:'detect',evidenceId:'obs-1'},{id:'e2',serviceId:'checkout',actorId:'lead',minute:16,phase:'acknowledge',evidenceId:'ack-1'},{id:'e3',serviceId:'checkout',actorId:'lead',minute:20,phase:'escalate',evidenceId:'page-1'},{id:'e4',serviceId:'checkout',actorId:'engineer',minute:40,phase:'restore',evidenceId:'restore-1',recoveredCheckpointMinute:7},{id:'e5',serviceId:'checkout',actorId:'auditor',minute:55,phase:'verify',evidenceId:'verification-1'}]},(x,signal)=>{
 unique(x.services.map(s=>s.id));unique(x.actors.map(a=>a.id));unique(x.events.map(e=>e.id))
 const actors=new Map(x.actors.map(a=>[a.id,a])),services=new Set(x.services.map(s=>s.id))
 requireAccess(x.observationEndMinute>=x.incidentMinute&&x.services.every(s=>actors.get(s.ownerActorId)?.roles.includes('owner'))&&x.events.every(e=>actors.has(e.actorId)&&services.has(e.serviceId)&&e.minute>=x.incidentMinute&&e.minute<=x.observationEndMinute),'invalid_incident_scope',400)
 const results=x.services.map(s=>{
  const accepted=new Map<string,z.output<typeof incidentSchema>['events'][number]>(),findings:{eventId:string;reason:string}[]=[]
  const events=x.events.filter(e=>e.serviceId===s.id).sort((a,b)=>a.minute-b.minute||tie(a.id,b.id))
  for(const e of events){
   checkpoint(signal);const roles=actors.get(e.actorId)!.roles,owner=e.actorId===s.ownerActorId
   let invalid:string|null=null
   if(accepted.has(e.phase))invalid='duplicate_phase'
   else if(e.phase!=='restore'&&e.recoveredCheckpointMinute!==undefined)invalid='unexpected_checkpoint'
   else if(e.phase==='detect'&&!roles.includes('observer')&&!roles.includes('responder'))invalid='observer_required'
   else if(e.phase==='acknowledge'&&(!owner||!accepted.has('detect')))invalid='owner_or_detection_required'
   else if(e.phase==='escalate'&&(!owner||!accepted.has('acknowledge')))invalid='owner_or_acknowledgement_required'
   else if(e.phase==='restore'&&(!roles.includes('responder')||!accepted.has('escalate')||e.recoveredCheckpointMinute===undefined||e.recoveredCheckpointMinute>x.incidentMinute))invalid='responder_escalation_or_checkpoint_required'
   else if(e.phase==='verify'&&(!roles.includes('reviewer')||!accepted.has('restore')||e.actorId===accepted.get('restore')!.actorId))invalid='independent_reviewer_and_restore_required'
   if(invalid)findings.push({eventId:e.id,reason:invalid})
   else accepted.set(e.phase,e)
  }
  const verified=accepted.get('verify'),restore=accepted.get('restore'),escalation=accepted.get('escalate')
  const rto=verified?verified.minute-x.incidentMinute:null,rpo=verified&&restore?x.incidentMinute-restore.recoveredCheckpointMinute!:null
  const escalationDelay=escalation?escalation.minute-x.incidentMinute:null
  return {serviceId:s.id,owner:s.ownerActorId,acceptedEvidence:Array.from(accepted.values(),e=>({eventId:e.id,evidenceId:e.evidenceId,phase:e.phase,minute:e.minute,actorId:e.actorId})),findings,missingPhases:phase.options.filter(p=>!accepted.has(p)),verifiedRecoveryMinute:verified?.minute??null,rtoMinute:rto,rpoMinute:rpo,rtoMet:rto===null?null:rto<=s.rtoMinute,rpoMet:rpo===null?null:rpo<=s.rpoMinute,escalationDelayMinute:escalationDelay,escalationMet:escalationDelay===null?null:escalationDelay<=s.escalateWithinMinute,unverifiedElapsedMinute:verified?null:x.observationEndMinute-x.incidentMinute}
 })
 return {drillId:x.drillId,services:results,assumptions:'Supplied synthetic event and evidence references only. Minute ties are ordered by event ID. Detect→owner acknowledgement→owner escalation→responder restore with checkpoint→independent reviewer verification. Recovery time is from incident to verification; recovery point from incident to declared checkpoint.',limitations:'Tabletop consistency and target evaluation only. No incident system, paging, key backup, actual restoration, measured physical outage, or autonomous remediation. Missing phase means unknown rather than successful.'}
})

const collectiveSchema=z.object({reviewId:id,question:text,minimumReviewers:z.number().int().min(2).max(30),supportThresholdBps:z.number().int().min(5001).max(10000),options:z.array(z.object({id,label:text}).strict()).min(2).max(12),reviewers:z.array(z.object({id,role:z.enum(['human','agent']),vote:id.nullable(),rationale:text,evidenceIds:z.array(id).min(1).max(12),concerns:z.array(text).max(10)}).strict()).min(1).max(30)}).strict()
const collective=tool('Attributed collective review and dissent preservation',[14,55,56],collectiveSchema,{reviewId:'council',question:'Which synthetic process should be tested?',minimumReviewers:3,supportThresholdBps:6667,options:[{id:'one',label:'Pilot one'},{id:'two',label:'Pilot two'}],reviewers:[{id:'review-a',role:'human',vote:'one',rationale:'Lower observed delay',evidenceIds:['trial-a'],concerns:[]},{id:'review-b',role:'agent',vote:'one',rationale:'Lower measured cost',evidenceIds:['trial-b'],concerns:['Small sample']},{id:'review-c',role:'human',vote:'two',rationale:'Better coverage',evidenceIds:['trial-c'],concerns:['Limited capacity']}]},(x,signal)=>{
 unique(x.options.map(o=>o.id));unique(x.reviewers.map(r=>r.id))
 const known=new Set(x.options.map(o=>o.id))
 for(const r of x.reviewers){checkpoint(signal);unique(r.evidenceIds);requireAccess(r.vote===null||known.has(r.vote),'unknown_vote_option',400)}
 const total=x.reviewers.length,quorum=total>=x.minimumReviewers
 const votes=x.options.map(o=>({id:o.id,support:x.reviewers.filter(r=>r.vote===o.id).length})).sort((a,b)=>b.support-a.support||tie(a.id,b.id))
 const leader=votes[0],met=quorum&&leader.support*10000>=x.supportThresholdBps*total
 return {reviewId:x.reviewId,question:x.question,reviewerCount:total,quorum,abstentions:x.reviewers.filter(r=>r.vote===null).map(r=>r.id),votes:votes.map(v=>({...v,supportPercent:fmt(v.support*100,total),supportingReviewers:x.reviewers.filter(r=>r.vote===v.id).map(r=>r.id)})),thresholdMet:met,reviewCandidate:met?leader.id:null,dissent:met?x.reviewers.filter(r=>r.vote!==leader.id).map(r=>r.id):x.reviewers.map(r=>r.id),attributedReviews:x.reviewers,status:'human_review_required',assumptions:'Equal reviewer weights, quorum counts all supplied distinct participants, support denominator includes abstainers, threshold in basis points enforced without rounding. Evidence IDs and reviewer roles are caller assertions.',limitations:'No autonomous critic generation, identity/role validation, independent evidence checking, disciplinary inference, official consensus, or binding decision.'}
})

const opportunitySchema=z.object({reviewId:id,impactWeight:score,urgencyWeight:score,effortPenalty:score,riskPenalty:score,threshold:z.number().int().min(-10000).max(10000),opportunities:z.array(z.object({id,label:text,impact:score,urgency:score,effort:score,risk:score,evidenceIds:z.array(id).max(12),reviewerLabel:z.boolean()}).strict()).min(1).max(100)}).strict()
const opportunities=tool('Evidenced opportunity ranking with held-out review labels',[25],opportunitySchema,{reviewId:'portfolio',impactWeight:50,urgencyWeight:50,effortPenalty:25,riskPenalty:25,threshold:3000,opportunities:[{id:'a',label:'Reduce queue time',impact:80,urgency:70,effort:20,risk:20,evidenceIds:['study-a'],reviewerLabel:true},{id:'b',label:'Increase speculative spend',impact:20,urgency:10,effort:75,risk:80,evidenceIds:[],reviewerLabel:false}]},(x,signal)=>{
 unique(x.opportunities.map(o=>o.id));requireAccess(x.impactWeight+x.urgencyWeight>0,'empty_positive_weights',400)
 let tp=0,fp=0,tn=0,fn=0
 const rows=x.opportunities.map(o=>{
  checkpoint(signal);unique(o.evidenceIds)
  const rank=o.impact*x.impactWeight+o.urgency*x.urgencyWeight-o.effort*x.effortPenalty-o.risk*x.riskPenalty
  const eligible=o.evidenceIds.length>0,selected=eligible&&rank>=x.threshold
  if(selected&&o.reviewerLabel)tp++;else if(selected)fp++;else if(o.reviewerLabel)fn++;else tn++
  return {...o,rank,eligible,selected}
 }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.rank-a.rank||tie(a.id,b.id))
 return {reviewId:x.reviewId,ranking:rows,metrics:{truePositive:tp,falsePositive:fp,falseNegative:fn,trueNegative:tn,precisionPercent:fmt(tp*100,tp+fp),recallPercent:fmt(tp*100,tp+fn)},assumptions:'Explicit deterministic weighted score, evidence-presence gate, user-supplied threshold and below-threshold negative classification, assessor labels used only for evaluation after selection.',limitations:'Evidence IDs are not independently authenticated, scores are caller judgments and labels may not be independent. No predicted opportunity value, personalized capital advice, external discovery, investment action, or autonomous selection.'}
})

export const enterpriseOperationsTools={
 matched_pair_randomization:matchedPair,
 controlled_queue_counterfactual:queueStudy,
 negotiation_review:negotiation,
 continuity_tabletop:incident,
 collective_review:collective,
 opportunity_ranking:opportunities,
}
