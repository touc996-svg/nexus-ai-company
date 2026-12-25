import { requireAccess } from './db.ts'

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'retrying'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'awaiting_approval'

export interface AgentTask {
  id: string
  agentId: string
  dependsOn: string[]
  priority: number
}

export function validateTaskGraph(tasks: AgentTask[]) {
  requireAccess(
    tasks.length > 0 && tasks.length <= 100,
    'invalid_task_count', 400
  )

  const graph = new Map(tasks.map(t => [t.id, t]))

  requireAccess(
    graph.size === tasks.length,
    'duplicate_task_id', 400
  )

  const visiting = new Set<string>()
  const visited = new Set<string>()

  function visit(id: string) {
    requireAccess(!visiting.has(id), 'dependency_cycle', 400)

    if (visited.has(id)) return

    const task = graph.get(id)
    requireAccess(task, 'missing_dependency', 400)

    requireAccess(
      Number.isInteger(task.priority) &&
      task.priority >= 1 && task.priority <= 10,
      'invalid_priority', 400
    )

    visiting.add(id)

    for (const dependency of task.dependsOn) {
      visit(dependency)
    }

    visiting.delete(id)
    visited.add(id)
  }

  for (const task of tasks) visit(task.id)

  return true
}

export function executionLayers(tasks: AgentTask[]) {
  validateTaskGraph(tasks)

  const completed = new Set<string>()
  const layers: AgentTask[][] = []

  while (completed.size < tasks.length) {
    const ready = tasks
      .filter(task =>
        !completed.has(task.id) &&
        task.dependsOn.every(id => completed.has(id))
      )
      .sort((a, b) => b.priority - a.priority)

    requireAccess(ready.length > 0, 'dependency_deadlock')

    layers.push(ready)

    for (const task of ready) completed.add(task.id)
  }

  return layers
}

export function retryDelay(attempt: number) {
  requireAccess(
    Number.isInteger(attempt) && attempt >= 1,
    'invalid_attempt', 400
  )

  return Math.min(
    300_000,
    1000 * 2 ** Math.min(attempt - 1, 20)
  )
}
