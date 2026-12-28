import {roles,stableId} from './industry-roles.ts'
import {z} from 'zod'
import {authenticate,hasRecentStepUp,membership} from './accounts.ts'
import {audit,requireAccess,scope,type Store,type SQL} from './db.ts'
import {customConfig} from './batch8.ts'
import type {AIConfig} from './ai.ts'
import type {Vault} from './security.ts'
import {industryTemplates} from '../lib/industry-templates.ts'
import {industryEvaluation} from './industry-evaluation.ts'

/** Fixed synthetic role catalog; all runtime instances are ordinary, revocable, tenant-scoped Batch8 agents. */
const commands=z.discriminatedUnion('op',[
 z.object({op:z.literal('list')}).strict(),
 z.object({op:z.literal('activate'),confirmSynthetic:z.literal(true)}).strict(),
 z.object({op:z.literal('evaluate')}).strict(),
])
const sealedKey=(office:string,id:string)=>'custom-version:'+office+':'+id
const candidates=(settings:AIConfig)=>[settings,...(settings.fallbackProviders||[])]
function localModel(settings:AIConfig){
 return candidates(settings).find((s,i,all)=>{
  if(s.provider!=='ollama'||!s.model||s.model.length>120||all.findIndex(x=>x.provider===s.provider&&x.model===s.model)!==i)return false
  try{const u=new URL(s.url);return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.password}catch{return false}
 })
}
async function readState(q:SQL,office:string,template:string,settings:AIConfig){
 const roster=roles[template],ids=roster.map(r=>stableId(office,'agent',r.slug))
 const records=await q('SELECT id,enabled,published_id,revoked_at FROM nexus_custom_agents WHERE office=$1 AND id=ANY($2::uuid[])',[office,ids])
 const assignments=await q('SELECT department,agent_id,enabled,revoked_at FROM nexus_departments WHERE office=$1',[office])
 const links=await q('SELECT id,source,target,revoked_at FROM nexus_department_links WHERE office=$1 ORDER BY created_at,id',[office])
 const counts=await q("SELECT agent_id,status,count(*)::int AS count FROM nexus_custom_runs WHERE office=$1 AND agent_id=ANY($2::uuid[]) GROUP BY agent_id,status",[office,ids])
 const model=localModel(settings),cloud=settings.workforceProvider
 return {
  cloudModel:cloud?.model||null,activationProvider:cloud?'gemini':model?'ollama':null,
  localModel:model?.model||null,localModelZeroPrice:model?.inputPricePerMillion===0&&model?.outputPricePerMillion===0,
  agents:roster.map((r,index)=>{
   const record=records.find(a=>a.id===ids[index])
   return {...r,id:ids[index],configured:!!record,enabled:!!record?.enabled&&!!record.published_id&&!record.revoked_at,revoked:!!record?.revoked_at,
    assigned:assignments.some(d=>d.agent_id===ids[index]&&d.enabled&&!d.revoked_at),
    runs:counts.filter(c=>c.agent_id===ids[index]).map(({status,count})=>({status,count}))}
  }),
  links:links.filter(l=>!l.revoked_at).map(({source,target})=>({source,target})),
 }
}
/** Local, non-paid defaults; no provider calls occur while provisioning. Explicit manager
 * activation; disabled/revoked agents and existing departments are never overwritten. */
export function industryWorkforce(db:Store,box:Vault,settings:AIConfig){
 return async(cookie:string,uid:number,office:string,now:number,input:unknown)=>db.tx(async q=>{
  const parsed=commands.safeParse(input);requireAccess(parsed.success,'invalid',400)
  const c=parsed.data,u=await authenticate(q,cookie,now,c.op==='activate');requireAccess(Number(u.id)===uid,'signin',401)
  await scope(q,uid,office);requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required')
  if(c.op==='activate'){
   requireAccess(hasRecentStepUp(u,now),'reauth')
   // Same organization lock used by existing collaboration API.
   await q('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[office])
  }
  const [site]=await q('SELECT template_id,catalog,synthetic FROM nexus_industry_sites WHERE office=$1',[office])
  requireAccess(site&&site.synthetic&&roles[site.template_id],'demo_workspace_required',409)
  const template=String(site.template_id)
  if(c.op==='evaluate'){
   const catalog=industryTemplates.find(t=>t.id===template)!
   // Evaluate persisted public catalog; oracle prices and dates come from fixed independent fixture definitions.
   return industryEvaluation({...catalog,...site.catalog},template)
  }
  if(c.op==='list')return readState(q,office,template,settings)
  const model=settings.workforceProvider||localModel(settings);requireAccess(model,'local_ollama_model_required',409)
  const sources=(await q("SELECT id FROM knowledge WHERE office=$1 AND audience='customer' AND title IN('Fictional business profile and policies','Published catalog, prices and inclusions','Fictional careers and benefits') ORDER BY id LIMIT 12",[office])).map(r=>String(r.id))
  requireAccess(sources.length>=3,'industry_knowledge_missing',409)
  const created:string[]=[],upgraded:string[]=[],assigned:Record<string,string>={}
  for(const r of roles[template]){
   const id=stableId(office,'agent',r.slug),version=stableId(office,'version',r.slug)
   const [existing]=await q('SELECT id,enabled,published_id,revoked_at FROM nexus_custom_agents WHERE office=$1 AND id=$2',[office,id])
   const instructions='You are a fictional demo enterprise assistant. '+r.task+'. Use only the scoped source evidence. Never invent transactional status, take payment or external action, expose private records, provide medical advice, or impersonate a human. Business transactions must be confirmed by authorized staff or the approved application workflow.'
    const conf=customConfig.parse({name:r.name,instructions,responsibilities:r.task,provider:model.provider,model:model.model,...(model.provider==='gemini'?{syntheticWorkforce:true}:{}),knowledgeSources:sources,mcpTools:[],pythonEnabled:false,usageLimit:12,costLimitUsd:0,maxTokens:350,timeoutMs:20000})
   if(!existing){
    const inserted=await q('INSERT INTO nexus_custom_agents(id,office,payload,enabled,created_at) VALUES($1,$2,$3,false,$4) ON CONFLICT(id) DO NOTHING RETURNING id',[id,office,box.seal('custom-agent:'+id,JSON.stringify({name:conf.name,instructions:conf.instructions})),now]);if(!inserted.length)continue
    await q('INSERT INTO nexus_custom_versions(id,office,agent_id,payload,created_at,approved_at) VALUES($1,$2,$3,$4,$5,$5)',[version,office,id,box.seal(sealedKey(office,version),conf),now])
    await q('UPDATE nexus_custom_agents SET published_id=$1,enabled=true WHERE office=$2 AND id=$3',[version,office,id])
    created.push(id);await audit(q,uid,'industry.workforce_agent_activated',true,office)
   }else if(model.provider==='gemini'&&existing.enabled&&!existing.revoked_at&&existing.published_id===version){
    // Only switch an untouched active provisioned version; never replace customized or revoked agents.
    const [priorVersion]=await q('SELECT payload FROM nexus_custom_versions WHERE office=$1 AND id=$2 AND agent_id=$3',[office,version,id])
    const old=priorVersion&&customConfig.parse(box.open(sealedKey(office,version),priorVersion.payload))
    if(old?.provider==='ollama'){
     const next=stableId(office,'cloud-version',r.slug)
     await q('INSERT INTO nexus_custom_versions(id,office,agent_id,payload,created_at,approved_at) VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT(id) DO NOTHING',[next,office,id,box.seal(sealedKey(office,next),conf),now])
     await q('UPDATE nexus_custom_agents SET published_id=$1 WHERE office=$2 AND id=$3 AND enabled AND revoked_at IS NULL AND published_id=$4',[next,office,id,version])
     upgraded.push(id);await audit(q,uid,'industry.workforce_agent_cloud_enabled',true,office)
    }
   }
   const [a]=await q('SELECT enabled,revoked_at,published_id FROM nexus_custom_agents WHERE office=$1 AND id=$2 AND revoked_at IS NULL FOR SHARE',[office,id])
   if(!a?.enabled||a.revoked_at||!a.published_id||assigned[r.department])continue
   const [prior]=await q('SELECT agent_id,enabled,revoked_at FROM nexus_departments WHERE office=$1 AND department=$2',[office,r.department])
   if(prior){if(prior.agent_id===id&&prior.enabled&&!prior.revoked_at)assigned[r.department]=id;continue}
   const depId=stableId(office,'department',r.department)
   await q('INSERT INTO nexus_departments(id,office,department,agent_id,enabled,call_limit,cost_limit,objective_box,owner_uid,updated_at) VALUES($1,$2,$3,$4,true,12,0,$5,$6,$7)',[depId,office,r.department,id,box.seal('department-objective:'+office+':'+depId,r.task),uid,now])
   assigned[r.department]=id;await audit(q,uid,'industry.workforce_department_assigned',true,office)
  }
  // The existing worker delegates completed departmental work through these persisted,
  // revocable directed links. Never install a cycle, bypass a prior revocation, or exceed fanout.
  const allLinks=await q('SELECT id,source,target,revoked_at FROM nexus_department_links WHERE office=$1',[office])
  const edges=allLinks.filter(l=>!l.revoked_at)
  for(const [source,target] of [['support','operations'],['operations','finance']]){
   if(!assigned[source]||!assigned[target])continue
   const id=stableId(office,'link',source+'-'+target)
   if(allLinks.some(l=>l.id===id||(l.source===source&&l.target===target))||edges.length>=36||edges.filter(e=>e.source===source).length>=2)continue
   const proposed=[...edges,{source,target}]
   const visit=(node:string,path:Set<string>):boolean=>!path.has(node)&&proposed.filter(e=>e.source===node).every(e=>visit(e.target,new Set([...path,node])))
   if(!proposed.every(e=>visit(e.source,new Set())))continue
   await q('INSERT INTO nexus_department_links(id,office,source,target,owner_uid,created_at) VALUES($1,$2,$3,$4,$5,$6)',[id,office,source,target,uid,now])
   edges.push({source,target,id});await audit(q,uid,'industry.workforce_collaboration_linked',true,office)
  }
  return {created:created.length,upgraded:upgraded.length,...await readState(q,office,template,settings)}
 })
}
