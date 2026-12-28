import type { SQL, Store } from './db.ts'
import type { Vault } from './security.ts'
import {
  claimAgentTask,
  renewAgentLease,
  recoverExpiredTasks,
  completeAgentTask,
  failAgentTask,
} from './agent-queue.ts'

export interface WorkerContext {
  office: string
  workerId: string
  authorize: (q: SQL) => Promise<void>
}

export type TaskExecutor = (
  task: {
    id: string
    missionId: string
    agentId: string
    taskType: string
    payload: unknown
  },
  signal: AbortSignal,
) => Promise<unknown>

export async function runAgentWorker(
  db: Store,
  box: Vault,
  context: WorkerContext,
  execute: TaskExecutor,
) {
  const { office, workerId } = context
  const leaseMs = 60000

  const tx = <T>(work: (q: SQL) => Promise<T>) =>
    db.tx(async q => {
      await context.authorize(q)
      return work(q)
    })

  const task = await tx(async q => {
    const now = Date.now()
    await recoverExpiredTasks(q, office, now)
    return claimAgentTask(
      q, office, workerId, now, leaseMs
    )
  })

  if (!task) return { status: 'idle' }

  const controller = new AbortController()
  const token = String(task.lease_owner)

  let leaseLost = false
  let heartbeat: Promise<void> | undefined

  const loseLease = () => {
    leaseLost = true
    controller.abort()
  }

  const timer = setInterval(() => {
    if (heartbeat || leaseLost) return

    heartbeat = (async () => {
      try {
        const renewed = await tx(q =>
          renewAgentLease(
            q, office, task.id,
            token, Date.now(), leaseMs
          )
        )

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
    const payload = JSON.parse(
      box.open('agent-task:' + task.id, task.payload)
    )

    const result = await execute({
      id: task.id,
      missionId: task.mission_id,
      agentId: task.agent_id,
      taskType: task.task_type,
      payload,
    }, controller.signal)

    clearInterval(timer)
    await heartbeat

    if (leaseLost) {
      return { status: 'lease_lost', id: task.id }
    }

    const encrypted = box.seal(
      'agent-result:' + task.id,
      JSON.stringify(result)
    )

    const completed = await tx(q =>
      completeAgentTask(
        q, office, task.id,
        token, encrypted, Date.now()
      )
    )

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

    const failed = await tx(q =>
      failAgentTask(
        q, office, task.id, token,
        'agent_execution_failed',
        Date.now(), false
      )
    )

    return {
      status: failed?.status || 'lease_lost',
      id: task.id,
    }
  } finally {
    clearInterval(timer)
    controller.abort()
  }
}
