import {requireAccess,scope,type SQL,type Store} from './db.ts'
export const planLimits={
 free:{model:30,connector:10,voice:30,delegation:5,mcp:10},
 starter:{model:500,connector:200,voice:500,delegation:100,mcp:200},
 professional:{model:5000,connector:2000,voice:5000,delegation:1000,mcp:2000},
 enterprise:{model:25000,connector:10000,voice:25000,delegation:5000,mcp:10000}
} as const
export type Plan=keyof typeof planLimits
export type Meter=keyof typeof planLimits.free
export const usageMonth=(now:number)=>{const d=new Date(now);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)}
export function effectivePlan(row:any,now:number):Plan{
 return row&&['active','trialing'].includes(row.status)&&Number(row.period_end)>now&&Object.hasOwn(planLimits,row.plan)?row.plan:'free'
}
export async function productionManager(q:SQL,office:string,uid?:number){
 const [m]=await q("SELECT m.uid FROM members m JOIN people p ON p.id=m.uid WHERE m.office=$1 AND m.active AND m.role='manager' AND NOT p.disabled AND ($2::integer IS NULL OR m.uid=$2) ORDER BY m.uid LIMIT 1 FOR SHARE OF m,p",[office,uid||null])
 requireAccess(m,'manager_required');await scope(q,Number(m.uid),office);return Number(m.uid)
}
/** Meter reservations are durable attempted operations, not fabricated successes or invoice line items.
 * With enforcement disabled, unprovisioned legacy tenants retain existing behavior.
 */
export async function meterOperation(q:SQL,office:string,kind:Meter,now:number,units=1){
 requireAccess(Number.isSafeInteger(units)&&units>0&&units<=100,'invalid_meter',400)
 const [account]=await q('SELECT * FROM nexus_billing_accounts WHERE office=$1 FOR UPDATE',[office])
 const limit=account||process.env.NEXUS_BILLING_ENFORCE==='1'?planLimits[effectivePlan(account,now)][kind]:2147483647
 requireAccess(units<=limit,'plan_limit_exceeded',429)
 const rows=await q(`INSERT INTO nexus_plan_usage(office,month_start,kind,units) VALUES($1,$2,$3,$4)
 ON CONFLICT(office,month_start,kind) DO UPDATE SET units=nexus_plan_usage.units+EXCLUDED.units
 WHERE nexus_plan_usage.units<=$5-EXCLUDED.units RETURNING units`,[office,usageMonth(now),kind,units,limit])
 requireAccess(rows.length===1,'plan_limit_exceeded',429)
}
export async function meterForOffice(db:Store,office:string,kind:Meter,now:number,units=1){return db.tx(async q=>{await productionManager(q,office);await meterOperation(q,office,kind,now,units)})}
