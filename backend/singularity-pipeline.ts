import {createHash} from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'
import type {SingularityTool} from './singularity.ts'

const safe=(value:string)=>!['__proto__','prototype','constructor'].includes(value)
const key=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/).refine(safe)
const part=z.union([z.string().min(1).max(80).refine(safe),z.number().int().min(0).max(10000)])
const binding=z.object({target:key,step:key,path:z.array(part).min(1).max(8)}).strict()
const expectation=z.object({path:z.array(part).min(1).max(8),equals:z.union([z.string().max(200),z.number().finite(),z.boolean(),z.null()])}).strict()
export const pipelineSchema=z.object({steps:z.array(z.object({
 id:key,tool:key,parameters:z.record(key,z.unknown()),bindings:z.array(binding).max(12),expect:z.array(expectation).max(8).optional()
}).strict()).min(1).max(8)}).strict()
type Plan=z.infer<typeof pipelineSchema>
type StepResult={tool:string;capabilityIds:number[];result:unknown;durationMs:number}
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function readPath(root:unknown,path:(string|number)[]):unknown{
 let value=root
 for(const part of path){
  requireAccess(value!==null&&typeof value==='object'&&safe(String(part))&&Object.hasOwn(value,part),'pipeline_binding_missing',400)
  value=(value as Record<string|number,unknown>)[part]
 }
 return value
}
export function executePipeline(plan:Plan,allowed:(name:string)=>boolean,run:(tool:string,parameters:unknown,signal?:AbortSignal)=>StepResult,signal?:AbortSignal){
 const ids=new Set<string>()
 for(const step of plan.steps){
  requireAccess(!signal?.aborted,'cancelled',409)
  requireAccess(!ids.has(step.id)&&step.tool!=='analysis_pipeline'&&allowed(step.tool),'pipeline_invalid_step',400)
  const targets=new Set<string>()
  for(const b of step.bindings){
   requireAccess(ids.has(b.step)&&!targets.has(b.target)&&!Object.hasOwn(step.parameters,b.target),'pipeline_invalid_binding',400)
   targets.add(b.target)
  }
  ids.add(step.id)
 }
 const began=performance.now(),outputs=new Map<string,unknown>(),trace:unknown[]=[]
 let total=0
 for(const step of plan.steps){
  requireAccess(!signal?.aborted,'cancelled',409)
  requireAccess(performance.now()-began<=2000,'pipeline_time_budget',408)
  const parameters=Object.assign(Object.create(null),step.parameters)
  for(const b of step.bindings)parameters[b.target]=structuredClone(readPath(outputs.get(b.step),b.path))
  const inputDigest=hash(parameters)
  const result=run(step.tool,parameters,signal)
  for(const e of step.expect||[])requireAccess(readPath(result.result,e.path)===e.equals,'pipeline_expectation_failed',422)
  const record={id:step.id,tool:result.tool,capabilityIds:result.capabilityIds,inputDigest,outputDigest:hash(result.result),durationMs:result.durationMs,expectationsChecked:step.expect?.length||0,result:result.result}
  total+=Buffer.byteLength(JSON.stringify(record))
  requireAccess(total<=57000,'pipeline_output_budget',413)
  outputs.set(step.id,result.result);trace.push(record)
 }
 requireAccess(!signal?.aborted,'cancelled',409)
 requireAccess(performance.now()-began<=2000,'pipeline_time_budget',408)
 return {steps:trace,completed:trace.length,aggregateDurationMs:performance.now()-began,scope:'Only explicitly selected local deterministic operations. No external actions, provider calls, or automatic agent execution. Digests are integrity identifiers, not signatures.'}
}
const anchor='0'.repeat(64),first={id:'first',decisionDigest:hash({fixture:1}),previousDigest:anchor}
const firstDigest=hash([first.id,first.decisionDigest,first.previousDigest])
const second={id:'second',decisionDigest:hash({fixture:2}),previousDigest:firstDigest}
export function pipelineTool(allowed:(name:string)=>boolean,run:(tool:string,parameters:unknown,signal?:AbortSignal)=>StepResult):SingularityTool{
 return {label:'Bounded multi-step analysis pipeline',capabilityIds:[18,19,147],schema:pipelineSchema,
 example:{steps:[
  {id:'initial',tool:'receipt_chain',parameters:{anchor,receipts:[{...first,receiptDigest:firstDigest}]},bindings:[],expect:[{path:['verified'],equals:true}]},
  {id:'continuation',tool:'receipt_chain',parameters:{receipts:[{...second,receiptDigest:hash([second.id,second.decisionDigest,second.previousDigest])}]},bindings:[{target:'anchor',step:'initial',path:['head']}],expect:[{path:['verified'],equals:true}]}
 ]},
 execute(raw,signal){const parsed=pipelineSchema.safeParse(raw);requireAccess(parsed.success,'singularity_invalid_parameters',400);return executePipeline(parsed.data,allowed,run,signal)}
 }
}
