import type {SQL} from './db.ts'
import {departments} from '../lib/departments.ts'

/** Manager-only, scoped by the caller; reads existing operational records without
 * decrypting customer payloads or using provider credentials. Counts are observed
 * records, not estimates. Recent lists are explicitly bounded. */
export async function liveOperationsSnapshot(q:SQL,office:string,uid:number,now:number){
 const from=now-86400000
 const args=[office]
 const telemetry=await q('SELECT id,mission_id,agent,type,status,duration_ms,created_at FROM nexus_telemetry WHERE office=$1 ORDER BY sequence DESC LIMIT 40',args)
 const missions=await q('SELECT status,count(*) AS count FROM nexus_missions WHERE office=$1 GROUP BY status',args)
 const tasks=await q('SELECT status,count(*) AS count FROM nexus_agent_tasks WHERE office=$1 GROUP BY status',args)
 const taskRows=await q('SELECT id,mission_id,agent_id,status,attempts,max_attempts,created_at,updated_at FROM nexus_agent_tasks WHERE office=$1 ORDER BY updated_at DESC,id LIMIT 40',args)
 const dependencies=taskRows.length?await q('SELECT task_id,depends_on FROM nexus_agent_dependencies WHERE office=$1 AND task_id=ANY($2::text[]) AND depends_on=ANY($2::text[]) ORDER BY task_id,depends_on LIMIT 160',[office,taskRows.map(r=>r.id)]):[]
 const customRuns=await q('SELECT status,count(*) AS count FROM nexus_custom_runs WHERE office=$1 GROUP BY status',args)
 const customAgents=await q('SELECT id,enabled,revoked_at,published_id FROM nexus_custom_agents WHERE office=$1 ORDER BY created_at DESC LIMIT 100',args)
 const assigned=await q('SELECT department,agent_id,enabled,revoked_at,call_limit,cost_limit,next_at FROM nexus_departments WHERE office=$1 ORDER BY department',args)
 const departmentRuns=await q('SELECT department,status,count(*) AS count FROM nexus_custom_runs WHERE office=$1 AND department IS NOT NULL AND created_at>=$2 GROUP BY department,status',[office,from])
 const dept=departments.map(([id,name,profile])=>({id,name,profile,configuration:assigned.find(r=>r.department===id)||null,runs:departmentRuns.filter(r=>r.department===id)}))
 const calls=await q('SELECT event,count(*) AS count FROM nexus_receptionist_events WHERE office=$1 AND stamp>=$2 GROUP BY event',[office,from])
 const callEvents=await q('SELECT id,event,stamp FROM nexus_receptionist_events WHERE office=$1 ORDER BY stamp DESC,id LIMIT 20',args)
 const workflowRuns=await q('SELECT status,count(*) AS count FROM nexus_workflow_runs WHERE office=$1 AND started_at>=$2 GROUP BY status',[office,from])
 const workflows=await q('SELECT id,name,trigger_type,active,schedule_at FROM nexus_workflows WHERE office=$1 ORDER BY updated_at DESC,id LIMIT 40',args)
 const leads=await q('SELECT stage,count(*) AS count,coalesce(sum(value_cents),0) AS value_cents FROM nexus_crm_leads WHERE office=$1 GROUP BY stage',args)
 const appointments=await q('SELECT count(*) AS count FROM bookings WHERE office=$1 AND active AND slot>=$2',[office,now])
 const costs=await q('SELECT provider,model,count(*) AS calls,sum(input_tokens) AS input_tokens,sum(output_tokens) AS output_tokens,sum(CAST(cost_usd AS numeric)) AS cost_usd,count(cost_usd) AS priced_calls FROM nexus_cost_usage WHERE office=$1 AND created_at>=$2 GROUP BY provider,model ORDER BY provider,model',[office,from])
 const connectors=await q('SELECT id,provider,status,expires_at,revoked_at,updated_at FROM nexus_connectors WHERE office=$1 ORDER BY updated_at DESC LIMIT 40',args)
 const mcp=await q('SELECT id,name,status,revoked_at,updated_at FROM nexus_mcp_servers WHERE office=$1 ORDER BY updated_at DESC LIMIT 40',args)
 const approvals=await q("SELECT 'workflow' AS kind,count(*) AS count FROM nexus_automation_tasks WHERE office=$1 AND status='awaiting_approval' UNION ALL SELECT 'mission',count(*) FROM nexus_missions WHERE office=$1 AND status='awaiting_approval' UNION ALL SELECT 'MCP',count(*) FROM nexus_mcp_approvals WHERE office=$1 AND status='pending' UNION ALL SELECT 'connector',count(*) FROM nexus_connector_actions WHERE office=$1 AND status='pending'",args)
 const industryOperations=await q('SELECT kind,state,count(*) AS count FROM nexus_industry_operations WHERE office=$1 GROUP BY kind,state',args)
 const knowledge=await q('SELECT count(*) AS count FROM knowledge WHERE office=$1',args)
 const memories=await q('SELECT count(*) AS count FROM nexus_memories WHERE office=$1 AND uid=$2 AND (expires_at IS NULL OR expires_at>$3)',[office,uid,now])
 const voice=await q('SELECT id,status,language,started_at,ended_at FROM nexus_voice_sessions WHERE office=$1 AND uid=$2 ORDER BY started_at DESC LIMIT 20',[office,uid])
 const timings=await q("SELECT first_token_ms,elapsed_ms FROM nexus_voice_turns WHERE office=$1 AND uid=$2 AND status='completed' AND created_at>=$3 ORDER BY created_at DESC LIMIT 200",[office,uid,from])
 const percentile=(values:number[],p:number)=>{const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);return sorted.length?sorted[Math.max(0,Math.ceil(p*sorted.length)-1)]:null}
 const elapsed=timings.filter(r=>r.elapsed_ms!==null).map(r=>Number(r.elapsed_ms))
 const first=timings.filter(r=>r.first_token_ms!==null).map(r=>Number(r.first_token_ms))
 const count=(rows:Record<string,any>[],status:string)=>Number(rows.find(r=>r.status===status)?.count||0)
 const alerts:{kind:string;severity:'high'|'review';count:number}[]=[]
 const failed=count(workflowRuns,'failed');if(failed)alerts.push({kind:'Workflow failures (24h)',severity:'review',count:failed})
 const pending=approvals.reduce((n,r)=>n+Number(r.count),0);if(pending)alerts.push({kind:'Pending human approvals',severity:'review',count:pending})
 const expiring=connectors.filter(r=>!r.revoked_at&&Number(r.expires_at)<=now+86400000).length;if(expiring)alerts.push({kind:'Expired or expiring connectors (recent list)',severity:'high',count:expiring})
 const failures=count(tasks,'failed')+count(customRuns,'failed');if(failures)alerts.push({kind:'Recorded agent failures',severity:'review',count:failures})
 return {at:now,windowStart:from,industryOperations,telemetry,missions,tasks,taskRows,dependencies,customRuns,customAgents,departments:dept,calls,callEvents,workflowRuns,workflows,leads,appointments:Number(appointments[0]?.count||0),costs,connectors,mcp,approvals,knowledge:Number(knowledge[0]?.count||0),memories:Number(memories[0]?.count||0),voice,voiceLatency:{sampleCount:elapsed.length,p50:percentile(elapsed,.5),p95:percentile(elapsed,.95),p99:percentile(elapsed,.99),firstTokenP50:percentile(first,.5)},alerts}
}
