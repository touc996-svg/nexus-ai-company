import { randomUUID } from 'node:crypto'
import twilio from 'twilio'
import type { IncomingMessage } from 'node:http'
import { requireAccess, type Store } from './db.ts'
import { digest, type Vault } from './security.ts'
import { issue } from './accounts.ts'
import { assistant, type AIConfig } from './ai.ts'
import type { DeliveryConfig } from './delivery.ts'
import { partners } from '../lib/hub.ts'
import { businessInput } from './directory.ts'

export async function voiceWebhook(
  req: IncomingMessage,
  url: string,
  db: Store,
  box: Vault,
  settings: DeliveryConfig,
  ai: AIConfig,
  office: string,
  now: number,
) {
  requireAccess(settings.twilioToken && settings.twilioSid, 'voice_unconfigured', 503)
  requireAccess(
    req.headers['content-type']?.split(';')[0] === 'application/x-www-form-urlencoded',
    'invalid',
    400,
  )
  let body = ''
  for await (const chunk of req) {
    body += chunk
    requireAccess(body.length <= 16384, 'limit', 413)
  }
  const form = Object.fromEntries(new URLSearchParams(body))
  requireAccess(
    twilio.validateRequest(
      settings.twilioToken,
      String(req.headers['x-twilio-signature'] || ''),
      url,
      form,
    ),
    'webhook_signature',
  )
  requireAccess(form.AccountSid === settings.twilioSid, 'webhook_account')
  const path = new URL(url).pathname
  if (path === '/hooks/twilio/status') {
    const sid = form.MessageSid || form.CallSid
    const status = form.MessageStatus || form.CallStatus
    const state = ['delivered', 'completed'].includes(status)
      ? 'delivered'
      : ['failed', 'undelivered', 'busy', 'no-answer', 'canceled'].includes(status)
        ? 'failed'
        : null
    const task = new URL(url).searchParams.get('task')
    requireAccess(sid, 'invalid', 400)
    if (state)
      await db.tx((q) =>
        q(
          `UPDATE outbox SET state=$2,provider_id=$1,error=NULL
    WHERE channel=$3 AND (provider_id=$1 OR (id=$4 AND provider_id IS NULL))
    AND state IN ('accepted','sending','uncertain')`,
          [sid, state, form.MessageSid ? 'sms' : 'voice', task],
        ),
      )
    return ''
  }
  requireAccess(form.To === settings.phone, 'webhook_destination')
  if (path === '/hooks/twilio/sms') {
    if (/^(stop|stopall|unsubscribe|cancel|end|quit)$/i.test(form.Body?.trim() || ''))
      await db.tx(async (q) => {
        const rows = await q(
          "UPDATE contacts SET consent=false,call_consent=false WHERE channel='sms' AND address_hash=$1 RETURNING uid",
          [digest(form.From || '')],
        )
        for (const row of rows)
          await q(
            "UPDATE outbox SET state='cancelled' WHERE uid=$1 AND channel IN ('sms','voice') AND state='pending'",
            [row.uid],
          )
      })
    return new twilio.twiml.MessagingResponse().toString()
  }
  requireAccess(settings.live && office, 'voice_unconfigured', 503)
  requireAccess(
    path === '/hooks/twilio/voice' && /^CA[a-zA-Z0-9]{10,}$/.test(form.CallSid || ''),
    'invalid',
    400,
  )
  const key = digest(form.CallSid + '\n' + (form.Digits || '') + '\n' + (form.SpeechResult || ''))
  const prior = await db.tx((q) =>
    q('SELECT payload FROM callback_receipts WHERE id=$1 AND expires>$2', [key, now]),
  )
  if (!form.Digits && !form.SpeechResult && prior[0]?.payload)
    return box.open<string>('callback:' + key, prior[0].payload)
  const language = settings.voiceLanguage || 'en-US'
  const prompts = {
    'en-US': [
      'Welcome to Nexus AI. Enter your eight digit portal code.',
      'Invalid or expired code.',
      'Ask about your appointments.',
      'Another question?',
      'Say agent for a human.',
    ],
    'es-US': [
      'Bienvenido a Nexus IA. Ingrese los ocho dígitos del portal.',
      'Código incorrecto o vencido.',
      'Pregunte por sus citas.',
      '¿Otra pregunta?',
      'Diga agente para hablar con una persona.',
    ],
    'fr-FR': [
      'Bienvenue chez Nexus IA. Entrez les huit chiffres du portail.',
      'Code incorrect ou expiré.',
      'Posez une question sur vos rendez-vous.',
      'Une autre question ?',
      'Dites agent pour parler à une personne.',
    ],
  }[language]
  // Read the current catalogue, not a potentially stale in-memory tenant entry.
  const organization = await db.tx(async q => (await q('SELECT catalog FROM organizations WHERE id=$1', [office]))[0])
  const parsed = businessInput.pick({name:true,area:true,services:true,private:true}).strip().safeParse(organization?.catalog)
  const catalog = organization?.catalog ? (parsed.success ? parsed.data : undefined) : organization ? partners.find(p=>p.id===office) : undefined
  const publicMode = !!(settings.publicReceptionist && catalog && !catalog.private)
  const publicPrompts = {
    'en-US': ['You are speaking with the Nexus automated receptionist. Speech is processed by our telephone provider. Say services, location, or agent, or enter your eight digit portal code for private information.', 'For private information, enter your eight digit portal code. For general help, say services, location, or agent.', 'Available services: ', 'Location: ', 'A human transfer is unavailable. Please use the secure portal.', 'For appointments and availability, please use the secure portal.'],
    'fr-FR': ['Vous parlez au réceptionniste automatisé Nexus. Notre fournisseur téléphonique traite votre voix. Dites services, adresse ou agent, ou saisissez votre code de huit chiffres.', 'Pour les informations privées, saisissez votre code de huit chiffres. Dites services, adresse ou agent.', 'Services disponibles : ', 'Adresse : ', 'Le transfert est indisponible. Utilisez le portail sécurisé.', 'Pour les rendez-vous et disponibilités, utilisez le portail sécurisé.'],
    'es-US': ['Está hablando con el recepcionista automatizado Nexus. Nuestro proveedor telefónico procesa su voz. Diga servicios, ubicación o agente, o ingrese su código de ocho dígitos.', 'Para información privada, ingrese su código de ocho dígitos. Diga servicios, ubicación o agente.', 'Servicios disponibles: ', 'Ubicación: ', 'La transferencia no está disponible. Use el portal seguro.', 'Para citas y disponibilidad, use el portal seguro.'],
  }[language]
  const res = new twilio.twiml.VoiceResponse()
  let event = 'started'
  function publicGather(message: string) {
    const g = res.gather({input:['speech','dtmf'],numDigits:8,speechTimeout:'auto',timeout:10,language,action:'/hooks/twilio/voice',method:'POST'})
    g.say({language},message)
    res.hangup()
  }
  const wantsAgent = /^(agent|human|agente|conseiller|representative|speak to (a )?(human|agent))[.!?]?$/i.test(form.SpeechResult?.trim() || '')

  if (!form.Digits && !form.SpeechResult) {
    if (publicMode) publicGather(publicPrompts[0])
    else {
    res.say({ language }, prompts[0])
    res.gather({
      input: ['dtmf'],
      numDigits: 8,
      timeout: 15,
      action: '/hooks/twilio/voice',
      method: 'POST',
    })
    res.hangup()
    }
  } else {
    const id = await db.tx(async (q) => {
      const rows = form.Digits
        ? await q(
            'UPDATE phone_sessions SET call_id=$2 WHERE digest=$1 AND office=$3 AND expires>$4 AND (call_id IS NULL OR call_id=$2) RETURNING uid',
            [digest(form.Digits), form.CallSid, office, now],
          )
        : await q('SELECT uid FROM phone_sessions WHERE call_id=$1 AND office=$2 AND expires>$3', [
            form.CallSid,
            office,
            now,
          ])
      if (rows[0] && form.Digits) {
        const event = randomUUID()
        await q(
          "INSERT INTO outbox(id,uid,office,channel,state,due,dedupe,payload) VALUES($1,$2,$3,'voice-inbound','paired',$4,$5,$6) ON CONFLICT(dedupe) DO NOTHING",
          [
            event,
            rows[0].uid,
            office,
            now,
            'inbound:' + digest(form.CallSid),
            box.seal('outbox:' + event, { text: 'Paired' }),
          ],
        )
      }
      return rows[0]?.uid as number | undefined
    })
    if (!id) {
      if (publicMode && !form.Digits) {
        if (prior[0]?.payload) return box.open<string>('callback:' + key, prior[0].payload)
        const speech=(form.SpeechResult||'').trim().toLowerCase().replace(/[.!?]+$/, '')
        if (wantsAgent && settings.transfer) {res.dial(settings.transfer);event='transfer_requested'}
        else if (wantsAgent) {publicGather(publicPrompts[4]);event='unavailable'}
        else if (/^(services|servicios|what services (do you offer|are available)|quels services|qué servicios)$/.test(speech)) {
          publicGather(publicPrompts[2]+catalog!.services.map(s=>s[0]).join(', ')+'. '+publicPrompts[1]);event='public_answer'
        } else if (/^(location|address|where are you located|adresse|ubicación|dirección)$/.test(speech)) {
          publicGather(publicPrompts[3]+catalog!.area+'. '+publicPrompts[1]);event='public_answer'
        } else if (/^(hours|appointments|booking|rendez-vous|citas|horario)$/.test(speech)) {
          publicGather(publicPrompts[5]+' '+publicPrompts[1]);event='public_answer'
        } else {publicGather(publicPrompts[1]);event='verification_required'}
      } else {
        event='verification_required'
        res.say({ language }, prompts[1])
        res.hangup()
      }
    } else if (prior[0]?.payload) return box.open<string>('callback:' + key, prior[0].payload)
    else if (
      settings.transfer &&
      wantsAgent
    ) {
      event='transfer_requested'
      res.dial(settings.transfer)
      await db.tx((q) =>
        q("UPDATE outbox SET state='transfer_requested' WHERE dedupe=$1 AND uid=$2", [
          'inbound:' + digest(form.CallSid),
          id,
        ]),
      )
    } else if (!form.SpeechResult) {
      event='paired'
      const g = res.gather({
        input: ['speech'],
        speechTimeout: 'auto',
        timeout: 10,
        language,
        action: '/hooks/twilio/voice',
        method: 'POST',
      })
      g.say({ language }, prompts[2] + (settings.transfer ? ' ' + prompts[4] : ''))
      res.hangup()
    } else {
      // A short-lived pairing created in the authenticated portal authorizes this customer session.
      event='private_answer'
      const cookie = await db.tx((q) => issue(q, id, '', now, true))
      try {
        const deadline=AbortSignal.timeout(7000)
        const boundedFetch:typeof fetch=(input,init)=>fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,deadline]):deadline})
        const result = await assistant(db, box, ai, boundedFetch)(cookie, id, '', now, {
          question: form.SpeechResult.slice(0, 2000),
          voice: true,
          useMemory: false,
          language,
          provider: office,
        })
        res.say(
          { language },
          result.answer +
            (result.mode === 'records' || result.mode === 'fallback'
              ? result.facts
                  .map((f) => ' ' + f.organization + ', ' + f.status + ', scheduled ' + f.appointment)
                  .join('')
              : ''),
        )
        const g = res.gather({
          input: ['speech'],
          speechTimeout: 'auto',
          timeout: 8,
          language,
          action: '/hooks/twilio/voice',
          method: 'POST',
        })
        g.say({ language }, prompts[3])
        res.hangup()
      } catch {
        event='unavailable'
        res.say({language},publicPrompts[4])
        res.hangup()
      } finally {
        await db.tx((q) => q('DELETE FROM sessions WHERE digest=$1', [digest(cookie)]))
      }
    }
  }
  const xml = res.toString()
  await db.tx(async (q) => {
    await q('INSERT INTO nexus_receptionist_events(id,office,call_ref,event,stamp) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[key,office,digest(form.CallSid),event,now])
    await q('DELETE FROM callback_receipts WHERE expires<$1', [now])
    await q(
      'INSERT INTO callback_receipts(id,payload,expires) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [key, box.seal('callback:' + key, xml), now + 300000],
    )
  })
  return xml
}
