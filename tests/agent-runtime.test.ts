import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validateTaskGraph,
  executionLayers,
  retryDelay,
  type AgentTask,
} from '../backend/agent-runtime.ts'

function task(
  id: string,
  dependsOn: string[] = [],
  priority = 5
): AgentTask {
  return {
    id,
    agentId: id,
    dependsOn,
    priority,
  }
}

test('accepts a valid agent dependency graph', () => {
  assert.equal(validateTaskGraph([
    task('supervisor'),
    task('marketing', ['supervisor']),
    task('research', ['supervisor']),
  ]), true)
})

test('schedules independent agents in parallel layers', () => {
  const layers = executionLayers([
    task('supervisor'),
    task('marketing', ['supervisor']),
    task('research', ['supervisor']),
    task('sales', ['supervisor']),
    task('critic', ['marketing', 'research', 'sales']),
    task('writer', ['critic']),
  ])

  assert.deepEqual(
    layers.map(layer => layer.map(t => t.id)),
    [
      ['supervisor'],
      ['marketing', 'research', 'sales'],
      ['critic'],
      ['writer'],
    ]
  )
})

test('rejects circular dependencies', () => {
  assert.throws(() => validateTaskGraph([
    task('a', ['b']),
    task('b', ['a']),
  ]), /dependency_cycle/)
})

test('rejects self dependencies', () => {
  assert.throws(() => validateTaskGraph([
    task('a', ['a']),
  ]), /dependency_cycle/)
})

test('rejects missing dependencies', () => {
  assert.throws(() => validateTaskGraph([
    task('marketing', ['missing']),
  ]), /missing_dependency/)
})

test('rejects duplicate task identifiers', () => {
  assert.throws(() => validateTaskGraph([
    task('research'),
    task('research'),
  ]), /duplicate_task_id/)
})

test('prioritizes urgent tasks', () => {
  const layers = executionLayers([
    task('normal', [], 5),
    task('urgent', [], 10),
    task('low', [], 1),
  ])

  assert.deepEqual(
    layers[0].map(t => t.id),
    ['urgent', 'normal', 'low']
  )
})

test('rejects invalid task priorities', () => {
  assert.throws(() => validateTaskGraph([
    task('invalid', [], 11),
  ]), /invalid_priority/)
})

test('enforces graph size limits', () => {
  assert.throws(
    () => validateTaskGraph([]),
    /invalid_task_count/
  )

  assert.throws(
    () => validateTaskGraph(
      Array.from({ length: 101 }, (_, i) =>
        task(String(i))
      )
    ),
    /invalid_task_count/
  )
})

test('applies exponential retry backoff', () => {
  assert.equal(retryDelay(1), 1000)
  assert.equal(retryDelay(2), 2000)
  assert.equal(retryDelay(3), 4000)
  assert.equal(retryDelay(4), 8000)
})

test('caps retry delay at five minutes', () => {
  assert.equal(retryDelay(100), 300000)
})

test('rejects invalid retry attempts', () => {
  assert.throws(() => retryDelay(0), /invalid_attempt/)
  assert.throws(() => retryDelay(-1), /invalid_attempt/)
  assert.throws(() => retryDelay(1.5), /invalid_attempt/)
})
