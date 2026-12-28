import {meterOperation} from './production-usage.ts'
import { randomUUID } from 'node:crypto'
import { requireAccess, scope, type SQL, type Store } from './db.ts'
import type { AIConfig, ProviderUsage } from './ai.ts'

export const monthStart = (now: number) => {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}

export type AgentRuntimeProfile = {
  id: string
  instructions: string
  knowledgeSources: string[]
  usageLimit: number
  costLimitUsd: number
}

export async function reserveAgentUsage(
  db: Store,
  office: string,
  profile: AgentRuntimeProfile,
  settings: AIConfig,
  inputCharacters: number,
  now: number,
) {
  const priced=Number.isFinite(settings.inputPricePerMillion)&&Number.isFinite(settings.outputPricePerMillion)
  requireAccess(priced,'agent_pricing_unavailable',503)
  const estimate=(3*Math.ceil(inputCharacters)*settings.inputPricePerMillion!+3*1200*settings.outputPricePerMillion!)/1_000_000
  requireAccess(
    Number.isFinite(estimate) && estimate >= 0 &&
    Number.isSafeInteger(profile.usageLimit) &&
    profile.usageLimit >= 1 &&
    Number.isFinite(profile.costLimitUsd) &&
    profile.costLimitUsd >= 0 &&
    Number(estimate.toFixed(8)) <=
      Number(profile.costLimitUsd.toFixed(2)),
    'agent_limit_exceeded', 429
  )
  const month=monthStart(now)
  const reserved=await db.tx(async q=>{
    await managerScope(q,office)
    return q(
      `INSERT INTO nexus_agent_usage(office,agent_id,month_start,calls,reserved_usd,cost_usd,updated_at)
       VALUES($1,$2,$3,1,$4,0,$5)
       ON CONFLICT(office,agent_id,month_start) DO UPDATE SET
         calls=nexus_agent_usage.calls+1,
         reserved_usd=nexus_agent_usage.reserved_usd+EXCLUDED.reserved_usd,
         updated_at=EXCLUDED.updated_at
       WHERE nexus_agent_usage.calls < $6
         AND nexus_agent_usage.reserved_usd+nexus_agent_usage.cost_usd+EXCLUDED.reserved_usd <= $7
       RETURNING calls`,
      [office,profile.id,month,estimate.toFixed(8),now,profile.usageLimit,profile.costLimitUsd.toFixed(2)],
    )
  })
  requireAccess(reserved.length===1,'agent_limit_exceeded',429)
  return {month,estimate}
}

export async function settleAgentUsage(
  db: Store,
  office: string,
  profileId: string,
  reservation: {month:number;estimate:number},
  actualCost: number|null,
  now: number,
) {
  if(actualCost===null)return
  await db.tx(async q=>{
    await managerScope(q,office)
    const changed=await q(
      `UPDATE nexus_agent_usage SET reserved_usd=greatest(0,reserved_usd-$1),
         cost_usd=cost_usd+$2,updated_at=$3
       WHERE office=$4 AND agent_id=$5 AND month_start=$6 AND reserved_usd >= $1
       RETURNING calls`,
      [reservation.estimate.toFixed(8),actualCost.toFixed(8),now,office,profileId,reservation.month],
    )
    requireAccess(changed.length===1,'agent_usage_reservation',409)
  })
}

async function managerScope(q: SQL, office: string) {
  const [manager] = await q(
    "SELECT m.uid FROM members m JOIN people p ON p.id=m.uid WHERE m.office=$1 AND m.role='manager' AND m.active AND NOT p.disabled ORDER BY m.uid LIMIT 1",
    [office],
  )
  requireAccess(manager, 'manager_required')
  await scope(q, manager.uid, office)
}

export async function routeModelAndReserve(
  db: Store,
  office: string,
  configured: AIConfig,
  inputCharacters: number,
  now: number,
) {
  const candidates = [configured, ...(configured.fallbackProviders || [])]
  const estimatedCost = (settings: AIConfig) =>
    Number.isFinite(settings.inputPricePerMillion) && Number.isFinite(settings.outputPricePerMillion)
      ? (3 * Math.ceil(inputCharacters) * settings.inputPricePerMillion! +
          3 * 1200 * settings.outputPricePerMillion!) / 1_000_000
      : null
  return db.tx(async (q) => {
    await managerScope(q, office)
    await meterOperation(q,office,'model',now)
    const [budget] = await q('SELECT monthly_limit_usd FROM nexus_tenant_budgets WHERE office=$1 FOR UPDATE', [office])
    const ranked = candidates
      .map((settings,index)=>({settings,index,cost:estimatedCost(settings)}))
      .filter((candidate)=>candidate.cost!==null)
      .sort((a,b)=>a.cost!-b.cost!||a.index-b.index)
    if (!budget) return { settings: ranked[0]?.settings || configured, reservationId: null as string | null }
    requireAccess(ranked.length > 0, 'budget_pricing_unavailable', 503)
    const month = monthStart(now)
    const [usage] = await q(
      `SELECT coalesce(sum(cost_usd::numeric),0)::numeric AS amount,
              count(*) FILTER(WHERE cost_usd IS NULL)::integer AS unknown
       FROM nexus_cost_usage WHERE office=$1 AND created_at >= $2`,
      [office, month],
    )
    requireAccess(Number(usage.unknown) === 0, 'tenant_usage_unknown', 409)
    const [held] = await q(
      `SELECT coalesce(sum(estimated_cost_usd),0)::numeric AS amount FROM nexus_cost_reservations
       WHERE office=$1 AND month_start=$2 AND status IN ('reserved','unknown')`,
      [office, month],
    )
    const selected = ranked.find((candidate)=>
      Number(usage.amount)+Number(held.amount)+candidate.cost!<=Number(budget.monthly_limit_usd),
    )
    requireAccess(selected,'tenant_budget_exceeded',429)
    const chosen=selected.settings
    const estimated=selected.cost!
    const id = randomUUID()
    await q(
      `INSERT INTO nexus_cost_reservations(id,office,model,month_start,estimated_cost_usd,status,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,'reserved',$6,$6)`,
      [id, office, chosen.model, month, estimated.toFixed(8), now],
    )
    return {settings:chosen,reservationId:id}
  })
}

export async function recordModelUsage(
  db: Store,
  office: string,
  provider: string,
  model: string,
  settings: AIConfig,
  usage: ProviderUsage,
  reservationId: string | null,
  now: number,
) {
  const hasPrices = Number.isFinite(settings.inputPricePerMillion) && Number.isFinite(settings.outputPricePerMillion)
  const cost = hasPrices && usage.inputTokens !== null && usage.outputTokens !== null
    ? ((usage.inputTokens * settings.inputPricePerMillion! + usage.outputTokens * settings.outputPricePerMillion!) / 1_000_000).toFixed(8)
    : null
  await db.tx(async (q) => {
    await managerScope(q, office)
    if (reservationId) {
      const [reservation] = await q(
        "SELECT id FROM nexus_cost_reservations WHERE id=$1 AND office=$2 AND status='reserved' FOR UPDATE",
        [reservationId, office],
      )
      requireAccess(reservation, 'cost_reservation', 409)
    }
    await q(
      `INSERT INTO nexus_cost_usage(id,office,provider,model,input_tokens,output_tokens,cost_usd,latency_ms,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [randomUUID(), office, provider, model, usage.inputTokens, usage.outputTokens, cost, usage.latencyMs, now],
    )
    if (reservationId) {
      await q(
        `UPDATE nexus_cost_reservations SET status=$1,updated_at=$2 WHERE id=$3 AND office=$4`,
        [cost === null ? 'unknown' : 'settled', now, reservationId, office],
      )
    }
  })
}

export async function releaseModelBudget(db: Store, office: string, reservationId: string, now: number) {
  await db.tx(async (q) => {
    await managerScope(q, office)
    await q(
      "UPDATE nexus_cost_reservations SET status='released',updated_at=$1 WHERE id=$2 AND office=$3 AND status='reserved'",
      [now, reservationId, office],
    )
  })
}
