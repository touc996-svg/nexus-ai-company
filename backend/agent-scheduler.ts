import { randomUUID } from 'node:crypto'
import { requireAccess, type SQL } from './db.ts'
import type { Vault } from './security.ts'
import {
  validateTaskGraph,
  type AgentTask,
} from './agent-runtime.ts'
import {
  authorizeMissionExecution,
  authorizeAgentProfile,
} from './agent-authorization.ts'

export interface ScheduledTask extends AgentTask {
  taskType: string
  payload: unknown
  maxAttempts?: number
}

async function scheduleGraph(
  q: SQL,
  box: Vault,
  uid: number,
  office: string,
  missionId: string,
  tasks: ScheduledTask[],
  now: number,
  delegation?: { taskId: string; leaseToken: string },
) {

  await authorizeMissionExecution(
    q, uid, office, missionId, Math.max(now, Date.now()), true
  )

  const [mission] = await q(
    `SELECT id,status FROM nexus_missions
     WHERE id=$1 AND office=$2 FOR UPDATE`,
    [missionId, office],
  )

  requireAccess(
    mission && !['completed', 'failed', 'cancelled'].includes(mission.status),
    'mission_not_schedulable', 409
  )

  // Re-validate authorization after lock to protect against race conditions
  await authorizeMissionExecution(
    q, uid, office, missionId, Math.max(now, Date.now()), true
  )

  const existing = await q(
    `SELECT id, idempotency_key, agent_id, priority, status
     FROM nexus_agent_tasks
     WHERE office=$1 AND mission_id=$2`,
    [office, missionId],
  )

  if (!delegation) {
    requireAccess(existing.length === 0, 'mission_already_scheduled', 409)
    requireAccess(mission.status === 'queued', 'mission_not_schedulable', 409)
  } else {
    const [parent] = await q(
      `SELECT id,idempotency_key FROM nexus_agent_tasks WHERE id=$1 AND office=$2
       AND mission_id=$3 AND status='running' AND lease_owner=$4 AND lease_expires_at>$5 FOR UPDATE`,
      [delegation.taskId, office, missionId, delegation.leaseToken, Date.now()]
    )
    requireAccess(parent, 'delegation_lease_invalid', 403)
    const key = String(parent.idempotency_key).slice(missionId.length + 1)
    requireAccess(tasks.every(t => t.dependsOn.includes(key)), 'delegation_parent_required', 400)
  }

  const prefix = missionId + ':'
  const previous = new Map<string, string>()

  for (const row of existing) {
    requireAccess(
      String(row.idempotency_key).startsWith(prefix),
      'invalid_existing_task', 409
    )
    previous.set(
      String(row.idempotency_key).slice(prefix.length),
      String(row.id)
    )
  }

  requireAccess(
    tasks.every(task => !previous.has(task.id)),
    'mission_already_scheduled', 409
  )

  requireAccess(
    tasks.length > 0 &&
    existing.length + tasks.length <= 100,
    'invalid_task_count', 400
  )

  const priorTasks: AgentTask[] = existing.map(row => ({
    id: String(row.idempotency_key).slice(prefix.length),
    agentId: String(row.agent_id),
    priority: Number(row.priority),
    dependsOn: [],
  }))

  const existingDependencies = await q(
    `SELECT task_id, depends_on
     FROM nexus_agent_dependencies
     WHERE office=$1 AND mission_id=$2`,
    [office, missionId],
  )

  const logicalIds = new Map(
    [...previous].map(([key, id]) => [id, key])
  )

  for (const dependency of existingDependencies) {
    const child = priorTasks.find(
      task => task.id === logicalIds.get(String(dependency.task_id))
    )
    const parent = logicalIds.get(String(dependency.depends_on))

    requireAccess(child && parent, 'invalid_existing_dependency', 409)
    child.dependsOn.push(parent)
  }

  validateTaskGraph([...priorTasks, ...tasks])

  const ids = new Map(previous)

  for (const task of tasks) {
    ids.set(task.id, randomUUID())
  }

  for (const task of tasks) {
    requireAccess(
      /^[a-zA-Z0-9_-]{1,80}$/.test(task.id) &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(task.agentId) &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(task.taskType),
      'invalid_task_identifier', 400
    )

    const attempts = task.maxAttempts ?? 3

    requireAccess(
      Number.isInteger(attempts) &&
      attempts >= 1 && attempts <= 10,
      'invalid_max_attempts', 400
    )

    await authorizeAgentProfile(
      q, office, task.agentId
    )

    const id = ids.get(task.id)!

    const payload = JSON.stringify(task.payload)

    requireAccess(
      typeof payload === 'string' &&
      Buffer.byteLength(payload) <= 262144,
      'invalid_task_payload', 400
    )

    await q(
      `INSERT INTO nexus_agent_tasks
       (id,mission_id,office,agent_id,task_type,
        idempotency_key,priority,max_attempts,
        payload,available_at,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$10)`,
      [
        id, missionId, office,
        task.agentId, task.taskType,
        missionId + ':' + task.id,
        task.priority, attempts,
        box.seal('agent-task:' + id, payload),
        now,
      ],
    )
  }

  for (const task of tasks) {
    for (const dependency of new Set(task.dependsOn)) {
      await q(
        `INSERT INTO nexus_agent_dependencies
         (task_id,depends_on,mission_id,office)
         VALUES($1,$2,$3,$4)`,
        [
          ids.get(task.id),
          ids.get(dependency),
          missionId, office,
        ],
      )
    }
  }

  return {
    missionId,
    scheduled: tasks.length,
    tasks: tasks.map(task => ({
      key: task.id,
      id: ids.get(task.id),
      agentId: task.agentId,
      status: 'pending',
    })),
  }
}

export function scheduleMissionGraph(q: SQL, box: Vault, uid: number, office: string, missionId: string, tasks: ScheduledTask[], now: number) {
  return scheduleGraph(q, box, uid, office, missionId, tasks, now)
}
export function delegateMissionTasks(q: SQL, box: Vault, uid: number, office: string, missionId: string, tasks: ScheduledTask[], now: number, taskId: string, leaseToken: string) {
  return scheduleGraph(q, box, uid, office, missionId, tasks, now, { taskId, leaseToken })
}
