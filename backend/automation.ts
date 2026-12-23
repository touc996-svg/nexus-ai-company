import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { queueMission,executeMission } from './intelligence.ts'
import type { Vault } from './security.ts'
import type { AIConfig } from './ai.ts'
import { authenticate, membership } from './accounts.ts'
import { audit, requireAccess, scope, type SQL, type Store } from './db.ts'

const command = z.discriminatedUnion('op', [
  z.object({ op: z.literal('overview') }).strict(),
  z.object({
    op: z.literal('create'),
    name: z.string().trim().min(1).max(120),
    trigger: z.enum(['manual', 'booking.created', 'booking.cancelled', 'scheduled']),
    title: z.string().trim().min(1).max(200),
    scheduleAt: z.number().int().optional(),
    withinHours: z.number().int().min(1).max(720).optional(),
    action:z.enum(['create_review_task','operations_snapshot','ai_mission']).default('create_review_task'),
    objective:z.string().trim().min(3).max(500).optional(),
    repeat:z.enum(['once','daily','weekly']).default('once'),
  }).strict(),
  z.object({ op: z.literal('active'), id: z.string().uuid(), active: z.boolean() }).strict(),
  z.object({ op: z.literal('run'), id: z.string().uuid() }).strict(),
  z.object({
    op: z.literal('task'),
    id: z.string().uuid(),
    status: z.enum(['approved', 'completed', 'cancelled']),
  }).strict(),
])

async function createRun(
  q: SQL,
  office: string,
  workflow: { id: string; name: string; action_config: string; action_type:string },
  trigger: string,
  now: number,
  bookingId?: string,
) {
  const runId = randomUUID()
  const taskId = randomUUID()
  const config = z.object({ title: z.string().min(1).max(200),objective:z.string().max(500).optional() }).strict().parse(JSON.parse(workflow.action_config))
  if(workflow.action_type==='operations_snapshot'){
    // Read-only, tenant-scoped aggregate; no customer identity or external side effects.
    const [stats]=await q(`SELECT count(*)::integer AS total,
      count(*) FILTER(WHERE active)::integer AS active,
      count(*) FILTER(WHERE NOT active)::integer AS inactive,
      count(*) FILTER(WHERE active AND slot >= $2 AND slot < $2+86400000)::integer AS next24h,
      count(*) FILTER(WHERE active AND assignee IS NULL)::integer AS unassigned
      FROM bookings WHERE office=$1`,[office,now])
    await q(`INSERT INTO nexus_workflow_runs(id,office,workflow_id,trigger_type,status,details,started_at,completed_at)
      VALUES($1,$2,$3,$4,'completed',$5,$6,$6)`,[runId,office,workflow.id,trigger,JSON.stringify({bookingId:bookingId||null,outcome:'operations_snapshot',snapshot:stats,asOf:now,title:config.title}),now])
    return {runId,taskId:null}
  }
  await q(
    `INSERT INTO nexus_workflow_runs(id,office,workflow_id,trigger_type,status,details,started_at,completed_at)
     VALUES($1,$2,$3,$4,'completed',$5,$6,$6)`,
    [runId, office, workflow.id, trigger, JSON.stringify({ bookingId: bookingId || null, outcome: workflow.action_type==='ai_mission'?'mission_approval_required':'approval_task_created' }), now],
  )
  await q(
    `INSERT INTO nexus_automation_tasks(id,office,workflow_id,run_id,booking_id,title,status,created_at,updated_at)
     VALUES($1,$2,$3,$4,$5,$6,'awaiting_approval',$7,$7)`,
    [taskId, office, workflow.id, runId, bookingId || null, config.title, now],
  )
  return { runId, taskId }
}

function workflowRecord(row: Record<string, any>) {
  requireAccess(typeof row.id === 'string' && typeof row.name === 'string' && typeof row.action_config === 'string', 'workflow_config', 500)
  return { id: row.id, name: row.name, action_config: row.action_config,action_type:row.action_type }
}

export async function triggerBookingAutomation(q: SQL, office: string, trigger: 'booking.created' | 'booking.cancelled', bookingId: string, now: number) {
  const managers = await q(
    "SELECT uid FROM members WHERE office=$1 AND role='manager' AND active ORDER BY uid",
    [office],
  )
  // A booking event belongs to the organization, not to each manager.
  // Use one active manager to enter the tenant's RLS scope.
  if (!managers.length) return 0
  await scope(q, managers[0].uid, office)
  const workflows = await q(
    'SELECT id,name,action_config,action_type,conditions FROM nexus_workflows WHERE office=$1 AND trigger_type=$2 AND active=true ORDER BY created_at,id',
    [office, trigger],
  )
  const [booking]=await q('SELECT slot FROM bookings WHERE id=$1 AND office=$2',[bookingId,office])
  let count=0
  for (const workflow of workflows) {
    const condition=z.object({withinHours:z.number().int().min(1).max(720).optional()}).strict().parse(JSON.parse(workflow.conditions))
    if(condition.withinHours!==undefined && (!booking||Number(booking.slot)<now||Number(booking.slot)>now+condition.withinHours*3600000))continue
    count++
    await createRun(q, office, workflowRecord(workflow), trigger, now, bookingId)
  }
  return count
}

async function runDueForManager(q: SQL, uid: number, office: string, now: number) {
  await scope(q, uid, office)
  requireAccess(await membership(q, uid, office, true) === 'manager', 'manager_required')
  const due = await q(
    `SELECT id,name,action_config,action_type,schedule_at,conditions FROM nexus_workflows
     WHERE office=$1 AND active=true AND trigger_type='scheduled' AND schedule_at <= $2
     ORDER BY schedule_at,id FOR UPDATE SKIP LOCKED`,
    [office, now],
  )
  for (const workflow of due) {
    await createRun(q, office, workflowRecord(workflow), 'scheduled', now)
    const repeat=JSON.parse(workflow.conditions).repeat
    const interval=repeat==='daily'?86400000:repeat==='weekly'?7*86400000:0
    const next=interval?Number(workflow.schedule_at)+(Math.floor((now-Number(workflow.schedule_at))/interval)+1)*interval:null
    await q('UPDATE nexus_workflows SET active=$1,schedule_at=COALESCE($2,schedule_at),updated_at=$3 WHERE id=$4 AND office=$5',[!!interval,next,now,workflow.id,office])
    await audit(q, uid, 'automation.workflow_scheduled_run', true, office)
  }
  return due.length
}

export async function runDueWorkflows(db: Store, now: number) {
  return db.tx(async (q) => {
    const organizations = await q('SELECT id FROM organizations ORDER BY id')
    let count = 0
    for (const organization of organizations) {
      const office = String(organization.id)
      const managers = await q(
        "SELECT uid FROM members WHERE office=$1 AND role='manager' AND active ORDER BY uid",
        [office],
      )
      for (const manager of managers) count += await runDueForManager(q, Number(manager.uid), office, now)
    }
    return count
  })
}

export function automation(db: Store,box?:Vault,settings:AIConfig={provider:'none',model:'',url:''},request:typeof fetch=fetch) {
  return async (cookie: string, uid: number, office: string, now: number, input: unknown) => {
    const parsed = command.safeParse(input)
    requireAccess(parsed.success, 'invalid', 400)
    requireAccess(office && /^[a-z0-9-]{1,24}$/.test(office), 'organization', 404)
    const c = parsed.data
    const response=await db.tx(async (q) => {
      const user = await authenticate(q, cookie, now, true)
      requireAccess(user.id === uid, 'signin', 401)
      await scope(q, uid, office)
      requireAccess(await membership(q, uid, office, user.strong) === 'manager', 'manager_required')

      if (c.op === 'create') {
        if (c.trigger === 'scheduled') {
          requireAccess(Number.isSafeInteger(c.scheduleAt) && c.scheduleAt! > now && c.scheduleAt! <= now + 90 * 86400000, 'schedule_at', 400)
        } else requireAccess(c.scheduleAt === undefined, 'schedule_at', 400)
        requireAccess(c.withinHours===undefined||c.trigger.startsWith('booking.'),'workflow_condition',400)
        requireAccess(c.repeat==='once'||c.trigger==='scheduled','workflow_repeat',400)
        requireAccess(c.action==='ai_mission'?!!c.objective:c.objective===undefined,'workflow_objective',400)
        const id = randomUUID()
        await q(
          `INSERT INTO nexus_workflows(id,office,name,trigger_type,conditions,action_type,action_config,active,schedule_at,created_by,created_at,updated_at)
           VALUES($1,$2,$3,$4,$9,$10,$5,false,$6,$7,$8,$8)`,
          [id, office, c.name, c.trigger, JSON.stringify({ title: c.title,...(c.objective?{objective:c.objective}:{}) }), c.scheduleAt ?? null, uid, now, JSON.stringify({...c.withinHours!==undefined?{withinHours:c.withinHours}:{},...c.repeat!=='once'?{repeat:c.repeat}:{}}),c.action],
        )
        await audit(q, uid, 'automation.workflow_created', true, office)
        return { id }
      }

      if (c.op === 'active') {
        if (c.active) {
          const [workflow] = await q('SELECT trigger_type,schedule_at FROM nexus_workflows WHERE id=$1 AND office=$2', [c.id, office])
          requireAccess(workflow, 'workflow_not_found', 404)
          if (workflow.trigger_type === 'scheduled')
            requireAccess(Number(workflow.schedule_at) > now, 'schedule_expired', 409)
        }
        const changed = await q(
          'UPDATE nexus_workflows SET active=$1,updated_at=$2 WHERE id=$3 AND office=$4 RETURNING id',
          [c.active, now, c.id, office],
        )
        requireAccess(changed.length === 1, 'workflow_not_found', 404)
        await audit(q, uid, c.active ? 'automation.workflow_activated' : 'automation.workflow_paused', true, office)
        return { ok: true }
      }

      if (c.op === 'run') {
        const [workflow] = await q(
          'SELECT id,name,action_config,action_type,trigger_type,active FROM nexus_workflows WHERE id=$1 AND office=$2 FOR UPDATE',
          [c.id, office],
        )
        requireAccess(workflow && workflow.active && workflow.trigger_type === 'manual', 'workflow_not_runnable', 409)
        const result = await createRun(q, office, workflowRecord(workflow), 'manual', now)
        await audit(q, uid, 'automation.workflow_run', true, office)
        return result
      }

      if (c.op === 'task') {
        const [task] = await q(`SELECT t.status,t.run_id,w.action_type,w.action_config,r.details
          FROM nexus_automation_tasks t JOIN nexus_workflows w ON w.id=t.workflow_id AND w.office=t.office
          JOIN nexus_workflow_runs r ON r.id=t.run_id AND r.office=t.office
          WHERE t.id=$1 AND t.office=$2 FOR UPDATE OF t`,[c.id,office])
        requireAccess(task, 'task_not_found', 404)
        const transitions: Record<string, string[]> = {
          awaiting_approval: ['approved', 'cancelled'],
          approved: ['completed', 'cancelled'],
        }
        requireAccess(transitions[task.status]?.includes(c.status), 'task_transition', 409)
        if(task.action_type==='ai_mission'&&task.status==='approved'){
          requireAccess(c.status==='completed','cancel_in_mission_control',409)
          const [mission]=await q('SELECT status FROM nexus_missions WHERE id=$1 AND office=$2',[JSON.parse(task.details).missionId,office])
          requireAccess(mission&&['completed','failed','cancelled'].includes(mission.status),'mission_still_open',409)
        }
        let missionId:string|undefined,objective:string|undefined
        if(task.action_type==='ai_mission'&&c.status==='approved'){
          requireAccess(box,'workflow_ai_unconfigured',503)
          objective=z.string().min(3).max(500).parse(JSON.parse(task.action_config).objective)
          const mission=await queueMission(q,box,uid,office,now,objective)
          missionId=mission.id
          await q('UPDATE nexus_workflow_runs SET details=$1 WHERE id=$2 AND office=$3',[JSON.stringify({...JSON.parse(task.details),outcome:'mission_created',missionId}),task.run_id,office])
        }
        await q('UPDATE nexus_automation_tasks SET status=$1,updated_at=$2 WHERE id=$3 AND office=$4', [c.status, now, c.id, office])
        await audit(q, uid, 'automation.task.' + c.status, true, office)
        return { ok: true,missionId,objective }
      }

      await runDueForManager(q, uid, office, now)
      const workflows = await q(
        `SELECT w.id,w.name,w.trigger_type,w.active,w.schedule_at,w.created_at,w.conditions,w.action_type,w.action_config,
                count(DISTINCT r.id)::integer AS runs,
                count(DISTINCT t.id) FILTER(WHERE t.status IN ('awaiting_approval','approved'))::integer AS open_tasks
         FROM nexus_workflows w
         LEFT JOIN nexus_workflow_runs r ON r.workflow_id=w.id AND r.office=w.office
         LEFT JOIN nexus_automation_tasks t ON t.workflow_id=w.id AND t.office=w.office
         WHERE w.office=$1 GROUP BY w.id ORDER BY w.created_at DESC LIMIT 100`,
        [office],
      )
      const runs = await q(
        `SELECT r.id,r.workflow_id,r.trigger_type,r.status,r.details,r.started_at,
                t.id AS task_id,t.title,t.status AS task_status,t.booking_id,m.status AS mission_status
         FROM nexus_workflow_runs r LEFT JOIN nexus_automation_tasks t ON t.run_id=r.id AND t.office=r.office
         LEFT JOIN nexus_missions m ON m.id=(r.details::jsonb->>'missionId') AND m.office=r.office
         WHERE r.office=$1 ORDER BY r.started_at DESC LIMIT 100`,
        [office],
      )
      return { workflows, runs }
    })
    if('missionId' in response&&response.missionId&&response.objective&&box){
      if(settings.provider==='none')return {...response,missionStatus:'queued',reason:'provider_unconfigured'}
      try{
        const result=await executeMission(db,box,settings,request,cookie,uid,office,now,response.missionId,response.objective)
        return {...response,missionStatus:result.status,reason:result.reason}
      }catch{return {...response,missionStatus:'see_mission',reason:'mission_execution_interrupted'}}
    }
    return response
  }
}
