import React from 'react'
import type {Access} from './access'
import {partners} from '../lib/hub'

/** An office selection is a navigation request, never an authorization grant. */
export function CompanySwitcher({access,onSelect,live=false}:{access:Access;onSelect:(office:string)=>void;live?:boolean}){
 const companies=access.user.memberships.filter(m=>m.role==='manager')
 const current=companies.find(m=>m.office===access.office)
 return <div className="nexus-company-switcher"><label><span>{live?'Live company context':'Switch company'}</span><select aria-label={live?'Live company context':'Switch company'} value={current?.office||''} onChange={e=>{const office=e.currentTarget.value;if(office!==access.office&&companies.some(m=>m.office===office))onSelect(office)}}>
 {!current&&<option value="" disabled>Select authorized company</option>}
 {companies.map(m=><option key={m.office} value={m.office}>{partners.find(p=>p.id===m.office)?.name||m.office}</option>)}
 </select></label>{live&&<small>Changing company ends the current voice session. Start a new session to load its authorized catalog.</small>}{!companies.length&&<small>No authorized manager workspaces available.</small>}</div>
}
