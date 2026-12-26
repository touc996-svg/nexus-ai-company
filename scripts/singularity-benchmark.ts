/** Reproducible local smoke benchmark of the declared illustrative inputs.
 * This measures actual computation, not HTTP/DB, model, cloud or voice latency. */
import {singularityCatalog,runSingularityAnalysis} from '../backend/singularity.ts'
const catalog=singularityCatalog()
const rounds=5
const rows=catalog.tools.map(tool=>{
 const durations:number[]=[],errors:string[]=[]
 for(let i=0;i<rounds;i++){
  const start=performance.now()
  try{runSingularityAnalysis({tool:tool.id,parameters:tool.example})}
  catch(error){errors.push(error instanceof Error?error.message:'execution_failed')}
  finally{durations.push(performance.now()-start)}
 }
 durations.sort((a,b)=>a-b)
 return {tool:tool.id,capabilities:tool.capabilityIds,runs:rounds,passed:rounds-errors.length,errors,medianMs:durations[Math.floor(rounds/2)],p95Ms:durations[Math.ceil(rounds*.95)-1]}
})
const report={scope:'Local supplied examples only; no live provider, database, external network, model inference or production throughput claim.',node:process.version,tools:rows.length,capabilitiesWithTools:catalog.capabilities.filter(c=>c.tools.length).length,total:rows.length*rounds,passed:rows.reduce((s,r)=>s+r.passed,0),rows}
console.log(JSON.stringify(report,null,2))
if(report.passed!==report.total)process.exitCode=1
