import {pipelineForecast} from './sales-metrics.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { authenticate, membership } from './accounts.ts'
import { audit, requireAccess, scope, type Store, type SQL } from './db.ts'
import type { Vault } from './security.ts'
export const stages = ['new','qualified','proposal','won','lost'] as const
const fields = z.object({name:z.string().trim().min(1).max(120),email:z.union([z.literal(''),z.email().max(254)]),company:z.string().trim().max(120),notes:z.string().max(2000),interest:z.number().int().min(0).max(3),budgetConfirmed:z.boolean(),decisionMaker:z.boolean()}).strict()
export type LeadFields = z.infer<typeof fields>
export function leadScore(f:LeadFields){return f.interest*20+(f.budgetConfirmed?20:0)+(f.decisionMaker?20:0)}
const value = z.number().int().min(0).max(1000000000)
const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('overview')}).strict(),
 z.object({op:z.literal('create'),details:fields,valueCents:value}).strict(),
 z.object({op:z.literal('update'),id:z.uuid(),revision:z.number().int().positive(),stage:z.enum(stages),details:fields,valueCents:value}).strict(),
])
export async function createCrmLead(q:SQL,box:Vault,uid:number,office:string,now:number,details:LeadFields,valueCents:number){
 const valid=fields.parse(details);value.parse(valueCents)
 const id=randomUUID()
 await q('INSERT INTO nexus_crm_leads(id,office,payload,stage,value_cents,score,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id,office,box.seal('crm:'+office+':'+id,valid),'new',valueCents,leadScore(valid),now])
 await audit(q,uid,'crm.lead.created',true,office)
 return {id}
}
export function crm(db:Store,box:Vault){return async(cookie:string,uid:number,office:string,now:number,input:unknown)=>db.tx(async q=>{
 const user=await authenticate(q,cookie,now,true)
 requireAccess(user.id===uid,'signin',401)
 requireAccess(office,'organization')
 await scope(q,uid,office)
 requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
 const parsed=command.safeParse(input);requireAccess(parsed.success,'invalid',400)
 const c=parsed.data
 if(c.op==='create')return createCrmLead(q,box,uid,office,now,c.details,c.valueCents)
 if(c.op==='update'){
  const rows=await q('UPDATE nexus_crm_leads SET payload=$1,stage=$2,value_cents=$3,score=$4,revision=revision+1,updated_at=$5 WHERE office=$6 AND id=$7 AND revision=$8 RETURNING id',[box.seal('crm:'+office+':'+c.id,c.details),c.stage,c.valueCents,leadScore(c.details),now,office,c.id,c.revision])
  requireAccess(rows.length===1,'lead_missing_or_stale',409)
  await audit(q,uid,'crm.lead.updated',true,office)
  return {id:c.id}
 }
 const rows=await q('SELECT id,payload,stage,value_cents,score,revision FROM nexus_crm_leads WHERE office=$1 ORDER BY updated_at DESC,id LIMIT 100',[office])
 const totals=await q('SELECT stage,count(*)::int AS count,coalesce(sum(value_cents),0)::text AS value FROM nexus_crm_leads WHERE office=$1 GROUP BY stage',[office])
 const won=totals.find(r=>r.stage==='won'),lost=totals.find(r=>r.stage==='lost')
 const closed=Number(won?.count||0)+Number(lost?.count||0)
 const analytics={closedDeals:closed,winRate:closed?Number(won?.count||0)/closed:null,wonValueCents:String(won?.value||'0'),openPipelineCents:totals.filter(r=>['new','qualified','proposal'].includes(String(r.stage))).reduce((sum,r)=>sum+Number(r.value),0)}
 return {analytics:{...analytics,forecastCents:pipelineForecast(closed,Number(won?.count||0),analytics.openPipelineCents)},leads:rows.map(r=>({id:r.id,stage:r.stage,valueCents:r.value_cents,score:r.score,revision:r.revision,details:box.open<LeadFields>('crm:'+office+':'+r.id,r.payload)})),totals}
})}
