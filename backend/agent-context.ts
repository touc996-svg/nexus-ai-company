import { requireAccess, type SQL } from './db.ts'
import type { Vault } from './security.ts'
import {
  authorizeMissionExecution,
  authorizeAgentProfile,
} from './agent-authorization.ts'

export async function loadAgentDependencies(
  q: SQL,
  box: Vault,
  uid: number,
  office: string,
  missionId: string,
  taskId: string,
  leaseToken: string,
  now: number,
) {
  await authorizeMissionExecution(
    q, uid, office, missionId, now
  )

  const [task] = await q(
    `SELECT id,agent_id FROM nexus_agent_tasks
     WHERE id=$1 AND mission_id=$2 AND office=$3
       AND status='running'
       AND lease_owner=$4
       AND lease_expires_at>$5`,
    [taskId, missionId, office, leaseToken, now],
  )

  requireAccess(task, 'task_authorization_invalid', 403)

  await authorizeAgentProfile(q, office, task.agent_id)

  const rows = await q(
    `SELECT parent.id,parent.agent_id,
            parent.task_type,parent.status,parent.result
     FROM nexus_agent_dependencies d
     JOIN nexus_agent_tasks parent
       ON parent.id=d.depends_on
       AND parent.mission_id=d.mission_id
       AND parent.office=d.office
     WHERE d.task_id=$1
       AND d.mission_id=$2
       AND d.office=$3
     ORDER BY parent.id`,
    [taskId, missionId, office],
  )

  let totalBytes = 0

  return rows.map(row => {
    requireAccess(
      row.status === 'completed' && row.result,
      'dependency_not_ready', 409
    )

    const decoded = box.open(
      'agent-result:' + row.id,
      row.result
    )

    totalBytes += Buffer.byteLength(decoded)

    requireAccess(
      totalBytes <= 1048576,
      'dependency_context_too_large', 413
    )

    return {
      taskId: row.id,
      agentId: row.agent_id,
      taskType: row.task_type,
      result: JSON.parse(decoded),
    }
  })
}
