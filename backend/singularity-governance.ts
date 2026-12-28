import {createHash} from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'

function check(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
const key=z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/)
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
 const time=Date.parse(s+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===s
},'Invalid UTC calendar date')
const day=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function unique(ids:string[]){requireAccess(new Set(ids).size===ids.length,'duplicate_record_id',400)}
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(data:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){check(signal);const p=schema.safeParse(raw);requireAccess(p.success,'singularity_invalid_parameters',400);const result=run(p.data,signal);check(signal);return result}}
}

/** Input digest only; no confidential document contents in ledger fixtures. */
const receiptSchema=z.object({id:key,decisionDigest:digest,previousDigest:digest,receiptDigest:digest}).strict()
const genesis='0'.repeat(64)
const fixtureHead={id:'review-1',decisionDigest:hash({synthetic:true,decision:'review'}),previousDigest:genesis}
const ledger=tool('Decision receipt chain verification',[30,61,180],
 z.object({anchor:digest,receipts:z.array(receiptSchema).min(1).max(300)}).strict(),
 {anchor:genesis,receipts:[{...fixtureHead,receiptDigest:hash([fixtureHead.id,fixtureHead.decisionDigest,fixtureHead.previousDigest])}]},
 (x,signal)=>{
  unique(x.receipts.map(r=>r.id));let expected=x.anchor
  const failures:{id:string;reason:string}[]=[]
  for(const r of x.receipts){check(signal);if(r.previousDigest!==expected)failures.push({id:r.id,reason:'broken_link'});if(hash([r.id,r.decisionDigest,r.previousDigest])!==r.receiptDigest)failures.push({id:r.id,reason:'receipt_digest_mismatch'});expected=r.receiptDigest}
  return {verified:failures.length===0,checked:x.receipts.length,head:expected,failures,algorithm:'SHA-256 over JSON array [id, decisionDigest, previousDigest]',limitations:'Checks supplied chain integrity relative to its supplied anchor. A rewritten entire chain can pass unless the anchor/head is independently trusted. Not a signature, blockchain, or source authenticity proof.'}
 })
const obligation=tool('Contract obligation calendar',[143,167,34],
 z.object({asOf:date,obligations:z.array(z.object({id:key,sourceReference:z.string().trim().min(1).max(160),owner:key,due:date,completed:date.optional()}).strict()).min(1).max(300)}).strict(),
 {asOf:'2026-12-25',obligations:[{id:'renewal-review',sourceReference:'Illustrative agreement §4',owner:'legal-review',due:'2026-12-30'}]},
 (x,signal)=>{
  unique(x.obligations.map(r=>r.id));const asOf=day(x.asOf)
  const records=x.obligations.map(r=>{check(signal);requireAccess(!r.completed||day(r.completed)<=asOf,'future_completion',400);const remaining=day(r.due)-asOf;return {...r,daysUntilDue:remaining,status:r.completed?(day(r.completed)>day(r.due)?'completed_late':'completed'):remaining<0?'overdue':remaining<=7?'due_within_7_days':'scheduled'}})
  return {asOf:x.asOf,records,overdue:records.filter(r=>r.status==='overdue').length,upcoming:records.filter(r=>r.status==='due_within_7_days').length,limitations:'Dates and source references are supplied by the user. No clause extraction, legal interpretation, notification, legal decision or external commitment.'}
 })
const retention=tool('Retention review queue',[44,79,128],
 z.object({asOf:date,records:z.array(z.object({id:key,classification:z.enum(['public','internal','confidential','restricted']),owner:key,retainUntil:date,legalHold:z.boolean()}).strict()).min(1).max(300)}).strict(),
 {asOf:'2026-12-25',records:[{id:'fixture-a',owner:'records',classification:'internal',retainUntil:'2026-12-01',legalHold:false},{id:'fixture-b',owner:'records',classification:'restricted',retainUntil:'2026-12-01',legalHold:true}]},
 (x,signal)=>{
  unique(x.records.map(r=>r.id))
  const items=x.records.map(r=>{check(signal);return {id:r.id,owner:r.owner,classification:r.classification,retainUntil:r.retainUntil,disposition:r.legalHold?'hold_no_action':day(r.retainUntil)<day(x.asOf)?'eligible_for_human_review':'retain'}})
  return {items,eligibleForReview:items.filter(r=>r.disposition==='eligible_for_human_review').length,held:items.filter(r=>r.disposition==='hold_no_action').length,limitations:'Review of supplied retention policy dates only. Never deletes, expires, exposes or modifies stored data. Legal holds take precedence; authorized review required.'}
 })
const location=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict()
function distance(a:z.infer<typeof location>,b:z.infer<typeof location>){
 const rad=Math.PI/180,da=(b.latitude-a.latitude)*rad,db=(b.longitude-a.longitude)*rad
 const h=Math.sin(da/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(db/2)**2
 return 6371.0088*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))
}
const geography=tool('Geospatial nearest-facility review',[136,173],
 z.object({consentedOrSynthetic:z.literal(true),points:z.array(z.object({id:key,coordinate:location}).strict()).min(1).max(200),facilities:z.array(z.object({id:key,coordinate:location}).strict()).min(1).max(50),radiusKm:z.number().min(0).max(21000)}).strict(),
 {consentedOrSynthetic:true,points:[{id:'synthetic-point',coordinate:{latitude:0,longitude:0}}],facilities:[{id:'synthetic-facility',coordinate:{latitude:0,longitude:1}}],radiusKm:150},
 (x,signal)=>{
  unique(x.points.map(p=>p.id));unique(x.facilities.map(p=>p.id))
  return {coordinateSystem:'WGS84 latitude/longitude; spherical Haversine approximation',points:x.points.map(p=>{check(signal);const ranked=x.facilities.map(f=>({facility:f.id,distanceKm:distance(p.coordinate,f.coordinate)})).sort((a,b)=>a.distanceKm-b.distanceKm||a.facility.localeCompare(b.facility));return {id:p.id,nearest:ranked[0],withinRadius:ranked.filter(f=>f.distanceKm<=x.radiusKm)}}),limitations:'Uses supplied consented or synthetic coordinates, not external maps or live traffic. Great-circle distance is not road distance, route time, or precise ellipsoidal distance.'}
 })
const workload=tool('Human and AI workload conflict review',[22,164,168],
 z.object({people:z.array(z.object({id:key,kind:z.enum(['human','agent']),capacityMinutes:z.number().int().min(1).max(10080)}).strict()).min(1).max(100),assignments:z.array(z.object({id:key,assignee:key,startMinute:z.number().int().min(0).max(10080),endMinute:z.number().int().min(1).max(10080)}).strict()).min(1).max(300)}).strict(),
 {people:[{id:'fixture-human',kind:'human',capacityMinutes:60},{id:'fixture-agent',kind:'agent',capacityMinutes:120}],assignments:[{id:'review-1',assignee:'fixture-human',startMinute:0,endMinute:45},{id:'review-2',assignee:'fixture-human',startMinute:30,endMinute:65}]},
 (x,signal)=>{
  unique(x.people.map(p=>p.id));unique(x.assignments.map(p=>p.id));const ids=new Set(x.people.map(p=>p.id))
  requireAccess(x.assignments.every(a=>ids.has(a.assignee)&&a.endMinute>a.startMinute),'invalid_assignment',400)
  return {people:x.people.map(p=>{check(signal);const work=x.assignments.filter(a=>a.assignee===p.id).sort((a,b)=>a.startMinute-b.startMinute||a.id.localeCompare(b.id));const conflicts:string[][]=[];for(let i=0;i<work.length;i++){check(signal);for(let j=i+1;j<work.length&&work[j].startMinute<work[i].endMinute;j++)conflicts.push([work[i].id,work[j].id])}
   const assignedMinutes=work.reduce((s,a)=>s+a.endMinute-a.startMinute,0);return {id:p.id,kind:p.kind,assignedMinutes,capacityMinutes:p.capacityMinutes,overCapacity:assignedMinutes>p.capacityMinutes,conflicts}}),limitations:'Checks supplied planned intervals and declared capacity. Overlaps count as assigned demand; not actual worked hours, employee evaluation, payroll, legal advice or authorization to reschedule.'}
 })
export const governanceTools={receipt_chain:ledger,obligation_calendar:obligation,retention_review:retention,nearest_facility:geography,workload_review:workload}
