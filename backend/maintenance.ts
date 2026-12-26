import {requireAccess,type SQL} from './db.ts'
import {encryptLegacyMemories,memoryPurpose} from './memory.ts'
import type {Vault} from './security.ts'

export async function rotateRecords(q:SQL,oldBox:Vault,newBox:Vault){
 const [check]=await q('SELECT sentinel FROM key_check WHERE id FOR UPDATE')
 requireAccess(check&&oldBox.open('config',check.sentinel)==='nexus','wrong_key')
 let count=0
 const [memoryColumn]=await q("SELECT 1 AS present FROM information_schema.columns WHERE table_schema='public' AND table_name='nexus_memories' AND column_name='content_box'")
 if(memoryColumn)await encryptLegacyMemories(q,oldBox)
 const archived=(await q("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='people' AND column_name='retired_factor_box'")).length>0
 const specs:[string,string,string,(r:any)=>string][]=[
  ['people','id','display_box',r=>'name:'+r.login],['people','id',archived?'retired_factor_box':'otp_box',r=>'otp:'+r.id],
  ['sessions','digest',archived?'retired_pending_box':'pending_box',r=>'otp:'+r.uid],['sso_flows','digest','sealed',r=>'flow:'+r.digest],
  ['bookings','id','payload',r=>'job:'+r.id],['reminders','id','payload',r=>'reminder:'+r.uid+':'+r.id],
  ['activity','id','payload',r=>'activity:'+(r.office||'')+':'+r.stamp],
  ['knowledge','id','payload',r=>'knowledge:'+r.id],['handoffs','id','payload',r=>'handoff:'+r.id],
  ['nexus_crm_leads','id','payload',r=>'crm:'+r.office+':'+r.id],
  ['nexus_marketing_campaigns','id','payload',r=>'marketing:'+r.office+':'+r.id],
  ['nexus_missions','id','payload',r=>'mission:'+r.id],
  ['nexus_agent_tasks','id','payload',r=>'agent-task:'+r.id],
  ['nexus_agent_tasks','id','result',r=>'agent-result:'+r.id],
  ['nexus_knowledge_versions','id','payload',r=>'knowledge:'+r.source_id],
  ['nexus_knowledge_chunks','id','payload',r=>'knowledge-chunk:'+r.id],
  ['nexus_uploads','id','payload',r=>'upload:'+r.id],
  ['nexus_uploads','id','transcript',r=>'upload-transcript:'+r.id],
  ['nexus_feedback','id','prompt',r=>'feedback:'+r.id+':prompt'],
  ['nexus_feedback','id','response',r=>'feedback:'+r.id+':response'],
  ['nexus_feedback','id','rationale',r=>'feedback:'+r.id+':rationale'],
  ['nexus_dataset_cases','id','payload',r=>'dataset-case:'+r.id],
  ['nexus_evaluation_runs','id','result',r=>'evaluation:'+r.id],
  ['nexus_oauth_flows','id','verifier_box',r=>'oauth-verifier:'+r.office+':'+r.id],
  ['nexus_connectors','id','refresh_box',r=>'connector-refresh:'+r.office+':'+r.id],
  ['nexus_agent_connector_grants','id','draft_box',r=>'agent-connector-draft:'+r.office+':'+r.id],
  ['nexus_voice_actions','id','action_box',r=>'voice-action:'+r.office+':'+r.id],
  ['nexus_voice_actions','id','result_box',r=>'voice-action-result:'+r.office+':'+r.id],
  ['nexus_memories','id','content_box',memoryPurpose],
  ['nexus_creative_jobs','id','input_box',r=>'creative-input:'+r.office+':'+r.id],
  ['nexus_creative_jobs','id','result_box',r=>'creative-result:'+r.office+':'+r.id],
  ['nexus_search_vectors','id','vector_box',r=>'search-vector:'+r.office+':'+r.id],
  ['nexus_voice_turns','id','input_box',r=>'voice-input:'+r.office+':'+r.id],
  ['nexus_voice_turns','id','result_box',r=>'voice-result:'+r.office+':'+r.id],
  ['nexus_custom_agents','id','payload',r=>'custom-agent:'+r.id],
  ['nexus_custom_versions','id','payload',r=>'custom-version:'+r.office+':'+r.id],
  ['nexus_departments','id','objective_box',r=>'department-objective:'+r.office+':'+r.id],
  ['nexus_a2a_dispatches','id','result_box',r=>'a2a-dispatch:'+r.office+':'+r.id],
  ['nexus_a2a_peers','id','credential_box',r=>'a2a-credential:'+r.office+':'+r.id],
  ['nexus_custom_runs','id','input_box',r=>'custom-input:'+r.office+':'+r.id],
  ['nexus_custom_runs','id','result_box',r=>'custom-result:'+r.office+':'+r.id],
  ['nexus_connectors','id','credential_box',r=>'connector-credential:'+r.office+':'+r.id],
  ['nexus_connectors','id','webhook_box',r=>'connector-webhook:'+r.office+':'+r.id],
  ['nexus_connectors','id','snapshot_box',r=>'connector-snapshot:'+r.office+':'+r.id],
  ['nexus_connector_actions','id','input_box',r=>'connector-action:'+r.office+':'+r.id],
  ['nexus_connector_actions','id','result_box',r=>'connector-result:'+r.office+':'+r.id],
  ['nexus_mcp_servers','id','credentials_box',r=>'mcp-credentials:'+r.office+':'+r.id],
  ['nexus_mcp_approvals','id','arguments_box',r=>'mcp-approval:'+r.office+':'+r.id],
  ['nexus_omega_artifacts','id','payload_box',r=>'omega-artifact:'+r.office+':'+r.id],
  ['nexus_omega_installations','artifact_id','targets_box',r=>'omega-installation:'+r.office+':'+r.artifact_id],
  ['nexus_omega_benchmarks','id','result_box',r=>'omega-benchmark:'+r.office+':'+r.id],
  ['outbox','id','payload',r=>'outbox:'+r.id],['callback_receipts','id','payload',r=>'callback:'+r.id],
 ]
 for(const [table,id,column,purpose] of specs){
  if(table.startsWith('nexus_')){const [exists]=await q('SELECT to_regclass($1) AS name',[table]);if(!exists?.name)continue}
  if(table.startsWith('nexus_')){const [columnExists]=await q("SELECT 1 AS present FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2",[table,column]);if(!columnExists?.present)continue}
  const rows=await q('SELECT * FROM '+table+' WHERE '+column+' IS NOT NULL FOR UPDATE')
  for(const row of rows){if(table==='nexus_evaluation_runs'&&column==='result'&&row[column]==='{}'&&row.status==='running')continue;if(table==='nexus_feedback'&&column==='rationale'&&row[column]==='')continue;const context=purpose(row),value=oldBox.open(context,row[column]);await q('UPDATE '+table+' SET '+column+'=$1 WHERE '+id+'=$2',[newBox.seal(context,value),row[id]]);count++}
 }
 for(const row of await q('SELECT * FROM contacts FOR UPDATE')){
  const purpose='contact:'+row.uid+':'+row.channel,value=oldBox.open(purpose,row.payload)
  await q('UPDATE contacts SET payload=$1 WHERE uid=$2 AND channel=$3',[newBox.seal(purpose,value),row.uid,row.channel]);count++
 }
 const [authContacts]=await q("SELECT to_regclass('nexus_auth_contacts') AS name")
 if(authContacts?.name){
  for(const row of await q('SELECT * FROM nexus_auth_contacts FOR UPDATE')){
   const purpose='auth-contact:'+row.uid+':'+row.channel,address=oldBox.open(purpose,row.address_box)
   await q('UPDATE nexus_auth_contacts SET address_box=$1,lookup=$2 WHERE uid=$3',[newBox.seal(purpose,address),newBox.fingerprint('auth-contact:'+row.channel,address),row.uid]);count++
  }
  await q('DELETE FROM nexus_auth_challenges')
 }
 await q('UPDATE key_check SET sentinel=$1 WHERE id',[newBox.seal('config','nexus')])
 return count
}
