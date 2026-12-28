import { issue } from '../backend/accounts.ts'
import { authorizeMissionExecution } from '../backend/agent-authorization.ts'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { config } from '../backend/config.ts'
import { openStore, scope, type Store } from '../backend/db.ts'
import { vault } from '../backend/security.ts'
import { runAuthorizedAgentWorker } from '../backend/authorized-agent-worker.ts'
import { grantMissionExecution, approveMissionExecution, revokeMissionExecution } from '../backend/agent-authorization.ts'
import { scheduleMissionGraph } from '../backend/agent-scheduler.ts'

process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')

const key = randomBytes(32).toString('hex')
const settings = config({
  NODE_ENV: 'test',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: key,
  PORT: '31974',
  NEXUS_WORKERS: 'off',
})

const app = await application(settings),
  box = vault(Buffer.from(key, 'hex'))

app.server.listen(settings.port, '127.0.0.1')
await once(app.server, 'listening')
after(() => app.close())

async function setupTestUser(db: Store) {
  const login = 'agent.test.' + randomUUID()
  const [person] = await db.tx((q) => q(
    "INSERT INTO people(login, display_box, password_hash) VALUES($1, 'box', 'hash') RETURNING id",
    [login]
  ))
  const office = 'test-office-' + randomUUID().slice(0, 8)
  await db.tx((q) => q("INSERT INTO organizations(id) VALUES($1)", [office]))
  await db.tx((q) => q(
    "INSERT INTO members(office, uid, role, active) VALUES($1, $2, 'manager', true)",
    [office, person.id]
  ))
  return { uid: person.id, office }
}

async function createMission(db: Store, uid: number, office: string, status = 'queued') {
  const id = randomUUID()
  await db.tx(async q => {
    await scope(q, uid, office)
    await q(
      `INSERT INTO nexus_missions(id, office, created_by, objective, status, payload, created_at, updated_at)
       VALUES($1,$2,$3,'Test objective',$4,$5,$6,$6)`,
      [id, office, uid, status, box.seal('mission:' + id, '{}'), Date.now()]
    )
  })
  return id
}

test('autonomous execution workflow: schedule, approve, grant, run, complete', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office, 'queued')

  // 1. Try to schedule while awaiting approval (should work now)
  const tasks = [{
    id: 'task-1',
    agentId: 'test-agent',
    taskType: 'test-type',
    payload: { hello: 'world' },
    dependsOn: [],
    priority: 5,
  }]

  await assert.rejects(
    () => app.db.tx(q =>
      scheduleMissionGraph(q, box, uid, office, missionId, tasks, Date.now())
    ),
    /mission_authorization_invalid/
  )

  const weak = await app.db.tx(q => issue(q, uid, '', Date.now(), false))
  await assert.rejects(
    () => app.db.tx(q => approveMissionExecution(q, uid, office, missionId, Date.now(), weak)), /reauth/
  )
  const strong = await app.db.tx(q => issue(q, uid, '', Date.now(), true))
  await app.db.tx(q => approveMissionExecution(q, uid, office, missionId, Date.now(), strong))

  const scheduled = await app.db.tx((q) =>
    scheduleMissionGraph(q, box, uid, office, missionId, tasks, Date.now())
  )
  assert.equal(scheduled.scheduled, 1)

  // 5. Run worker
  const result = await runAuthorizedAgentWorker(
    app.db, box,
    { uid, office, missionId, workerId: 'test-worker' },
    async (task, signal) => {
      assert.equal(task.agentId, 'test-agent')
      assert.deepEqual(task.payload, { hello: 'world' })
      return { result: 'success' }
    }
  )

  assert.equal(result.status, 'completed')

  // 6. Verify task and mission status
  const [task] = await app.db.tx(async q => { await scope(q, uid, office); return q("SELECT status FROM nexus_agent_tasks WHERE mission_id=$1", [missionId]) })
  assert.equal(task.status, 'completed')
})

test('failure propagation: task fails exhausts retries -> mission fails', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office, 'queued')

  await app.db.tx((q) =>
    grantMissionExecution(q, uid, office, missionId, Date.now())
  )

  const tasks = [{
    id: 'fail-task',
    agentId: 'test-agent',
    taskType: 'test-type',
    payload: {},
    dependsOn: [],
    priority: 5,
    maxAttempts: 1, // Only one attempt
  }]

  await app.db.tx((q) =>
    scheduleMissionGraph(q, box, uid, office, missionId, tasks, Date.now())
  )


  const result = await runAuthorizedAgentWorker(
    app.db, box,
    { uid, office, missionId, workerId: 'fail-worker' },
    async () => {
      throw new Error('intentional_failure')
    }
  )

  assert.equal(result.status, 'failed')

  const [mission] = await app.db.tx(async q => { await scope(q, uid, office); return q("SELECT status FROM nexus_missions WHERE id=$1", [missionId]) })
  assert.equal(mission.status, 'failed')
})

test('timeout handling: task exceeds executionTimeoutMs', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office, 'queued')

  await app.db.tx((q) =>
    grantMissionExecution(q, uid, office, missionId, Date.now())
  )

  await app.db.tx((q) =>
    scheduleMissionGraph(q, box, uid, office, missionId, [{
      id: 'timeout-task',
      agentId: 'test-agent',
      taskType: 'test-type',
      payload: {},
      dependsOn: [],
      priority: 5,
      maxAttempts: 1,
    }], Date.now())
  )


  const result = await runAuthorizedAgentWorker(
    app.db, box,
    { uid, office, missionId, workerId: 'timeout-worker', executionTimeoutMs: 100 },
    async (task, signal) => {
      await new Promise(resolve => setTimeout(resolve, 500))
      return { ok: true }
    }
  )

  assert.equal(result.status, 'failed')
  
  const [task] = await app.db.tx(async q => { await scope(q, uid, office); return q("SELECT error_code FROM nexus_agent_tasks WHERE mission_id=$1", [missionId]) })
  assert.equal(task.error_code, 'agent_execution_timeout')
})

test('immutable revocation and cancellation', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office, 'queued')

  await app.db.tx((q) =>
    grantMissionExecution(q, uid, office, missionId, Date.now())
  )

  await app.db.tx((q) =>
    scheduleMissionGraph(q, box, uid, office, missionId, [{
      id: 'cancel-task',
      agentId: 'test-agent',
      taskType: 'test-type',
      payload: {},
      dependsOn: [],
      priority: 5,
    }], Date.now())
  )


  // Revoke grant
  const revoked = await app.db.tx((q) =>
    revokeMissionExecution(q, uid, office, missionId, Date.now())
  )
  assert.equal(revoked, true)

  // Try to revoke again (should be false)
  const revokedAgain = await app.db.tx((q) =>
    revokeMissionExecution(q, uid, office, missionId, Date.now() + 1000)
  )
  assert.equal(revokedAgain, false)

  await assert.rejects(
    () => runAuthorizedAgentWorker(
      app.db, box,
      { uid, office, missionId, workerId: 'cancel-worker' },
      async () => { throw new Error('executor_must_not_run') }
    ),
    /mission_authorization_invalid/
  )

  const [mission] = await app.db.tx(async q => { await scope(q, uid, office); return q("SELECT status FROM nexus_missions WHERE id=$1", [missionId]) })
  assert.equal(mission.status, 'cancelled')
})

test('autonomous planning: agent adds tasks to current mission', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office, 'queued')

  await app.db.tx((q) =>
    grantMissionExecution(q, uid, office, missionId, Date.now())
  )

  const scheduledResult = await app.db.tx((q) =>
    scheduleMissionGraph(q, box, uid, office, missionId, [{
      id: 'planner-task',
      agentId: 'planner',
      taskType: 'plan',
      payload: {},
      dependsOn: [],
      priority: 5,
    }], Date.now())
  )
  const plannerTaskId = scheduledResult.tasks[0].id


  const result = await runAuthorizedAgentWorker(
    app.db, box,
    { uid, office, missionId, workerId: 'planner-worker' },
    async (task, signal) => {
      await task.delegate([{
          id: 'subtask-1', agentId: 'executor', taskType: 'exec',
          payload: { data: 123 }, dependsOn: ['planner-task'], priority: 5,
      }])
      return { plan: 'added' }
    }
  )

  assert.equal(result.status, 'completed')

  const tasks = await app.db.tx(async q => { await scope(q, uid, office); return q("SELECT agent_id FROM nexus_agent_tasks WHERE mission_id=$1 ORDER BY created_at", [missionId]) })
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].agent_id, 'planner')
  assert.equal(tasks[1].agent_id, 'executor')
})

test('tenant isolation: agent cannot access other office missions', async () => {
  const user1 = await setupTestUser(app.db)
  const user2 = await setupTestUser(app.db)
  
  const mission1 = await createMission(app.db, user1.uid, user1.office, 'queued')
  
  // Try to authorize user2 for user1's mission
  await assert.rejects(
    () => app.db.tx((q) => authorizeMissionExecution(q, user2.uid, user2.office, mission1, Date.now())),
    /mission_authorization_invalid/
  )
  
  // Try to grant user2 for user1's mission
  await assert.rejects(
    () => app.db.tx((q) => grantMissionExecution(q, user2.uid, user2.office, mission1, Date.now())),
    /mission_grant_forbidden/
  )
})

test('database prevents revoked grant reactivation', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office)

  await app.db.tx(q =>
    grantMissionExecution(q, uid, office, missionId, Date.now())
  )

  await app.db.tx(q =>
    revokeMissionExecution(q, uid, office, missionId, Date.now())
  )

  await app.db.tx(async q => {
    await scope(q, uid, office)

    const restored = await q(
      `UPDATE nexus_agent_grants
       SET revoked_at=NULL
       WHERE mission_id=$1 AND office=$2
       RETURNING mission_id`,
      [missionId, office]
    )

    assert.equal(restored.length, 0)

    const modified = await q(
      `UPDATE nexus_agent_grants
       SET revoked_at=revoked_at+1000
       WHERE mission_id=$1 AND office=$2
       RETURNING mission_id`,
      [missionId, office]
    )

    assert.equal(modified.length, 0)

    const [grant] = await q(
      `SELECT revoked_at FROM nexus_agent_grants
       WHERE mission_id=$1 AND office=$2`,
      [missionId, office]
    )

    assert.ok(grant.revoked_at)
  })
})


test('exhausted lease fails mission and cancels dependent work', async () => {
  const { uid, office } = await setupTestUser(app.db)
  const missionId = await createMission(app.db, uid, office)
  await app.db.tx(q => grantMissionExecution(q, uid, office, missionId, Date.now()))
  await app.db.tx(q => scheduleMissionGraph(q, box, uid, office, missionId, [
    {id:'root',agentId:'test-agent',taskType:'work',payload:{},dependsOn:[],priority:5,maxAttempts:1},
    {id:'child',agentId:'test-agent',taskType:'work',payload:{},dependsOn:['root'],priority:5},
  ], Date.now()))
  const {claimAgentTask} = await import('../backend/agent-queue.ts')
  await app.db.tx(async q => {
    await scope(q, uid, office)
    assert.ok(await claimAgentTask(q, office, 'expired', Date.now(), 1000, missionId))
    await q("UPDATE nexus_agent_tasks SET lease_expires_at=$1 WHERE mission_id=$2 AND status='running'", [Date.now()-1, missionId])
  })
  const result = await runAuthorizedAgentWorker(app.db, box, {uid,office,missionId,workerId:'recovery'}, async () => { throw Error('must not execute') })
  assert.equal(result.status, 'idle')
  await app.db.tx(async q => {
    await scope(q,uid,office)
    const [m] = await q('SELECT status FROM nexus_missions WHERE id=$1',[missionId])
    assert.equal(m.status,'failed')
    const rows = await q('SELECT status FROM nexus_agent_tasks WHERE mission_id=$1 ORDER BY status',[missionId])
    assert.deepEqual(rows.map(r=>r.status), ['cancelled','failed'])
  })
})

test('real PostgreSQL concurrent workers claim distinct tasks and finalize', {skip: process.env.NEXUS_PG_TEST !== '1'}, async () => {
  const db = await openStore(process.env.TEST_POSTGRES || 'postgresql://nexus_test:nexus_local_test_only@127.0.0.1:55432/nexus_v3_test', ':memory:', true)
  try {
    const {uid,office} = await setupTestUser(db)
    const missionId = await createMission(db,uid,office)
    await db.tx(q=>grantMissionExecution(q,uid,office,missionId,Date.now()))
    await db.tx(q=>scheduleMissionGraph(q,box,uid,office,missionId,Array.from({length:3},(_,i)=>({id:'task-'+i,agentId:'test-agent',taskType:'work',payload:{},dependsOn:[],priority:5})),Date.now()))
    const ids = new Set<string>()
    let active=0, peak=0
    let release!:()=>void
    const rendezvous=new Promise<void>(resolve=>{release=resolve})
    const results = await Promise.all(Array.from({length:3},(_,i)=>runAuthorizedAgentWorker(db,box,{uid,office,missionId,workerId:'pg-'+i},async task=>{
      assert.ok(!ids.has(task.id)); ids.add(task.id); active++; peak=Math.max(peak,active)
      try {
        if(ids.size===3)release()
        await Promise.race([rendezvous,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(Error('concurrent claims did not rendezvous')),10000);timer.unref();void rendezvous.then(()=>clearTimeout(timer))})])
        return {ok:true}
      } finally { active-- }
    })))
    assert.equal(ids.size,3); assert.ok(peak>=2); assert.ok(results.every(r=>r.status==='completed'))
    await db.tx(async q=>{await scope(q,uid,office); const [m]=await q('SELECT status FROM nexus_missions WHERE id=$1',[missionId]); assert.equal(m.status,'completed'); const rows=await q('SELECT attempts,status FROM nexus_agent_tasks WHERE mission_id=$1',[missionId]); assert.equal(rows.length,3); assert.ok(rows.every(r=>Number(r.attempts)===1&&r.status==='completed'))})
  } finally { await db.close() }
})
