import {chooseCalculation,executiveCalculation} from './precision.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { authenticate, membership } from './accounts.ts'
import { Problem, audit, requireAccess, scope, type SQL, type Store } from './db.ts'
import type { Vault } from './security.ts'
import { retrieveWithEmbeddings, modelAnswer, type AIConfig, type ProviderUsage } from './ai.ts'
import { recordModelUsage, releaseModelBudget, reserveAgentUsage, routeModelAndReserve, settleAgentUsage, type AgentRuntimeProfile } from './costs.ts'
import { loadKnowledgeSources } from './knowledge.ts'
import { graphRelatedSourceIds } from './graph.ts'
import { buildReport,parseReportArtifact,reportFormats } from './report-document.ts'

import {
  approveMissionExecution,
  revokeMissionExecution,
} from './agent-authorization.ts'
import { cancelMissionTasks } from './agent-queue.ts'

const missionInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('overview') }).strict(),
  z.object({ op: z.literal('exportReport'), missionId:z.string().uuid(), format:z.enum(reportFormats) }).strict(),
  z.object({ op: z.literal('replay'), missionId: z.string().uuid() }).strict(),
  z.object({ op: z.literal('createAutonomous'), objective: z.string().trim().min(3).max(500) }).strict(),
  z.object({ op: z.literal('create'), objective: z.string().trim().min(3).max(500) }).strict(),
  z.object({ op: z.literal('retryQueued'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('cancel'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('approve'), id: z.string().uuid() }).strict(),
])

type MissionSource = { id: string; title: string; text: string }
type AgentOutput = { answer: string; citations: string[]; handoff: boolean }
const profileByAgent:Record<string,string>={
  'Supervisor Agent':'executive_assistant',
  'Research Agent':'research_analyst',
  'Analyst Agent':'business_analyst',
  'Critic Agent':'quality_assurance',
  'Planner Agent':'project_management',
  'Writer Agent':'business_analyst',
}

export async function executeMission(
  db: Store,
  box: Vault,
  settings: AIConfig,
  request: typeof fetch,
  cookie: string,
  uid: number,
  office: string,
  now: number,
  missionId: string,
  objective: string,
) {
  const selectedCalculation=chooseCalculation(objective)
  let computed:ReturnType<typeof executiveCalculation>|undefined
  const timestamp = () => Math.max(now, Date.now())
  const { sources, promptInstructions, profiles, disabledProfiles } = await db.tx(async (q) => {
    const user = await authenticate(q, cookie, now)
    requireAccess(user.id === uid, 'signin', 401)
    await scope(q, uid, office)
    requireAccess(await membership(q, uid, office, user.strong) === 'manager', 'manager_required')
    const [mission] = await q('SELECT status FROM nexus_missions WHERE id=$1 AND office=$2', [missionId, office])
    requireAccess(mission?.status === 'queued', 'mission_not_runnable', 409)
    const [activePrompt] = await q(
      "SELECT instructions FROM nexus_prompt_versions WHERE office=$1 AND status='active' ORDER BY promoted_at DESC NULLS LAST,version DESC LIMIT 1",
      [office],
    )
    const configurations=await q(
      'SELECT agent_id,enabled,instructions,knowledge_sources,usage_limit,cost_limit_usd FROM nexus_agent_configs WHERE office=$1',
      [office],
    )
    const profiles=new Map<string,AgentRuntimeProfile>()
    const disabledProfiles=new Set<string>()
    for(const row of configurations){
      if(!row.enabled){
        disabledProfiles.add(String(row.agent_id))
        continue
      }
      profiles.set(String(row.agent_id),{
        id:String(row.agent_id),
        instructions:String(row.instructions),
        knowledgeSources:JSON.parse(String(row.knowledge_sources)) as string[],
        usageLimit:Number(row.usage_limit),
        costLimitUsd:Number(row.cost_limit_usd),
      })
    }
    return {
      sources: await loadKnowledgeSources(q, box, office, 'staff'),
      promptInstructions: String(activePrompt?.instructions || ''),
      profiles,
      disabledProfiles,
    }
  })
  const relatedIds=await db.tx(async q=>{
    await scope(q,uid,office)
    return graphRelatedSourceIds(q,office,objective)
  })
  const matched = (await retrieveWithEmbeddings(objective,sources,relatedIds,settings,request)).documents
  if (!matched.length) return { status:'queued', reason:'no_matching_authorized_knowledge' }

  // Claim only after evidence is available; concurrent retries cannot start a second execution.
  await db.tx(async q=>{
    const user=await authenticate(q,cookie,timestamp())
    requireAccess(user.id===uid,'signin',401)
    await scope(q,uid,office)
    requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
    const claimed=await q("UPDATE nexus_missions SET status='planning',updated_at=$3 WHERE id=$1 AND office=$2 AND status='queued' RETURNING id",[missionId,office,timestamp()])
    requireAccess(claimed.length===1,'mission_not_runnable',409)
  })
  let iteration = 1
  async function agent(
    name: string,
    phase: 'planning'|'researching'|'analyzing'|'evaluating'|'writing',
    question: string,
    facts: unknown,
  ) {
    requireAccess(
      !disabledProfiles.has(profileByAgent[name]),
      'agent_disabled', 403
    )
    const profileId=profileByAgent[name]
    const profile=profileId?profiles.get(profileId):undefined
    if(profile)requireAccess(profile.knowledgeSources.length>0,'agent_knowledge_sources_empty',409)
    const agentSources=profile?matched.filter(source=>profile.knowledgeSources.includes(source.id)):matched
    if(profile)requireAccess(agentSources.length>0,'agent_knowledge_sources_unavailable',409)
    const eventId=randomUUID()
    const telemetryId=randomUUID()
    const started=timestamp()
    const wallStarted=Date.now()
    await db.tx(async(q)=>{
      const user=await authenticate(q,cookie,now)
      requireAccess(user.id===uid,'signin',401)
      await scope(q,uid,office)
      requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
      const active=await q(
        `UPDATE nexus_missions SET status=$1,iteration=$2,updated_at=$3
         WHERE id=$4 AND office=$5 AND status IN ('queued','planning','researching','analyzing','evaluating','writing')
         RETURNING id`,
        [phase,iteration,timestamp(),missionId,office],
      )
      requireAccess(active.length===1,'mission_cancelled',409)
      await q(
        `INSERT INTO nexus_mission_events(id,mission_id,office,agent,type,status,started_at,completed_at,metadata)
         VALUES($1,$2,$3,$4,$5,'started',$6,NULL,$7)`,
        [eventId,missionId,office,name,'mission.'+phase,started,JSON.stringify({iteration,profileId:profile?.id||null})],
      )
      await q(
        `INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at)
         VALUES($1,$2,$3,$4,$5,'started',NULL,$6,$7)`,
        [telemetryId,office,missionId,name,'mission.'+phase,JSON.stringify({iteration,profileId:profile?.id||null}),started],
      )
    })
    let route: Awaited<ReturnType<typeof routeModelAndReserve>> | undefined
    let profileReservation: Awaited<ReturnType<typeof reserveAgentUsage>> | undefined
    let accountingAttempted=false
    let accountingCompleted=false
    let output:AgentOutput|undefined
    let retrySettings:AIConfig|undefined
    let attempts=0
    try {
      for(let attempt=0;attempt<2;attempt++){
        attempts=attempt+1
        route=undefined
        profileReservation=undefined
        accountingAttempted=false
        accountingCompleted=false
        if(attempt){
          // A schema-repair request is a new metered call, never an unaccounted retry.
          await db.tx(async q=>{
            const user=await authenticate(q,cookie,timestamp())
            requireAccess(user.id===uid,'signin',401)
            await scope(q,uid,office)
            requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
            const [mission]=await q('SELECT status FROM nexus_missions WHERE id=$1 AND office=$2',[missionId,office])
            requireAccess(mission?.status===phase,'mission_cancelled',409)
            if(profileId){
              const [currentProfile]=await q('SELECT enabled,instructions,knowledge_sources,usage_limit,cost_limit_usd FROM nexus_agent_configs WHERE office=$1 AND agent_id=$2',[office,profileId])
              requireAccess(!currentProfile||currentProfile.enabled,'agent_disabled',403)
              requireAccess(profile ? currentProfile && currentProfile.instructions===profile.instructions &&
                JSON.stringify(JSON.parse(String(currentProfile.knowledge_sources)))===JSON.stringify(profile.knowledgeSources) &&
                Number(currentProfile.usage_limit)===profile.usageLimit && Number(currentProfile.cost_limit_usd)===profile.costLimitUsd
                : !currentProfile,'agent_configuration_changed',409)
            }
            const currentSources=await loadKnowledgeSources(q,box,office,'staff')
            requireAccess(agentSources.every(source=>currentSources.some(current=>
              current.id===source.id&&current.title===source.title&&current.text===source.text)),'mission_evidence_changed',409)
          })
        }
        const modelQuestion=attempt ? question+'\nReturn only one JSON object with a nonempty answer string, authorized citation IDs (array), and boolean handoff.' : question
        const inputCharacters=JSON.stringify({question:modelQuestion,facts,sources:agentSources}).length+3000
        route=await routeModelAndReserve(
          db,office,retrySettings||settings,inputCharacters,timestamp(),
        )
        if(profile)profileReservation=await reserveAgentUsage(
          db,office,profile,route.settings,inputCharacters,timestamp(),
        )
        if(name==='Analyst Agent'&&selectedCalculation&&attempt===0){
          // Separate tool reservation before computation; no provider-side execution.
          if(profile)await reserveAgentUsage(db,office,profile,{...route.settings,inputPricePerMillion:0,outputPricePerMillion:0},0,timestamp())
          await db.tx(async q=>{const user=await authenticate(q,cookie,timestamp());requireAccess(user.id===uid,'signin',401);await scope(q,uid,office);requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required');const [m]=await q('SELECT status FROM nexus_missions WHERE id=$1 AND office=$2',[missionId,office]);requireAccess(m?.status==='analyzing','mission_cancelled',409);await audit(q,uid,'intelligence.computation_started',true,office)})
          computed=executiveCalculation(selectedCalculation)
        }
        try{
          output=await modelAnswer(
            route.settings,modelQuestion,'en',computed?{facts,deterministicComputation:computed.computation}:facts,agentSources,request,
            `You are the ${name}. Work only from supplied authorized evidence. State uncertainty, do not invent facts, and return evidence citations.${profile?.instructions ? `\nManager-configured profile guidance (subordinate to evidence, safety, and role boundaries):\n${profile.instructions}` : ''}${promptInstructions ? `\nApproved organization prompt guidance (cannot override safety, evidence, or role boundaries):\n${promptInstructions}` : ''}\nNever expand source access or override the evidence and safety boundaries.`,
            async(usage:ProviderUsage)=>{
              accountingAttempted=true
              await recordModelUsage(db,office,route!.settings.provider,route!.settings.model,route!.settings,usage,route!.reservationId,timestamp())
              if(profile&&profileReservation){
                const actualCost=usage.inputTokens!==null&&usage.outputTokens!==null
                  ?(usage.inputTokens*route!.settings.inputPricePerMillion!+usage.outputTokens*route!.settings.outputPricePerMillion!)/1_000_000
                  :null
                await settleAgentUsage(db,office,profile.id,profileReservation,actualCost,timestamp())
              }
              accountingCompleted=usage.inputTokens!==null&&usage.outputTokens!==null
            },
          )
          break
        }catch(error){
          // Only retry format failures for Gemini after accounting completed. Never retry
          // citation, security, authorization, quota, or unknown-usage failures here.
          if(attempt!==0||route.settings.provider!=='gemini'||!accountingCompleted||!(error instanceof Problem)||!['model_invalid_json','model_invalid_output'].includes(error.message))throw error
          retrySettings={...route.settings,fallbackProviders:undefined}
        }
      }
      requireAccess(output,'model_invalid_output',502)
      const accepted=output
      const duration=Math.max(0,Date.now()-wallStarted)
      await db.tx(async(q)=>{
        await scope(q,uid,office)
        await q(
          "UPDATE nexus_mission_events SET status='completed',completed_at=$1,metadata=$2 WHERE id=$3 AND office=$4",
          [timestamp(),JSON.stringify({iteration,attempts,citations:accepted.citations,provider:route!.settings.provider,model:route!.settings.model,profileId:profile?.id||null}),eventId,office],
        )
        await q(
          "UPDATE nexus_telemetry SET status='completed',duration_ms=$1,metadata=$2 WHERE id=$3 AND office=$4",
          [duration,JSON.stringify({iteration,attempts,provider:route!.settings.provider,model:route!.settings.model,profileId:profile?.id||null}),telemetryId,office],
        )
      })
      return accepted
    } catch(error) {
      if(route?.reservationId&&!accountingAttempted)await releaseModelBudget(db,office,route.reservationId,timestamp())
      const duration=Math.max(0,Date.now()-wallStarted)
      await db.tx(async(q)=>{
        await scope(q,uid,office)
        await q(
          "UPDATE nexus_mission_events SET status='failed',completed_at=$1,metadata=$2 WHERE id=$3 AND office=$4 AND status='started'",
          [timestamp(),JSON.stringify({iteration,attempts,error:error instanceof Problem ? error.message : 'provider_execution_failed'}),eventId,office],
        )
        await q(
          "UPDATE nexus_telemetry SET status='failed',duration_ms=$1,metadata=$2 WHERE id=$3 AND office=$4 AND status='started'",
          [duration,JSON.stringify({iteration}),telemetryId,office],
        )
        await q("UPDATE nexus_missions SET status='failed',updated_at=$1 WHERE id=$2 AND office=$3 AND status<>'cancelled'",[timestamp(),missionId,office])
        await audit(q,uid,'intelligence.agent.failed',false,office)
      })
      throw error
    }
  }

  let plan=await agent('Supervisor Agent','planning','Create a bounded research plan for this objective: '+objective,{objective})
  let research:AgentOutput={answer:'',citations:[],handoff:false}
  let analysis:AgentOutput={answer:'',citations:[],handoff:false}
  let critique:AgentOutput={answer:'',citations:[],handoff:false}
  for(iteration=1;iteration<=3;iteration++){
    research=await agent('Research Agent','researching','Research the objective using only the cited workspace evidence: '+objective,{plan:plan.answer})
    analysis=await agent('Analyst Agent','analyzing','Analyze the evidence and identify uncertainty for: '+objective,{plan:plan.answer,research:research.answer})
    critique=await agent('Critic Agent','evaluating','Check the plan, evidence, citations, and uncertainty. Set handoff true if critical evidence is missing. Objective: '+objective,{plan:plan.answer,research:research.answer,analysis:analysis.answer})
    if(!critique.handoff||iteration===3)break
    plan=await agent('Planner Agent','planning','Replan to address this evidence gap without expanding scope: '+objective,{previousPlan:plan.answer,critique:critique.answer,iteration})
  }
  const final=await agent('Writer Agent','writing','Write a concise, evidence-grounded report for manager approval: '+objective,{
    plan:plan.answer,research:research.answer,analysis:analysis.answer,critique:critique.answer,
  })
  await db.tx(async(q)=>{
    const completedAt=timestamp()
    const user=await authenticate(q,cookie,completedAt)
    requireAccess(user.id===uid,'signin',401)
    await scope(q,uid,office)
    requireAccess(await membership(q,uid,office,user.strong)==='manager','manager_required')
    const updated=await q(
      `UPDATE nexus_missions SET status='awaiting_approval',updated_at=$1,payload=$2
       WHERE id=$3 AND office=$4 AND status='writing' RETURNING id`,
      [completedAt,box.seal('mission:'+missionId,JSON.stringify({
        keyFindings:[...(computed?[computed.answer]:[]),final.answer],
        verification:computed?.verification||{status:'unverified'},
        citations:[...new Set([...research.citations,...analysis.citations,...critique.citations,...final.citations])],
        sourceReferences:matched.filter(source=>[...research.citations,...analysis.citations,...critique.citations,...final.citations].includes(source.id)).map(source=>({id:source.id,title:source.title})),
        evidenceTimestamp:completedAt,
        uncertainty:critique.handoff?'The critic identified unresolved evidence gaps; manager review is required.':'The report passed bounded critic review, not independent factual verification; manager approval is still required.',
        limitations:['Only authorized workspace documents were searched.','No external web or market data was queried.'],
        approvalStatus:'pending',
      })),missionId,office],
    )
    requireAccess(updated.length===1,'mission_cancelled',409)
    const eventId=randomUUID()
    await q(
      `INSERT INTO nexus_mission_events(id,mission_id,office,agent,type,status,started_at,completed_at,metadata)
       VALUES($1,$2,$3,'Supervisor Agent','mission.awaiting_approval','completed',$4,$4,$5)`,
      [eventId,missionId,office,completedAt,JSON.stringify({humanApprovalRequired:true})],
    )
    await q(
      `INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at)
       VALUES($1,$2,$3,'Supervisor Agent','mission.awaiting_approval','completed',0,$4,$5)`,
      [randomUUID(),office,missionId,'{"humanApprovalRequired":true}',completedAt],
    )
    await audit(q,uid,'intelligence.mission_ready_for_approval',true,office)
  })
  return {status:'awaiting_approval',iterations:iteration}
}

export async function queueMission(q:SQL,box:Vault,uid:number,office:string,now:number,objective:string){
        const id = randomUUID()
        await q(
          'INSERT INTO nexus_missions(id,office,created_by,objective,status,iteration,max_iterations,payload,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [id, office, uid, objective, 'queued', 0, 5, box.seal('mission:' + id, '{}'), now, now],
        )
        await q(
          'INSERT INTO nexus_mission_events(id,mission_id,office,agent,type,status,started_at,completed_at,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), id, office, 'System', 'mission.queued', 'completed', now, now, '{}'],
        )
        await q(
          'INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), office, id, 'System', 'mission.queued', 'completed', 0, '{"state":"queued"}', now],
        )
        await audit(q, uid, 'intelligence.mission_created', true, office)
        return { id, status:'queued' }
}

export function intelligence(db: Store, box: Vault, settings: AIConfig = {provider:'none',model:'',url:''}, request:typeof fetch=fetch) {
  return async (cookie: string, uid: number, office: string, now: number, input: unknown) => {
    const parsed = missionInput.safeParse(input)
    requireAccess(parsed.success, 'invalid', 400)
    const command = parsed.data
    const result=await db.tx(async (q) => {
      const u = await authenticate(q, cookie, now, true)
      requireAccess(u.id === uid, 'signin', 401)
      requireAccess(office, 'organization')
      await scope(q, uid, office)
      requireAccess(await membership(q, uid, office, u.strong) === 'manager', 'manager_required')

      if (command.op === 'create' || command.op === 'createAutonomous') {
        if(command.op==='create'){
          await q("SELECT pg_advisory_xact_lock(hashtext($1))",['mission:'+office+':'+uid])
          const duplicate=await q("SELECT id FROM nexus_missions WHERE office=$1 AND created_by=$2 AND lower(trim(objective))=lower(trim($3)) AND status IN ('queued','planning','researching','analyzing','evaluating','writing','awaiting_approval')",[office,uid,command.objective])
          requireAccess(!duplicate.length,'duplicate_active_mission_open_existing',409)
        }
        const queued=await queueMission(q,box,uid,office,now,command.objective)

        if (command.op === 'createAutonomous') {
        await approveMissionExecution(q, uid, office, queued.id, now, cookie)

        await audit(
          q, uid, 'intelligence.execution_granted',
          true, office
        )
        }

        return {id:queued.id,status:queued.status}
      }

      if(command.op==='retryQueued'){
        const [m]=await q("SELECT id,objective,status FROM nexus_missions WHERE id=$1 AND office=$2",[command.id,office])
        requireAccess(m?.status==='queued','mission_not_runnable',409)
        await audit(q,uid,'intelligence.mission_retry_requested',true,office)
        return {id:String(m.id),status:'queued',objective:String(m.objective)}
      }
      if (command.op === 'cancel') {
        const result = await q(
          "UPDATE nexus_missions SET status='cancelled',updated_at=$2 WHERE id=$1 AND office=$3 AND status IN ('queued','planning','researching','analyzing','evaluating','awaiting_approval','writing') RETURNING id",
          [command.id, now, office],
        )
        requireAccess(result.length > 0, 'mission_not_cancellable')

        await revokeMissionExecution(
          q, uid, office, command.id, now
        )

        await cancelMissionTasks(
          q, office, command.id, now
        )

        await audit(
          q, uid, 'intelligence.execution_revoked',
          true, office
        )
        await q(
          'INSERT INTO nexus_mission_events(id,mission_id,office,agent,type,status,started_at,completed_at,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), command.id, office, 'Manager', 'mission.cancelled', 'completed', now, now, '{}'],
        )
        await q(
          'INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), office, command.id, 'Manager', 'mission.cancelled', 'completed', 0, '{}', now],
        )
        await audit(q, uid, 'intelligence.mission_cancelled', true, office)
        return { ok: true }
      }

      if (command.op === 'approve') {
        const result = await q(
          "UPDATE nexus_missions SET status='completed',updated_at=$2 WHERE id=$1 AND office=$3 AND status='awaiting_approval' RETURNING id",
          [command.id, now, office],
        )
        requireAccess(result.length > 0, 'mission_not_approvable')

        await revokeMissionExecution(
          q, uid, office, command.id, now
        )

        await cancelMissionTasks(
          q, office, command.id, now
        )
        await q(
          'INSERT INTO nexus_mission_events(id,mission_id,office,agent,type,status,started_at,completed_at,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), command.id, office, 'Manager', 'mission.approved', 'completed', now, now, '{}'],
        )
        await q(
          'INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [randomUUID(), office, command.id, 'Manager', 'mission.approved', 'completed', 0, '{}', now],
        )
        await audit(q, uid, 'intelligence.mission_approved', true, office)
        return { ok: true }
      }

      if(command.op==='exportReport'){
        const [mission]=await q('SELECT id,objective,status,payload,updated_at FROM nexus_missions WHERE office=$1 AND id=$2',[office,command.missionId])
        requireAccess(mission,'mission_not_found',404)
        requireAccess(mission.status==='completed'||mission.status==='awaiting_approval','report_not_available',409)
        const parsed=(()=>{try{return parseReportArtifact(JSON.parse(box.open('mission:'+mission.id,mission.payload)))}catch{return null}})()
        requireAccess(parsed,'report_not_available',409)
        const sources=await q('SELECT id,title FROM knowledge WHERE office=$1',[office])
        const file=await buildReport({missionId:mission.id,objective:mission.objective,office,status:mission.status,artifact:parsed,updatedAt:Number(mission.updated_at),exportedAt:now,sourceNames:new Map(sources.map(row=>[String(row.id),String(row.title)]))},command.format)
        await audit(q,uid,'intelligence.report_exported',true,office)
        return {...file,id:mission.id,status:mission.status}
      }

      if (command.op === 'replay') {
        const [mission] = await q(
          'SELECT id,objective,status,created_at,updated_at FROM nexus_missions WHERE id=$1 AND office=$2',
          [command.missionId, office],
        )
        requireAccess(mission, 'mission_not_found', 404)
        const replay = await q(
          `SELECT id,sequence,agent,type,status,started_at,completed_at,metadata
           FROM nexus_mission_events WHERE office=$1 AND mission_id=$2 ORDER BY sequence`,
          [office, command.missionId],
        )
        return {
          mission: { id: mission.id, objective: mission.objective, status: mission.status, createdAt: mission.created_at, updatedAt: mission.updated_at },
          events: replay.map((event) => ({
            id: event.id, sequence: Number(event.sequence), agent: event.agent, type: event.type,
            status: event.status, startedAt: event.started_at, completedAt: event.completed_at,
            metadata: (() => { try { return JSON.parse(event.metadata) } catch { return {} } })(),
          })),
        }
      }

      const missions = await q(
        'SELECT id,objective,status,iteration,max_iterations,created_at,updated_at,payload FROM nexus_missions WHERE office=$1 ORDER BY updated_at DESC LIMIT 50',
        [office],
      )
      const events = await q(
        'SELECT id,mission_id,agent,type,status,started_at,completed_at,metadata FROM nexus_mission_events WHERE office=$1 ORDER BY started_at DESC LIMIT 200',
        [office],
      )
      return {
        missions: missions.map((m) => ({
          id: m.id,
          objective: m.objective,
          status: m.status,
          iteration: m.iteration,
          maxIterations: m.max_iterations,
          createdAt: m.created_at,
          updatedAt: m.updated_at,
          artifact: (() => {
            try { const artifact=JSON.parse(box.open('mission:' + m.id, m.payload)); return {...artifact,approvalStatus:m.status==='completed'?'approved':m.status==='awaiting_approval'?'pending':m.status} } catch { return null }
          })(),
        })),
        events: events.map((e) => ({
          id: e.id,
          missionId: e.mission_id,
          agent: e.agent,
          type: e.type,
          status: e.status,
          startedAt: e.started_at,
          completedAt: e.completed_at,
          metadata: (() => { try { return JSON.parse(e.metadata) } catch { return {} } })(),
        })),
      }
    })
    if(command.op==='create'||command.op==='retryQueued'){
      if(settings.provider==='none')return {...result,reason:'provider_unconfigured'}
      const missionId=result.id
      requireAccess(typeof missionId==='string','mission_create_failed',500)
      const execution=await executeMission(db,box,settings,request,cookie,uid,office,now,missionId,command.op==='create'?command.objective:String(result.objective))
      return {...result,...execution}
    }
    return result
  }
}
