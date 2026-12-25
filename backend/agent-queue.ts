import { randomUUID } from 'node:crypto'
import { requireAccess, type SQL } from './db.ts'
import { retryDelay } from './agent-runtime.ts'

export async function claimAgentTask(
  q: SQL,
  office: string,
  workerId: string,
  now: number,
  leaseMs = 60000,
  missionId?: string,
) {
  requireAccess(workerId.length > 0, 'invalid_worker', 400)
  requireAccess(
    Number.isInteger(leaseMs) &&
    leaseMs >= 1000 && leaseMs <= 300000,
    'invalid_lease', 400,
  )

  const leaseToken = workerId + ':' + randomUUID()

  const [task] = await q(
    `WITH candidate AS (
      SELECT t.id
      FROM nexus_agent_tasks t
      JOIN nexus_missions m
        ON m.id=t.mission_id AND m.office=t.office
      WHERE t.office=$1
        AND ($5::text IS NULL OR t.mission_id=$5)
        AND t.status IN ('pending','retrying')
        AND t.available_at <= $2
        AND t.attempts < t.max_attempts
        AND m.status IN (
          'queued','planning','researching',
          'analyzing','evaluating','writing'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM nexus_agent_dependencies d
          JOIN nexus_agent_tasks parent
            ON parent.id=d.depends_on
            AND parent.office=d.office
            AND parent.mission_id=d.mission_id
          WHERE d.task_id=t.id
            AND d.office=t.office
            AND parent.status <> 'completed'
        )
      ORDER BY t.priority DESC,t.created_at ASC,t.id
      LIMIT 1
      FOR UPDATE OF t SKIP LOCKED
    )
    UPDATE nexus_agent_tasks t
    SET status='running',
        attempts=t.attempts+1,
        lease_owner=$3,
        lease_expires_at=$4,
        updated_at=$2
    FROM candidate
    WHERE t.id=candidate.id
      AND t.office=$1
    RETURNING t.*`,
    [office, now, leaseToken, now + leaseMs, missionId ?? null],
  )

  return task || null
}

export async function renewAgentLease(
  q: SQL,
  office: string,
  taskId: string,
  leaseToken: string,
  now: number,
  leaseMs = 60000,
) {
  requireAccess(
    Number.isInteger(leaseMs) &&
    leaseMs >= 1000 && leaseMs <= 300000,
    'invalid_lease', 400,
  )

  const rows = await q(
    `UPDATE nexus_agent_tasks
     SET lease_expires_at=$1,updated_at=$2
     WHERE id=$3 AND office=$4
       AND lease_owner=$5
       AND status='running'
       AND lease_expires_at>$2
     RETURNING id`,
    [now + leaseMs, now, taskId, office, leaseToken],
  )

  return rows.length === 1
}

export async function recoverExpiredTasks(
  q: SQL,
  office: string,
  now: number,
  missionId?: string,
) {
  if (missionId) await q(`SELECT id FROM nexus_missions WHERE id=$1 AND office=$2 FOR UPDATE`, [missionId, office])
  const tasks = await q(
    `SELECT id,attempts,max_attempts
     FROM nexus_agent_tasks
     WHERE office=$1
       AND ($3::text IS NULL OR mission_id=$3)
       AND status='running'
       AND lease_expires_at<=$2
     LIMIT 100
     FOR UPDATE SKIP LOCKED`,
    [office, now, missionId ?? null],
  )

  let recovered = 0

  for (const task of tasks) {
    const exhausted =
      Number(task.attempts) >= Number(task.max_attempts)

    const rows = await q(
      `UPDATE nexus_agent_tasks
       SET status=$1,
           available_at=$2,
           lease_owner=NULL,
           lease_expires_at=NULL,
           error_code='lease_expired',
           updated_at=$3
       WHERE id=$4 AND office=$5
         AND ($6::text IS NULL OR mission_id=$6)
         AND status='running'
         AND lease_expires_at<=$3
       RETURNING id`,
      [
        exhausted ? 'failed' : 'retrying',
        exhausted
          ? now
          : now + retryDelay(Number(task.attempts)),
        now,
        task.id,
        office,
        missionId ?? null,
      ],
    )

    recovered += rows.length
    if (missionId && exhausted && rows.length) {
      await finalizeAgentMission(q, office, missionId, now)
      break
    }
  }

  return recovered
}

export async function completeAgentTask(
  q: SQL,
  office: string,
  taskId: string,
  leaseToken: string,
  encryptedResult: string,
  now: number,
) {
  requireAccess(
    encryptedResult.length > 0,
    'empty_task_result', 400,
  )

  const rows = await q(
    `UPDATE nexus_agent_tasks t
     SET status='completed',
         result=$1,
         error_code=NULL,
         lease_owner=NULL,
         lease_expires_at=NULL,
         updated_at=$2
     WHERE t.id=$3 AND t.office=$4
       AND t.lease_owner=$5
       AND t.status='running'
       AND t.lease_expires_at>$2
       AND EXISTS (
         SELECT 1 FROM nexus_missions m
         WHERE m.id=t.mission_id
           AND m.office=t.office
           AND m.status IN (
             'queued','planning','researching',
             'analyzing','evaluating','writing'
           )
       )
     RETURNING t.id`,
    [encryptedResult, now, taskId, office, leaseToken],
  )

  return rows.length === 1
}

export async function failAgentTask(
  q: SQL,
  office: string,
  taskId: string,
  leaseToken: string,
  errorCode: string,
  now: number,
  retryable = false,
) {
  requireAccess(
    /^[a-z0-9_]{1,80}$/.test(errorCode),
    'invalid_error_code', 400,
  )

  const [task] = await q(
    `SELECT attempts,max_attempts
     FROM nexus_agent_tasks
     WHERE id=$1 AND office=$2
       AND lease_owner=$3
       AND status='running'
       AND lease_expires_at>$4
     FOR UPDATE`,
    [taskId, office, leaseToken, now],
  )

  if (!task) return null

  const retry =
    retryable &&
    Number(task.attempts) < Number(task.max_attempts)

  const status = retry ? 'retrying' : 'failed'

  const [updated] = await q(
    `UPDATE nexus_agent_tasks
     SET status=$1,
         error_code=$2,
         available_at=$3,
         lease_owner=NULL,
         lease_expires_at=NULL,
         updated_at=$4
     WHERE id=$5 AND office=$6
       AND lease_owner=$7
       AND status='running'
       AND lease_expires_at>$4
     RETURNING id,status,attempts,available_at,mission_id`,
    [
      status,
      errorCode,
      retry
        ? now + retryDelay(Number(task.attempts))
        : now,
      now,
      taskId,
      office,
      leaseToken,
    ],
  )

  if (updated && updated.status === 'failed') {
    await q(
      `UPDATE nexus_missions
       SET status='failed', updated_at=$1
       WHERE id=$2 AND office=$3
         AND status NOT IN ('completed','failed','cancelled')`,
      [now, updated.mission_id, office],
    )

    await cancelMissionTasks(q, office, updated.mission_id, now)
  }

  return updated || null
}

export async function cancelMissionTasks(
  q: SQL,
  office: string,
  missionId: string,
  now: number,
) {
  const rows = await q(
    `UPDATE nexus_agent_tasks
     SET status='cancelled',
         lease_owner=NULL,
         lease_expires_at=NULL,
         updated_at=$1
     WHERE office=$2 AND mission_id=$3
       AND status IN (
         'pending','running','retrying',
         'awaiting_approval'
       )
     RETURNING id`,
    [now, office, missionId],
  )

  return rows.length
}

// Caller holds the mission row lock before changing task state.
export async function finalizeAgentMission(q: SQL, office: string, missionId: string, now: number) {
  const [state] = await q(`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE status='failed')::int AS failed,
    count(*) FILTER (WHERE status='completed')::int AS completed
    FROM nexus_agent_tasks WHERE office=$1 AND mission_id=$2`, [office, missionId])
  const status = state.failed > 0 ? 'failed' : state.total > 0 && state.total === state.completed ? 'completed' : null
  if (!status) return null
  const rows = await q(`UPDATE nexus_missions SET status=$1,updated_at=$2
    WHERE office=$3 AND id=$4 AND status IN ('queued','planning','researching','analyzing','evaluating','writing') RETURNING id`, [status, now, office, missionId])
  if (rows.length && status === 'failed') await cancelMissionTasks(q, office, missionId, now)
  return rows.length ? status : null
}
