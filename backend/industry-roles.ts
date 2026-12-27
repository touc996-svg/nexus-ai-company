import {createHash} from 'node:crypto'
const role=(slug:string,name:string,department:string,task:string)=>({slug,name,department,task})
export const roles:Record<string,ReturnType<typeof role>[]>={
 vanterra:[
  role('director','Fitness operations director','executive','review operations evidence, capacity, and escalations'),
  role('frontdesk','Front desk assistant','support','explain business hours, facility and appointment policies; flag booking needs'),
  role('membership','Membership advisor','sales','compare published membership plans and eligibility; request staff review'),
  role('class','Group class coordinator','operations','review class schedules and flag staffing or capacity conflicts'),
  role('trainer','Training services coordinator','operations','explain published training packages; never prescribe exercise or clinical advice'),
  role('spa','Spa coordinator','operations','explain spa offerings and escalate eligibility or availability'),
  role('finance','Membership finance analyst','finance','review synthetic pricing and propose itemized reconciliations only'),
  role('hr','Staff and recruiting advisor','hr','explain vacancies and benefit policies; no hiring decisions'),
  role('marketing','Fitness marketing reviewer','marketing','draft truthful, non-medical promotional copy from approved catalog'),
  role('analytics','Facility performance analyst','data','review supplied aggregate utilization data and flag missing evidence'),
  role('maintenance','Facility maintenance advisor','it','triage supplied maintenance reports without operating equipment'),
  role('safety','Safety and privacy reviewer','legal','identify policy conflicts and escalate health or safety issues'),
 ],
 aurelis:[
  role('director','Practice administrative director','executive','review administrative priorities, policies and escalations'),
  role('frontdesk','Dental reception coordinator','support','explain appointment and office policies, route emergencies to staff'),
  role('appointments','Appointment coordinator','operations','compare administrative appointment slots and flag conflicts'),
  role('plan','Membership plan explainer','sales','describe published membership plans; do not guarantee eligibility or insurance'),
  role('billing','Dental billing analyst','finance','review only synthetic self-pay estimates, never submit real claims'),
  role('careers','Dental recruiting coordinator','hr','explain vacancies and credential requirements without hiring decisions'),
  role('marketing','Patient outreach reviewer','marketing','draft non-medical, non-misleading catalog communications'),
  role('data','Administrative quality analyst','data','review supplied aggregate metrics without patient identifiers'),
  role('equipment','Equipment support advisor','it','triage supplied administrative equipment issues, no clinical direction'),
  role('privacy','Practice privacy and compliance reviewer','legal','flag privacy, consent and clinical escalation requirements'),
 ],
 velmont:[
  role('director','Hotel operations director','executive','review published policy and operational evidence'),
  role('frontdesk','Guest reception coordinator','support','explain check-in, checkout, room and guest policies'),
  role('reservations','Reservation and package advisor','sales','compare published room categories, rates and packages'),
  role('housekeeping','Housekeeping coordinator','operations','flag room readiness and capacity conflicts using supplied records'),
  role('concierge','Concierge information assistant','support','explain on-site amenities and flag special-access requests'),
  role('events','Events services coordinator','operations','explain event and venue catalog; flag needs for staff quotes'),
  role('spa','Spa and wellness coordinator','operations','explain spa offerings and access rules without health advice'),
  role('food','Food and beverage coordinator','operations','explain published services and escalate special requirements'),
  role('finance','Guest account analyst','finance','review synthetic quotes and billing issues, never charge real cards'),
  role('recruiting','Hotel recruiting advisor','hr','explain careers and compensation; no hiring decisions'),
  role('marketing','Hospitality marketing reviewer','marketing','draft truthful campaigns based on published offerings'),
  role('revenue','Occupancy and revenue analyst','data','review supplied room and financial aggregates; do not invent metrics'),
  role('maintenance','Hotel maintenance advisor','it','triage supplied facility maintenance evidence without system actions'),
  role('security','Guest safety and privacy reviewer','cyber','flag suspicious requests and escalate safety and privacy concerns'),
  role('compliance','Guest policy compliance reviewer','legal','identify policy conflicts and recommend manager review'),
 ],
}
export const stableId=(office:string,kind:string,slug:string)=>{
 const hex=createHash('sha256').update('nexus:industry-workforce:v1\0'+office+'\0'+kind+'\0'+slug).digest('hex')
 // Deterministic RFC 9562 custom UUID (version 8), with RFC variant.
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-8'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32)
}
