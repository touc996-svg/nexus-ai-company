import {creativeStudio,ffmpegRunner} from './backend/creative-studio.ts'
import {synapse} from './backend/synapse.ts'
import {industryWorkforce} from './backend/industry-workforce.ts'
import {industryOperations,publicIndustry} from './backend/industry-operations.ts'
import {attachGeminiLive,geminiLiveSettings} from './backend/gemini-live.ts'
import {createVoicePreview} from './backend/voice-preview.ts'
import {readLocalConfig} from './backend/local-config.ts'
import {computationApi} from './backend/computation-api.ts'
import {contactAuth,contactAuthInput,normalizeAddress} from './backend/contact-auth.ts'
import {omega} from './backend/omega.ts'
import {billingConfig,createBilling,billingWebhook} from './backend/billing.ts'
import {beginConnectorOAuth,finishConnectorOAuth} from './backend/connector-oauth.ts'
import {collaborationApi} from './backend/production-collaboration.ts'
import {voiceActions,voiceTts,kokoroSettings} from './backend/production-voice.ts'
import { voiceConversation } from './backend/batch8-voice.ts'
import { createBatch8, runBatch8Worker, a2aCard, a2aRpc, connectorWebhook } from './backend/batch8.ts'
import { createMcpService } from './backend/mcp.ts'
import { createHttpMetrics } from './backend/http-metrics.ts'
import { attachStreamingAsr } from './backend/streaming-asr.ts'
import { market } from './backend/market.ts'
import { directory } from './backend/directory.ts'
import { emailStatus } from './backend/email-status.ts'
import { assistant } from './backend/ai.ts'
import { platform } from './backend/platform.ts'
import { deliverBatch,runReminders,authDeliveryEnabled,type Sender } from './backend/delivery.ts'
import { voiceWebhook } from './backend/voice.ts'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { Problem, openStore, audit, requireAccess } from './backend/db.ts'
import { config } from './backend/config.ts'
import { accountInput, accounts, lifetime, rememberedLifetime } from './backend/accounts.ts'
import { envelope, hub } from './backend/hub.ts'
import { loadKey, limiter, vault, digest } from './backend/security.ts'
import { singleSignOn } from './backend/identity.ts'
import { intelligence } from './backend/intelligence.ts'
import { marketing } from './backend/marketing.ts'
import { crm } from './backend/crm.ts'
import { enterprise } from './backend/enterprise.ts'
import { passkeys, passkeyLogin } from './backend/passkeys.ts'
import { learning as learningApi } from './backend/learning.ts'
import { automation as automationApi, runDueWorkflows } from './backend/automation.ts'
import { streamTelemetry } from './backend/telemetry-stream.ts'
import { exportTelemetry, otelExporterConfig } from './backend/otel.ts'

const files: Record<string, string> = {
  '/': 'text/html',
  '/sw.js':'text/javascript',
  '/gemini-pcm-worklet.js':'text/javascript',
  '/manifest.webmanifest':'application/manifest+json',
  '/icon-192.png':'image/png',
  '/icon-512.png':'image/png',
  '/offline.html':'text/html',
  '/main.js': 'text/javascript',
  '/globals.css': 'text/css',
  '/favicon.svg': 'image/svg+xml',
  '/garage.png': 'image/png',
  '/Inter.woff2': 'font/woff2',
  '/inter-license.txt': 'text/plain',
}
export async function application(settings = config(), clock = Date.now, authSender?:Sender) {
  const { origin, secure } = settings
  const host = new URL(origin).host
  const box = vault(loadKey(settings.dir, settings.key))
  const db = await openStore(settings.db, settings.dir,false,box)
  try {
    await db.tx(async (q) => {
      await q('INSERT INTO key_check VALUES(true,$1) ON CONFLICT DO NOTHING', [
        box.seal('config', 'nexus'),
      ])
      const [row] = await q('SELECT sentinel FROM key_check WHERE id')
      requireAccess(box.open('config', row.sentinel) === 'nexus', 'wrong_key')
    })
  } catch {
    await db.close()
    throw Error('Check database migration and NEXUS_KEY before opening this workspace')
  }
  const account = accounts(db, box)
  const contactAccount=contactAuth(db,box,settings.delivery,authSender)
  const rate = limiter(settings.redis)
  const ask = assistant(db,box,settings.ai)
  const missions = intelligence(db,box,settings.ai)
  const crmApi = crm(db,box)
  const marketingApi = marketing(db,box,settings.ai,clock)
  const mcpApi = createMcpService(db,box)
  const industryApi=industryOperations(db,box)
  const workforceApi=industryWorkforce(db,box,settings.ai)
  const studio=creativeStudio(db,box,ffmpegRunner(settings.media?.ffmpegPath||'ffmpeg'))
  const synapseApi=synapse(db,box,settings.ai)
  const omegaApi=omega(db,box,settings.ai)
  const computeApi=computationApi(db,settings.ai)
  const voicePreview=createVoicePreview(db,box,settings.ai)
  const batch8Api=createBatch8(db,box,settings.ai,origin)
  const billingSettings=billingConfig(origin),billingApi=createBilling(db,billingSettings),collaboration=collaborationApi(db,box),voiceAction=voiceActions(db,box),ttsSettings=kokoroSettings()
  const enterpriseApi = enterprise(db,box,settings.visionModel,fetch,settings.media)
  const passkeyApi = passkeys(db,origin)
  const discoverablePasskey = passkeyLogin(db,origin)
  const learningService = learningApi(db,box,settings.ai)
  const automationService = automationApi(db,box,settings.ai)
  const otel = otelExporterConfig()
  const marketApi = market(db,box)
  const manage = platform(db,box,settings.delivery,settings.integrations)
  let working:Promise<unknown>|undefined
  const worker=settings.workers?setInterval(()=>{if(!working)working=(async()=>{
    try{await runDueWorkflows(db,clock())}catch{console.error('nexus.automation_worker_failed')}
    try{await runReminders(db,box);await deliverBatch(db,box,settings.delivery)}catch{console.error('nexus.worker_failed')}
    if(otel.endpoint)try{await exportTelemetry(db,otel.endpoint,fetch,clock(),otel.headers)}catch{console.error('nexus.otel_export_failed')}
  })().finally(()=>{working=undefined})},15000):undefined
  worker?.unref()
  let batchWorking:Promise<unknown>|undefined
  const batchWorker=(settings.workers||(process.env.NODE_ENV!=='test'&&process.env.NEXUS_AGENT_WORKER==='on'))?setInterval(()=>{if(!batchWorking)batchWorking=runBatch8Worker(db,box,settings.ai,clock(),origin).catch(()=>console.error('nexus.batch8_worker_failed')).finally(()=>{batchWorking=undefined})},3000):undefined
  batchWorker?.unref()
  const sso = settings.sso ? singleSignOn(db, box, origin, settings.sso) : null
  const js = (
    await build({
      entryPoints: ['app/main.tsx'],
      bundle: true,
      write: false,
      minify: true,
      platform: 'browser',
    })
  ).outputFiles[0].contents
  const prefix = secure ? '__Host-nexus' : 'nexusLocal'
  const metrics = createHttpMetrics()
  const server = createServer(async (req, res) => {
    const requestStarted = performance.now()
    if (req.url !== "/internal/metrics") res.once("finish", () => metrics.observe(res.statusCode, (performance.now() - requestStarted) / 1000))
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; media-src 'self' blob:; base-uri 'none'; form-action 'self'",
    )
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    const now = clock()
    function send(result: object, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result))
    }
    function getCookie(name: string) {
      return (
        (req.headers.cookie || '')
          .split(';')
          .map((x) => x.trim())
          .find((x) => x.startsWith(name + '='))
          ?.slice(name.length + 1) || ''
      )
    }
    const cookie = getCookie(prefix)
    function putCookie(value: string, flow = false, remember = false) {
      const attr =
        (flow ? 'Flow' : '') +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (value ? (flow ? 300 : (remember ? rememberedLifetime : lifetime) / 1000) : 0) +
        (secure ? '; Secure' : '')
      res.appendHeader('Set-Cookie', prefix + attr)
    }
    const uid = Number(req.headers['x-nexus-account'])
    const office = String(req.headers['x-nexus-office'] || '')
    const ip = req.socket.remoteAddress || 'local'
    let event = ''
    if(process.env.NEXUS_LOG_EVENTS==='1'){
      const started=performance.now()
      res.once('finish',()=>console.log(JSON.stringify({
        event:'http',status:res.statusCode,elapsed_ms:Math.round(performance.now()-started)
      })))
    }
    try {
      if (req.method === 'GET' && req.url === '/internal/metrics') {
        // Direct loopback only; reverse proxy must explicitly block this path.
        const peer = req.socket.remoteAddress
        if (process.env.NEXUS_METRICS !== '1' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer || '') || req.headers['x-forwarded-for'] || req.headers.forwarded) return send({error:'not_found'},404)
        res.writeHead(200, {'Content-Type':'text/plain; version=0.0.4; charset=utf-8'})
        return res.end(metrics.render())
      }
      if(req.method==='GET'&&req.url==='/health/live')return send({ok:true})
      if(req.method==='GET'&&req.url==='/health/ready'){await db.tx(q=>q('SELECT id FROM organizations LIMIT 1'));return send({ok:true})}
      requireAccess(req.headers.host === host)
      const url = new URL(req.url || '/', origin)
      requireAccess(url.origin === origin)
      const path = url.pathname
      if(path==='/hooks/stripe/billing'&&req.method==='POST'){
        await rate.check('stripe-hook:'+ip,120,60)
        requireAccess(billingSettings,'billing_not_configured',503)
        let size=0;const chunks:Buffer[]=[];for await(const part of req){const value=Buffer.from(part);size+=value.length;requireAccess(size<=524288,'limit',413);chunks.push(value)}
        return send(await billingWebhook(db,billingSettings,Buffer.concat(chunks),String(req.headers['stripe-signature']||''),now))
      }
      if(path==='/auth/connector/callback'&&req.method==='GET'){
        await rate.check('connector-oauth:'+ip,20,60)
        requireAccess(cookie,'signin',401)
        await finishConnectorOAuth(db,box,origin,cookie,url.searchParams.get('state')||'',url.searchParams.get('code')||'',now)
        res.writeHead(303,{Location:'/'});return res.end()
      }
      const batchHook=/^\/hooks\/batch8\/([a-z0-9-]{1,24})\/(\d+)\/([0-9a-f-]{36})$/.exec(path)
      if(batchHook&&req.method==='POST'){
        await rate.check('batch8-hook:'+ip,60,60)
        let size=0;const chunks:Buffer[]=[];for await(const part of req){const value=Buffer.from(part);size+=value.length;requireAccess(size<=65536,'limit',413);chunks.push(value)}
        return send(await connectorWebhook(db,box,batchHook[1],Number(batchHook[2]),batchHook[3],Buffer.concat(chunks),req.headers,now))
      }
      if(path==='/.well-known/agent-card.json'&&req.method==='GET'){
        await rate.check('a2a:'+ip,30,60)
        return send(await a2aCard(db,box,String(req.headers.authorization||''),origin,now))
      }
      if(path==='/a2a'&&req.method==='POST'){
        await rate.check('a2a:'+ip,30,60)
        requireAccess(req.headers['content-type']?.split(';')[0]==='application/json','invalid',400)
        let body='';req.setEncoding('utf8');for await(const part of req){body+=part;requireAccess(body.length<=65536,'limit',413)}
        let raw:any;try{raw=JSON.parse(body)}catch{return send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
        const authorization=String(req.headers.authorization||'')
        const reply=await a2aRpc(db,box,authorization,raw,now)
        if(!['message/stream','tasks/resubscribe'].includes(raw?.method)||!reply.result)return send(reply)
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'})
        let closed=false;res.once('close',()=>{closed=true})
        res.write('data: '+JSON.stringify(reply)+'\n\n')
        const taskId=reply.result.id;let last=reply.result.status.state
        try{for(let n=0;n<60&&!closed&&!['completed','failed','canceled'].includes(last);n++){
          await new Promise(resolve=>setTimeout(resolve,1000));if(closed)break
          const next=await a2aRpc(db,box,authorization,{jsonrpc:'2.0',id:raw.id,method:'tasks/get',params:{id:taskId}},Date.now())
          if(next.error){res.write('data: '+JSON.stringify(next)+'\n\n');break}
          const state=next.result.status.state
          if(state!==last){const final=['completed','failed','canceled'].includes(state);for(const artifact of next.result.artifacts||[])res.write('data: '+JSON.stringify({jsonrpc:'2.0',id:raw.id,result:{kind:'artifact-update',taskId,contextId:taskId,artifact,lastChunk:true}})+'\n\n');res.write('data: '+JSON.stringify({jsonrpc:'2.0',id:raw.id,result:{kind:'status-update',taskId,contextId:taskId,status:next.result.status,final}})+'\n\n');last=state}
        }}catch{}finally{if(!closed)res.end()}
        return
      }
      if(req.method==='GET'&&path==='/api/telemetry/stream'){
        event='telemetry_stream'
        await rate.check('telemetry_stream:'+digest(cookie),8,60)
        await streamTelemetry(db,req,res,cookie,url.searchParams.get('office')||'',now,url.searchParams.get('operations')==='1')
        return
      }
      if(req.method==='POST'&&path==='/hooks/resend/status'){
        await rate.check('hook:'+ip,120,60)
        await emailStatus(req,db,settings.delivery.emailSecret,now)
        return send({ok:true})
      }
      if(req.method==='POST'&&['/hooks/twilio/voice','/hooks/twilio/status','/hooks/twilio/sms'].includes(path)){
        await rate.check('hook:'+ip,120,60)
        const xml=await voiceWebhook(req,url.href,db,box,settings.delivery,settings.ai,settings.voiceOffice,now)
        res.writeHead(200,{'Content-Type':'text/xml'});res.end(xml);return
      }
      if(req.method==='GET'&&path==='/api/industry/public'){
        await rate.check('industry-public:'+ip,60,60)
        return send(await publicIndustry(db,url.searchParams.get('office')||''))
      }
      if(req.method==='GET'&&path==='/business-site'){
        res.writeHead(200,{'Content-Type':'text/html'});return res.end(readFileSync('public/index.html'))
      }
      if (req.method === 'GET' && Object.hasOwn(files, path)) {
        const bytes =
          path === '/main.js'
            ? js
            : readFileSync(
                path === '/globals.css'
                  ? 'app/globals.css'
                  : path === '/'
                    ? 'public/index.html'
                    : 'public' + path,
              )
        res.writeHead(200, { 'Content-Type': files[path] })
        res.end(bytes)
        return
      }
      if (req.method === 'GET' && sso && (path === '/auth/sso' || path === '/auth/callback')) {
        event = 'sso'
        await rate.check('sso:' + ip, 60, 60)
        if (path === '/auth/sso') {
          const flow = await sso.begin(now)
          putCookie(flow.id, true)
          res.writeHead(303, { Location: flow.url })
        } else {
          const value = await sso.complete(now, getCookie(prefix + 'Flow'), cookie, url)
          putCookie('', true)
          putCookie(value)
          res.writeHead(303, { Location: '/' })
        }
        res.end()
        return
      }
      if (!['/api/session', '/api/hub', '/api/account','/api/contact-auth','/api/assistant','/api/platform','/api/intelligence','/api/enterprise','/api/passkey','/api/learning','/api/automation','/api/market','/api/crm','/api/marketing','/api/mcp','/api/batch8','/api/voice/chat','/api/voice/preview','/api/voice/actions','/api/voice/tts','/api/billing','/api/collaboration','/api/connector/oauth','/api/omega','/api/compute','/api/industry','/api/industry/customer','/api/industry/workforce','/api/creative','/api/synapse'].includes(path))
        return send({ error: 'missing' }, 404)
      const catalog=await db.tx(directory)
      if (req.method === 'GET' && path === '/api/session') {
        if (!cookie) return send({ user: null, sso: !!sso, contactAuth:{email:authDeliveryEnabled(settings.delivery,'email'),sms:authDeliveryEnabled(settings.delivery,'sms')}, catalog })
        try {
          return send({ user: await account.info(cookie, now), sso: !!sso, contactAuth:{email:authDeliveryEnabled(settings.delivery,'email'),sms:authDeliveryEnabled(settings.delivery,'sms')}, catalog })
        } catch (e) {
          if (e instanceof Problem && e.status === 401) return send({ user: null, sso: !!sso, contactAuth:{email:authDeliveryEnabled(settings.delivery,'email'),sms:authDeliveryEnabled(settings.delivery,'sms')}, catalog })
          throw e
        }
      }
      let json: unknown
      if (req.method === 'POST') {
        requireAccess(
          req.headers.origin === origin &&
            req.headers['x-nexus'] === 'hub' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
        )
        let raw = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          raw += part
          requireAccess(raw.length <= (path==='/api/platform'?32768:(path==='/api/passkey'||path==='/api/passkey-login')?65536:path==='/api/learning'?262144:path==='/api/enterprise'?1410000:(path==='/api/mcp'||path==='/api/batch8'||path==='/api/omega'||path==='/api/compute')?65536:8192), 'limit', 413)
        }
        try {
          json = JSON.parse(raw)
        } catch {
          throw new Problem(400, 'invalid')
        }
      } else if (req.method !== 'GET') return send({ error: 'method' }, 405)
      if(path==='/api/contact-auth'&&req.method==='POST'){
        const parsed=contactAuthInput.safeParse(json);requireAccess(parsed.success,'invalid',400)
        const c=parsed.data
        await rate.check('contact-auth-ip:'+c.op+':'+ip,c.op==='start'?20:60,3600)
        await rate.check('contact-auth:'+c.op+':'+box.fingerprint('rate-contact:'+c.channel,normalizeAddress(c.channel,c.address)),c.op==='start'?15:30,3600)
        if(c.purpose==='bind'||c.purpose==='stepup')requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0,'signin',401)
        const result=await contactAccount(c,cookie,uid,now)
        if(result.cookie!==undefined)putCookie(result.cookie,false,result.remember)
        return send(result.body)
      }
      if (path === '/api/account' && req.method === 'POST') {
        const parsed = accountInput.safeParse(json)
        requireAccess(parsed.success, 'invalid', 400)
        const c = parsed.data
        event = c.op
        if (c.op !== 'logout') {
          await rate.check('auth:' + ip, 120, 60)
          if (c.op === 'login' || c.op === 'register' || c.op === 'recover') {
            await rate.check('password:' + box.fingerprint('rate-login',c.login), 10, 300)
            if (c.op === 'register') {
              requireAccess(!c.login.startsWith('sso-')&&!c.login.startsWith('contact-'), 'unavailable_name', 409)
              await rate.check('signup:' + ip, 30, 3600)
            }
          } else {
            await rate.check('account:' + digest(cookie), 20, 60)
            if (c.op==='stepUp') {
              const [row] = await db.tx((q) =>
                q('SELECT uid FROM sessions WHERE digest=$1', [digest(cookie)]),
              )
              requireAccess(row, 'signin', 401)
              await rate.check('verify:' + row.uid, 6, 300)
            }
          }
        }
        const result = await account.act(c, cookie, now, uid)
        if (result.cookie !== undefined) putCookie(result.cookie, false, result.remember)
        return send(result.body ?? { ok: true })
      }
      if(path==='/api/passkey-login'&&req.method==='POST'){
        event='passkey.login'
        await rate.check('passkey-login:'+ip,20,300)
        const flow=getCookie(prefix+'Passkey')
        const result=await discoverablePasskey(cookie,flow,now,json)
        res.appendHeader('Set-Cookie',prefix+'Passkey='+result.flowCookie+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+(result.flowCookie?300:0)+(secure?'; Secure':''))
        if('sessionCookie' in result&&result.sessionCookie)putCookie(result.sessionCookie,false,result.remember)
        return send(result.body)
      }
      if(path==='/api/passkey'&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0,'signin',401)
        event='passkey'
        await rate.check('passkey:'+uid,10,300)
        const result=await passkeyApi(cookie,uid,now,json)
        if('sessionCookie' in result&&typeof result.sessionCookie==='string'){
          putCookie(result.sessionCookie,false,result.remember===true)
          return send({ok:true,verified:true})
        }
        return send(result)
      }
      if(req.method==='POST'&&(path==='/api/assistant'||path==='/api/platform')){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        event=path==='/api/assistant'?'assistant':'platform'
        await rate.check(event+':'+uid,30,60)
        if(path==='/api/platform'&&['contact','verifyContact','phoneCode','callMe'].includes((json as any)?.op))await rate.check('contact:'+uid,6,600)
        const result=path==='/api/assistant'?await ask(cookie,uid,office,now,json):await manage(cookie,uid,office,json,now)
        return send(result,(result as any).error?400:200)
      }
      if((req.method==='GET'||req.method==='POST')&&path==='/api/intelligence'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('intelligence:'+uid,30,60)
        event='intelligence'
        const input=req.method==='GET'?{op:'overview'}:json
        const result=await missions(cookie,uid,office,now,input)
        return send(result)
      }
      if((req.method==='GET'||req.method==='POST')&&path==='/api/enterprise'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('enterprise:'+uid,30,60)
        event='enterprise'
        const input=req.method==='GET'?{op:'overview'}:json
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        const result=await enterpriseApi(cookie,uid,office,now,input,controller.signal)
        return send(result)
      }
      if(['/api/billing','/api/collaboration','/api/connector/oauth','/api/voice/actions','/api/voice/tts'].includes(path)){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        event=path.slice(5);await rate.check(event+':'+uid,path==='/api/voice/tts'?60:30,60)
        if(path==='/api/billing')return send(await billingApi(cookie,uid,office,now,req.method==='GET'?{op:'overview'}:json))
        if(path==='/api/collaboration')return send(await collaboration(cookie,uid,office,now,req.method==='GET'?{op:'list'}:json))
        requireAccess(req.method==='POST','method',405)
        if(path==='/api/connector/oauth')return send(await beginConnectorOAuth(db,box,origin,cookie,uid,office,now,json))
        if(path==='/api/voice/actions')return send(await voiceAction(cookie,uid,office,now,json))
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        const audio=await voiceTts(db,ttsSettings,cookie,uid,office,now,json,controller.signal)
        if(!controller.signal.aborted){res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':audio.length});res.end(audio)}
        return
      }
      if(path==='/api/voice/preview'&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('voice-preview:'+uid,16,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await voicePreview.prepare(cookie,uid,office,json,controller.signal))
      }
      if(path==='/api/voice/chat'&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('voice-chat:'+uid,12,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        const emit=(value:object)=>{if(controller.signal.aborted)return;if(!res.headersSent)res.writeHead(200,{'Content-Type':'application/x-ndjson','X-Accel-Buffering':'no'});if(!res.write(JSON.stringify(value)+'\n')&&res.writableLength>65536)controller.abort()}
        await voiceConversation(db,box,settings.ai,cookie,uid,office,json,controller.signal,emit,voicePreview)
        if(!controller.signal.aborted)res.end()
        return
      }
      if(path==='/api/compute'&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('compute:'+uid,20,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await computeApi(cookie,uid,office,now,json,controller.signal))
      }
      if((path==='/api/creative'||path==='/api/synapse')&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check(path+':'+uid,20,60)
        if(path==='/api/creative')return send(await studio.call(cookie,uid,office,now,json))
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await synapseApi(cookie,uid,office,now,json,controller.signal))
      }
      if(path==='/api/industry/workforce'&&req.method==='POST'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('industry-workforce:'+uid,12,60)
        return send(await workforceApi(cookie,uid,office,now,json))
      }
      if(path==='/api/industry'||path==='/api/industry/customer'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('industry:'+uid,30,60)
        return send(await industryApi(cookie,uid,office,now,req.method==='GET'?{op:'overview'}:json,path==='/api/industry/customer'))
      }
      if(path==='/api/omega'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        event='omega';await rate.check('omega:'+uid,25,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await omegaApi(cookie,uid,office,now,req.method==='GET'?{op:'list'}:json,controller.signal))
      }
      if(path==='/api/batch8'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        event='batch8';await rate.check('batch8:'+uid,20,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await batch8Api(cookie,uid,office,now,req.method==='GET'?{op:'list'}:json,controller.signal))
      }
      if(path==='/api/mcp'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        event='mcp';await rate.check('mcp:'+uid,20,60)
        const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()})
        return send(await mcpApi(cookie,uid,office,now,req.method==='GET'?{op:'list'}:json,controller.signal))
      }
      if(path==='/api/marketing'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('marketing:'+uid,12,60)
        event='marketing'
        return send(await marketingApi(cookie,uid,office,now,req.method==='GET'?{op:'overview'}:json))
      }
      if(path==='/api/crm'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('crm:'+uid,30,60)
        event='crm'
        return send(await crmApi(cookie,uid,office,now,req.method==='GET'?{op:'overview'}:json))
      }
      if(req.method==='POST'&&path==='/api/learning'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('learning:'+uid,20,60)
        event='learning'
        return send(await learningService(cookie,uid,office,now,json))
      }
      if(req.method==='POST'&&path==='/api/market'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('market:'+uid,20,60)
        if((json as any)?.op==='search'){
          await rate.check('market-search:'+uid,4,60)
          await rate.check('market-search-global',12,60)
        }
        event='market'
        return send(await marketApi(cookie,uid,office,now,json))
      }
      if(req.method==='POST'&&path==='/api/automation'){
        requireAccess(cookie&&Number.isSafeInteger(uid)&&uid>0&&office.length<=24,'signin',401)
        await rate.check('automation:'+uid,30,60)
        event='automation'
        return send(await automationService(cookie,uid,office,now,json))
      }
      if (path !== '/api/hub') return send({ error: 'method' }, 405)
      requireAccess(cookie && Number.isSafeInteger(uid) && uid > 0, 'signin', 401)
      requireAccess(office.length <= 24)
      const parsed = req.method === 'POST' ? envelope.safeParse(json) : undefined
      if (parsed && !parsed.success) throw new Problem(400, 'invalid')
      event = parsed ? 'hub.write' : 'hub.read'
      if (parsed) await rate.check('write:' + digest(cookie), 120, 60)
      const result = await db.tx((q) => hub(q, box, { cookie, uid, office, now, body: parsed?.data }))
      return send(result, result.error ? (result.error === 'busy' ? 409 : 403) : 200)
    } catch (e) {
      if ((e as any)?.code === '23505') return send({ error: 'busy' }, 409)
      if (['40001', '40P01'].includes((e as any)?.code)) return send({ error: 'conflict' }, 409)
      if (event && event !== 'login' && event !== 'register')
        await db
          .tx(async (q) => {
            const [session] = await q('SELECT uid FROM sessions WHERE digest=$1', [digest(cookie)])
            await audit(q, session?.uid ?? null, event, false)
          })
          .catch(() => {})
      if (e instanceof Problem) return send({ error: e.message }, e.status)
      console.error(
        'nexus.request_failed',
        event,
        (e as any)?.code?.match?.(/^[A-Z0-9]{5}$/)?.[0] || 'internal',
      )
      return send({ error: 'server' }, 500)
    }
  })
  server.requestTimeout=30000
  server.headersTimeout=15000
  server.keepAliveTimeout=5000
  const streamingAsr=attachStreamingAsr(server,db,origin,prefix)
  const geminiLive=attachGeminiLive(server,db,settings.ai,origin,prefix,geminiLiveSettings(process.env,origin))
  return {
    server,
    db,
    close: async () => {
      voicePreview.clear();streamingAsr.close();await geminiLive.close()
      if (server.listening)
        await new Promise<void>((resolve) => {
          server.close(() => resolve())
          server.closeAllConnections()
        })
      if(worker)clearInterval(worker)
      if(batchWorker)clearInterval(batchWorker)
      if(batchWorking)await batchWorking
      if(working)await working
      rate.close()
      await studio.close()
      await db.close()
    },
  }
}
if (process.env.NODE_ENV !== 'test') {
  readLocalConfig(process.env.NEXUS_LOCAL_CONFIG||'.env.nexus-local')
  const settings = config()
  const app = await application(settings)
  app.server.listen(settings.port, '127.0.0.1', () =>
    console.log('Nexus AI Company • ' + settings.origin),
  )
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close())
}
