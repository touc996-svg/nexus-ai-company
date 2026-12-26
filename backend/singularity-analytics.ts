/**
 * Bounded, deterministic analytical decision support. All inputs are caller
 * supplied scenarios; these tools never read tenant records, post transactions,
 * place orders, mutate prices, dispatch vehicles, or contact external services.
 */
import {z} from 'zod'
import {requireAccess} from './db.ts'
import {Fraction} from './precision.ts'

const id=z.string().regex(/^[A-Za-z0-9_-]{1,40}$/)
const label=z.string().trim().min(1).max(120)
const amount=z.number().int().min(0).max(1_000_000_000)
const quantity=z.number().int().min(0).max(1_000_000)
const minutes=z.number().int().min(0).max(10_080)
const signedValue=z.number().int().min(-1_000_000_000).max(1_000_000_000)
const decimal=z.string().regex(/^\d{1,9}(?:\.\d{1,6})?$/)
const timestamp=z.iso.datetime({offset:true})
const bi=BigInt
const f=(n:number|bigint)=>new Fraction(bi(n))
const zero=f(0)
const pct=(n:number,d:number)=>d?f(n).div(f(d)).mul(f(100)).format(2):null
const max0=(n:bigint)=>n>0n?n:0n
function check(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
function unique(ids:string[]){requireAccess(new Set(ids).size===ids.length,'duplicate_id',400)}
function cmp(a:bigint,b:bigint){return a===b?0:a<b?-1:1}
function tie(a:string,b:string){return a<b?-1:a>b?1:0}

type Tool<S extends z.ZodType,R>={label:string;capabilityIds:number[];example:z.input<S>;schema:S;execute:(raw:unknown,signal?:AbortSignal)=>R}
function tool<S extends z.ZodType,R>(schema:S,label:string,capabilityIds:number[],example:z.input<S>,run:(x:z.output<S>,signal?:AbortSignal)=>R):Tool<S,R>{
 return {label,capabilityIds,example,schema,execute(raw,signal){
  check(signal)
  const x=schema.parse(raw)
  const result=run(x,signal)
  check(signal)
  return result
 }}
}

const revenueSchema=z.object({currency: z.string().regex(/^[A-Z]{3}$/),lines:z.array(z.object({id,usageUnits:quantity,unitPriceCents:amount,billedCents:amount,receivedCents:amount}).strict()).min(1).max(500)}).strict()
const revenue=tool(revenueSchema,'Revenue reconciliation and leakage review',[47,163,170],{currency:'USD',lines:[{id:'invoice-1',usageUnits:3,unitPriceCents:1250,billedCents:3000,receivedCents:2500}]},(x,signal)=>{
 unique(x.lines.map(l=>l.id))
 const totals={expected:0n,billed:0n,received:0n,underbilling:0n,overbilling:0n,unpaid:0n,overpayment:0n}
 const rows=x.lines.map(l=>{
  check(signal)
  const expected=bi(l.usageUnits)*bi(l.unitPriceCents),billed=bi(l.billedCents),received=bi(l.receivedCents)
  const row={expected,billed,received,underbilling:max0(expected-billed),overbilling:max0(billed-expected),unpaid:max0(billed-received),overpayment:max0(received-billed)}
  for(const k of Object.keys(totals) as (keyof typeof totals)[])totals[k]+=row[k]
  return {id:l.id,...Object.fromEntries(Object.entries(row).map(([k,v])=>[k+'Cents',v.toString()]))}
 })
 return {currency:x.currency,rows,totals:Object.fromEntries(Object.entries(totals).map(([k,v])=>[k+'Cents',v.toString()])),flags:rows.filter(r=>['underbillingCents','overbillingCents','unpaidCents','overpaymentCents'].some(k=>(r as Record<string,string>)[k]!=='0')).map(r=>r.id),assumptions:'User-supplied usage, single unit tariff, invoiced amount and received amount for a matched line. All amounts are integer cents.',limitations:'Underbilling is a reconciliation difference, not proven loss. Unpaid amounts are receivables, not independently verified leakage; timing, credits, tax and discounts are not modeled. Human accounting review required.'}
})

const priceSchema=z.object({currency:z.string().regex(/^[A-Z]{3}$/),minPriceCents:amount,maxPriceCents:amount,capacity:quantity,baselineId:id,segments:z.array(z.object({id,variableCostCents:amount,minUnits:quantity}).strict()).min(1).max(10),policies:z.array(z.object({id,uniformPriceCents:amount,demand:z.array(z.object({segmentId:id,units:quantity}).strict()).min(1).max(10)}).strict()).min(2).max(20)}).strict()
const pricing=tool(priceSchema,'Uniform-price policy comparison',[50,51,172],{currency:'USD',minPriceCents:800,maxPriceCents:1500,capacity:100,baselineId:'current',segments:[{id:'A',variableCostCents:400,minUnits:10},{id:'B',variableCostCents:500,minUnits:10}],policies:[{id:'current',uniformPriceCents:1000,demand:[{segmentId:'A',units:30},{segmentId:'B',units:25}]},{id:'alternative',uniformPriceCents:1200,demand:[{segmentId:'A',units:25},{segmentId:'B',units:20}]}]},(x,signal)=>{
 unique(x.segments.map(s=>s.id));unique(x.policies.map(s=>s.id))
 requireAccess(x.minPriceCents<=x.maxPriceCents && x.policies.some(p=>p.id===x.baselineId),'invalid_price_bounds_or_baseline',400)
 const rows=x.policies.map(p=>{
  check(signal);unique(p.demand.map(d=>d.segmentId))
  requireAccess(p.demand.length===x.segments.length&&x.segments.every(s=>p.demand.some(d=>d.segmentId===s.id)),'segment_demand_mismatch',400)
  const units=p.demand.reduce((a,b)=>a+b.units,0),revenueCents=bi(units)*bi(p.uniformPriceCents)
  const cost=x.segments.reduce((a,s)=>a+bi(s.variableCostCents)*bi(p.demand.find(d=>d.segmentId===s.id)!.units),0n)
  const rejected:string[]=[]
  if(p.uniformPriceCents<x.minPriceCents||p.uniformPriceCents>x.maxPriceCents)rejected.push('price_bounds')
  if(units>x.capacity)rejected.push('capacity')
  for(const s of x.segments)if(p.demand.find(d=>d.segmentId===s.id)!.units<s.minUnits)rejected.push('minimum_service:'+s.id)
  return {id:p.id,uniformPriceCents:p.uniformPriceCents,units,revenueCents,contributionCents:revenueCents-cost,rejected,feasible:rejected.length===0}
 })
 const best=[...rows].filter(r=>r.feasible).sort((a,b)=>cmp(b.contributionCents,a.contributionCents)||a.uniformPriceCents-b.uniformPriceCents||tie(a.id,b.id))[0]
 const baseline=rows.find(r=>r.id===x.baselineId)!
 return {currency:x.currency,policies:rows.map(r=>({...r,revenueCents:r.revenueCents.toString(),contributionCents:r.contributionCents.toString()})),bestFeasiblePolicy:best?.id??null,baselineFeasible:baseline.feasible,contributionDeltaCents:best&&baseline.feasible?(best.contributionCents-baseline.contributionCents).toString():null,assumptions:'Each scenario supplies demand at one common price across all segments. Service floors and capacity reject infeasible scenarios; no discriminatory price assignment.',limitations:'No estimated elasticity, demand calibration or protected-group fairness conclusion. Contribution excludes fixed costs, tax and price effects not supplied. No live pricing change.'}
})

const allocationSchema=z.object({budget:amount,riskCapacity:amount,projects:z.array(z.object({id,cost:amount,risk:amount,scenarioValue:signedValue}).strict()).min(1).max(14)}).strict()
const allocation=tool(allocationSchema,'Exact small constrained project allocation',[48,132,144],{budget:100,riskCapacity:8,projects:[{id:'a',cost:60,risk:5,scenarioValue:100},{id:'b',cost:40,risk:4,scenarioValue:90},{id:'c',cost:45,risk:3,scenarioValue:70}]},(x,signal)=>{
 unique(x.projects.map(p=>p.id))
 const projects=[...x.projects].sort((a,b)=>tie(a.id,b.id))
 let best={mask:0,cost:0,risk:0,value:0},feasibleSubsets=0
 for(let mask=0;mask<2**projects.length;mask++){
  check(signal);let cost=0,risk=0,value=0
  for(let i=0;i<projects.length;i++)if(mask&(1<<i)){const p=projects[i];cost+=p.cost;risk+=p.risk;value+=p.scenarioValue}
  if(cost>x.budget||risk>x.riskCapacity)continue
  feasibleSubsets++
  if(value>best.value||(value===best.value&&(cost<best.cost||(cost===best.cost&&risk<best.risk))))best={mask,cost,risk,value}
 }
 return {selected:projects.filter((_,i)=>best.mask&(1<<i)).map(p=>p.id),cost:best.cost,risk:best.risk,objective:best.value,budgetRemaining:x.budget-best.cost,riskRemaining:x.riskCapacity-best.risk,enumeratedSubsets:2**projects.length,feasibleSubsets,method:'Exact exhaustive enumeration; deterministic ID ordering and lower cost/risk tie breaks.',assumptions:'Projects are indivisible, independent and additive under the caller’s hypothetical value and risk units.',limitations:'At most 14 projects. No stochastic correlation, uncertainty or real investment recommendations; no autonomous allocation or transfers.'}
})

const inventorySchema=z.object({sku:id,dailyDemand:z.array(quantity).min(14).max(180),leadDays:z.number().int().min(1).max(30),targetDays:z.number().int().min(1).max(90),safetyStock:quantity,onHand:quantity,onOrder:quantity,backorders:quantity}).strict()
const inventory=tool(inventorySchema,'Inventory demand and reorder review',[26,134,163,172],{sku:'sku-1',dailyDemand:[8,10,9,11,10,12,10,9,11,10,12,11,10,10],leadDays:3,targetDays:7,safetyStock:5,onHand:10,onOrder:4,backorders:3},(x,signal)=>{
 requireAccess(x.targetDays>=x.leadDays,'target_shorter_than_lead',400)
 const average=(a:number[])=>f(a.reduce((s,n)=>s+n,0)).div(f(a.length))
 const abs=(a:Fraction)=>a.n<0n?new Fraction(-a.n,a.d):a
 const start=x.dailyDemand.length-7,holdout=[]
 let rollError=zero,lastError=zero
 for(let i=start;i<x.dailyDemand.length;i++){
  check(signal);const rolling=average(x.dailyDemand.slice(i-7,i)),actual=f(x.dailyDemand[i]),naive=f(x.dailyDemand[i-1])
  rollError=rollError.add(abs(actual.sub(rolling)));lastError=lastError.add(abs(actual.sub(naive)))
  holdout.push({index:i,actual:x.dailyDemand[i],rolling7:rolling.format(4),naive:x.dailyDemand[i-1]})
 }
 const daily=average(x.dailyDemand.slice(-7))
 const ceil=(v:Fraction)=>Number((v.n+v.d-1n)/v.d)
 const leadDemand=daily.mul(f(x.leadDays)),targetDemand=daily.mul(f(x.targetDays))
 const reorderPoint=ceil(leadDemand)+x.safetyStock,target=ceil(targetDemand)+x.safetyStock
 const position=x.onHand+x.onOrder-x.backorders
 return {sku:x.sku,holdout,rolling7MAE:rollError.div(f(7)).format(4),naiveMAE:lastError.div(f(7)).format(4),forecastDailyUnits:daily.format(4),leadDemandUnits:leadDemand.format(4),inventoryPosition:position,reorderPoint,targetStock:target,reorderSuggested:position<=reorderPoint?Math.max(0,target-position):0,assumptions:'Trailing seven-day mean uses only values before each holdout date; last observed demand is baseline. Constant lead time and caller-supplied safety stock.',limitations:'Seven chronological holdout days; no calibrated service-level target, seasonal model, replenishment constraints, or purchase order execution.'}
})

const routeSchema=z.object({capacity:quantity,shiftEnd:minutes,stops:z.array(z.object({id,demand:quantity,earliest:minutes,latest:minutes,service:minutes}).strict()).min(1).max(8),travelMinutes:z.array(z.array(minutes).min(2).max(9)).min(2).max(9)}).strict()
const route=tool(routeSchema,'Exact small shipment routing with time windows',[132,173],{capacity:8,shiftEnd:180,stops:[{id:'A',demand:3,earliest:0,latest:70,service:5},{id:'B',demand:4,earliest:20,latest:80,service:5}],travelMinutes:[[0,20,10],[20,0,5],[10,5,0]]},(x,signal)=>{
 unique(x.stops.map(s=>s.id))
 const n=x.stops.length
 requireAccess(x.travelMinutes.length===n+1&&x.travelMinutes.every((r,i)=>r.length===n+1&&r[i]===0),'invalid_travel_matrix',400)
 requireAccess(x.stops.every(s=>s.earliest<=s.latest),'invalid_time_window',400)
 const totalDemand=x.stops.reduce((s,v)=>s+v.demand,0)
 type Visit={id:string,arrival:number,serviceStart:number,departure:number}
 type RouteResult={visits:Visit[];drivingMinutes:number;returnMinute:number}
 function evaluate(order:number[]):RouteResult|null{
  if(totalDemand>x.capacity)return null
  let at=0,time=0,drive=0;const visits:Visit[]=[]
  for(const i of order){
   const leg=x.travelMinutes[at][i+1],arrival=time+leg,s=x.stops[i],start=Math.max(arrival,s.earliest)
   if(start>s.latest)return null
   time=start+s.service;drive+=leg;at=i+1
   if(time>x.shiftEnd)return null
   visits.push({id:s.id,arrival,serviceStart:start,departure:time})
  }
  const back=x.travelMinutes[at][0]
  return time+back<=x.shiftEnd?{visits,drivingMinutes:drive+back,returnMinute:time+back}:null
 }
 const baseline=evaluate(x.stops.map((_,i)=>i))
 let best:RouteResult|null=null,enumerated=0,feasibleRoutes=0
 const order:number[]=[]
 function search(mask:number){
  check(signal)
  if(order.length===n){enumerated++;const candidate=evaluate(order);if(candidate){feasibleRoutes++;if(!best||candidate.drivingMinutes<best.drivingMinutes||(candidate.drivingMinutes===best.drivingMinutes&&candidate.returnMinute<best.returnMinute))best=candidate}return}
  for(let i=0;i<n;i++)if(!(mask&(1<<i))){order.push(i);search(mask|(1<<i));order.pop()}
 }
 if(totalDemand<=x.capacity)search(0)
 const optimal=best as RouteResult|null
 return {feasible:!!optimal,totalDemand,capacity:x.capacity,baseline,optimal,drivingSavingsMinutes:baseline&&optimal?baseline.drivingMinutes-optimal.drivingMinutes:null,enumerated,feasibleRoutes,method:'Enumerate all permutations of up to 8 stops; minimize total driving minutes, then return time.',assumptions:'Single vehicle leaves depot at minute zero, delivers all stock, waits for earliest service, starts service before latest inclusive, returns before shift end inclusive. Deterministic supplied travel matrix; baseline is supplied stop order.',limitations:'No live map, changing traffic, pickup, split delivery, multi-vehicle optimization or dispatch.'}
})

const quoteSchema=z.object({currency:z.string().regex(/^[A-Z]{3}$/),sku:id,requestedUnits:z.number().int().min(1).max(1_000_000),maxLeadDays:z.number().int().min(0).max(365),minQualityScore:z.number().int().min(0).max(100),quotes:z.array(z.object({id,minimumUnits:quantity,availableUnits:quantity,unitCostCents:amount,shippingCents:amount,leadDays:z.number().int().min(0).max(365),qualityScore:z.number().int().min(0).max(100)}).strict()).min(1).max(50)}).strict()
const quotes=tool(quoteSchema,'Procurement quote review',[146,163],{currency:'USD',sku:'part-1',requestedUnits:20,maxLeadDays:8,minQualityScore:80,quotes:[{id:'vendor-a',minimumUnits:10,availableUnits:100,unitCostCents:500,shippingCents:1000,leadDays:3,qualityScore:90},{id:'vendor-b',minimumUnits:10,availableUnits:100,unitCostCents:450,shippingCents:100,leadDays:12,qualityScore:95}]},(x,signal)=>{
 unique(x.quotes.map(q=>q.id))
 const scored=x.quotes.map(q=>{
  check(signal);requireAccess(q.minimumUnits<=q.availableUnits,'invalid_quote_quantity_range',400)
  const reasons:string[]=[]
  if(q.minimumUnits>x.requestedUnits||q.availableUnits<x.requestedUnits)reasons.push('quantity')
  if(q.leadDays>x.maxLeadDays)reasons.push('lead_time')
  if(q.qualityScore<x.minQualityScore)reasons.push('quality')
  return {id:q.id,total:bi(q.unitCostCents)*bi(x.requestedUnits)+bi(q.shippingCents),leadDays:q.leadDays,qualityScore:q.qualityScore,reasons}
 }).sort((a,b)=>cmp(a.total,b.total)||a.leadDays-b.leadDays||b.qualityScore-a.qualityScore||tie(a.id,b.id))
 const pick=scored.find(q=>q.reasons.length===0)
 return {currency:x.currency,sku:x.sku,requestedUnits:x.requestedUnits,ranked:scored.map(q=>({id:q.id,totalCents:q.total.toString(),leadDays:q.leadDays,qualityScore:q.qualityScore,eligible:!q.reasons.length,reasons:q.reasons})),reviewDraft:pick?{quoteId:pick.id,requestedUnits:x.requestedUnits,totalCents:pick.total.toString(),status:'human_review_required'}:null,assumptions:'Same SKU, currency and quantity; quoted quality scores and terms are supplied.',limitations:'Comparison excludes tax, changing terms and due diligence. The returned draft has no purchasing authority, is not a purchase order and is not sent to a supplier.'}
})

const measurement=z.number().finite().min(-1e6).max(1e6)
const sensorSchema=z.object({sensorId:id,unit:label,trainCount:z.number().int().min(5).max(499),multiplier:z.number().finite().min(1).max(10),minimumDeviation:z.number().finite().positive().max(1e6),samples:z.array(z.object({at:timestamp,value:measurement,fault:z.boolean()}).strict()).min(6).max(500)}).strict()
const sensors=tool(sensorSchema,'Chronological sensor anomaly evaluation',[24,68,171],{sensorId:'motor',unit:'arbitrary vibration units',trainCount:5,multiplier:3,minimumDeviation:1,samples:[1,1,2,1,1,2,8,1].map((value,i)=>({at:'2026-01-01T00:0'+i+':00Z',value,fault:i===6}))},(x,signal)=>{
 requireAccess(x.trainCount<x.samples.length&&x.samples.slice(0,x.trainCount).every(s=>!s.fault),'invalid_training_prefix',400)
 const times=x.samples.map(s=>Date.parse(s.at))
 requireAccess(times.every((t,i)=>Number.isFinite(t)&&(i===0||t>times[i-1])),'unordered_samples',400)
 function median(a:number[]){const s=[...a].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2}
 const train=x.samples.slice(0,x.trainCount).map(s=>s.value),center=median(train),mad=median(train.map(v=>Math.abs(v-center))),threshold=Math.max(x.minimumDeviation,x.multiplier*1.4826*mad)
 let tp=0,fp=0,fn=0,tn=0
 const holdout=x.samples.slice(x.trainCount).map(s=>{
  check(signal);const alert=Math.abs(s.value-center)>threshold
  if(alert&&s.fault)tp++;else if(alert)fp++;else if(s.fault)fn++;else tn++
  return {at:s.at,value:s.value,alert,declaredFault:s.fault}
 })
 return {sensorId:x.sensorId,unit:x.unit,center,mad,threshold,holdout,metrics:{truePositive:tp,falsePositive:fp,falseNegative:fn,trueNegative:tn,precisionPercent:pct(tp,tp+fp),recallPercent:pct(tp,tp+fn),falsePositiveRatePercent:pct(fp,fp+tn)},firstAlertAt:holdout.find(s=>s.alert)?.at??null,assumptions:'Fault-free declared training prefix only; robust median absolute deviation threshold, fixed before evaluating holdout labels.',limitations:'Labels and measurements are supplied, not verified sensor reads. Alerts do not establish actual equipment failure, causal prediction, downtime, work orders or safe actuation.'}
})

const sustainabilitySchema=z.object({boundary:label,period:label,factors:z.array(z.object({id,unit:label,kgCO2ePerUnit:decimal,source:label,version:label}).strict()).max(100),activities:z.array(z.object({id,scope:z.enum(['1','2','3']),unit:label,quantity:decimal,factorId:id}).strict()).min(1).max(500)}).strict()
const sustainability=tool(sustainabilitySchema,'Scope-based emissions ledger with missing-factor review',[145],{boundary:'Illustrative site',period:'2026-Q1',factors:[{id:'electricity',unit:'kWh',kgCO2ePerUnit:'0.25',source:'Sample factor, not verified',version:'example-1'}],activities:[{id:'meter-1',scope:'2',unit:'kWh',quantity:'120.5',factorId:'electricity'},{id:'fuel-1',scope:'1',unit:'L',quantity:'10',factorId:'missing'}]},(x,signal)=>{
 unique(x.factors.map(v=>v.id));unique(x.activities.map(v=>v.id))
 const totalByScope={'1':zero,'2':zero,'3':zero},unresolved:{id:string;reason:string}[]=[]
 const included=[]
 for(const a of x.activities){
  check(signal)
  const factor=x.factors.find(q=>q.id===a.factorId)
  if(!factor||factor.unit!==a.unit){unresolved.push({id:a.id,reason:factor?'unit_mismatch':'missing_factor'});continue}
  const emission=Fraction.parse(a.quantity).mul(Fraction.parse(factor.kgCO2ePerUnit))
  totalByScope[a.scope]=totalByScope[a.scope].add(emission)
  included.push({id:a.id,scope:a.scope,kgCO2e:emission.format(6),factorId:factor.id,source:factor.source,version:factor.version})
 }
 const totals=Object.fromEntries(Object.entries(totalByScope).map(([scope,v])=>[scope,v.format(6)]))
 return {boundary:x.boundary,period:x.period,included,unresolved,complete:unresolved.length===0,knownSubtotalKgCO2e:Object.values(totalByScope).reduce((a,b)=>a.add(b),zero).format(6),knownByScopeKgCO2e:totals,assumptions:'Exact multiplication and summation of user-supplied activity and factors. Unit labels must match verbatim; output rounded to six decimals.',limitations:'An unresolved line is missing, not zero emissions. Scope classification, organizational/system boundary, factor provenance, version and accuracy are caller assertions. No verified environmental or offset claim.'}
})

const slaSchema=z.object({serviceId:id,windowStart:timestamp,windowEnd:timestamp,targetBps:z.number().int().min(0).max(10000),latencyLimitMs:z.number().int().min(1).max(600_000),events:z.array(z.object({id,at:timestamp,status:z.enum(['success','error','timeout']),latencyMs:z.number().int().min(0).max(600_000)}).strict()).max(2000)}).strict()
const sla=tool(slaSchema,'Request-based SLI and error budget',[27,177],{serviceId:'checkout',windowStart:'2026-01-01T00:00:00Z',windowEnd:'2026-01-02T00:00:00Z',targetBps:9900,latencyLimitMs:250,events:[{id:'r1',at:'2026-01-01T00:01:00Z',status:'success',latencyMs:100},{id:'r2',at:'2026-01-01T00:02:00Z',status:'success',latencyMs:300}]},(x,signal)=>{
 unique(x.events.map(e=>e.id))
 const start=Date.parse(x.windowStart),end=Date.parse(x.windowEnd)
 requireAccess(Number.isFinite(start)&&Number.isFinite(end)&&start<end,'invalid_sla_window',400)
 let success=0,good=0
 for(const e of x.events){check(signal);const t=Date.parse(e.at);requireAccess(t>=start&&t<end,'event_outside_window',400);if(e.status==='success'){success++;if(e.latencyMs<=x.latencyLimitMs)good++}}
 const n=x.events.length,bad=n-good,allowed=Math.floor(n*(10000-x.targetBps)/10000)
 return {serviceId:x.serviceId,windowStart:x.windowStart,windowEnd:x.windowEnd,observed:n,success,good,bad,successPercent:pct(success,n),sliPercent:pct(good,n),errorBudgetAllowedBad:n?allowed:null,errorBudgetRemainingBad:n?allowed-bad:null,state:!n?'unknown':bad>allowed?'breached':'within_budget',reviewRequired:n>0&&bad>allowed,assumptions:'Request SLI counts a successful response no slower than the latency threshold. Input window is half-open; duplicate event IDs rejected. Error budget rounded down to whole failed requests.',limitations:'No telemetry completeness guarantee or wall-clock uptime measure. Empty window is unknown, not 100% availability. No actual escalation or SLA credits issued.'}
})

const cohortSchema=z.object({cohortId:id,weeks:z.number().int().min(1).max(26),completeWeeks:z.array(z.boolean()).min(1).max(26),members:z.array(z.object({id,activeWeeks:z.array(z.number().int().min(0).max(25)).max(26)}).strict()).min(1).max(500)}).strict()
const cohort=tool(cohortSchema,'Cohort adoption and retention review',[54,178],{cohortId:'onboarded',weeks:3,completeWeeks:[true,true,false],members:[{id:'a',activeWeeks:[0,1]},{id:'b',activeWeeks:[0]},{id:'c',activeWeeks:[1]}]},(x,signal)=>{
 unique(x.members.map(m=>m.id))
 requireAccess(x.completeWeeks.length===x.weeks,'coverage_length_mismatch',400)
 const counts=Array(x.weeks).fill(0) as number[]
 for(const m of x.members){check(signal);requireAccess(new Set(m.activeWeeks).size===m.activeWeeks.length&&m.activeWeeks.every(w=>w<x.weeks),'invalid_activity_week',400);for(const w of m.activeWeeks)counts[w]++}
 const weeks=counts.map((count,w)=>({week:w,coverageComplete:x.completeWeeks[w],active:x.completeWeeks[w]?count:null,cohortDenominator:x.members.length,activePercent:x.completeWeeks[w]?pct(count,x.members.length):null}))
 return {cohortId:x.cohortId,cohortSize:x.members.length,weeks,assumptions:'Fixed supplied cohort; each member counted at most once per week. Completeness must be declared, incomplete weeks are unknown.',limitations:'Week activity is not necessarily renewal, causal satisfaction, revenue or predictive churn. No individual targeting or messages.'}
})

const probabilitySchema=z.object({baselineBps:z.number().int().min(0).max(10000),predictions:z.array(z.object({id,probabilityBps:z.number().int().min(0).max(10000),outcome:z.boolean()}).strict()).min(1).max(1000)}).strict()
const calibration=tool(probabilitySchema,'Binary probability calibration and scoring',[133],{baselineBps:5000,predictions:[{id:'a',probabilityBps:9000,outcome:true},{id:'b',probabilityBps:2000,outcome:false},{id:'c',probabilityBps:7000,outcome:true},{id:'d',probabilityBps:1000,outcome:false}]},(x,signal)=>{
 unique(x.predictions.map(p=>p.id))
 let error=0n,baselineError=0n
 const bins=Array.from({length:10},()=>({items:0,predictionSum:0,positive:0}))
 for(const p of x.predictions){
  check(signal);const actual=p.outcome?10000:0,b=bins[Math.min(9,Math.floor(p.probabilityBps/1000))]
  error+=bi(p.probabilityBps-actual)**2n;baselineError+=bi(x.baselineBps-actual)**2n
  b.items++;b.predictionSum+=p.probabilityBps;b.positive+=Number(p.outcome)
 }
 const denominator=100_000_000n*bi(x.predictions.length)
 return {sampleCount:x.predictions.length,brierScore:new Fraction(error,denominator).format(8),baselineBrierScore:new Fraction(baselineError,denominator).format(8),bins:bins.map((b,i)=>({lowerBps:i*1000,upperBps:(i+1)*1000,lastUpperInclusive:i===9,samples:b.items,meanProbabilityPercent:b.items?f(b.predictionSum).div(f(b.items*100)).format(4):null,observedPositivePercent:pct(b.positive,b.items)})),assumptions:'Binary outcome and out-of-sample probability vectors supplied; reference probability declared before scoring. Lower Brier score is better.',limitations:'Descriptive bins, not calibrated predictive distributions or a hypothesis test. Holdout provenance, independence and distribution shift are not verified.'}
})

const projectSchema=z.object({deadline:minutes,tasks:z.array(z.object({id,duration:minutes,dependsOn:z.array(id).max(40)}).strict()).min(1).max(100)}).strict()
const projects=tool(projectSchema,'Project critical path and deadline analysis',[168,132],{deadline:40,tasks:[{id:'design',duration:10,dependsOn:[]},{id:'build',duration:20,dependsOn:['design']},{id:'test',duration:5,dependsOn:['build']},{id:'docs',duration:10,dependsOn:['design']}]},(x,signal)=>{
 unique(x.tasks.map(t=>t.id))
 const ids=new Set(x.tasks.map(t=>t.id))
 for(const t of x.tasks){unique(t.dependsOn);requireAccess(t.dependsOn.every(d=>ids.has(d)&&d!==t.id),'unknown_or_self_dependency',400)}
 const tasks=[...x.tasks].sort((a,b)=>tie(a.id,b.id))
 const times=new Map<string,{start:number,finish:number,lateStart:number,lateFinish:number}>(),ordered:typeof tasks=[]
 while(ordered.length<tasks.length){
  check(signal);const t=tasks.find(t=>!times.has(t.id)&&t.dependsOn.every(d=>times.has(d)))
  requireAccess(t,'dependency_cycle',400)
  const start=Math.max(0,...t.dependsOn.map(d=>times.get(d)!.finish));times.set(t.id,{start,finish:start+t.duration,lateStart:0,lateFinish:0});ordered.push(t)
 }
 const makespan=Math.max(...Array.from(times.values(),t=>t.finish))
 for(const task of [...ordered].reverse()){
  check(signal)
  const children=tasks.filter(t=>t.dependsOn.includes(task.id)),t=times.get(task.id)!
  t.lateFinish=children.length?Math.min(...children.map(c=>times.get(c.id)!.lateStart)):makespan
  t.lateStart=t.lateFinish-task.duration
 }
 const timeline=ordered.map(t=>{const v=times.get(t.id)!;return {id:t.id,earliestStart:v.start,earliestFinish:v.finish,latestStart:v.lateStart,latestFinish:v.lateFinish,totalSlack:v.lateStart-v.start,critical:v.lateStart===v.start}})
 return {makespan,deadline:x.deadline,deadlineFeasible:makespan<=x.deadline,criticalTasks:timeline.filter(t=>t.critical).map(t=>t.id),timeline,assumptions:'Finish-to-start dependencies, fixed durations and unlimited concurrent resources. Latest starts and slack measured against the earliest project completion.',limitations:'Critical path is a precedence-only lower bound with no resource calendar, sprint capacities, risk register, task creation or live schedule change.'}
})

const contagionSchema=z.object({currency:z.string().regex(/^[A-Z]{3}$/),entities:z.array(z.object({id,capitalCents:z.number().int().min(1).max(1_000_000_000),shockLossCents:amount,recoveryBps:z.number().int().min(0).max(10000)}).strict()).min(2).max(40),exposures:z.array(z.object({creditor:id,debtor:id,exposureCents:amount}).strict()).max(200)}).strict()
const contagion=tool(contagionSchema,'Synthetic financial contagion stress scenario',[49],{currency:'USD',entities:[{id:'a',capitalCents:100,shockLossCents:100,recoveryBps:5000},{id:'b',capitalCents:60,shockLossCents:0,recoveryBps:2500},{id:'c',capitalCents:30,shockLossCents:0,recoveryBps:0}],exposures:[{creditor:'b',debtor:'a',exposureCents:140},{creditor:'c',debtor:'b',exposureCents:50}]},(x,signal)=>{
 unique(x.entities.map(e=>e.id))
 const entities=[...x.entities].sort((a,b)=>tie(a.id,b.id)),map=new Map(entities.map(e=>[e.id,e]))
 const pairs=x.exposures.map(e=>JSON.stringify([e.creditor,e.debtor]))
 unique(pairs)
 requireAccess(x.exposures.every(e=>map.has(e.creditor)&&map.has(e.debtor)&&e.creditor!==e.debtor),'unknown_or_self_exposure',400)
 const losses=new Map(entities.map(e=>[e.id,bi(e.shockLossCents)*10000n])),defaultRound=new Map<string,number>()
 const rounds:{round:number;defaulted:string[];creditLosses:{creditor:string;debtor:string;lossCents:string}[]}[]=[]
 // Loss values are integer ten-thousandths of a cent before exact summation.
 const fmt=(n:bigint)=>new Fraction(n,10000n).format(4)
 while(rounds.length<entities.length){
  check(signal)
  const failed=entities.filter(e=>!defaultRound.has(e.id)&&losses.get(e.id)!>=bi(e.capitalCents)*10000n)
  if(!failed.length)break
  for(const e of failed)defaultRound.set(e.id,rounds.length)
  const creditLosses=[]
  for(const e of failed){
   for(const exposure of x.exposures.filter(v=>v.debtor===e.id)){
    check(signal)
    const loss=bi(exposure.exposureCents)*bi(10000-e.recoveryBps)
    losses.set(exposure.creditor,losses.get(exposure.creditor)!+loss)
    creditLosses.push({creditor:exposure.creditor,debtor:exposure.debtor,lossCents:fmt(loss)})
   }
  }
  rounds.push({round:rounds.length,defaulted:failed.map(e=>e.id),creditLosses})
 }
 return {currency:x.currency,rounds,entities:entities.map(e=>({id:e.id,lossCents:fmt(losses.get(e.id)!),remainingCapitalCents:fmt(bi(e.capitalCents)*10000n-losses.get(e.id)!),defaultRound:defaultRound.get(e.id)??null})),totalDefaulted:defaultRound.size,assumptions:'Synthetic fixed counterparty exposures, initial capital, exogenous losses and recovery probabilities expressed as fixed recovery fractions. A capital-depleting loss counts as default and each debtor transmits credit losses once; within-round defaults evaluated simultaneously.',limitations:'Deterministic stress propagation is not a calibrated likelihood, solvency determination, market prediction, investment recommendation or real counterparty observation. No liquidity, netting, collateral, timing or regulatory capital model.'}
})

const fraudSchema=z.object({currency:z.string().regex(/^[A-Z]{3}$/),highAmountCents:z.number().int().min(1).max(1_000_000_000),duplicateWindowSeconds:z.number().int().min(1).max(3600),burstWindowSeconds:z.number().int().min(1).max(3600),burstMinTransactions:z.number().int().min(2).max(20),transactions:z.array(z.object({id,accountId:id,merchantId:id,amountCents:amount,at:timestamp,declaredFraud:z.boolean()}).strict()).min(1).max(1000)}).strict()
const fraud=tool(fraudSchema,'Synthetic transaction fraud-rule holdout review',[52,170],{currency:'USD',highAmountCents:10000,duplicateWindowSeconds:60,burstWindowSeconds:120,burstMinTransactions:4,transactions:[{id:'t1',accountId:'a',merchantId:'m',amountCents:1200,at:'2026-01-01T00:00:00Z',declaredFraud:false},{id:'t2',accountId:'a',merchantId:'m',amountCents:1200,at:'2026-01-01T00:00:30Z',declaredFraud:true},{id:'t3',accountId:'b',merchantId:'n',amountCents:15000,at:'2026-01-01T00:01:00Z',declaredFraud:false}]},(x,signal)=>{
 unique(x.transactions.map(t=>t.id))
 const transactions=x.transactions.map(t=>({...t,ms:Date.parse(t.at)})).sort((a,b)=>a.ms-b.ms||tie(a.id,b.id))
 requireAccess(transactions.every(t=>Number.isFinite(t.ms)),'invalid_transaction_timestamp',400)
 const lastFingerprint=new Map<string,{id:string;ms:number}>(),accountHistory=new Map<string,{id:string;ms:number}[]>()
 let tp=0,fp=0,fn=0,tn=0
 const rows=transactions.map(t=>{
  check(signal)
  const fingerprint=JSON.stringify([t.accountId,t.merchantId,t.amountCents]),last=lastFingerprint.get(fingerprint)
  const prior=(accountHistory.get(t.accountId)||[]).filter(p=>t.ms-p.ms<=x.burstWindowSeconds*1000)
  const flags:string[]=[],supportingPriorIds=new Set<string>()
  if(t.amountCents>=x.highAmountCents)flags.push('high_amount')
  if(last&&t.ms-last.ms<=x.duplicateWindowSeconds*1000){flags.push('repeat_account_merchant_amount');supportingPriorIds.add(last.id)}
  if(prior.length+1>=x.burstMinTransactions){flags.push('rapid_transaction_sequence');for(const p of prior.slice(-(x.burstMinTransactions-1)))supportingPriorIds.add(p.id)}
  lastFingerprint.set(fingerprint,{id:t.id,ms:t.ms})
  accountHistory.set(t.accountId,[...prior,{id:t.id,ms:t.ms}])
  const review=flags.length>0
  if(review&&t.declaredFraud)tp++;else if(review)fp++;else if(t.declaredFraud)fn++;else tn++
  return {id:t.id,at:t.at,flags,supportingPriorIds:[...supportingPriorIds],reviewRequired:review,declaredFraud:t.declaredFraud}
 })
 return {currency:x.currency,rows,metrics:{truePositive:tp,falsePositive:fp,falseNegative:fn,trueNegative:tn,precisionPercent:pct(tp,tp+fp),recallPercent:pct(tp,tp+fn),falsePositiveRatePercent:pct(fp,fp+tn)},assumptions:'Fixed user-defined rules applied chronologically to synthetic pseudonymous records; assessor-provided labels are used only for scoring. Equal timestamps ordered by supplied ID. Each flag includes supporting earlier transaction IDs where applicable.',limitations:'Flag is a review candidate, not a fraud finding. Repeated legitimate payments may produce alerts. No detection of identity theft, verified transactions, investigation workflow, personal data lookup, account action or automatic blocking.'}
})

export const analyticsTools={
 revenue_reconciliation:revenue,
 pricing_comparison:pricing,
 project_allocation:allocation,
 inventory_review:inventory,
 shipment_route:route,
 procurement_review:quotes,
 sensor_anomaly:sensors,
 sustainability_ledger:sustainability,
 sla_review:sla,
 cohort_retention:cohort,
 probability_calibration:calibration,
 project_critical_path:projects,
 financial_contagion:contagion,
 fraud_review:fraud,
}
