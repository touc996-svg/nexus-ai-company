import {createHash} from 'node:crypto'
import {industryQuote} from './industry-operations.ts'
import type {IndustryTemplate} from '../lib/industry-templates.ts'
type Request=Parameters<typeof industryQuote>[1]
type Expected={total:number;start?:number;duration?:number}|{error:string}
type Case={id:string,request:Request,expected:Expected}
const now=Date.parse('2026-12-26T12:00:00Z'),day=(offset:number)=>new Date(Date.UTC(2026,11,28+offset)).toISOString().slice(0,10)
function testId(id:string){const hex=createHash('sha256').update(id).digest('hex');return hex.slice(0,8)+'-'+hex.slice(8,12)+'-8'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32)}
const cases=(template:string)=>{
 const rows:Case[]=[]
 function add(id:string,request:Partial<Request>,expected:Expected){
  const key=template+':'+id
  rows.push({id:key,request:{op:'quote',requestId:testId(key),profile:'customer-1',kind:'reservation',item:'',guests:1,extras:[],...request},expected})
 }
 const dateStart=(d:string,min:number)=>Date.parse(d+'T00:00:00Z')/60000+min
 if(template==='vanterra'){
  // 100 membership and optional package combinations, rates independently specified.
  for(const [plan,rate,fee] of [['essential',2999,4900],['plus',4999,4900],['premium',7999,4900],['elite',12999,0]] as const){
   for(let passes=0;passes<5;passes++)for(let packages=0;packages<5;packages++){
    add(plan+'-'+passes+'-'+packages,{item:plan,kind:'membership',extras:[...(passes?[{item:'day-pass',quantity:passes}]:[]),...(packages?[{item:'training-five',quantity:packages}]:[])]},{total:rate+fee+passes*2000+packages*37500})
   }
  }
  // 144 timed reservation cases: independent pricing, time and duration oracle.
  for(const [item,price,duration] of [['tour',0,30],['training',8500,60],['stretch',4500,30],['nutrition',7500,60],['private-swim',5500,60],['group-swim',2500,60],['reformer',3500,60],['massage',9500,60],['assessment',4000,30]] as const)
   for(let d=0;d<4;d++)for(const minute of [480,600,900,1260]){
    const date=day(d);add(item+'-'+date+'-'+minute,{item,date,minute},{total:price,start:dateStart(date,minute),duration})
   }
  for(const [i,item] of ['student','senior','family','couples','corporate','class-1'].entries())add('ineligible-'+i,{item,kind:item.startsWith('class-')?'reservation':'membership',...(item.startsWith('class-')?{date:day(0),minute:600}:{})},{error:'human_review_required'})
 }else if(template==='aurelis'){
  // 200 valid appointments, including exact time and duration.
  for(const [item,price,duration] of [['exam',9500,30],['cleaning',12000,60],['bitewing',7500,30],['panoramic',15000,30],['new-patient',24900,90]] as const)
   for(let d=0;d<5;d++)for(const minute of [480,510,600,690,750,810,870,930]){
    const date=day(d);add(item+'-'+date+'-'+minute,{item,date,minute},{total:price,start:dateStart(date,minute),duration})
   }
  for(let d=0;d<5;d++)for(const minute of [480,660,900])for(const [extra,price,duration] of [['cleaning',12000,60],['bitewing',7500,30]] as const){
   const date=day(d);add('exam-'+extra+'-'+date+'-'+minute,{item:'exam',date,minute,extras:[{item:extra,quantity:1}]},{total:9500+price,start:dateStart(date,minute),duration:30+duration})
  }
  for(let d=0;d<5;d++)for(const extra of ['exam','cleaning'])add('included-'+d+'-'+extra,{item:'new-patient',date:day(d),minute:600,extras:[{item:extra,quantity:1}]},{error:'included_or_duplicate_item'})
  for(let d=0;d<5;d++)add('closed-'+d,{item:'exam',date:day(d),minute:450},{error:'outside_business_hours'})
  for(const item of ['filling','deep-cleaning','implant','braces','root-canal'])add('clinical-'+item,{item,date:day(0),minute:600},{error:'human_review_required'})
 }else if(template==='velmont'){
  // 200 combinations of occupancy, room rate, breakfasts, parking and stay fees.
  for(const [item,rate,occupancy] of [['queen',14900,2],['king',16900,2],['double',19900,4],['executive',24900,2],['junior',29900,3],['family',34900,4],['presidential',64900,4],['accessible',16900,2]] as const)
   for(let nights=1;nights<=5;nights++)for(let option=0;option<5;option++){
    const guests=option===0?1:occupancy,extras=option===0?[]:option===1?[{item:'breakfast',quantity:guests}]:option===2?[{item:'self-parking',quantity:1}]:option===3?[{item:'valet',quantity:1}]:[{item:'pet',quantity:1}]
    const fee=option===1?2500*guests*nights:option===2?3000*nights:option===3?4500*nights:option===4?7500:0
    add(item+'-'+nights+'-'+option,{item,date:day(0),endDate:day(nights),guests,extras},{total:rate*nights+fee,start:dateStart(day(0),0),duration:nights*1440})
   }
  for(const [item,price,guests] of [['romantic',34900,2],['business-traveler',27900,2],['family-getaway',39900,4]] as const)
   for(let nights=1;nights<=10;nights++)add(item+'-'+nights,{item,date:day(0),endDate:day(nights),guests,extras:[{item:'self-parking',quantity:1}]},{total:(price+3000)*nights,duration:nights*1440})
  for(let nights=1;nights<=10;nights++){
   add('occupancy-'+nights,{item:'king',date:day(0),endDate:day(nights),guests:3},{error:'stay_or_occupancy_invalid'})
   add('breakfast-included-'+nights,{item:'family-getaway',date:day(0),endDate:day(nights),guests:4,extras:[{item:'breakfast',quantity:4}]},{error:'included_or_duplicate_item'})
  }
 }
 return rows
}
export function industryEvaluation(catalog:IndustryTemplate,template:string){
 const fixtures=cases(template)
 const results=fixtures.map(c=>{
  try{
   const r=industryQuote(catalog,c.request,now)
   const actual={total:r.total,start:r.start,duration:r.start!==null&&r.end!==null?r.end-r.start:null}
   const expected=c.expected
   return {id:c.id,passed:'total'in expected&&actual.total===expected.total&&(expected.start===undefined||expected.start===actual.start)&&(expected.duration===undefined||expected.duration===actual.duration),expected,actual}
  }catch(e){
   const error=e instanceof Error?e.message:'unknown'
   return {id:c.id,passed:'error'in c.expected&&error===c.expected.error,expected:c.expected,actual:{error}}
  }
 })
 const passed=results.filter(r=>r.passed).length
 return {template,kind:'synthetic deterministic quote evaluation',cases:fixtures.length,passed,failed:fixtures.length-passed,failures:results.filter(r=>!r.passed),note:'Independent fixed-rate, duration, occupancy, included-package and eligibility fixture expectations. Not model-quality, external service or live transaction evaluations.'}
}
