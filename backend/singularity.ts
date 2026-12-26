import {readFileSync} from 'node:fs'
import {z} from 'zod'
import {requireAccess} from './db.ts'
import {analyticsTools} from './singularity-analytics.ts'
import {engineeringTools} from './singularity-engineering.ts'
import {researchTools} from './singularity-research.ts'
import {governanceTools} from './singularity-governance.ts'
import {enterpriseOperationsTools} from './singularity-enterprise-operations.ts'
import {dataPlatformTools} from './singularity-data-platform.ts'
import {securityPlatformTools} from './singularity-security-platform.ts'
import {executionGapTools} from './singularity-execution-gaps.ts'
import {researchGapTools} from './singularity-research-gaps.ts'
import {pipelineTool} from './singularity-pipeline.ts'

export interface SingularityTool {
 label:string
 capabilityIds:number[]
 example:unknown
 schema:z.ZodType
 execute:(input:any,signal?:AbortSignal)=>unknown
}
const pipelineTools={analysis_pipeline:pipelineTool(name=>name!=='analysis_pipeline'&&Object.hasOwn(tools,name),(tool,parameters,signal)=>runSingularityAnalysis({tool,parameters},signal))}
const groups:readonly (readonly [string,Record<string,SingularityTool>])[]=[['analytics',analyticsTools],['engineering',engineeringTools],['research',researchTools],['governance',governanceTools],['pipeline',pipelineTools],['enterprise-operations',enterpriseOperationsTools],['data-platform',dataPlatformTools],['security-platform',securityPlatformTools],['execution-gaps',executionGapTools],['research-gaps',researchGapTools]]
const tools:Record<string,SingularityTool>=Object.assign(Object.create(null),...groups.map(([,entries])=>entries))
const registry=JSON.parse(readFileSync(new URL('./singularity-registry.json',import.meta.url),'utf8')) as {
 program:string;baseline_tree:string;foundations:Record<string,unknown>; centers:{id:string;title:string;primary_capabilities:number[]}[];
 capabilities:{id:number;name:string;division:{id:string;name:string};status:string;depends_on:(string|number)[];acceptance_criteria:string;source_files:string[];test_files:string[];migrations:string[];primary_center:string;frontend_interface:string}[];
}
const idSet=new Set(registry.capabilities.map(c=>c.id))
if(registry.capabilities.length!==180||idSet.size!==180||[...idSet].some(id=>!Number.isInteger(id)||id<1||id>180)||registry.centers.length!==25)throw Error('Invalid Singularity capability inventory')
const centers=new Set(registry.centers.map(c=>c.id)),resolved=new Set(Object.keys(registry.foundations)),unresolved=new Map(registry.capabilities.map(c=>[String(c.id),c.depends_on.map(String)]))
if(centers.size!==25||registry.capabilities.some(c=>!centers.has(c.primary_center)))throw Error('Invalid Singularity center references')
while(unresolved.size){let progress=false;for(const [id,deps] of unresolved)if(deps.every(d=>resolved.has(d))){resolved.add(id);unresolved.delete(id);progress=true}if(!progress)throw Error('Invalid or cyclic Singularity dependency graph')}
for(const t of Object.values(tools)){if(!t.capabilityIds.length||t.capabilityIds.some(id=>!idSet.has(id)))throw Error('Invalid tool traceability')}
if(Object.keys(tools).length!==groups.reduce((n,[,entries])=>n+Object.keys(entries).length,0))throw Error('Duplicate Singularity operation')
export const analysisInput=z.object({tool:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/),parameters:z.unknown()}).strict()
export function singularityCatalog(){
 const toolList=groups.flatMap(([group,entries])=>Object.entries(entries).map(([id,t])=>({id,label:t.label,capabilityIds:t.capabilityIds,example:t.example,sourceFile:'backend/singularity-'+group+'.ts',testFile:'tests/singularity-'+group+'.test.ts'})))
 return {program:registry.program,baselineTree:registry.baseline_tree,centers:registry.centers.map(c=>({id:c.id,title:c.title,primaryCapabilities:c.primary_capabilities})),
  capabilities:registry.capabilities.map(c=>({id:c.id,name:c.name,division:c.division,baselineStatus:c.status,dependsOn:c.depends_on,acceptance:c.acceptance_criteria,center:c.primary_center,sourceFiles:c.source_files,testFiles:c.test_files,tools:toolList.filter(t=>t.capabilityIds.includes(c.id)).map(t=>t.id),
   status:c.id===114?'bounded_workspace_branding':toolList.some(t=>t.capabilityIds.includes(c.id))?'bounded_tool_available':c.status})),
  tools:toolList,limitations:'Tool availability maps to bounded functional evidence, not completion of the full capability acceptance gate. No production validation or accredited certification is asserted.'}
}
export function runSingularityAnalysis(raw:unknown,signal?:AbortSignal){
 const req=analysisInput.safeParse(raw);requireAccess(req.success,'singularity_invalid_request',400)
 const tool=tools[req.data.tool];requireAccess(Object.hasOwn(tools,req.data.tool)&&tool,'singularity_tool_unknown',400)
 requireAccess(!signal?.aborted,'cancelled',409)
 const copied=JSON.stringify(req.data.parameters);requireAccess(typeof copied==='string'&&Buffer.byteLength(copied)<=49152,'singularity_input_limit',413)
 const input=tool.schema.safeParse(req.data.parameters);requireAccess(input.success,'singularity_invalid_parameters',400)
 const started=performance.now(),result=tool.execute(input.data,signal)
 requireAccess(!signal?.aborted,'cancelled',409)
 const encoded=JSON.stringify(result,(_key,value)=>{requireAccess(typeof value!=='number'||Number.isFinite(value),'singularity_nonfinite_output',422);return value});requireAccess(typeof encoded==='string'&&Buffer.byteLength(encoded)<=65536,'singularity_output_limit',413)
 return {tool:req.data.tool,capabilityIds:tool.capabilityIds,result:JSON.parse(encoded),durationMs:performance.now()-started,execution:'local_deterministic',evidenceScope:'Computed from supplied inputs; not independent source verification, real external actions, or general capability completion.'}
}
