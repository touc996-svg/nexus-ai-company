import {z} from 'zod'
import {requireAccess} from './db.ts'

const decimal=z.string().regex(/^-?\d{1,15}(?:\.\d{1,12})?$/)
export const calculation=z.discriminatedUnion('operation',[
 z.object({operation:z.enum(['add','subtract','multiply','divide','percent','growth','margin','roi']),a:decimal,b:decimal}).strict(),
 z.object({operation:z.literal('compound'),principal:decimal,rate:decimal,periods:z.number().int().min(0).max(120)}).strict(),
 z.object({operation:z.literal('revenue'),values:z.array(decimal).min(2).max(24)}).strict(),
 z.object({operation:z.literal('statistics'),values:z.array(decimal).min(1).max(500)}).strict(),
 z.object({operation:z.literal('convert'),value:decimal,from:z.enum(['m','cm','km','mm','kg','g','h','min','s']),to:z.enum(['m','cm','km','mm','kg','g','h','min','s'])}).strict()
])
export type Calculation=z.infer<typeof calculation>
export class Fraction {
 readonly n:bigint;readonly d:bigint
 constructor(n:bigint,d:bigint=1n){requireAccess(d!==0n,'division_by_zero',400);let a=n<0n?-n:n,b=d<0n?-d:d;while(b){const r=a%b;a=b;b=r}const sign=d<0n?-1n:1n;this.n=n/a*sign;this.d=d/a*sign}
 static parse(s:string){const neg=s.startsWith('-'),[i,f='']=(neg?s.slice(1):s).split('.');return new Fraction(BigInt(i+f)*(neg?-1n:1n),10n**BigInt(f.length))}
 add(b:Fraction){return new Fraction(this.n*b.d+b.n*this.d,this.d*b.d)}
 sub(b:Fraction){return this.add(new Fraction(-b.n,b.d))}
 mul(b:Fraction){return new Fraction(this.n*b.n,this.d*b.d)}
 div(b:Fraction){return new Fraction(this.n*b.d,this.d*b.n)}
 pow(n:number){return new Fraction(this.n**BigInt(n),this.d**BigInt(n))}
 format(places=4){const sign=(this.n<0n)!==(this.d<0n),a=this.n<0n?-this.n:this.n,b=this.d<0n?-this.d:this.d,scale=10n**BigInt(places),rounded=(a*scale*2n+b)/(b*2n),str=rounded.toString().padStart(places+1,'0');return (sign&&rounded!==0n?'-':'')+str.slice(0,-places)+'.'+str.slice(-places)}
}
const f=Fraction.parse,one=f('1'),hundred=f('100')
const unit={m:['length','1'],cm:['length','0.01'],km:['length','1000'],mm:['length','0.001'],kg:['mass','1'],g:['mass','0.001'],h:['time','3600'],min:['time','60'],s:['time','1']} as const
export function convertExact(value:string,from:keyof typeof unit,to:keyof typeof unit){
 requireAccess(unit[from][0]===unit[to][0],'incompatible_units',400);return f(value).mul(f(unit[from][1])).div(f(unit[to][1]))
}
export function calculate(raw:unknown){
 const parsed=calculation.safeParse(raw);requireAccess(parsed.success,'invalid_calculation',400)
 const x=parsed.data,values:Record<string,string>={},checks:Record<string,number>={},formulas:Record<string,string>={}
 const put=(key:string,v:Fraction,c:number,formula:string,places=4)=>{values[key]=v.format(places);checks[key]=c;formulas[key]=formula}
 if(x.operation==='revenue'||x.operation==='statistics'){
  const list=x.values.map(f),nums=x.values.map(Number),n=f(String(list.length)),sum=list.reduce((a,b)=>a.add(b),f('0')),mean=sum.div(n),avg=nums.reduce((a,b)=>a+b,0)/nums.length
  if(x.operation==='statistics'){
   put('sum',sum,avg*nums.length,'sum(x)');put('mean',mean,avg,'sum(x)/n')
   put('populationVariance',list.reduce((a,b)=>a.add(b.sub(mean).pow(2)),f('0')).div(n),nums.reduce((a,b)=>a+(b-avg)**2,0)/nums.length,'sum((x-mean)^2)/n')
  }else{
   requireAccess(nums.every(v=>v>0),'positive_revenue_required',400)
   const growth=list.slice(1).map((v,i)=>v.div(list[i]).sub(one)),ratios=nums.slice(1).map((v,i)=>(v-nums[i])/nums[i])
   growth.forEach((v,i)=>put('period'+(i+1)+'GrowthPercent',v.mul(hundred),ratios[i]*100,'(current/prior-1)*100'))
   const g=growth.reduce((a,b)=>a.add(b),f('0')).div(f(String(growth.length))),meanRatio=ratios.reduce((a,b)=>a+b,0)/ratios.length
   put('totalGrowthPercent',list.at(-1)!.div(list[0]).sub(one).mul(hundred),(nums.at(-1)!-nums[0])/nums[0]*100,'(last/first-1)*100')
   put('averageMonthlyGrowthPercent',g.mul(hundred),meanRatio*100,'arithmetic mean of unrounded period growth rates')
   put('nextPeriodForecast',list.at(-1)!.mul(one.add(g)),nums.at(-1)!*(1+meanRatio),'last*(1+mean period growth)',2)
  }
 }else if(x.operation==='compound'){
  put('result',f(x.principal).mul(one.add(f(x.rate).div(hundred)).pow(x.periods)),Number(x.principal)*(1+Number(x.rate)/100)**x.periods,'principal*(1+rate/100)^periods',2)
 }else if(x.operation==='convert'){
  put('result',convertExact(x.value,x.from,x.to),Number(x.value)*Number(unit[x.from][1])/Number(unit[x.to][1]),'value*fromFactor/toFactor')
 }else{
  const a=f(x.a),b=f(x.b),A=Number(x.a),B=Number(x.b)
  switch(x.operation){
   case 'add':put('result',a.add(b),A+B,'a+b');break
   case 'subtract':put('result',a.sub(b),A-B,'a-b');break
   case 'multiply':put('result',a.mul(b),A*B,'a*b');break
   case 'divide':put('result',a.div(b),A/B,'a/b');break
   case 'percent':put('result',a.mul(b).div(hundred),A*B/100,'a*b/100');break
   case 'growth':case 'roi':put('result',b.sub(a).div(a).mul(hundred),(B-A)/A*100,'(b-a)/a*100');break
   case 'margin':put('result',a.sub(b).div(a).mul(hundred),(A-B)/A*100,'(revenue-cost)/revenue*100');break
  }
 }
 const mismatches=Object.keys(values).filter(k=>!Number.isFinite(checks[k])||Math.abs(Number(values[k])-checks[k])>Math.max(k==='nextPeriodForecast'||x.operation==='compound' ? .00501:.0000501,Math.abs(checks[k])*1e-12))
 return {input:x,values,formulas,verification:{status:mismatches.length?'unverified':'numerically_validated',mismatches,method:'Exact rational arithmetic; independent IEEE-754 formula cross-check within rounding tolerance',assumptions:'Inputs are user-supplied, not independently verified. Forecast assumes the mean growth rate continues; not a prediction interval.'}}
}
/** Only unambiguous supported requests are automatically computed. Never infer missing operands. */
export function chooseCalculation(text:string):Calculation|null{
 const t=text.trim()
 if(t.startsWith('{')){try{const p=calculation.safeParse(JSON.parse(t));if(p.success)return p.data}catch{}}
 const months=[...t.matchAll(/\b(October|November|December)\s+(?:revenue\s*)?(?::|=|was|of)?\s*\$?([\d,]+(?:\.\d+)?)/gi)]
 if(months.length===3&&/growth|forecast|revenue/i.test(t)){
  const byMonth=new Map(months.map(m=>[m[1].toLowerCase(),m[2].replaceAll(',','')]))
  const p=calculation.safeParse({operation:'revenue',values:['october','november','december'].map(m=>byMonth.get(m))});if(p.success)return p.data
 }
 const m=/^(?:calculate\s+|what is\s+)?(-?\d+(?:\.\d+)?)\s*([+*/-])\s*(-?\d+(?:\.\d+)?)\s*\??$/i.exec(t)
 if(m){const p=calculation.safeParse({operation:({'+':'add','-':'subtract','*':'multiply','/':'divide'} as Record<string,string>)[m[2]],a:m[1],b:m[3]});if(p.success)return p.data}
 return null
}
export function executiveCalculation(input:Calculation){
 const start=performance.now(),result=calculate(input)
 const answer=(input.operation==='revenue'?'Revenue analysis (hypothetical or supplied records):\n':'')+Object.entries(result.values).map(([k,v])=>k+': '+v).join('\n')+(input.operation==='revenue'?'\nGrowth '+(Number(result.values.averageMonthlyGrowthPercent)>0?'is positive':'is non-positive')+' on average. The forecast is conditional, not guaranteed.':'')+'\n'+result.verification.assumptions
 return {answer,citations:[] as string[],handoff:result.verification.status!=='numerically_validated',computation:result,verification:result.verification,trace:[{tool:'precision.calculate',status:'completed',durationMs:Math.round(performance.now()-start)}]}
}
export const assertionInput=z.object({assumptions:z.array(z.string().max(500)).max(20),claims:z.array(z.object({key:z.string().regex(/^[\w.-]{1,80}$/),value:z.string().max(500),evidence:z.enum(['assumption','unverified','calculation']),calculation:calculation.optional(),field:z.string().max(80).optional()}).strict()).max(30),required:z.array(z.string().max(80)).max(30)}).strict()
export function verifyAssertions(raw:unknown){
 const p=assertionInput.safeParse(raw);requireAccess(p.success,'invalid_assertions',400)
 const {claims,required,assumptions}=p.data,seen=new Map<string,string>(),contradictions:string[]=[],unsupported:string[]=[],incorrect:string[]=[]
 for(const c of claims){if(seen.has(c.key)&&seen.get(c.key)!==c.value)contradictions.push(c.key);seen.set(c.key,c.value)
  if(c.evidence==='calculation'&&c.calculation&&c.field){const checked=calculate(c.calculation);if(checked.verification.status!=='numerically_validated'||checked.values[c.field]!==c.value)incorrect.push(c.key)}
  else if(c.evidence!=='assumption')unsupported.push(c.key)
 }
 const missing=required.filter(k=>!seen.has(k))
 return {status:contradictions.length||incorrect.length||missing.length?'inconsistent':unsupported.length?'unverified':'consistent_with_supplied_inputs',contradictions,incorrect,unsupported,missing,assumptions,limitations:'Checks structured assertions only; does not establish factual truth or general logical validity.'}
}
export const calculationPlan=z.object({tool:z.literal('calculator'),steps:z.array(z.object({id:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/),input:calculation}).strict()).min(1).max(6)}).strict()
export type CalculationPlan=z.infer<typeof calculationPlan>
export function choosePlan(text:string):CalculationPlan|null{try{const parsed=calculationPlan.safeParse(JSON.parse(text));return parsed.success?parsed.data:null}catch{return null}}
export async function executeCalculationPlan(plan:CalculationPlan,beforeStep:(index:number)=>Promise<void>,signal:AbortSignal){
 requireAccess(new Set(plan.steps.map(s=>s.id)).size===plan.steps.length,'duplicate_step',400)
 const results=[]
 for(const [index,step] of plan.steps.entries()){
  requireAccess(!signal.aborted,'cancelled',409);await beforeStep(index);requireAccess(!signal.aborted,'cancelled',409)
  results.push({id:step.id,...executiveCalculation(step.input)})
 }
 return {answer:results.map(r=>r.id+':\n'+r.answer).join('\n'),citations:[],handoff:results.some(r=>r.handoff),verification:{status:results.some(r=>r.handoff)?'unverified':'numerically_validated',limitations:'Independent calculations over supplied inputs, not external factual verification.'},trace:results.flatMap(r=>r.trace.map(t=>({...t,step:r.id}))),results}
}
