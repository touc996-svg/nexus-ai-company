import {liveOperationsSnapshot} from './live-operations.ts'
import { queueMission } from './intelligence.ts'
import { recallMemory, openWorkspaceMemory, memoryPurpose } from './memory.ts'
import { executionLayers } from './agent-runtime.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { authenticate, hasRecentStepUp, membership } from './accounts.ts'
import { audit, requireAccess, scope, type Store } from './db.ts'
import { agentMarketplace } from '../lib/agent-marketplace.ts'
import { hybridRetrieve } from './ai.ts'
import type { Vault } from './security.ts'
import { loadKnowledgeSources } from './knowledge.ts'
import { describeImage, analyzeMedia, type MediaOptions } from './media.ts'
import { extractDocumentText } from './document-extraction.ts'
import { indexDocumentGraph, graphRelatedSourceIds } from './graph.ts'

const command = z.discriminatedUnion('op', [
  z.object({ op: z.literal('overview') }).strict(),
  z.object({ op: z.literal('liveOperations') }).strict(),
  z.object({ op: z.literal('customAgentCreate'), name: z.string().trim().min(1).max(80), instructions: z.string().trim().min(1).max(2000) }).strict(),
  z.object({ op: z.literal('customAgentList') }).strict(),
  z.object({ op: z.literal('customAgentDisable'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('a2aSend'), id: z.string().uuid(), message: z.string().trim().min(1).max(500) }).strict(),
  z.object({ op: z.literal('a2aGet'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('mcpRequest'), request: z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string().max(80),z.number().int()]), method: z.enum(['initialize','tools/list','tools/call']), params: z.unknown().optional() }).strict() }).strict(),
  z.object({ op: z.literal('memorySearch'), query: z.string().trim().min(1).max(500) }).strict(),
  z.object({ op: z.literal('intelligenceSearch'), query: z.string().trim().min(1).max(500) }).strict(),
  z.object({ op: z.literal('agentPlanPreview'), agents: z.array(z.string().max(64)).min(1).max(10) }).strict(),
  z.object({ op: z.literal('mcpCatalog') }).strict(),
  z.object({ op: z.literal('memoryCreate'), kind: z.enum(['short','long','episodic']), content: z.string().trim().min(1).max(4000), importance: z.number().int().min(0).max(100).optional(), expiresAt: z.number().int().positive().optional() }).strict(),
  z.object({ op: z.literal('memoryDelete'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('memoryLifecycle') }).strict(),
  z.object({ op: z.literal('memoryPurge'), target: z.enum(['expired','preferences','voiceHistory']), confirm: z.literal(true) }).strict(),
  z.object({ op: z.literal('telemetry') }).strict(),
  z.object({ op: z.literal('graph') }).strict(),
  z.object({ op: z.literal('evaluationCreate'), name: z.string().trim().min(1).max(120), model: z.string().trim().min(1).max(120), promptVersion: z.string().trim().min(1).max(120) }).strict(),
  z.object({ op: z.literal('toolPropose'), name: z.string().trim().min(1).max(120), version: z.string().trim().min(1).max(40), schema: z.unknown(), permission: z.string().trim().min(1).max(120) }).strict(),
  z.object({ op: z.literal('toolApprove'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('toolRevoke'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('toolRun'), id: z.string().uuid(), input: z.object({ query: z.string().trim().min(1).max(500) }).strict() }).strict(),
  z.object({ op: z.literal('voiceStart'), language: z.enum(['en-US','fr-FR','es-US','ht-HT']) }).strict(),
  z.object({ op: z.literal('voiceTranscribe'), id: z.string().uuid(), data: z.string().min(1).max(1400000) }).strict(),
  z.object({ op: z.literal('voiceEnd'), id: z.string().uuid(), interrupted: z.boolean().optional() }).strict(),
  z.object({
    op: z.literal('upload'),
    name: z.string().trim().min(1).max(180),
    mime: z.enum(['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/csv','application/json','image/png','image/jpeg','audio/mpeg','audio/wav','video/mp4']),
    data: z.string().min(1).max(1400000),
  }).strict(),
  z.object({ op: z.literal('imageAnalyze'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('mediaAnalyze'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('uploadDelete'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('agentList') }).strict(),
  z.object({
    op: z.literal('agentConfigure'),
    agentId: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
    enabled: z.boolean(),
    instructions: z.string().max(4000),
    languages: z.array(z.enum(['en','fr','ht','es'])).min(1).max(4).refine((items)=>new Set(items).size===items.length),
    knowledgeSources: z.array(z.string().uuid()).max(100).refine((items)=>new Set(items).size===items.length),
    usageLimit: z.number().int().min(1).max(100000),
    costLimitUsd: z.number().min(0).max(100000),
    humanEscalation: z.boolean(),
  }).strict(),
])

export function enterprise(db: Store, box: Vault, visionModel='', imageRequest:typeof fetch=fetch,mediaOptions:MediaOptions={}) {
  return async (cookie: string, uid: number, office: string, now: number, input: unknown,signal?:AbortSignal) => {
    const image=command.safeParse(input)
    if(image.success && image.data.op==='voiceTranscribe'){
      const {id,data}=image.data
      const authorize=async()=>db.tx(async q=>{
        const user=await authenticate(q,cookie,Date.now(),true)
        requireAccess(user.id===uid,'signin',401)
        await scope(q,uid,office)
        await membership(q,uid,office,user.strong)
        const [session]=await q("SELECT id,language FROM nexus_voice_sessions WHERE id=$1 AND office=$2 AND uid=$3 AND status='connected'",[id,office,uid])
        requireAccess(session,'voice_session_inactive',403)
        return ({'en-US':'en','fr-FR':'fr','es-US':'es','ht-HT':'ht'} as const)[session.language as 'en-US'|'fr-FR'|'es-US'|'ht-HT']
      })
      const speechLanguage=await authorize()
      requireAccess(mediaOptions.whisperModel,'media_runtime_unconfigured',503)
      const result=await analyzeMedia(mediaOptions,'','audio/wav',data,imageRequest,undefined,signal,speechLanguage)
      await authorize()
      return {text:result.startsWith('Unverified speech transcript:\n')?result.slice('Unverified speech transcript:\n'.length).slice(0,2000):''}
    }
    if(image.success&&(image.data.op==='imageAnalyze'||image.data.op==='mediaAnalyze')){
      const id=image.data.id
      const file=await db.tx(async q=>{
        const user=await authenticate(q,cookie,now,true)
        requireAccess(user.id===uid,'signin',401)
        await scope(q,uid,office)
        requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
        const [row]=await q('SELECT mime_type,payload FROM nexus_uploads WHERE id=$1 AND office=$2 AND uid=$3',[id,office,uid])
        requireAccess(row,'upload_not_found',404)
        return {mime:String(row.mime_type),base64:box.open<string>('upload:'+id,row.payload)}
      })
      const description=image.data.op==='imageAnalyze'?await describeImage(visionModel,file.mime,file.base64,imageRequest):await analyzeMedia(mediaOptions,visionModel,file.mime,file.base64,imageRequest)
      await db.tx(async q=>{
        const user=await authenticate(q,cookie,Date.now(),true)
        requireAccess(user.id===uid,'signin',401)
        await scope(q,uid,office)
        requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
        const updated=await q('UPDATE nexus_uploads SET transcript=$1 WHERE id=$2 AND office=$3 AND uid=$4 RETURNING id',[box.seal('upload-transcript:'+id,description),id,office,uid])
        requireAccess(updated.length===1,'upload_not_found',404)
        await audit(q,uid,image.data.op==='imageAnalyze'?'multimodal.image_review_generated':'multimodal.media_review_generated',true,office)
      })
      return {description,verification:'unverified_model_output'}
    }
    return db.tx(async (q) => {
      const u = await authenticate(q, cookie, now, true)
      requireAccess(u.id === uid, 'signin', 401)
      requireAccess(office, 'organization')
      await scope(q, uid, office)
      const role = await membership(q, uid, office, u.strong)
      const p = command.safeParse(input)
      requireAccess(p.success, 'invalid', 400)
      const c = p.data

      if(c.op==='memoryLifecycle'){
        const [preferences]=await q("SELECT count(*)::int AS count, count(*) FILTER (WHERE expires_at IS NOT NULL AND expires_at <= $3)::int AS expired FROM nexus_memories WHERE office=$1 AND uid=$2",[office,uid,now])
        const [history]=await q("SELECT count(*)::int AS count FROM nexus_voice_turns t JOIN nexus_voice_sessions s ON s.id=t.session_id AND s.office=t.office AND s.uid=t.uid WHERE t.office=$1 AND t.uid=$2 AND t.status<>'working' AND s.status<>'connected'",[office,uid])
        return {preferences:Number(preferences.count),expired:Number(preferences.expired),voiceHistory:Number(history.count)}
      }
      if(c.op==='memoryPurge'){
        // Existing owner RLS stays enforced. Never delete an active voice turn, audit record, ledger or company source.
        const rows=c.target==='voiceHistory'
          ? await q("DELETE FROM nexus_voice_turns t WHERE t.office=$1 AND t.uid=$2 AND t.status<>'working' AND EXISTS(SELECT 1 FROM nexus_voice_sessions s WHERE s.id=t.session_id AND s.office=t.office AND s.uid=t.uid AND s.status<>'connected') RETURNING id",[office,uid])
          : await q("DELETE FROM nexus_memories WHERE office=$1 AND uid=$2 AND ($3::boolean=false OR (expires_at IS NOT NULL AND expires_at <= $4)) RETURNING id",[office,uid,c.target==='expired',now])
        await audit(q,uid,'memory.purge_'+c.target,true,office)
        return {deleted:rows.length,target:c.target}
      }
      if (c.op === 'memoryCreate' || c.op === 'memoryDelete') {
        if (c.op === 'memoryDelete') {
          await q('DELETE FROM nexus_memories WHERE id=$1 AND office=$2 AND uid=$3', [c.id, office, uid])
          await audit(q, uid, 'memory.deleted', true, office)
          return { ok: true }
        }
        const id = randomUUID()
        await q(
          "INSERT INTO nexus_memories(id,office,uid,kind,content,content_box,importance,expires_at,provenance,created_at,updated_at) VALUES($1,$2,$3,$4,'',$5,$6,$7,$8,$9,$10)",
          [id, office, uid, c.kind, box.seal(memoryPurpose({id,office,uid}),c.content), c.importance ?? 50, c.expiresAt ?? null, 'user_created', now, now],
        )
        await audit(q, uid, 'memory.created', true, office)
        return { id }
      }
      if (c.op === 'voiceStart') {
        const id = randomUUID()
        await q(
          'INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [id, office, uid, 'browser', 'connected', c.language, now],
        )
        await audit(q, uid, 'voice.session_started', true, office)
        return { id, configured: false, transport: 'browser_speech_api', kokoro: Boolean(process.env.NEXUS_KOKORO_PORT&&process.env.NEXUS_KOKORO_TOKEN), localTranscription: Boolean(mediaOptions.whisperModel), streamingTranscription: c.language==='en-US' && Boolean(process.env.NEXUS_SHERPA_PYTHON && process.env.NEXUS_SHERPA_MODEL) }
      }
      if (c.op === 'voiceEnd') {
        await q(
          "UPDATE nexus_voice_sessions SET status=$3,ended_at=$4 WHERE id=$1 AND office=$2 AND uid=$5",
          [c.id, office, c.interrupted ? 'interrupted' : 'ended', now, uid],
        )
        await audit(q, uid, 'voice.session_ended', true, office)
        return { ok: true }
      }
      if (c.op === 'upload') {
        requireAccess(c.data.length <= 1400000, 'file_too_large', 413)
        const data = Buffer.from(c.data, 'base64')
        requireAccess(data.toString('base64').replace(/=+$/,'')===c.data.replace(/=+$/,''),'invalid_file_encoding',400)
        const bytes = data.byteLength
        requireAccess(bytes>0,'invalid_file_encoding',400)
        requireAccess(bytes <= 1024 * 1024, 'file_too_large', 413)
        const id = randomUUID()
        const extracted = await extractDocumentText(c.mime, data)
        await q(
          'INSERT INTO nexus_uploads(id,office,uid,name,mime_type,bytes,payload,transcript,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [id, office, uid, c.name, c.mime, bytes, box.seal('upload:'+id,c.data), extracted ? box.seal('upload-transcript:'+id,extracted) : null, now],
        )
        await audit(q, uid, 'multimodal.upload_recorded', true, office)
        return {
          id,
          extractedText: extracted,
          analysis: extracted
            ? 'Text extracted locally.'
            : 'File stored encrypted. Analyze using the configured local vision or speech runtime.',
        }
      }
      if (c.op === 'uploadDelete') {
        await q('DELETE FROM nexus_uploads WHERE id=$1 AND office=$2 AND uid=$3', [c.id, office, uid])
        await audit(q, uid, 'multimodal.upload_deleted', true, office)
        return { ok: true }
      }
      requireAccess(role === 'manager', 'manager_required')
      if(c.op==='liveOperations')return liveOperationsSnapshot(q,office,uid,now)
      if (c.op === 'customAgentCreate') {
        requireAccess(hasRecentStepUp(u, now), 'reauth', 403)
        const id = randomUUID()
        await q('INSERT INTO nexus_custom_agents(id,office,payload,enabled,created_at) VALUES($1,$2,$3,true,$4)', [id,office,box.seal('custom-agent:'+id,JSON.stringify({name:c.name,instructions:c.instructions})),now])
        await audit(q,uid,'custom_agent.created',true,office)
        return {id}
      }
      if (c.op === 'customAgentList') {
        const rows = await q('SELECT id,payload,enabled FROM nexus_custom_agents WHERE office=$1 ORDER BY created_at DESC LIMIT 100',[office])
        return {agents:rows.map(r=>({id:r.id,enabled:r.enabled,...JSON.parse(box.open('custom-agent:'+r.id,r.payload))}))}
      }
      if (c.op === 'customAgentDisable') {
        requireAccess(hasRecentStepUp(u, now), 'reauth', 403)
        const rows=await q('UPDATE nexus_custom_agents SET enabled=false WHERE id=$1 AND office=$2 AND enabled=true RETURNING id',[c.id,office])
        requireAccess(rows.length===1,'agent_not_enabled',404)
        await audit(q,uid,'custom_agent.disabled',true,office)
        return {ok:true}
      }
      if (c.op === 'a2aSend') {
        requireAccess(hasRecentStepUp(u, now), 'reauth', 403)
        const [row]=await q('SELECT payload FROM nexus_custom_agents WHERE id=$1 AND office=$2 AND enabled=true AND revoked_at IS NULL FOR UPDATE',[c.id,office])
        requireAccess(row,'agent_not_enabled',404)
        const profile=JSON.parse(box.open('custom-agent:'+c.id,row.payload))
        // A delegation is a draft, never an execution grant.
        const mission=await queueMission(q,box,uid,office,now,JSON.stringify({agent:profile.name,instructions:profile.instructions,message:c.message}))
        await audit(q,uid,'a2a.delegation_queued',true,office)
        return {id:mission.id,status:{state:'submitted'}}
      }
      if (c.op === 'a2aGet') {
        const [row]=await q('SELECT id,status FROM nexus_missions WHERE id=$1 AND office=$2 AND created_by=$3',[c.id,office,uid])
        requireAccess(row,'mission_not_found',404)
        return {id:row.id,status:{state:row.status}}
      }
      if (c.op === 'mcpRequest') {
        const r=c.request
        const response=(result:unknown)=>({jsonrpc:'2.0',id:r.id,result})
        if(r.method==='initialize') return response({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'nexus-workspace',version:'1.0.0'}})
        const schema={type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}
        const rows=await q("SELECT id,schema FROM nexus_tools WHERE office=$1 AND status='approved' AND name='workspace_search' AND permission='authorized_workspace_read' ORDER BY id",[office])
        const approved=rows.filter(row=>{try {const parsed=JSON.parse(row.schema);return z.object({type:z.literal('object'),properties:z.object({query:z.object({type:z.literal('string')}).strict()}).strict(),required:z.tuple([z.literal('query')]),additionalProperties:z.literal(false)}).strict().safeParse(parsed).success}catch{return false}})
        if(r.method==='tools/list') return response({tools:approved.map(row=>({name:'workspace_search_'+String(row.id).replaceAll('-',''),description:'Search authorized workspace knowledge',inputSchema:schema}))})
        const params=z.object({name:z.string().max(100),arguments:z.object({query:z.string().trim().min(1).max(500)}).strict()}).strict().safeParse(r.params)
        if(!params.success)return {jsonrpc:'2.0',id:r.id,error:{code:-32602,message:'Invalid params'}}
        const tool=approved.find(row=>'workspace_search_'+String(row.id).replaceAll('-','')===params.data.name)
        requireAccess(tool,'tool_not_approved',404)
        const docs=await loadKnowledgeSources(q,box,office,'staff')
        const query=params.data.arguments.query
        const matches=hybridRetrieve(query,docs,await graphRelatedSourceIds(q,office,query,docs.map(d=>d.id))).documents
        await audit(q,uid,'tool.executed',true,office)
        return response({content:[{type:'text',text:JSON.stringify(matches.map(d=>({id:d.id,title:d.title,excerpt:d.text.slice(0,500)})))}],isError:false})
      }
      if(c.op==='memorySearch') return { memories: await recallMemory(q,box,uid,office,c.query,now) }
      if(c.op==='intelligenceSearch') {
        const docs=await loadKnowledgeSources(q,box,office,'staff')
        const ids=await graphRelatedSourceIds(q,office,c.query,docs.map(d=>d.id))
        return { results: hybridRetrieve(c.query,docs,ids).documents.map(d=>({id:d.id,title:d.title,excerpt:d.text.slice(0,500)})) }
      }
      if(c.op==='mcpCatalog') {
        const rows=await q("SELECT id,name,version FROM nexus_tools WHERE office=$1 AND status='approved' AND name='workspace_search' AND permission='authorized_workspace_read'",[office])
        return { tools:rows, transport:'internal_only' }
      }
      if(c.op==='agentPlanPreview') {
        requireAccess(new Set(c.agents).size===c.agents.length,'duplicate_agent',400)
        const rows=await q('SELECT agent_id FROM nexus_agent_configs WHERE office=$1 AND enabled=true',[office])
        const enabled=new Set(rows.map(r=>String(r.agent_id)))
        requireAccess(c.agents.every(id=>enabled.has(id)&&agentMarketplace.some(a=>a.id===id)),'agent_not_enabled',403)
        const tasks=c.agents.map((agentId,i)=>({id:'step-'+i,agentId,priority:5,dependsOn:i?['step-'+(i-1)]:[]}))
        return {layers:executionLayers(tasks),status:'preview_only'}
      }
      if (c.op === 'agentList') {
        const rows = await q(
          'SELECT agent_id,enabled,instructions,languages,knowledge_sources,usage_limit,cost_limit_usd,human_escalation,updated_at FROM nexus_agent_configs WHERE office=$1',
          [office],
        )
        const knowledge = await q('SELECT id,title FROM knowledge WHERE office=$1 ORDER BY updated DESC LIMIT 100', [office])
        const monthStart=Date.UTC(new Date(now).getUTCFullYear(),new Date(now).getUTCMonth(),1)
        const usageRows=await q(
          'SELECT agent_id,calls,cost_usd,reserved_usd FROM nexus_agent_usage WHERE office=$1 AND month_start=$2',
          [office,monthStart],
        )
        const saved = new Map(rows.map((row) => [row.agent_id, row]))
        const usage=new Map(usageRows.map(row=>[row.agent_id,{
          calls:Number(row.calls),costUsd:Number(row.cost_usd),reservedUsd:Number(row.reserved_usd),
        }]))
        return {
          agents: agentMarketplace.map((template) => {
            const row = saved.get(template.id)
            return {
              ...template,
              configuration: row
                ? {
                    enabled: row.enabled,
                    instructions: row.instructions,
                    languages: JSON.parse(row.languages) as string[],
                    knowledgeSources: JSON.parse(row.knowledge_sources) as string[],
                    usageLimit: row.usage_limit,
                    costLimitUsd: Number(row.cost_limit_usd),
                    humanEscalation: row.human_escalation,
                    updatedAt: row.updated_at,
                    usage:usage.get(template.id)||{calls:0,costUsd:0,reservedUsd:0},
                  }
                : null,
            }
          }),
          knowledge,
        }
      }
      if (c.op === 'agentConfigure') {
        const template = agentMarketplace.find((item) => item.id === c.agentId)
        requireAccess(template, 'agent_unknown', 404)
        requireAccess(hasRecentStepUp(u, now), 'reauth', 403)
        const availableSources = await q(
          'SELECT id FROM knowledge WHERE office=$1 AND id=ANY($2::text[])',
          [office,c.knowledgeSources],
        )
        requireAccess(availableSources.length===c.knowledgeSources.length,'knowledge_source',403)
        await q(
          `INSERT INTO nexus_agent_configs(office,agent_id,enabled,instructions,languages,knowledge_sources,usage_limit,cost_limit_usd,human_escalation,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT(office,agent_id) DO UPDATE SET enabled=EXCLUDED.enabled,instructions=EXCLUDED.instructions,
             languages=EXCLUDED.languages,knowledge_sources=EXCLUDED.knowledge_sources,usage_limit=EXCLUDED.usage_limit,cost_limit_usd=EXCLUDED.cost_limit_usd,
             human_escalation=EXCLUDED.human_escalation,updated_at=EXCLUDED.updated_at`,
          [office,c.agentId,c.enabled,c.instructions,JSON.stringify(c.languages),JSON.stringify(c.knowledgeSources),c.usageLimit,c.costLimitUsd.toFixed(2),c.humanEscalation,now],
        )
        await audit(q, uid, 'agent.configuration.updated', true, office)
        return { ok: true }
      }
      if (c.op === 'evaluationCreate') {
        const id = randomUUID()
        await q(
          'INSERT INTO nexus_evaluations(id,office,name,model,prompt_version,status,payload,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, office, c.name, c.model, c.promptVersion, 'queued', '{"results":[],"note":"Not executed"}', now],
        )
        await audit(q, uid, 'evaluation.created', true, office)
        return { id }
      }
      if (c.op === 'toolPropose') {
        const id = randomUUID()
        const schema = JSON.stringify(c.schema)
        requireAccess(schema.length <= 12000, 'tool_schema_limit', 413)
        await q(
          'INSERT INTO nexus_tools(id,office,name,version,schema,status,permission,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [id, office, c.name, c.version, schema, 'proposed', c.permission, now, now],
        )
        await audit(q, uid, 'tool.proposed', true, office)
        return { id }
      }
      if (c.op === 'toolApprove') {
        const approved = await q(
          "UPDATE nexus_tools SET status='approved',updated_at=$3 WHERE id=$1 AND office=$2 AND status='proposed' RETURNING id",
          [c.id, office, now],
        )
        requireAccess(approved.length === 1, 'tool_not_approvable', 409)
        await audit(q, uid, 'tool.approved', true, office)
        return { ok: true }
      }
      if (c.op === 'toolRevoke') {
        requireAccess(hasRecentStepUp(u, now), 'reauth', 403)
        const revoked = await q("UPDATE nexus_tools SET status='rejected',updated_at=$3 WHERE id=$1 AND office=$2 AND status='approved' RETURNING id", [c.id, office, now])
        requireAccess(revoked.length === 1, 'tool_not_approved', 404)
        await audit(q, uid, 'tool.revoked', true, office)
        return { ok: true }
      }
      if (c.op === 'toolRun') {
        requireAccess(role === 'manager' || role === 'employee', 'staff_required')
        const [tool] = await q(
          "SELECT name,version,schema,permission FROM nexus_tools WHERE id=$1 AND office=$2 AND status='approved'",
          [c.id, office],
        )
        requireAccess(tool, 'tool_not_approved', 404)
        requireAccess(
          tool.name === 'workspace_search' && tool.permission === 'authorized_workspace_read',
          'tool_unsupported', 501,
        )
        let schema: unknown
        try { schema = JSON.parse(tool.schema) } catch { requireAccess(false, 'tool_schema_invalid', 409) }
        const supportedSchema = z.object({
          type: z.literal('object'),
          properties: z.object({ query: z.object({ type: z.literal('string') }).strict() }).strict(),
          required: z.tuple([z.literal('query')]),
          additionalProperties: z.literal(false),
        }).strict()
        requireAccess(supportedSchema.safeParse(schema).success, 'tool_schema_invalid', 409)
        const documents = await loadKnowledgeSources(q, box, office, 'staff')
        const matches = hybridRetrieve(c.input.query, documents, await graphRelatedSourceIds(q,office,c.input.query,documents.map(d=>d.id))).documents
        await audit(q, uid, 'tool.executed', true, office)
        return { tool: tool.name, version: tool.version, results: matches.map((document) => ({
          id: document.id, title: document.title, excerpt: document.text.slice(0, 500),
        })) }
      }

      if (c.op === 'telemetry') {
        const rows = await q(
          'SELECT id,mission_id,agent,type,status,duration_ms,metadata,created_at FROM nexus_telemetry WHERE office=$1 ORDER BY created_at DESC LIMIT 200',
          [office],
        )
        const costs = await q(
          'SELECT provider,model,input_tokens,output_tokens,cost_usd,latency_ms FROM nexus_cost_usage WHERE office=$1 ORDER BY created_at DESC LIMIT 200',
          [office],
        )
        return { events: rows.map((r) => ({ ...r, metadata: (() => { try { return JSON.parse(r.metadata) } catch { return {} } })() })), costs }
      }
      if (c.op === 'graph') {
        const knowledge = await q('SELECT id,title FROM knowledge WHERE office=$1 ORDER BY updated DESC LIMIT 100', [office])
        const documents=await loadKnowledgeSources(q,box,office,'staff')
        // Backfill legacy documents once. New revisions are indexed atomically on write.
        for (const doc of knowledge) {
          const [indexed] = await q("SELECT id FROM nexus_entities WHERE office=$1 AND source_id=$2 AND kind='document' LIMIT 1", [office, doc.id])
          const source = documents.find(item => item.id === doc.id)
          if (!indexed && source) await indexDocumentGraph(q, office, source, now)
        }
        const entities = await q('SELECT id,name,kind,source_id,created_at FROM nexus_entities WHERE office=$1 ORDER BY created_at DESC LIMIT 200', [office])
        const relationships = await q('SELECT id,source_id,target_id,kind,source_document,created_at FROM nexus_relationships WHERE office=$1 ORDER BY created_at DESC LIMIT 300', [office])
        return { entities, relationships }
      }

      const memories = await q(
        'SELECT id,office,uid,kind,content,content_box,importance,expires_at,provenance,created_at,updated_at FROM nexus_memories WHERE office=$1 AND uid=$2 AND (expires_at IS NULL OR expires_at>$3) ORDER BY updated_at DESC LIMIT 200',
        [office, uid, now],
      )
      const evaluations = await q(
        'SELECT id,name,model,prompt_version,status,payload,created_at FROM nexus_evaluations WHERE office=$1 ORDER BY created_at DESC LIMIT 100',
        [office],
      )
      const tools = await q(
        'SELECT id,name,version,schema,status,permission,created_at,updated_at FROM nexus_tools WHERE office=$1 ORDER BY updated_at DESC LIMIT 100',
        [office],
      )
      const voice = await q(
        'SELECT id,uid,transport,status,language,started_at,ended_at FROM nexus_voice_sessions WHERE office=$1 AND uid=$2 ORDER BY started_at DESC LIMIT 20',
        [office, uid],
      )
      const missions = await q(
        'SELECT id,objective,status,iteration,max_iterations,created_at,updated_at FROM nexus_missions WHERE office=$1 ORDER BY updated_at DESC LIMIT 50',
        [office],
      )
      const revealed=await Promise.all(memories.map(async row=>{const content=await openWorkspaceMemory(q,box,row);const {content_box,office,uid,...metadata}=row;return {...metadata,content}}))
      return { memories:revealed, evaluations, tools, voice, missions }
    })
  }
}
