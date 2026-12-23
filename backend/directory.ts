import { z } from 'zod'
import { partners, type Provider } from '../lib/hub.ts'
import { audit, requireAccess, type SQL } from './db.ts'
import { randomUUID } from 'node:crypto'
import { industryById, industryRegistry } from '../lib/industries.ts'

export const businessInput = z.object({
 name: z.string().trim().min(2).max(80), area: z.string().trim().min(2).max(100),
 sector: z.enum(['auto','barber','hospital','plan','home','tech']),
 industry: z.string().refine((id)=>industryRegistry.some((entry)=>entry.id===id)).optional(),
 services: z.array(z.tuple([z.string().trim().min(1).max(100),z.string().trim().min(1).max(100)])).min(1).max(7),
 companySize:z.enum(['small','medium','enterprise']).optional().default('small'),
 objectives:z.array(z.enum(['customer_service','automation','knowledge','productivity','growth','security'])).max(6).optional().default([]),
 preferredLanguage:z.enum(['en','fr','ht','es']).optional().default('en'),
 private: z.boolean(), hours: z.array(z.number().int().min(0).max(23)).min(1).max(24),
}).strict()
export async function directory(q:SQL){
 const entries = await q('SELECT id,catalog FROM organizations WHERE catalog IS NOT NULL ORDER BY id')
 for(const row of entries){
  const catalog=row.catalog as Record<string,unknown>
  const legacyIndustry=catalog.sector==='hospital'?'healthcare':catalog.sector==='plan'?'insurance':catalog.sector==='auto'?'automotive':catalog.sector==='barber'?'beauty_personal_care':catalog.sector==='home'?'general_business':'technology_it'
  const industry=industryById(typeof catalog.industry==='string'?catalog.industry:legacyIndustry)
  requireAccess(industry,'invalid_industry_catalog',500)
  const parsed=businessInput.parse({
   name:catalog.name,area:catalog.area,sector:catalog.sector,industry:industry.id,
   services:catalog.services,companySize:catalog.companySize,objectives:catalog.objectives,
   preferredLanguage:catalog.preferredLanguage,private:catalog.private,hours:catalog.hours,
  })
  const storedProfile=catalog.industryProfile as Provider['industryProfile']|undefined
  const industryProfile=storedProfile||{
   agents:industry.agents,workflows:industry.workflows,services:industry.services,
   receptionist:industry.receptionist,analytics:industry.analytics,
   integrations:industry.integrations,compliance:industry.compliance,
  }
  const p:Provider={id:row.id,...parsed,industry:industry.id,industryProfile}
  const i=partners.findIndex(x=>x.id===row.id)
  if(i<0)partners.push(p)
  else partners[i]=p
 }
 return partners
}
export async function createBusiness(q:SQL,uid:number,strong:boolean,recent:boolean,input:unknown){
 requireAccess(strong,'mfa_required')
 requireAccess(recent,'reauth',403)
 const parsed=businessInput.safeParse(input)
 requireAccess(parsed.success,'invalid',400)
 const data=parsed.data
 const selected=data.industry?industryById(data.industry):undefined
 requireAccess(!data.industry||selected,'industry_invalid',400)
 const industry=selected||industryById(data.sector==='hospital'?'healthcare':data.sector==='plan'?'insurance':data.sector==='auto'?'automotive':data.sector==='barber'?'beauty_personal_care':data.sector==='home'?'general_business':'technology_it')!
 requireAccess(!['hospital','plan'].includes(industry.sector)||data.private,'private_required',400)
 requireAccess(industry.sector===data.sector||!data.industry,'industry_sector_mismatch',400)
 const services=data.services.length?data.services:industry.services.map((service)=>[service,service] as [string,string])
 const catalog={...data,sector:industry.sector,industry:industry.id,industryProfile:{
  agents:industry.agents,workflows:industry.workflows,services:industry.services,
  receptionist:industry.receptionist,analytics:industry.analytics,
  integrations:industry.integrations,compliance:industry.compliance,
 }}
 catalog.services=services
 const id='org-'+randomUUID().replaceAll('-','').slice(0,20)
 await q('INSERT INTO organizations(id,catalog) VALUES($1,$2)',[id,JSON.stringify(catalog)])
 await q("INSERT INTO members(office,uid,role) VALUES($1,$2,'manager')",[id,uid])
 await audit(q,uid,'organization.created',true,id)
 return {id}
}
