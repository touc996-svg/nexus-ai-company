import {z} from 'zod'
import {requireAccess} from './db.ts'
import {validateTaskGraph} from './agent-runtime.ts'

const finite=z.number().finite().min(-1e9).max(1e9)
const quantity=z.number().finite().min(0).max(1e8)
const key=z.string().regex(/^[A-Za-z0-9_-]{1,40}$/)
const label=z.string().trim().min(1).max(120)
const round=(v:number)=>Math.round(v*10000)/10000
const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length
const quantile=(v:number[],q:number)=>{const x=[...v].sort((a,b)=>a-b);return x[Math.min(x.length-1,Math.floor(q*(x.length-1)))]}
export const forecastInput=z.object({unit:label,values:z.array(finite).min(8).max(366),horizon:z.number().int().min(1).max(30)}).strict()
function regress(values:number[]){
 const x=(values.length-1)/2,y=mean(values)
 const slope=values.reduce((a,b,i)=>a+(i-x)*(b-y),0)/values.reduce((a,_,i)=>a+(i-x)**2,0)
 return {slope,intercept:y-slope*x,predict:(i:number)=>y+slope*(i-x)}
}
/** Rolling-origin holdout; intervals are empirical absolute-error bands, not calibrated probabilities. */
export function forecast(raw:unknown){
 const {unit,values,horizon}=forecastInput.parse(raw)
 const split=Math.max(5,Math.floor(values.length*.75))
 const holdout=values.slice(split).map((actual,j)=>{const i=j+split,predicted=regress(values.slice(0,i)).predict(i);return {index:i,actual,predicted:round(predicted),error:round(Math.abs(actual-predicted))}})
 const errors=holdout.map(x=>x.error),naive=values.slice(split).map((v,j)=>Math.abs(v-values[split+j-1]))
 const model=regress(values),band=quantile(errors,.9)
 return {method:'linear trend; rolling one-step holdout',unit,observations:values.length,holdout,mae:round(mean(errors)),naiveMae:round(mean(naive)),slope:round(model.slope),future:Array.from({length:horizon},(_,j)=>{const p=model.predict(values.length+j);return {step:j+1,estimate:round(p),lower:round(p-band),upper:round(p+band)}}),limitations:'Empirical holdout error band, not a calibrated prediction interval. Assumes equally spaced observations and no interventions.'}
}
export const scenarioInput=z.object({baseDemand:quantity,uncertainty:z.number().finite().min(0).max(1),capacity:quantity,unitRevenue:quantity,unitCost:quantity,fixedCost:quantity,periods:z.number().int().min(1).max(90),samples:z.number().int().min(100).max(3000),seed:z.number().int().min(1).max(2147483647)}).strict()
export function scenario(raw:unknown){
 const x=scenarioInput.parse(raw);let state=x.seed>>>0
 const rng=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
 const outcomes:number[]=[],shortages:number[]=[]
 for(let i=0;i<x.samples;i++){let margin=0,short=0;for(let p=0;p<x.periods;p++){const demand=x.baseDemand*(1+x.uncertainty*(2*rng()-1)),served=Math.min(demand,x.capacity);margin+=served*(x.unitRevenue-x.unitCost)-x.fixedCost;short+=Math.max(0,demand-served)}outcomes.push(margin);shortages.push(short)}
 return {simulation:true,assumptions:x,distribution:'seeded uniform demand variation, independent periods',margin:{p10:round(quantile(outcomes,.1)),median:round(quantile(outcomes,.5)),p90:round(quantile(outcomes,.9)),mean:round(mean(outcomes)),negativeSampleFraction:round(outcomes.filter(v=>v<0).length/outcomes.length)},unservedDemand:{mean:round(mean(shortages)),p90:round(quantile(shortages,.9))},limitations:'Hypothetical data only; not observed business results or investment advice.'}
}
export const scheduleInput=z.object({workers:z.array(z.object({id:key,skills:z.array(key).min(1).max(12),capacity:z.number().int().min(1).max(10080)}).strict()).min(1).max(32),tasks:z.array(z.object({id:key,skill:key,duration:z.number().int().min(1).max(1440),priority:z.number().int().min(1).max(10),dependsOn:z.array(key).max(32)}).strict()).min(1).max(100)}).strict()
/** Non-preemptive bounded heuristic, no task is scheduled beyond a worker's available time. */
export function schedule(raw:unknown){
 const {workers,tasks}=scheduleInput.parse(raw)
 requireAccess(new Set(workers.map(w=>w.id)).size===workers.length,'duplicate_worker',400)
 validateTaskGraph(tasks.map(t=>({...t,agentId:t.skill})))
 const availability=new Map(workers.map(w=>[w.id,0])),placed=new Map<string,{task:string;worker:string;start:number;end:number}>(),unassigned=new Map<string,string>()
 while(placed.size+unassigned.size<tasks.length){
  const task=tasks.filter(t=>!placed.has(t.id)&&!unassigned.has(t.id)&&t.dependsOn.every(d=>placed.has(d)||unassigned.has(d))).sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id))[0]
  requireAccess(task,'schedule_cycle',400)
  if(task.dependsOn.some(d=>unassigned.has(d))){unassigned.set(task.id,'dependency_unassigned');continue}
  const after=Math.max(0,...task.dependsOn.map(d=>placed.get(d)!.end))
  const options=workers.filter(w=>w.skills.includes(task.skill)).map(w=>({worker:w.id,start:Math.max(after,availability.get(w.id)!),capacity:w.capacity})).filter(o=>o.start+task.duration<=o.capacity).sort((a,b)=>a.start-b.start||a.worker.localeCompare(b.worker))
  if(!options.length){unassigned.set(task.id,'no_available_capable_worker');continue}
  const best=options[0],end=best.start+task.duration;availability.set(best.worker,end);placed.set(task.id,{task:task.id,worker:best.worker,start:best.start,end})
 }
 const assignments=[...placed.values()]
 for(const a of assignments){const t=tasks.find(t=>t.id===a.task)!,w=workers.find(w=>w.id===a.worker)!;requireAccess(w.skills.includes(t.skill)&&a.end<=w.capacity&&a.end-a.start===t.duration&&t.dependsOn.every(d=>placed.get(d)!.end<=a.start),'schedule_invariant',500);requireAccess(!assignments.some(b=>b.task!==a.task&&b.worker===a.worker&&a.start<b.end&&b.start<a.end),'schedule_overlap',500)}
 return {simulation:true,method:'priority and earliest finish heuristic',assignments,unassigned:[...unassigned].map(([task,reason])=>({task,reason})),makespan:Math.max(0,...assignments.map(a=>a.end)),verifiedConstraints:['skill','capacity','duration','dependency','non-overlap'],limitations:'Not globally optimal. No live schedules or bookings are changed.'}
}
export const decisionInput=z.object({criteria:z.array(z.object({id:key,weight:z.number().finite().positive().max(100)}).strict()).min(1).max(12),options:z.array(z.object({name:label,scores:z.record(key,z.number().min(0).max(100)),evidence:z.string().trim().min(1).max(1000)}).strict()).min(2).max(10),assumptions:z.string().trim().min(1).max(1000)}).strict()
export function decision(raw:unknown){
 const x=decisionInput.parse(raw),keys=x.criteria.map(c=>c.id)
 requireAccess(new Set(keys).size===keys.length&&new Set(x.options.map(o=>o.name)).size===x.options.length,'duplicate_decision_key',400)
 const weights=x.criteria.reduce((a,b)=>a+b.weight,0)
 const ranked=x.options.map(o=>{requireAccess(Object.keys(o.scores).length===keys.length&&keys.every(k=>Object.hasOwn(o.scores,k)),'decision_scores_invalid',400);return {name:o.name,evidence:o.evidence,score:round(x.criteria.reduce((a,c)=>a+c.weight*o.scores[c.id],0)/weights),contributions:x.criteria.map(c=>({criterion:c.id,normalizedWeight:round(c.weight/weights),score:o.scores[c.id]}))}}).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name))
 return {method:'manager-supplied multicriteria weighted scoring',ranked,assumptions:x.assumptions,margin:round(ranked[0].score-ranked[1].score),limitations:'Evidence and scores are user supplied, not independently verified; human review required.'}
}

/** Difference-in-means for a supplied randomized two-arm study, with an
 * assignment-preserving permutation test under the sharp no-effect null.
 * No observational causation claim and no autonomous intervention. */
export const experimentInput=z.object({
 outcome:label,assignment:z.literal('randomized'),protocol:z.string().trim().min(10).max(2000),
 treatment:z.array(finite).min(5).max(250),control:z.array(finite).min(5).max(250),
 seed:z.number().int().min(1).max(2147483647),permutations:z.number().int().min(200).max(3000)
}).strict()
export function experiment(raw:unknown){
 const x=experimentInput.parse(raw),a=x.treatment,b=x.control,n=a.length+b.length
 const effect=mean(a)-mean(b),variance=(values:number[])=>{const m=mean(values);return values.reduce((acc,v)=>acc+(v-m)**2,0)/(values.length-1)}
 const standardError=Math.sqrt(variance(a)/a.length+variance(b)/b.length)
 const combined=[...a,...b],sum=combined.reduce((s,v)=>s+v,0)
 let state=x.seed>>>0,extreme=0
 const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
 // Shuffle only enough positions to sample the treatment subset uniformly.
 // The number assigned to each arm is preserved on every draw.
 for(let i=0;i<x.permutations;i++){
  const shuffled=[...combined];let treated=0
  for(let j=0;j<a.length;j++){
   const k=j+Math.floor(random()*(n-j)),tmp=shuffled[j];shuffled[j]=shuffled[k];shuffled[k]=tmp;treated+=shuffled[j]
  }
  const delta=treated/a.length-(sum-treated)/b.length
  if(Math.abs(delta)+1e-10>=Math.abs(effect))extreme++
 }
 return {method:'randomized difference in means; Monte Carlo randomization test',outcome:x.outcome,
  sampleSizes:{treatment:a.length,control:b.length},groupMeans:{treatment:round(mean(a)),control:round(mean(b))},
  estimatedEffect:round(effect),standardError:round(standardError),
  randomizationPValue:(extreme+1)/(x.permutations+1),permutations:x.permutations,seed:x.seed,
  assumptions:['Random assignment as supplied by manager','Independent units; no interference','Complete outcomes, same measurement in both arms'],
  limitations:'Conditional on the declared randomized design, not independently verified. P-value tests a sharp null; not a probability of causality. No observational causal identification or autonomous intervention.'}
}

/** Entropy-driven, quota-balanced review selection from user-provided model
 * probabilities. Does not invent probabilities, labels, or retrain models. */
export const activeReviewInput=z.object({
 labels:z.array(key).min(2).max(12),capacity:z.number().int().min(1).max(100),maxPerGroup:z.number().int().min(1).max(100),
 provenance:z.string().trim().min(10).max(2000),
 candidates:z.array(z.object({id:key,group:key,probabilities:z.record(z.string(),z.number().finite().min(0).max(1))}).strict()).min(1).max(300)
}).strict()
export function activeReview(raw:unknown){
 const x=activeReviewInput.parse(raw)
 requireAccess(new Set(x.labels).size===x.labels.length&&new Set(x.candidates.map(c=>c.id)).size===x.candidates.length,'duplicate_review_key',400)
 const ranked=x.candidates.map(c=>{
  const keys=Object.keys(c.probabilities)
  requireAccess(keys.length===x.labels.length&&x.labels.every(k=>Object.hasOwn(c.probabilities,k)),'invalid_probabilities',400)
  const values=x.labels.map(k=>c.probabilities[k])
  requireAccess(Math.abs(values.reduce((s,v)=>s+v,0)-1)<1e-6,'invalid_probabilities',400)
  const entropy=-values.reduce((s,p)=>s+(p===0?0:p*Math.log(p)),0)/Math.log(values.length)
  return {id:c.id,group:c.group,uncertainty:round(Math.max(0,entropy))}
 }).sort((a,b)=>b.uncertainty-a.uncertainty||a.id.localeCompare(b.id))
 const groups=new Map<string,number>(),selected:typeof ranked=[],deferred:typeof ranked=[]
 for(const r of ranked){
  const count=groups.get(r.group)||0
  if(selected.length<x.capacity&&count<x.maxPerGroup){selected.push(r);groups.set(r.group,count+1)}else deferred.push(r)
 }
 return {method:'normalized predictive entropy with per-group review cap',selected,deferred,capacity:x.capacity,selectedCount:selected.length,
  limits:'Scores are manager-supplied probabilities, not model-calibrated by NEXUS. Selected cases need human labels; no automatic training or business actions.'}
}
