import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {audit,requireAccess,scope,type Store,type SQL} from './db.ts'
import {authenticate,membership,hasRecentStepUp} from './accounts.ts'
import {externalJson} from './batch8-http.ts'
import {effectivePlan,planLimits,usageMonth,productionManager} from './production-usage.ts'

const paid=z.enum(['starter','professional','enterprise'])
const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('overview')}).strict(),
 z.object({op:z.literal('checkout'),plan:paid}).strict(),
 z.object({op:z.literal('portal')}).strict(),
 z.object({op:z.literal('reconcile')}).strict(),
])
export type BillingConfig={key:string;secret:string;prices:Partial<Record<z.infer<typeof paid>,string>>;origin:string}
export function billingConfig(origin:string,env=process.env):BillingConfig|null{
 if(!env.NEXUS_STRIPE_TEST_KEY&&!env.NEXUS_STRIPE_WEBHOOK_SECRET)return null
 const key=env.NEXUS_STRIPE_TEST_KEY||'',secret=env.NEXUS_STRIPE_WEBHOOK_SECRET||''
 requireAccess(/^(sk|rk)_test_[A-Za-z0-9]{8,}$/.test(key)&&/^whsec_[A-Za-z0-9]{8,}$/.test(secret),'stripe_test_configuration',503)
 const prices:BillingConfig['prices']={}
 for(const p of paid.options){const price=env['NEXUS_STRIPE_PRICE_'+p.toUpperCase()];if(price){requireAccess(/^price_[A-Za-z0-9]+$/.test(price),'stripe_price_configuration',503);prices[p]=price}}
 requireAccess(new Set(Object.values(prices)).size===Object.values(prices).length,'stripe_price_duplicate',503)
 return {key,secret,prices,origin}
}
export function verifyStripeEvent(raw:Buffer,signature:string,secret:string,now:number){
 requireAccess(raw.length<=524288&&signature.length<=4096,'stripe_webhook_limit',413)
 const fields=signature.split(','),ticks=fields.filter(v=>v.startsWith('t='))
 requireAccess(ticks.length===1,'stripe_timestamp',401)
 const t=ticks[0].slice(2)
 requireAccess(/^\d{10}$/.test(t)&&Math.abs(now-Number(t)*1000)<=300000,'stripe_timestamp',401)
 const expected=createHmac('sha256',secret).update(t+'.').update(raw).digest()
 requireAccess(fields.some(v=>/^v1=[a-f0-9]{64}$/.test(v)&&timingSafeEqual(Buffer.from(v.slice(3),'hex'),expected)),'stripe_signature',401)
 const body=z.object({id:z.string().regex(/^evt_[A-Za-z0-9_]+$/).max(128),type:z.string().max(100),livemode:z.literal(false),data:z.object({object:z.record(z.string(),z.unknown())})}).safeParse(JSON.parse(raw.toString()))
 requireAccess(body.success,'stripe_event_invalid',400);return body.data
}
type StripeRequest=(path:string,method:'GET'|'POST',fields?:Record<string,string>,idempotency?:string)=>Promise<any>
export function stripeTransport(config:BillingConfig):StripeRequest{
 requireAccess(/^(sk|rk)_test_[A-Za-z0-9]{8,}$/.test(config.key),'stripe_test_only')
 return (path,method,fields,idempotency)=>externalJson('https://api.stripe.com/v1/'+path,'api.stripe.com',method,config.key,fields?new URLSearchParams(fields).toString():undefined,undefined,{'content-type':'application/x-www-form-urlencoded','stripe-version':'2025-06-30.basil',...(idempotency?{'idempotency-key':idempotency}:{})})
}
function stripeId(value:unknown,prefix:string){requireAccess(typeof value==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_]{1,128}$').test(value),'stripe_id_invalid',502);return value}
function stripeUrl(value:unknown,hostname:string){
 requireAccess(typeof value==='string'&&value.length<=8192,'stripe_url_invalid',502);const u=new URL(value)
 requireAccess(u.protocol==='https:'&&u.hostname===hostname&&!u.username&&!u.password&&!u.port,'stripe_url_invalid',502);return u.href
}
async function billingManager(q:SQL,cookie:string,uid:number,office:string,now:number,write:boolean){
 const u=await authenticate(q,cookie,now,write);requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
 requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required')
 if(write)requireAccess(hasRecentStepUp(u,now),'reauth')
}
export function createBilling(db:Store,config:BillingConfig|null,request:StripeRequest|undefined=config?stripeTransport(config):undefined){
 return async(cookie:string,uid:number,office:string,now:number,input:unknown):Promise<any>=>{
  const parsed=command.safeParse(input);requireAccess(parsed.success,'invalid',400);const c=parsed.data
  if(c.op==='overview')return db.tx(async q=>{
   await billingManager(q,cookie,uid,office,now,false)
   const [account]=await q('SELECT * FROM nexus_billing_accounts WHERE office=$1',[office])
   const usage=await q('SELECT kind,units FROM nexus_plan_usage WHERE office=$1 AND month_start=$2',[office,usageMonth(now)])
   const [tokens]=await q('SELECT count(*)::int AS responses,count(*) FILTER (WHERE input_tokens IS NOT NULL AND output_tokens IS NOT NULL)::int AS measured,coalesce(sum(input_tokens+output_tokens),0)::text AS tokens FROM nexus_cost_usage WHERE office=$1 AND created_at >= $2',[office,usageMonth(now)])
   const invoices=await q('SELECT id,currency,amount_due,amount_paid,status,updated_at FROM nexus_billing_invoices WHERE office=$1 ORDER BY updated_at DESC LIMIT 100',[office])
   const [checkout]=await q("SELECT id,state FROM nexus_billing_checkouts WHERE office=$1 AND state IN ('creating','open','unknown')",[office])
   const plan=effectivePlan(account,now)
   return {configured:!!config,plans:Object.keys(config?.prices||{}),plan,status:account?.status||'unconfigured',enforced:!!account||process.env.NEXUS_BILLING_ENFORCE==='1',periodEnd:account?.period_end||null,usage,limits:planLimits[plan],tokens,invoices,checkout,portal:!!account?.customer_id,testMode:true}
  })
  requireAccess(config&&request,'billing_not_configured',503)
  const prepared=await db.tx(async q=>{
   await billingManager(q,cookie,uid,office,now,true)
   await q("INSERT INTO nexus_billing_accounts(office,owner_uid,updated_at) VALUES($1,$2,$3) ON CONFLICT(office) DO NOTHING",[office,uid,now])
   const [a]=await q('SELECT * FROM nexus_billing_accounts WHERE office=$1 FOR UPDATE',[office])
   if(c.op==='portal'){requireAccess(a.customer_id,'billing_customer_missing',409);return {customer:a.customer_id}}
   if(c.op==='reconcile'){
    const [checkout]=await q("SELECT * FROM nexus_billing_checkouts WHERE office=$1 AND state IN ('creating','open','unknown') FOR UPDATE",[office])
    requireAccess(checkout&&checkout.session_id,'checkout_requires_operator_reconciliation',409)
    return {checkout}
   }
   requireAccess(!a.subscription_id||['canceled','incomplete_expired'].includes(a.status),'subscription_exists_use_portal',409)
   const price=config.prices[c.plan];requireAccess(price,'plan_unavailable',409)
   const id=randomUUID()
   await q("INSERT INTO nexus_billing_checkouts(id,office,owner_uid,plan,price_id,state,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'creating',$6,$6)",[id,office,uid,c.plan,price,now])
   await audit(q,uid,'billing.checkout_requested',true,office)
   return {id,price,customer:a.customer_id}
  })
  if(c.op==='portal'){
   const result=await request('billing_portal/sessions','POST',{customer:stripeId(prepared.customer,'cus_'),return_url:config.origin+'/'})
   return {url:stripeUrl(result.url,'billing.stripe.com'),testMode:true}
  }
  if(c.op==='reconcile'){
   const checkout=prepared.checkout!
   const result=await request('checkout/sessions/'+stripeId(checkout.session_id,'cs_test_'),'GET')
   requireAccess(result.livemode===false&&result.client_reference_id===checkout.id,'stripe_session_mismatch',502)
   if(result.status==='expired')await db.tx(async q=>{await productionManager(q,office,uid);await q("UPDATE nexus_billing_checkouts SET state='expired',updated_at=$1 WHERE id=$2 AND office=$3 AND state IN ('open','unknown')",[Date.now(),checkout.id,office])})
   return {status:result.status,awaitingWebhook:result.status==='complete',testMode:true}
  }
  const id=prepared.id!
  try{
   const metadata={office,checkout:id,owner:String(uid)}
   const fields:Record<string,string>={mode:'subscription','line_items[0][price]':prepared.price!,'line_items[0][quantity]':'1',client_reference_id:id,success_url:config.origin+'/',cancel_url:config.origin+'/'}
   for(const [k,v] of Object.entries(metadata)){fields['metadata['+k+']']=v;fields['subscription_data[metadata]['+k+']']=v}
   if(prepared.customer)fields.customer=stripeId(prepared.customer,'cus_')
   const result=await request('checkout/sessions','POST',fields,'nexus-checkout-'+id)
   requireAccess(result.livemode===false&&result.client_reference_id===id,'stripe_session_mismatch',502)
   const sessionId=stripeId(result.id,'cs_test_'),url=stripeUrl(result.url,'checkout.stripe.com')
   await db.tx(async q=>{await productionManager(q,office,uid);await q("UPDATE nexus_billing_checkouts SET session_id=$1,state='open',updated_at=$2 WHERE id=$3 AND office=$4 AND state='creating'",[sessionId,Date.now(),id,office])})
   return {url,testMode:true}
  }catch{
   await db.tx(async q=>{await productionManager(q,office,uid);await q("UPDATE nexus_billing_checkouts SET state='unknown',updated_at=$1 WHERE id=$2 AND state='creating'",[Date.now(),id])}).catch(()=>{})
   throw new (await import('./db.ts')).Problem(502,'checkout_uncertain_reconcile_before_retry')
  }
 }
}
/** Verified test webhook. Re-fetch current Stripe subscription to avoid stale event ordering.
 * Never trust a client claim of payment or plan. Only stored checkout IDs and configured price IDs authorize state.
 */
export async function billingWebhook(db:Store,config:BillingConfig,raw:Buffer,signature:string,now:number,request:StripeRequest=stripeTransport(config)){
 const event=verifyStripeEvent(raw,signature,config.secret,now),obj:any=event.data.object
 const invoice=event.type==='invoice.paid'||event.type==='invoice.payment_failed'||event.type==='invoice.finalized'
 const checkoutEvent=event.type==='checkout.session.completed'||event.type==='checkout.session.expired'
 const subscriptionEvent=['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','customer.subscription.paused','customer.subscription.resumed'].includes(event.type)
 if(!invoice&&!checkoutEvent&&!subscriptionEvent)return {ignored:true}
 const metadata=checkoutEvent?obj.metadata:invoice?obj.parent?.subscription_details?.metadata||obj.subscription_details?.metadata:obj.metadata
 const m=z.object({office:z.string().regex(/^[a-z0-9-]{1,24}$/),checkout:z.uuid(),owner:z.string().regex(/^\d{1,10}$/)}).safeParse(metadata)
 if(!m.success)return {ignored:true}
 const {office,checkout,owner}=m.data
 // Resolve a current tenant manager (the original checkout owner may have left).
 const permitted=await db.tx(async q=>{
  await productionManager(q,office)
  const [intent]=await q('SELECT * FROM nexus_billing_checkouts WHERE id=$1 AND office=$2 AND owner_uid=$3',[checkout,office,Number(owner)])
  requireAccess(intent,'stripe_checkout_unknown',404)
  const [seen]=await q('SELECT id FROM nexus_billing_events WHERE office=$1 AND id=$2',[office,event.id])
  return {intent,seen:!!seen}
 })
 if(permitted.seen)return {duplicate:true}
 if(event.type==='checkout.session.expired'){
  requireAccess(obj.id===permitted.intent.session_id||!permitted.intent.session_id,'stripe_session_mismatch')
  return db.tx(async q=>{await productionManager(q,office);const rows=await q('INSERT INTO nexus_billing_events(id,office,event_type,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',[event.id,office,event.type,now]);if(rows.length)await q("UPDATE nexus_billing_checkouts SET state='expired',updated_at=$1 WHERE id=$2 AND office=$3 AND state<>'completed'",[now,checkout,office]);return {duplicate:!rows.length}})
 }
 const subscriptionId=stripeId(checkoutEvent?obj.subscription:invoice?obj.parent?.subscription_details?.subscription||obj.subscription:obj.id,'sub_')
 return db.tx(async q=>{
  await productionManager(q,office)
  const [account]=await q('SELECT * FROM nexus_billing_accounts WHERE office=$1 FOR UPDATE',[office]);requireAccess(account,'billing_account_unknown')
  const [intent]=await q('SELECT * FROM nexus_billing_checkouts WHERE id=$1 AND office=$2 FOR UPDATE',[checkout,office])
  requireAccess(intent&&intent.state!=='expired'&&(!checkoutEvent||obj.id===intent.session_id||!intent.session_id),'stripe_checkout_mismatch')
  const rows=await q('INSERT INTO nexus_billing_events(id,office,event_type,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',[event.id,office,event.type,now]);if(!rows.length)return {duplicate:true}
  const sub=await request('subscriptions/'+subscriptionId,'GET')
  requireAccess(sub.livemode===false&&sub.id===subscriptionId&&sub.metadata?.checkout===checkout&&sub.metadata?.office===office&&sub.metadata?.owner===owner,'stripe_subscription_mismatch')
  const customer=stripeId(sub.customer,'cus_')
  // Ignore old, unrelated subscription events after a tenant has switched to another subscription.
  if(account.subscription_id&&account.subscription_id!==subscriptionId&&!(intent.state!=='completed'&&['canceled','incomplete_expired'].includes(account.status)))return {ignored:true}
  requireAccess(!account.customer_id||account.customer_id===customer,'stripe_customer_mismatch')
  const items=sub.items?.data
  requireAccess(Array.isArray(items)&&items.length===1&&items[0].quantity===1,'stripe_subscription_items')
  const plan=paid.options.find(p=>config.prices[p]===items[0].price?.id)
  requireAccess(plan,'stripe_price_unknown')
  const currencyStatus=z.enum(['active','trialing','past_due','unpaid','canceled','incomplete','incomplete_expired','paused']).safeParse(sub.status)
  requireAccess(currencyStatus.success,'stripe_subscription_status')
  const end=Number(items[0].current_period_end||sub.current_period_end)*1000
  requireAccess(Number.isSafeInteger(end)&&end>0,'stripe_period_invalid')
  await q('UPDATE nexus_billing_accounts SET customer_id=$1,subscription_id=$2,plan=$3,status=$4,period_end=$5,updated_at=$6 WHERE office=$7',[customer,subscriptionId,plan,sub.status,end,now,office])
  await q("UPDATE nexus_billing_checkouts SET state='completed',updated_at=$1 WHERE id=$2 AND office=$3",[now,checkout,office])
  if(invoice){
   const actual=await request('invoices/'+stripeId(obj.id,'in_'),'GET')
   requireAccess(actual.livemode===false&&actual.customer===customer&&(actual.parent?.subscription_details?.subscription||actual.subscription)===subscriptionId,'stripe_invoice_mismatch')
   requireAccess(/^[a-z]{3}$/.test(actual.currency)&&Number.isSafeInteger(actual.amount_due)&&actual.amount_due>=0&&Number.isSafeInteger(actual.amount_paid)&&actual.amount_paid>=0&&['draft','open','paid','uncollectible','void'].includes(actual.status),'stripe_invoice_invalid')
   await q('INSERT INTO nexus_billing_invoices(id,office,currency,amount_due,amount_paid,status,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET amount_due=EXCLUDED.amount_due,amount_paid=EXCLUDED.amount_paid,status=EXCLUDED.status,updated_at=EXCLUDED.updated_at WHERE nexus_billing_invoices.office=EXCLUDED.office',[actual.id,office,actual.currency,actual.amount_due,actual.amount_paid,actual.status,now])
  }
  await audit(q,Number(account.owner_uid),'billing.webhook_verified',true,office)
  return {accepted:true,testMode:true}
 })
}
