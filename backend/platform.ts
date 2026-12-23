import { randomUUID,randomInt } from 'node:crypto'
import { z } from 'zod'
import { requireAccess,audit,scope,type Store } from './db.ts'
import { authenticate,hasRecentStepUp,membership } from './accounts.ts'
import { digest,token,type Vault } from './security.ts'
import { businessInput,createBusiness,directory } from './directory.ts'
import { canUse,handoff } from './ai.ts'
import { contact,enabled,type DeliveryConfig } from './delivery.ts'
import { readIntegration,calendar,type IntegrationConfig } from './integrations.ts'
import { hub } from './hub.ts'
import { storeKnowledgeVersion } from './knowledge.ts'
import { clearDocumentGraph } from './graph.ts'
import { partners } from '../lib/hub.ts'

const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('overview')}).strict(),
 z.object({op:z.literal('receptionistOverview')}).strict(),
 z.object({op:z.literal('business'),business:z.unknown()}).strict(),
 z.object({op:z.literal('industryProfileUpdate'),profile:z.object({
  agents:z.array(z.string().trim().min(1).max(80)).max(12),
  workflows:z.array(z.string().trim().min(1).max(100)).max(20),
  services:z.array(z.string().trim().min(1).max(100)).max(12),
  receptionist:z.array(z.string().trim().min(1).max(100)).max(20),
 }).strict()}).strict(),
 z.object({op:z.literal('knowledge'),title:z.string().trim().min(1).max(100),text:z.string().trim().min(1).max(18000),audience:z.enum(['customer','staff'])}).strict(),
 z.object({op:z.literal('knowledgeUpdate'),id:z.string().uuid(),version:z.number().int().positive(),title:z.string().trim().min(1).max(100),text:z.string().trim().min(1).max(18000),audience:z.enum(['customer','staff'])}).strict(),
 z.object({op:z.literal('knowledgeVersions'),id:z.string().uuid()}).strict(),
 z.object({op:z.literal('deleteKnowledge'),id:z.string().uuid()}).strict(),
 z.object({op:z.literal('handoff'),provider:z.string().max(24),message:z.string().trim().min(1).max(2000)}).strict(),
 z.object({op:z.literal('closeTicket'),id:z.string().uuid()}).strict(),
 z.object({op:z.literal('recovery')}).strict(),
 z.object({op:z.literal('phoneCode'),provider:z.string().max(24)}).strict(),
 z.object({op:z.literal('calendar')}).strict(),
 z.object({op:z.literal('integration'),provider:z.string().max(24),kind:z.enum(['fhir','insurance'])}).strict(),
 z.object({op:z.literal('linkIntegration'),uid:z.number().int().positive(),kind:z.enum(['fhir','insurance']),remoteId:z.string().regex(/^[A-Za-z0-9.-]{1,64}$/)}).strict(),
])
export function platform(db:Store,box:Vault,settings:DeliveryConfig,integrations:IntegrationConfig){
 return async(cookie:string,uid:number,office:string,input:unknown,now:number)=>db.tx(async q=>{
  const u=await authenticate(q,cookie,now,true);requireAccess(u.id===uid,'signin',401)
  if(office)await membership(q,uid,office,u.strong)
  if(['contact','verifyContact','unsubscribe','push','callMe'].includes((input as any)?.op))return contact(q,box,uid,input,now,settings)
  const parsed=command.safeParse(input);requireAccess(parsed.success,'invalid',400);const c=parsed.data
  await scope(q,uid,office)
  if(c.op==='business')return createBusiness(q,uid,u.strong,hasRecentStepUp(u,now),c.business)
  if(c.op==='recovery'){
   requireAccess(hasRecentStepUp(u,now),'reauth')
   const codes=Array.from({length:8},()=>token())
   await q('DELETE FROM recovery_codes WHERE uid=$1',[uid])
   for(const code of codes)await q('INSERT INTO recovery_codes(uid,digest) VALUES($1,$2)',[uid,digest(code)])
   await audit(q,uid,'recovery.created')
   return {codes}
  }
  if(c.op==='calendar')return {ics:calendar((await hub(q,box,{cookie,uid,office,now})).data.orders)}
  if(c.op==='phoneCode'){
   requireAccess(settings.voiceOffice===c.provider&&enabled(settings,'voice'),'voice_unconfigured',503)
   await canUse(q,uid,c.provider,u.strong)
   const code=String(randomInt(10000000,100000000))
   await q('DELETE FROM phone_sessions WHERE uid=$1 OR expires<$2',[uid,now])
   await q('INSERT INTO phone_sessions(digest,uid,office,expires) VALUES($1,$2,$3,$4)',[digest(code),uid,c.provider,now+300000])
   return {code,expires:now+300000}
  }
  if(c.op==='integration'){await canUse(q,uid,c.provider,u.strong);return readIntegration(q,uid,c.provider,c.kind,integrations)}
  if(c.op==='handoff')return handoff(q,box,uid,u.strong,c.provider,c.message,now)
  if(c.op==='overview'){
   const role=office?await membership(q,uid,office,u.strong):'customer'
   const contacts=await q('SELECT channel,verified,consent,call_consent FROM contacts WHERE uid=$1',[uid])
   const deliveries=await q('SELECT id,channel,state,error,due FROM outbox WHERE uid=$1 ORDER BY due DESC LIMIT 20',[uid])
   const rows=await q('SELECT * FROM handoffs ORDER BY created DESC LIMIT 50')
   const tickets=rows.map(r=>({id:r.id,state:r.state,uid:r.uid,office:r.office,message:box.open('handoff:'+r.id,r.payload)}))
   const knowledge=role==='manager'?await q('SELECT id,title,audience,version FROM knowledge WHERE office=$1 ORDER BY updated DESC',[office]):[]
   return {voiceOffice:settings.voiceOffice,contacts,deliveries,tickets,knowledge,services:{email:enabled(settings,'email'),sms:enabled(settings,'sms'),voice:enabled(settings,'voice'),push:enabled(settings,'push'),pushKey:settings.pushPublic||''}}
  }
  requireAccess(office&&await membership(q,uid,office,u.strong)==='manager')
  if(c.op==='receptionistOverview'){
   const rows=await q('SELECT call_ref,event,stamp FROM nexus_receptionist_events WHERE office=$1 ORDER BY stamp DESC LIMIT 100',[office])
   const [organization]=await q('SELECT catalog FROM organizations WHERE id=$1',[office])
   const parsedCatalog=businessInput.pick({name:true,area:true,services:true,private:true}).strip().safeParse(organization?.catalog)
   const configured=settings.voiceOffice===office&&enabled(settings,'voice')
   return {configured,publicReceptionist:configured&&!!settings.publicReceptionist&&(organization?.catalog?parsedCatalog.success&&!parsedCatalog.data.private:!!partners.find(p=>p.id===office&&!p.private)),transfer:configured&&!!settings.transfer,language:settings.voiceLanguage||'en-US',events:rows.map(r=>({call:r.call_ref.slice(0,12),event:r.event,stamp:r.stamp}))}
  }
  if(c.op==='industryProfileUpdate'){
   requireAccess(hasRecentStepUp(u,now),'reauth',403)
   const [organization]=await q('SELECT catalog FROM organizations WHERE id=$1 FOR UPDATE',[office])
   requireAccess(organization?.catalog,'workspace',404)
   const catalog=organization.catalog as Record<string,unknown>
   const current=(catalog.industryProfile||{}) as Record<string,unknown>
   const industryProfile={...current,...c.profile}
   await q('UPDATE organizations SET catalog=$1,revision=revision+1 WHERE id=$2',[JSON.stringify({...catalog,industryProfile}),office])
   await audit(q,uid,'industry.profile.updated',true,office)
   return {ok:true}
  }
  if(c.op==='knowledge'){
   requireAccess((await q('SELECT count(*)::integer AS n FROM knowledge WHERE office=$1',[office]))[0].n<100,'document_limit',409)
   const id=randomUUID()
   const payload=box.seal('knowledge:'+id,c.text)
   await q('INSERT INTO knowledge(id,office,title,audience,payload,updated,version) VALUES($1,$2,$3,$4,$5,$6,1)',[id,office,c.title,c.audience,payload,now])
   await storeKnowledgeVersion(q,box,office,uid,{id,version:1,title:c.title,audience:c.audience,payload},now)
   await audit(q,uid,'knowledge.created',true,office);return {id}
  }
  if(c.op==='knowledgeUpdate'){
   const [current]=await q('SELECT id,version FROM knowledge WHERE id=$1 AND office=$2 FOR UPDATE',[c.id,office])
   requireAccess(current,'knowledge_not_found',404)
   requireAccess(current.version===c.version,'knowledge_version_conflict',409)
   const version=c.version+1,payload=box.seal('knowledge:'+c.id,c.text)
   await q('UPDATE knowledge SET title=$1,audience=$2,payload=$3,updated=$4,version=$5 WHERE id=$6 AND office=$7',[c.title,c.audience,payload,now,version,c.id,office])
   await storeKnowledgeVersion(q,box,office,uid,{id:c.id,version,title:c.title,audience:c.audience,payload},now)
   await audit(q,uid,'knowledge.updated',true,office)
   return {id:c.id,version}
  }
  if(c.op==='knowledgeVersions'){
   const rows=await q('SELECT id,version,title,audience,payload,created_at FROM nexus_knowledge_versions WHERE source_id=$1 AND office=$2 ORDER BY version DESC',[c.id,office])
   requireAccess(rows.length,'knowledge_not_found',404)
   return {versions:rows.map(row=>({id:row.id,version:row.version,title:row.title,audience:row.audience,text:box.open('knowledge:'+c.id,row.payload),createdAt:row.created_at}))}
  }
  if(c.op==='deleteKnowledge'){await clearDocumentGraph(q,office,c.id);await q('DELETE FROM knowledge WHERE id=$1 AND office=$2',[c.id,office]);return {ok:true}}
  if(c.op==='closeTicket'){await q("UPDATE handoffs SET state='closed' WHERE id=$1 AND office=$2",[c.id,office]);return {ok:true}}
  // Only the organization's manager links a known customer to an external patient/member ID.
  await scope(q,c.uid)
  requireAccess((await q('SELECT office FROM connections WHERE uid=$1 AND office=$2',[c.uid,office])).length,'connect_first')
  await scope(q,uid,office)
  await q('INSERT INTO integration_links(office,uid,kind,remote_id) VALUES($1,$2,$3,$4) ON CONFLICT(office,uid,kind) DO UPDATE SET remote_id=EXCLUDED.remote_id',[office,c.uid,c.kind,c.remoteId])
  await audit(q,uid,'integration.linked',true,office);return {ok:true}
 })
}
