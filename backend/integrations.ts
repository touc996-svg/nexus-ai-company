import { z } from 'zod'
import { requireAccess,scope,type SQL } from './db.ts'
import type { Booking } from '../lib/hub.ts'
const endpoint=z.object({url:z.string().url(),token:z.string().min(1)})
const config=z.record(z.string(),z.object({fhir:endpoint.optional(),insurance:endpoint.optional()}))
export type IntegrationConfig=z.infer<typeof config>
export function integrationConfig(raw=process.env.INTEGRATIONS_JSON||'{}'){
 const result=config.parse(JSON.parse(raw))
 for(const items of Object.values(result))for(const value of Object.values(items))if(value){const u=new URL(value.url);requireAccess(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash,'integration_config')}
 return result
}
export async function readIntegration(q:SQL,uid:number,office:string,kind:'fhir'|'insurance',settings:IntegrationConfig,request:typeof fetch=fetch){
 const target=settings[office]?.[kind];requireAccess(target,'integration_unconfigured',503)
 await scope(q,uid,office)
 const [link]=await q('SELECT remote_id FROM integration_links WHERE uid=$1 AND office=$2 AND kind=$3',[uid,office,kind])
 requireAccess(link,'integration_link_required',409)
 const path=kind==='fhir'?'Appointment?patient='+encodeURIComponent('Patient/'+link.remote_id):'claims?member='+encodeURIComponent(link.remote_id)
 const r=await request(target.url.replace(/\/$/,'')+'/'+path,{headers:{Authorization:'Bearer '+target.token,Accept:kind==='fhir'?'application/fhir+json':'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)})
 requireAccess(r.ok,'integration_unavailable',502)
 const raw=await r.text();requireAccess(raw.length<1000000,'integration_limit',502)
 const body=JSON.parse(raw)
 if(kind==='fhir'){
  requireAccess(body.resourceType==='Bundle','integration_format',502)
  return {items:(body.entry||[]).map((e:any)=>e.resource).filter((a:any)=>a?.resourceType==='Appointment'&&a.participant?.some((p:any)=>p.actor?.reference==='Patient/'+link.remote_id)).slice(0,50).map((a:any)=>({id:String(a.id||''),status:String(a.status||''),start:String(a.start||''),end:String(a.end||'')}))}
 }
 const parsed=z.object({claims:z.array(z.object({id:z.string(),member:z.string(),status:z.string(),updated:z.string()}))}).parse(body)
 return {items:parsed.claims.filter(c=>c.member===link.remote_id).slice(0,50).map(({member,...c})=>c)}
}
const escapeICS=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,')
export function calendar(bookings:Booking[]){
 const stamp=(n:number)=>new Date(n).toISOString().replace(/[-:]|\.\d{3}/g,'')
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Nexus AI Company//Appointments//EN','CALSCALE:GREGORIAN']
 for(const b of bookings.filter(b=>!['closed','cancelled'].includes(b.stage))){
  lines.push('BEGIN:VEVENT','UID:'+escapeICS(b.id)+'@nexus','DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(b.slot),'DTEND:'+stamp(b.slot+3600000),'SUMMARY:Nexus appointment','DESCRIPTION:Open your Nexus account for details.','END:VEVENT')
 }
 return lines.concat('END:VCALENDAR','').join('\r\n')
}
