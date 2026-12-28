import { authenticate, hasRecentStepUp } from './accounts.ts'
import { cancelMissionTasks } from './agent-queue.ts'
import { requireAccess, scope, type SQL } from './db.ts'

export async function authorizeAgentPrincipal(
  q: SQL,
  uid: number,
  office: string,
) {
  requireAccess(
    Number.isSafeInteger(uid) && uid > 0,
    'invalid_worker_principal', 403
  )

  requireAccess(
    /^[a-z0-9-]{1,24}$/.test(office),
    'invalid_worker_office', 403
  )

  await scope(q, uid, office)

  const [principal] = await q(
    `SELECT p.id
     FROM people p
     JOIN members m ON m.uid=p.id
     WHERE p.id=$1
       AND p.disabled=false
       AND m.office=$2
       AND m.active=true
       AND m.role='manager'`,
    [uid, office],
  )

  requireAccess(
    principal,
    'worker_authorization_revoked', 403
  )
}

export async function authorizeAgentProfile(
  q: SQL,
  office: string,
  agentId: string,
) {
  const [profile] = await q(
    `SELECT enabled
     FROM nexus_agent_configs
     WHERE office=$1 AND agent_id=$2`,
    [office, agentId],
  )

  requireAccess(
    !profile || profile.enabled === true,
    'agent_disabled', 403
  )
}

export async function grantMissionExecution(
  q: SQL,
  uid: number,
  office: string,
  missionId: string,
  now: number,
  ttlMs = 3600000,
) {
  await authorizeAgentPrincipal(q, uid, office)

  requireAccess(
    Number.isSafeInteger(ttlMs) &&
    ttlMs >= 60000 &&
    ttlMs <= 86400000,
    'invalid_grant_duration', 400
  )

  const [mission] = await q(
    `SELECT id,created_by,status
     FROM nexus_missions
     WHERE id=$1 AND office=$2
     FOR UPDATE`,
    [missionId, office],
  )

  requireAccess(
    mission &&
    Number(mission.created_by) === uid &&
    mission.status === 'queued',
    'mission_grant_forbidden', 403
  )

  await q(
    `INSERT INTO nexus_agent_grants
     (mission_id,office,granted_by,granted_at,expires_at)
     VALUES($1,$2,$3,$4,$5)`,
    [missionId, office, uid, now, now + ttlMs],
  )

  return {
    missionId,
    expiresAt: now + ttlMs,
  }
}

export async function authorizeMissionExecution(
  q: SQL,
  uid: number,
  office: string,
  missionId: string,
  now: number,
  lock = false,
) {
  await authorizeAgentPrincipal(q, uid, office)

  if (lock) {
    const [mission] = await q(
      `SELECT id FROM nexus_missions
       WHERE id=$1 AND office=$2
       FOR UPDATE`,
      [missionId, office],
    )

    requireAccess(
      mission,
      'mission_authorization_invalid', 403
    )

    const [lockedGrant] = await q(
      `SELECT mission_id FROM nexus_agent_grants
       WHERE mission_id=$1 AND office=$2
       FOR UPDATE`,
      [missionId, office],
    )

    requireAccess(
      lockedGrant,
      'mission_authorization_invalid', 403
    )

    now = Math.max(now, Date.now())
  }

  const [grant] = await q(
    `SELECT g.mission_id
     FROM nexus_agent_grants g
     JOIN nexus_missions m
       ON m.id=g.mission_id AND m.office=g.office
     WHERE g.mission_id=$1
       AND g.office=$2
       AND g.granted_by=$3
       AND m.created_by=$3
       AND g.revoked_at IS NULL
       AND g.granted_at<=$4
       AND g.expires_at>$4
       AND m.status IN (
         'queued','planning','researching',
         'analyzing','evaluating','writing'
       )`,
    [missionId, office, uid, now],
  )

  requireAccess(
    grant,
    'mission_authorization_invalid', 403
  )
}

export async function revokeMissionExecution(
  q: SQL,
  uid: number,
  office: string,
  missionId: string,
  now: number,
) {
  await authorizeAgentPrincipal(q, uid, office)

  await q(
    `SELECT id FROM nexus_missions
     WHERE id=$1 AND office=$2
     FOR UPDATE`,
    [missionId, office],
  )

  const rows = await q(
    `UPDATE nexus_agent_grants
     SET revoked_at=$1
     WHERE mission_id=$2 AND office=$3
       AND revoked_at IS NULL
     RETURNING mission_id`,
    [now, missionId, office],
  )

  if (rows.length === 1) {
    await q(
      `UPDATE nexus_missions
       SET status='cancelled', updated_at=$1
       WHERE id=$2 AND office=$3
         AND status NOT IN ('completed','failed','cancelled')`,
      [now, missionId, office],
    )
    await cancelMissionTasks(q, office, missionId, now)
    return true
  }

  return false
}

export async function approveMissionExecution(
  q: SQL,
  uid: number,
  office: string,
  missionId: string,
  now: number,
  cookie: string,
) {
  requireAccess(typeof cookie === 'string' && cookie.length > 0, 'reauth', 403)
  const user = await authenticate(q, cookie, now)
  requireAccess(Number(user.id) === uid && hasRecentStepUp(user, now), 'reauth', 403)

  await authorizeAgentPrincipal(q, uid, office)

  const [mission] = await q(
    `SELECT id,status
     FROM nexus_missions
     WHERE id=$1 AND office=$2
       AND created_by=$3
     FOR UPDATE`,
    [missionId, office, uid],
  )

  requireAccess(
    mission && mission.status === 'queued',
    'mission_not_schedulable', 409
  )

  await grantMissionExecution(q, uid, office, missionId, now)

  return { missionId, status: 'queued' }
}
