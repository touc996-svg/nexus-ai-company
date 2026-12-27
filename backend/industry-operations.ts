import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {authenticate,hasRecentStepUp,membership} from './accounts.ts'
import {audit,requireAccess,scope,type SQL,type Store} from './db.ts'
import {industryTemplates,type IndustryTemplate,type Offering} from '../lib/industry-templates.ts'
import {industryById} from '../lib/industries.ts'
import {storeKnowledgeVersion} from './knowledge.ts'
import type {Vault} from './security.ts'

const id=z.string().regex(/^[a-z0-9-]{1,64}$/), uuid=z.string().uuid(), day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const quoteSchema=z.object({op:z.literal('quote'),requestId:uuid,profile:id,item:id,kind:z.enum(['reservation','membership']),
 date:day.optional(),endDate:day.optional(),minute:z.number().int().min(0).max(1439).optional(),guests:z.number().int().min(1).max(10).default(1),
 extras:z.array(z.object({item:id,quantity:z.number().int().min(1).max(10)}).strict()).max(12).default([])}).strict()
const input=z.discriminatedUnion('op',[
 z.object({op:z.literal('overview')}).strict(),
 z.object({op:z.literal('provision'),template:id,confirmSynthetic:z.literal(true)}).strict(),
 z.object({op:z.literal('publication'),published:z.boolean()}).strict(),
 quoteSchema,
 z.object({op:z.literal('confirm'),id:uuid}).strict(),
 z.object({op:z.literal('cancel'),id:uuid}).strict(),
 z.object({op:z.literal('freeze'),id:uuid}).strict(),
 z.object({op:z.literal('resume'),id:uuid}).strict(),
 z.object({op:z.literal('apply'),requestId:uuid,profile:id,vacancy:id,confirmSynthetic:z.literal(true)}).strict(),
 z.object({op:z.literal('review'),id:uuid}).strict(),
 z.object({op:z.literal('withdraw'),id:uuid}).strict(),
 z.object({op:z.literal('enroll'),consent:z.literal(true)}).strict(),
 z.object({op:z.literal('reschedule'),id:uuid,date:day,endDate:day.optional(),minute:z.number().int().min(0).max(1439).optional()}).strict(),
 z.object({op:z.literal('pay'),id:uuid,requestId:uuid,cents:z.number().int().positive().max(1_000_000_000),confirmSynthetic:z.literal(true)}).strict(),
 z.object({op:z.literal('renew'),id:uuid,requestId:uuid}).strict(),
 z.object({op:z.literal('requestRefund'),id:uuid,requestId:uuid,cents:z.number().int().positive().max(1_000_000_000)}).strict(),
 z.object({op:z.literal('support'),profile:id,requestId:uuid,category:z.enum(['booking','billing','service','accessibility','other'])}).strict(),
 z.object({op:z.literal('decide'),id:uuid,approve:z.boolean()}).strict(),
])
type Quote=z.infer<typeof quoteSchema>
const minutesPerDay=1440
function dateMinute(d:string){const t=Date.parse(d+'T00:00:00Z');requireAccess(Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d,'invalid_date',400);return t/60000}
function localMinute(now:number){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));const value=(k:string)=>parts.find(x=>x.type===k)!.value;return dateMinute(value('year')+'-'+value('month')+'-'+value('day'))+Number(value('hour'))*60+Number(value('minute'))}
const find=(rows:Offering[],key:string)=>{const x=rows.find(v=>v.id===key);requireAccess(x,'offering_not_found',404);return x}
const money=(n:number)=>{requireAccess(Number.isSafeInteger(n)&&n>=0&&n<=1_000_000_000,'amount_limit',400);return n}
type Line={id:string;name:string;quantity:number;unitCents:number;totalCents:number;basis:string}
export function industryQuote(site:IndustryTemplate,q:Quote,now:number){
 const selected=find(q.kind==='membership'?site.plans:site.services,q.item)
 requireAccess(!selected.eligibility&&!selected.maxCents,'human_review_required',409)
 const lines:Line[]=[],included=new Set(selected.includes||[]),seen=new Set([selected.id])
 let start:number|null=null,end:number|null=null,nights=1,resource:string|null=null
 if(q.kind==='reservation'){
  requireAccess(selected.resource&&q.date,'reservation_unavailable',400);resource=selected.resource
  start=dateMinute(q.date)
  if(selected.unit==='night'){
   requireAccess(q.endDate&&q.minute===undefined,'dates_required',400)
   end=dateMinute(q.endDate);nights=(end-start)/minutesPerDay
   requireAccess(nights>=1&&nights<=30&&q.guests<=(selected.occupancy||1),'stay_or_occupancy_invalid',400)
   requireAccess(start+900>=localMinute(now),'past_reservation',400)
  }else{
   requireAccess(q.minute!==undefined&&q.minute%30===0&&!q.endDate&&q.guests===1&&selected.duration,'appointment_time_invalid',400)
   start+=q.minute;end=start+selected.duration
   requireAccess(start>=localMinute(now),'past_reservation',400)
  }
  requireAccess(start<=localMinute(now)+365*minutesPerDay,'reservation_horizon',400)
 }else requireAccess(!q.date&&!q.endDate&&q.minute===undefined&&q.guests===1,'membership_fields_invalid',400)
 const push=(o:Offering,count:number,basis:string)=>{const total=money(o.cents*count);lines.push({id:o.id,name:o.name,quantity:count,unitCents:o.cents,totalCents:total,basis})}
 push(selected,selected.unit==='night'?nights:1,selected.unit)
 if(q.kind==='membership'&&selected.enrollmentCents)push({id:'enrollment',name:'Enrollment fee',cents:selected.enrollmentCents,description:'One-time',unit:'once'},1,'once')
 for(const extra of q.extras){
  requireAccess(!seen.has(extra.item)&&!included.has(extra.item),'included_or_duplicate_item',409)
  const o=find(site.services,extra.item);seen.add(o.id)
  requireAccess(!o.eligibility&&!o.maxCents&&!o.includes?.some(x=>seen.has(x)),'human_review_or_duplicate_required',409)
  if(o.resource){
   requireAccess(q.kind==='reservation'&&selected.unit!=='night'&&o.resource===resource&&o.unit==='once'&&o.duration&&extra.quantity===1,'separate_reservation_required',400)
   end!+=o.duration
  }
  let count=extra.quantity
  if(o.unit==='night'||o.unit==='person-night'||o.unit==='stay'){
   requireAccess(selected.unit==='night'&&!o.resource,'stay_required',400)
   if(o.unit==='person-night'){requireAccess(extra.quantity===q.guests&&!included.has(o.id==='breakfast'?'breakfast':o.id),'included_or_guest_mismatch',409);count*=nights}
   else if(o.unit==='night'){requireAccess(extra.quantity===1,'one_per_night',400);count=nights}
   else requireAccess(extra.quantity===1,'one_per_stay',400)
  }else requireAccess(o.unit==='once','recurring_or_variable_addon_requires_review',400)
  if(o.id==='extra-breakfast'&&included.has('breakfast'))requireAccess(false,'included_or_duplicate_item',409)
  if(['valet','self-parking'].includes(o.id))requireAccess(!(seen.has('valet')&&seen.has('self-parking')),'choose_one_parking',409)
  push(o,count,o.unit)
  for(const v of o.includes||[])included.add(v)
 }
 if(start!==null&&end!==null&&selected.unit!=='night'){
  const weekday=new Date(Math.floor(start/minutesPerDay)*86400000).getUTCDay(),[open,close]=site.hours[weekday],offset=start%minutesPerDay
  requireAccess(offset>=open*60&&offset+(end-start)<=close*60&&close>open,'outside_business_hours',409)
 }
 const subtotal=money(lines.reduce((s,l)=>s+l.totalCents,0)),tax=money(Math.floor((subtotal*site.taxBps+5000)/10000))
 return {kind:q.kind,item:selected.id,resource,start,end,lines,subtotal,tax,total:money(subtotal+tax),currency:site.currency,synthetic:true,guests:q.guests,nights:selected.unit==='night'?nights:null,incidentalAuthorizationCents:selected.unit==='night'?10000*nights:0,request:q}
}
/** Half-open capacity intervals; end events sort before starts. Site lock serializes confirmations. */
export function peakOverlap(rows:{start_min:number|string;end_min:number|string}[],start:number,end:number){
 const events:[number,number][]=[]
 for(const r of rows){const a=Math.max(start,Number(r.start_min)),b=Math.min(end,Number(r.end_min));if(a<b)events.push([a,1],[b,-1])}
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let running=0,peak=0;for(const [,delta] of events){running+=delta;peak=Math.max(peak,running)}return peak
}
async function available(q:SQL,office:string,site:IndustryTemplate,resource:string,start:number,end:number,exclude=''){
 const capacity=site.resources[resource];requireAccess(Number.isInteger(capacity)&&capacity>0,'resource_unavailable',409)
 const rows=await q("SELECT start_min,end_min FROM nexus_industry_slots WHERE office=$1 AND resource=$2 AND start_min<$4 AND end_min>$3 AND operation_id<>$5",[office,resource,start,end,exclude])
 return capacity-peakOverlap(rows as {start_min:number;end_min:number}[],start,end)
}
function catalogText(t:IndustryTemplate){
 const money=(c:number)=>'$'+(c/100).toFixed(2)
 return [
 {title:'Fictional business profile and policies',text:[t.name,t.tagline,'Synthetic demonstration; never charge real cards or provide clinical decisions.',t.contact,'Hours (Sunday through Saturday, America/New_York): '+JSON.stringify(t.hours),...t.facilities,...t.policies].join('\n')},
 {title:'Published catalog, prices and inclusions',text:[...t.plans,...t.services].map(x=>[x.name,money(x.cents)+(x.maxCents?'–'+money(x.maxCents):''),x.unit,x.description,x.enrollmentCents!==undefined?'Enrollment '+money(x.enrollmentCents):'',x.eligibility||''].filter(Boolean).join(' · ')).join('\n')},
 {title:'Fictional careers and benefits',text:[...t.vacancies.map(v=>v.title+' · '+v.pay+' · '+v.requirements),...t.benefits,'Do not submit real personal information; no autonomous hiring.'].join('\n')}
 ]
}
async function provision(q:SQL,box:Vault,uid:number,t:IndustryTemplate,now:number){
 // Serialize per operator; existing credentials, user accounts, and other companies are never modified.
 await q('SELECT id FROM people WHERE id=$1 FOR UPDATE',[uid])
 const [previous]=await q('SELECT office FROM nexus_industry_sites WHERE owner_uid=$1 AND template_id=$2',[uid,t.id])
 if(previous){await membership(q,uid,previous.office,true);return {office:previous.office,alreadyExists:true}}
 const office='demo-'+randomUUID().replaceAll('-','').slice(0,18),industry=industryById(t.industry)!
 const summary={name:t.name,area:'Fictional demonstration',sector:industry.sector,industry:industry.id,services:t.services.slice(0,7).map(s=>[s.name,s.description.slice(0,100)]),companySize:'enterprise',objectives:['customer_service','automation','knowledge'],preferredLanguage:'en',private:true,hours:[9,10,11,12,13,14,15,16]}
 await q('INSERT INTO organizations(id,catalog) VALUES($1,$2)',[office,JSON.stringify(summary)])
 await q("INSERT INTO members(office,uid,role) VALUES($1,$2,'manager')",[office,uid])
 await scope(q,uid,office)
 await q('INSERT INTO nexus_industry_sites(office,owner_uid,template_id,revision,catalog,published,created_at) VALUES($1,$2,$3,1,$4,true,$5)',[office,uid,t.id,JSON.stringify(t),now])
 for(const [kind,count,label] of [['customer',t.customerCount,t.customerLabel],['staff',t.staffCount,'Employee']] as const){
  await q("INSERT INTO nexus_industry_people(office,id,kind,label) SELECT $1,$2||'-'||g::text,$2,$3||' '||lpad(g::text,4,'0') FROM generate_series(1,$4::int) g",[office,kind,'Synthetic '+label,count])
 }
 for(const doc of catalogText(t)){
  const id=randomUUID(),payload=box.seal('knowledge:'+id,doc.text)
  await q("INSERT INTO knowledge(id,office,title,audience,payload,updated,version) VALUES($1,$2,$3,'customer',$4,$5,1)",[id,office,doc.title,payload,now])
  await storeKnowledgeVersion(q,box,office,uid,{id,version:1,title:doc.title,audience:'customer',payload},now)
 }
 await audit(q,uid,'industry.synthetic_provisioned',true,office)
 return {office,alreadyExists:false}
}
export async function publicIndustry(db:Store,office:string){requireAccess(/^demo-[a-f0-9]{18}$/.test(office),'missing',404);return db.tx(async q=>{
 const [site]=await q('SELECT office,catalog,revision FROM nexus_industry_sites WHERE office=$1 AND published AND synthetic',[office])
 requireAccess(site,'missing',404);return {office:site.office,catalog:site.catalog,revision:site.revision,synthetic:true}
})}
async function event(q:SQL,office:string,uid:number,id:string,name:string,now:number){
 await q('INSERT INTO nexus_industry_events(office,operation_id,event,actor,created_at) VALUES($1,$2,$3,$4,$5)',[office,id,name,uid,now]);await audit(q,uid,'industry.'+name,true,office)
}
async function balance(q:SQL,office:string,operation:string){
 const entries=await q('SELECT kind,coalesce(sum(cents),0) AS cents FROM nexus_industry_journal WHERE office=$1 AND operation_id=$2 GROUP BY kind',[office,operation])
 const amount=(kind:string)=>Number(entries.find(r=>r.kind===kind)?.cents||0)
 const invoice=amount('invoice'),credit=amount('credit'),payment=amount('payment'),refund=amount('refund')
 return {invoice,credit,payment,refund,due:invoice-credit-payment+refund,netPaid:payment-refund}
}
async function journal(q:SQL,office:string,operation:string,entry:string,kind:string,cents:number,uid:number,now:number){
 money(cents);await q('INSERT INTO nexus_industry_journal(office,operation_id,entry_id,kind,cents,actor,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[office,operation,entry,kind,cents,uid,now])
}
async function ensureInvoice(q:SQL,office:string,op:Record<string,any>,uid:number,now:number){
 const past=await q("SELECT 1 FROM nexus_industry_journal WHERE office=$1 AND operation_id=$2 AND kind='invoice'",[office,op.id])
 if(!past.length)await journal(q,office,op.id,'initial:'+op.id,'invoice',Number(op.amount_cents),uid,now)
}
export function industryOperations(db:Store,box:Vault){return async(cookie:string,uid:number,office:string,now:number,raw:unknown,customer=false)=>db.tx(async q=>{
 const parsed=input.safeParse(raw);requireAccess(parsed.success,'invalid',400);const c=parsed.data
 const user=await authenticate(q,cookie,now,true);requireAccess(user.id===uid,'signin',401)
 await scope(q,uid,office)
 let own:string|undefined
 if(customer){
  requireAccess(/^demo-[a-f0-9]{18}$/.test(office),'missing',404)
  const [site]=await q('SELECT office FROM nexus_industry_sites WHERE office=$1 AND published AND synthetic',[office]);requireAccess(site,'missing',404)
  requireAccess(['enroll','overview','quote','apply','confirm','cancel','freeze','resume','withdraw','reschedule','pay','renew','requestRefund','support'].includes(c.op),'customer_operation_denied')
  await q("SELECT pg_advisory_xact_lock(hashtext($1))",[office])
  const [profile]=await q('SELECT id FROM nexus_industry_people WHERE office=$1 AND account_uid=$2',[office,uid]);own=profile?.id
  if(c.op==='enroll'){
   if(own)return {profile:own,alreadyExists:true}
   own='self-'+randomUUID();await q("INSERT INTO nexus_industry_people(office,id,kind,label,account_uid) VALUES($1,$2,'customer','Synthetic self-service account',$3)",[office,own,uid]);return {profile:own}
  }
  if(c.op==='overview'&&!own)return {profile:null,synthetic:true}
  requireAccess(own,'enrollment_required',403)
  if('profile' in c)requireAccess(c.profile===own,'profile_not_found',404)
 }else{
  requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
  requireAccess(c.op!=='enroll','customer_only',400)
  await q("SELECT pg_advisory_xact_lock(hashtext($1))",[office])
 }
 if(c.op==='provision'){requireAccess(hasRecentStepUp(user,now),'reauth');const t=industryTemplates.find(t=>t.id===c.template);requireAccess(t,'template_not_found',404);return provision(q,box,uid,t,now)}
 if(c.op==='overview'){
  const [site]=await q('SELECT office,catalog,revision,published FROM nexus_industry_sites WHERE office=$1',[office])
  if(!site)return {site:null,templates:industryTemplates.map(({id,name,industry})=>({id,name,industry}))}
  const profiles=await q("SELECT id,label FROM nexus_industry_people WHERE office=$1 AND kind='customer' AND ($2::text IS NULL OR id=$2) ORDER BY id LIMIT 1000",[office,own||null])
  const staff=await q("SELECT count(*) AS count FROM nexus_industry_people WHERE office=$1 AND kind='staff'",[office])
  const operations=await q('SELECT id,kind,state,profile_id,item_id,amount_cents,start_min,end_min,detail,created_at,updated_at FROM nexus_industry_operations WHERE office=$1 AND ($2::text IS NULL OR profile_id=$2) ORDER BY updated_at DESC,id LIMIT 100',[office,own||null])
  for(const op of operations)op.balance=await balance(q,office,op.id)
  const requests=await q('SELECT id,kind,category,state,cents,operation_id,profile_id,created_at FROM nexus_industry_requests WHERE office=$1 AND ($2::text IS NULL OR profile_id=$2) ORDER BY created_at DESC LIMIT 100',[office,own||null])
  if(customer)return {profile:own,operations,requests,synthetic:true}
  const counts=await q('SELECT kind,state,count(*) AS count,coalesce(sum(amount_cents),0) AS quoted_cents FROM nexus_industry_operations WHERE office=$1 GROUP BY kind,state ORDER BY kind,state',[office])
  const events=await q('SELECT sequence,operation_id,event,created_at FROM nexus_industry_events WHERE office=$1 ORDER BY sequence DESC LIMIT 40',[office])
  return {site,profiles,staff:Number(staff[0].count),operations,counts,events,requests}
 }
 const [site]=await q('SELECT * FROM nexus_industry_sites WHERE office=$1'+(customer?'':' FOR UPDATE'),[office]);requireAccess(site&&site.synthetic,'demo_workspace_required',409)
 const catalog=site.catalog as IndustryTemplate
 if(c.op==='support'){
  requireAccess((await q("SELECT 1 FROM nexus_industry_people WHERE office=$1 AND id=$2 AND kind='customer'",[office,c.profile])).length,'profile_not_found',404)
  const [existing]=await q('SELECT * FROM nexus_industry_requests WHERE office=$1 AND id=$2',[office,c.requestId]);if(existing){requireAccess(existing.kind==='support'&&existing.profile_id===c.profile&&existing.category===c.category&&Number(existing.actor)===uid,'idempotency_conflict',409);return {id:existing.id,state:existing.state,alreadyExists:true}}
  await q("INSERT INTO nexus_industry_requests(office,id,profile_id,kind,category,state,actor,created_at,updated_at) VALUES($1,$2,$3,'support',$4,'pending',$5,$6,$6)",[office,c.requestId,c.profile,c.category,uid,now]);await audit(q,uid,'industry.support_requested',true,office);return {id:c.requestId,state:'pending'}
 }
 if(c.op==='decide'){
  requireAccess(!customer&&hasRecentStepUp(user,now),'reauth')
  const [r]=await q('SELECT * FROM nexus_industry_requests WHERE office=$1 AND id=$2 FOR UPDATE',[office,c.id]);requireAccess(r&&r.state==='pending','request_missing_or_decided',409)
  if(c.approve&&r.kind==='refund'){
   const b=await balance(q,office,r.operation_id);requireAccess(Number(r.cents)<=Math.min(b.netPaid,-b.due),'refund_exceeds_credit',409)
   await journal(q,office,r.operation_id,'refund:'+r.id,'refund',Number(r.cents),uid,now)
  }
  const state=c.approve?(r.kind==='support'?'resolved':'approved'):'rejected'
  await q('UPDATE nexus_industry_requests SET state=$3,updated_at=$4 WHERE office=$1 AND id=$2',[office,c.id,state,now]);await audit(q,uid,'industry.request_'+state,true,office);return {id:c.id,state}
 }
 if(c.op==='publication'){requireAccess(hasRecentStepUp(user,now),'reauth');await q('UPDATE nexus_industry_sites SET published=$2 WHERE office=$1',[office,c.published]);await audit(q,uid,c.published?'industry.site_published':'industry.site_unpublished',true,office);return {published:c.published}}
 if(c.op==='quote'||c.op==='apply'){
  const [profile]=await q("SELECT id FROM nexus_industry_people WHERE office=$1 AND id=$2 AND kind='customer'",[office,c.profile]);requireAccess(profile,'profile_not_found',404)
  const [prior]=await q('SELECT id,kind,state,detail,amount_cents FROM nexus_industry_operations WHERE office=$1 AND actor=$2 AND request_id=$3',[office,uid,c.requestId])
  // JSONB reorders keys; compare canonical request using Zod output order.
  if(prior){const old=input.safeParse(prior.detail.initialRequest||prior.detail.request);requireAccess(old.success&&JSON.stringify(old.data)===JSON.stringify(c),'idempotency_conflict',409);return {...prior,alreadyExists:true}}
  const id=randomUUID()
  if(c.op==='apply'){
   const vacancy=catalog.vacancies.find(v=>v.id===c.vacancy);requireAccess(vacancy,'vacancy_not_found',404)
   const existing=await q("SELECT id FROM nexus_industry_operations WHERE office=$1 AND profile_id=$2 AND item_id=$3 AND kind='application' AND state<>'withdrawn'",[office,c.profile,c.vacancy]);requireAccess(!existing.length,'application_exists',409)
   const detail={request:c,vacancy,synthetic:true};await q("INSERT INTO nexus_industry_operations(id,office,actor,profile_id,request_id,kind,state,item_id,amount_cents,detail,catalog_revision,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'application','submitted',$6,0,$7,$8,$9,$9)",[id,office,uid,c.profile,c.requestId,c.vacancy,JSON.stringify(detail),site.revision,now]);await event(q,office,uid,id,'application_submitted',now);return {id,state:'submitted',detail}
  }
  const detail=industryQuote(catalog,c,now)
  if(detail.resource)requireAccess(await available(q,office,catalog,detail.resource,detail.start!,detail.end!)>0,'capacity_unavailable',409)
  await q("INSERT INTO nexus_industry_operations(id,office,actor,profile_id,request_id,kind,state,item_id,resource,start_min,end_min,amount_cents,detail,catalog_revision,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,'quoted',$7,$8,$9,$10,$11,$12,$13,$14,$14)",[id,office,uid,c.profile,c.requestId,c.kind,c.item,detail.resource,detail.start,detail.end,detail.total,JSON.stringify(detail),site.revision,now])
  await event(q,office,uid,id,'quote_created',now);return {id,state:'quoted',detail,amount_cents:detail.total}
 }
 const [op]=await q('SELECT * FROM nexus_industry_operations WHERE office=$1 AND id=$2 FOR UPDATE',[office,c.id]);requireAccess(op&&(!customer||op.profile_id===own),'operation_not_found',404)
 if(c.op==='reschedule'){
  requireAccess(op.kind==='reservation'&&op.state==='confirmed','invalid_transition',409)
  const request=quoteSchema.parse({...op.detail.request,date:c.date,endDate:c.endDate,minute:c.minute})
  const fresh=industryQuote(catalog,request,now);requireAccess(fresh.total===Number(op.amount_cents),'price_change_requires_new_quote',409)
  requireAccess(await available(q,office,catalog,fresh.resource!,fresh.start!,fresh.end!,op.id)>0,'capacity_unavailable',409)
  await q('UPDATE nexus_industry_operations SET start_min=$3,end_min=$4,detail=$5,updated_at=$6 WHERE office=$1 AND id=$2',[office,op.id,fresh.start,fresh.end,JSON.stringify({...fresh,initialRequest:op.detail.initialRequest||op.detail.request}),now])
  await event(q,office,uid,op.id,'reservation_rescheduled',now);return {id:op.id,state:op.state,detail:fresh}
 }
 if(c.op==='pay'||c.op==='renew'){
  requireAccess(op.kind!=='application'&&['confirmed','frozen'].includes(op.state),'invalid_transition',409)
  await ensureInvoice(q,office,op,uid,now)
  const [prior]=await q('SELECT * FROM nexus_industry_journal WHERE office=$1 AND entry_id=$2',[office,c.requestId])
  if(prior){requireAccess(prior.operation_id===op.id&&Number(prior.actor)===uid&&prior.kind===(c.op==='pay'?'payment':'invoice')&&(c.op!=='pay'||Number(prior.cents)===c.cents),'idempotency_conflict',409);return {id:op.id,balance:await balance(q,office,op.id),alreadyExists:true}}
  if(c.op==='pay'){
   const b=await balance(q,office,op.id);requireAccess(c.cents<=b.due,'payment_exceeds_due',409)
   await journal(q,office,op.id,c.requestId,'payment',c.cents,uid,now)
  }else{
   requireAccess(op.kind==='membership'&&op.state==='confirmed','invalid_transition',409)
   const plan=catalog.plans.find(p=>p.id===op.item_id);requireAccess(plan&&!plan.eligibility,'human_review_required',409)
   const [last]=await q("SELECT max(created_at) AS at FROM nexus_industry_journal WHERE office=$1 AND operation_id=$2 AND kind='invoice'",[office,op.id])
   const due=new Date(Number(last.at));const day=due.getUTCDate();due.setUTCDate(1);due.setUTCMonth(due.getUTCMonth()+1);const lastDay=new Date(Date.UTC(due.getUTCFullYear(),due.getUTCMonth()+1,0)).getUTCDate();due.setUTCDate(Math.min(day,lastDay));requireAccess(now>=due.getTime(),'renewal_not_due',409)
   const cents=money(plan.cents+Math.floor((plan.cents*catalog.taxBps+5000)/10000));await journal(q,office,op.id,c.requestId,'invoice',cents,uid,now)
  }
  await event(q,office,uid,op.id,c.op==='pay'?'synthetic_payment':'membership_renewed',now);return {id:op.id,balance:await balance(q,office,op.id)}
 }
 if(c.op==='requestRefund'){
  const [prior]=await q('SELECT * FROM nexus_industry_requests WHERE office=$1 AND id=$2',[office,c.requestId])
  if(prior){requireAccess(prior.operation_id===op.id&&prior.kind==='refund'&&Number(prior.cents)===c.cents&&Number(prior.actor)===uid,'idempotency_conflict',409);return {id:prior.id,state:prior.state,alreadyExists:true}}
  const b=await balance(q,office,op.id);requireAccess(c.cents<=Math.min(b.netPaid,-b.due),'refund_exceeds_credit',409)
  const [pending]=await q("SELECT coalesce(sum(cents),0) AS n FROM nexus_industry_requests WHERE office=$1 AND operation_id=$2 AND kind='refund' AND state='pending'",[office,op.id]);requireAccess(c.cents+Number(pending.n)<=Math.min(b.netPaid,-b.due),'refund_exceeds_credit',409)
  await q("INSERT INTO nexus_industry_requests(office,id,profile_id,operation_id,kind,category,cents,state,actor,created_at,updated_at) VALUES($1,$2,$3,$4,'refund','cancellation',$5,'pending',$6,$7,$7)",[office,c.requestId,op.profile_id,op.id,c.cents,uid,now]);await event(q,office,uid,op.id,'refund_requested',now);return {id:c.requestId,state:'pending'}
 }
 let state:string
 if(c.op==='confirm'){
  if(op.state==='confirmed')return {id:op.id,state:op.state,alreadyExists:true}
  requireAccess(op.state==='quoted'&&now-Number(op.created_at)<=15*60000&&Number(op.catalog_revision)===Number(site.revision),'quote_expired_or_invalid',409)
  const request=quoteSchema.parse(op.detail.request),fresh=industryQuote(catalog,request,now);requireAccess(fresh.total===Number(op.amount_cents),'quote_changed',409)
  if(op.kind==='reservation')requireAccess(await available(q,office,catalog,op.resource,Number(op.start_min),Number(op.end_min))>0,'capacity_unavailable',409)
  if(op.kind==='membership'){const existing=await q("SELECT id FROM nexus_industry_operations WHERE office=$1 AND profile_id=$2 AND kind='membership' AND state IN('confirmed','frozen')",[office,op.profile_id]);requireAccess(!existing.length,'membership_exists',409)}
  await ensureInvoice(q,office,op,uid,now)
  state='confirmed'
 }else if(c.op==='cancel'){requireAccess(['quoted','confirmed','frozen'].includes(op.state)&&op.kind!=='application','invalid_transition',409);if(op.state!=='quoted'){await ensureInvoice(q,office,op,uid,now);const b=await balance(q,office,op.id);await journal(q,office,op.id,'cancel:'+op.id,'credit',b.invoice-b.credit,uid,now)};state='cancelled'}
 else if(c.op==='freeze'){requireAccess(op.kind==='membership'&&op.state==='confirmed','invalid_transition',409);state='frozen'}
 else if(c.op==='resume'){requireAccess(op.kind==='membership'&&op.state==='frozen','invalid_transition',409);state='confirmed'}
 else if(c.op==='review'){requireAccess(op.kind==='application'&&op.state==='submitted','invalid_transition',409);state='reviewing'}
 else {requireAccess(op.kind==='application'&&['submitted','reviewing'].includes(op.state),'invalid_transition',409);state='withdrawn'}
 await q('UPDATE nexus_industry_operations SET state=$3,updated_at=$4 WHERE office=$1 AND id=$2',[office,op.id,state,now])
 await event(q,office,uid,op.id,op.kind+'_'+state,now);return {id:op.id,state}
})}

/** Bounded public-only context for the active synthetic industry site. Call only after scoped manager authorization. */
export async function industryVoiceContext(q:SQL,office:string){
 const [site]=await q('SELECT catalog,revision FROM nexus_industry_sites WHERE office=$1 AND published AND synthetic',[office])
 if(!site)return null
 const c=site.catalog as IndustryTemplate
 const offering=z.object({id:z.string().max(64),name:z.string().min(1).max(160),cents:z.number().int().nonnegative().safe(),unit:z.string().max(24),description:z.string().max(500),includes:z.array(z.string().max(160)).max(30).optional(),eligibility:z.string().max(320).optional(),occupancy:z.number().int().positive().optional(),maxCents:z.number().int().nonnegative().safe().optional(),enrollmentCents:z.number().int().nonnegative().safe().optional()})
 const parsed=z.object({name:z.string().min(1).max(160),industry:z.string().max(64),tagline:z.string().max(320),currency:z.literal('USD'),zone:z.string().max(64),services:z.array(offering).max(100),plans:z.array(offering).max(100),facilities:z.array(z.string().max(160)).max(100),hours:z.array(z.tuple([z.number().int().min(0).max(24),z.number().int().min(0).max(24)])).length(7),policies:z.array(z.string().max(500)).max(50),benefits:z.array(z.string().max(160)).max(50),vacancies:z.array(z.object({id:z.string().max(64),title:z.string().max(160),pay:z.string().max(160),requirements:z.string().max(500)})).max(50)}).parse(c)
 const context={...parsed,source:'published_catalog' as const,synthetic:true as const,revision:Number(site.revision)}
 requireAccess(Number.isSafeInteger(context.revision)&&context.revision>0&&JSON.stringify(context).length<=16000,'industry_context_limit',409)
 return context
}
export type IndustryVoiceContext=NonNullable<Awaited<ReturnType<typeof industryVoiceContext>>>

const voiceQuoteSchema=quoteSchema.omit({op:true,requestId:true,profile:true})
export async function industryVoiceRead(q:SQL,office:string,name:string,raw:unknown,now:number){
 const [site]=await q('SELECT catalog,revision FROM nexus_industry_sites WHERE office=$1 AND published AND synthetic',[office]);requireAccess(site,'industry_catalog_unavailable',404)
 const catalog=site.catalog as IndustryTemplate
 if(name==='nexus_catalog'){
  const parsed=z.object({section:z.enum(['identity','services','memberships','facilities','careers','policies']),query:z.string().trim().max(160).optional()}).strict().parse(raw)
  const query=(parsed.query||'').toLowerCase().split(/\s+/).filter(Boolean)
  const matches=(v:unknown)=>query.length===0||query.some(w=>JSON.stringify(v).toLowerCase().includes(w))
  const data=parsed.section==='identity'?{name:catalog.name,tagline:catalog.tagline,hours:catalog.hours,zone:catalog.zone}:parsed.section==='services'?catalog.services.filter(matches).slice(0,18):parsed.section==='memberships'?catalog.plans.filter(matches):parsed.section==='facilities'?catalog.facilities.filter(matches):parsed.section==='careers'?{vacancies:catalog.vacancies.filter(matches),benefits:catalog.benefits}:catalog.policies.filter(matches)
  return {synthetic:true,source:'published_catalog',revision:site.revision,company:catalog.name,data}
 }
 requireAccess(name==='nexus_quote','unsupported_tool',400)
 const p=voiceQuoteSchema.parse(raw),result=industryQuote(catalog,{...p,op:'quote',requestId:randomUUID(),profile:'voice-preview'},now)
 const remaining=result.resource?await available(q,office,catalog,result.resource,result.start!,result.end!):null
 const {request,...detail}=result
 return {...detail,source:'published_catalog',revision:site.revision,remaining,readOnly:true,confirmationRequired:true,quoteInput:p}
}
