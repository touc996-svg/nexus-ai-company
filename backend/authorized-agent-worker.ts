import {chooseCognitive,executeCognitive} from './cognitive.ts'
import {calculation,executiveCalculation,chooseCalculation} from './precision.ts'
import {monthStart} from './costs.ts'
import {audit,requireAccess} from './db.ts'
import { discoverAgentMcpTools, executeAgentMcpTool } from './mcp.ts'
import { delegateMissionTasks, type ScheduledTask } from './agent-scheduler.ts'
import type { Store } from './db.ts'
import type { Vault } from './security.ts'

import {
  authorizeMissionExecution,
  authorizeAgentProfile,
} from './agent-authorization.ts'

import {
  claimAgentTask,
  recoverExpiredTasks,
  renewAgentLease,
  completeAgentTask,
  failAgentTask,
  finalizeAgentMission,
} from './agent-queue.ts'

import {
  loadAgentDependencies,
} from './agent-context.ts'

export interface AuthorizedWorkerContext {
  uid: number
  office: string
  missionId: string
  workerId: string
  executionTimeoutMs?: number
}

export type AuthorizedTaskExecutor = (
  task: {
    id: string
    missionId: string
    agentId: string
    taskType: string
    payload: unknown
    calculate:(input:unknown)=>Promise<ReturnType<typeof executiveCalculation>|ReturnType<typeof executeCognitive>>
    mcp: {discover:()=>Promise<unknown[]>;execute:(toolId:string,args:Record<string,unknown>)=>Promise<unknown>}
    delegate: (tasks: ScheduledTask[]) => Promise<unknown>
    dependencies: Awaited<
      ReturnType<typeof loadAgentDependencies>
    >
  },
  signal: AbortSignal,
) => Promise<unknown>

export async function runAuthorizedAgentWorker(
  db: Store,
  box: Vault,
  context: AuthorizedWorkerContext,
  execute: AuthorizedTaskExecutor,
) {
  const { uid, office, missionId, workerId } = context
  const leaseMs = 60000
  const executionTimeoutMs =
    context.executionTimeoutMs ?? 120000

  if (
    !Number.isSafeInteger(executionTimeoutMs) ||
    executionTimeoutMs < 100 ||
    executionTimeoutMs > 300000
  ) {
    throw new Error('invalid_execution_timeout')
  }

  const task = await db.tx(async q => {
    const now = Date.now()

    await authorizeMissionExecution(
      q, uid, office, missionId, now, true
    )

    await recoverExpiredTasks(
      q, office, Date.now(), missionId
    )

    const claimed = await claimAgentTask(
      q, office, workerId, Date.now(), leaseMs, missionId
    )

    if (claimed) {
      await authorizeAgentProfile(
        q, office, claimed.agent_id
      )
    }

    return claimed
  })

  if (!task) return { status: 'idle' }

  const controller = new AbortController()
  const token = String(task.lease_owner)

  let leaseLost = false
  let timedOut = false
  let executionTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: Promise<void> | undefined

  const loseLease = () => {
    leaseLost = true
    controller.abort()
  }

  const timer = setInterval(() => {
    if (heartbeat || leaseLost) return

    heartbeat = (async () => {
      try {
        const renewed = await db.tx(async q => {
          const now = Date.now()

          await authorizeMissionExecution(
            q, uid, office, missionId, now, true
          )

          await authorizeAgentProfile(
            q, office, task.agent_id
          )

          return renewAgentLease(
            q, office, task.id,
            token, Date.now(), leaseMs
          )
        })

        if (!renewed) loseLease()
      } catch {
        loseLease()
      }
    })().finally(() => {
      heartbeat = undefined
    })
  }, 15000)

  timer.unref()

  try {
    const dependencies = await db.tx(q =>
      loadAgentDependencies(
        q, box, uid, office,
        missionId, task.id, token, Date.now()
      )
    )

    const payload = JSON.parse(
      box.open('agent-task:' + task.id, task.payload)
    )

    const compute=async(input:unknown)=>{
      const parsed=calculation.safeParse(typeof input==='string'?chooseCalculation(input):input);const selected=!parsed.success&&typeof input==='string'?chooseCognitive(input):null;requireAccess(parsed.success||selected,'invalid_calculation',400)
      const now=Date.now()
      await db.tx(async q=>{
       requireAccess(!controller.signal.aborted,'agent_execution_cancelled',409)
       await authorizeMissionExecution(q,uid,office,missionId,now,true);await authorizeAgentProfile(q,office,task.agent_id)
       const [lease]=await q("SELECT id FROM nexus_agent_tasks WHERE office=$1 AND id=$2 AND lease_owner=$3 AND status='running' AND lease_expires_at>$4 FOR SHARE",[office,task.id,token,now]);requireAccess(lease,'agent_lease_lost')
       const [p]=await q('SELECT enabled,usage_limit,cost_limit_usd FROM nexus_agent_configs WHERE office=$1 AND agent_id=$2 FOR SHARE',[office,task.agent_id]);requireAccess(p?.enabled,'agent_disabled')
       const rows=await q(`INSERT INTO nexus_agent_usage(office,agent_id,month_start,calls,reserved_usd,cost_usd,updated_at) VALUES($1,$2,$3,1,0,0,$4)
        ON CONFLICT(office,agent_id,month_start) DO UPDATE SET calls=nexus_agent_usage.calls+1,updated_at=EXCLUDED.updated_at
        WHERE nexus_agent_usage.calls<$5 AND nexus_agent_usage.reserved_usd+nexus_agent_usage.cost_usd<=$6 RETURNING calls`,[office,task.agent_id,monthStart(now),now,p.usage_limit,p.cost_limit_usd])
       requireAccess(rows.length===1,'agent_limit_exceeded',429);await audit(q,uid,'agent.calculation_started',true,office)
      })
      requireAccess(!controller.signal.aborted,'agent_execution_cancelled',409)
      if(selected)return executeCognitive(selected,controller.signal)
      requireAccess(parsed.success,'invalid_calculation',400);return executiveCalculation(parsed.data)
    }
    const execution = Promise.resolve().then(() => task.task_type==='precision'?compute(payload):execute({
      id: task.id,
      missionId,
      agentId: task.agent_id,
      taskType: task.task_type,
      payload,
      dependencies,
      calculate:compute,
      mcp:{discover:()=>discoverAgentMcpTools(db,uid,office,missionId,task.agent_id),execute:(toolId,args)=>executeAgentMcpTool(db,box,uid,office,missionId,task.agent_id,toolId,args,controller.signal)},
      delegate: tasks => db.tx(q => delegateMissionTasks(q, box, uid, office, missionId, tasks, Date.now(), task.id, token)),
    }, controller.signal))

    const result = await Promise.race([
      execution,
      new Promise<never>((_, reject) => {
        executionTimer = setTimeout(() => {
          timedOut = true
          controller.abort()
          reject(new Error('agent_execution_timeout'))
        }, executionTimeoutMs)

        if (controller.signal.aborted) {
          reject(new Error('agent_execution_cancelled'))
          return
        }

        controller.signal.addEventListener(
          'abort',
          () => reject(new Error('agent_execution_cancelled')),
          { once: true },
        )
      }),
    ])

    clearTimeout(executionTimer)

    clearInterval(timer)
    await heartbeat

    if (leaseLost) {
      return { status: 'lease_lost', id: task.id }
    }

    const serialized = JSON.stringify(result)

    if (
      typeof serialized !== 'string' ||
      Buffer.byteLength(serialized) > 1048576
    ) {
      throw new Error('invalid_agent_result')
    }

    const encrypted = box.seal(
      'agent-result:' + task.id,
      serialized
    )

    const completed = await db.tx(async q => {
      const now = Date.now()

      await authorizeMissionExecution(
        q, uid, office, missionId, now, true
      )

      await authorizeAgentProfile(
        q, office, task.agent_id
      )

      const done = await completeAgentTask(
        q, office, task.id, token, encrypted, Date.now()
      )
      if (done) await finalizeAgentMission(q, office, missionId, Date.now())
      return done
    })

    return {
      status: completed ? 'completed' : 'lease_lost',
      id: task.id,
    }

  } catch {
    clearInterval(timer)
    await heartbeat

    if (leaseLost) {
      return { status: 'lease_lost', id: task.id }
    }

    try {
      const failed = await db.tx(async q => {
        const now = Date.now()

        await authorizeMissionExecution(
          q, uid, office, missionId, now, true
        )

        await authorizeAgentProfile(
          q, office, task.agent_id
        )

        return failAgentTask(
          q, office, task.id, token,
          timedOut
            ? 'agent_execution_timeout'
            : 'agent_execution_failed',
          Date.now(), false
        )
      })

      return {
        status: failed?.status || 'lease_lost',
        id: task.id,
      }
    } catch {
      loseLease()

      return {
        status: 'authorization_or_execution_lost',
        id: task.id,
      }
    }

  } finally {
    clearTimeout(executionTimer)
    clearInterval(timer)
    controller.abort()
  }
}
