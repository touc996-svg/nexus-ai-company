import React, { useEffect, useState } from 'react'
import type { Access } from './access'
import { VoiceInput } from './voice-input'
import { partners } from '../lib/hub'
import { translate } from '../lib/languages'
import { industries, industryById } from '../lib/industries'

export async function api(access: Access, body: object, path = '/api/platform') {
  const r = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Nexus': 'hub',
      'X-Nexus-Account': String(access.user.id),
      'X-Nexus-Office': access.office,
    },
    body: JSON.stringify(body),
  })
  const value = await r.json()
  if (r.status === 401) access.refresh()
  if (!r.ok || value.error) throw Error(value.error || 'unavailable')
  return value
}
function fromBase64url(value:string){
  const normalized=value.replace(/-/g,'+').replace(/_/g,'/')
  const binary=atob(normalized+'='.repeat((4-normalized.length%4)%4))
  return Uint8Array.from(binary,char=>char.charCodeAt(0))
}
function toBase64url(buffer:ArrayBuffer){
  const bytes=new Uint8Array(buffer)
  let binary=''
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
type Result = {
  history: string
  memories?: {id:string;kind:string;content:string}[]
  answer: string
  mode: string
  handoff: boolean
  sources: { id: string; title: string }[]
  facts: { id: string; organization: string; status: string; appointment: string; estimate: string }[]
}
export function AIChat({ access, lang }: { access: Access; lang: string }) {
  const t = translate(lang, {}),
    [question, setQuestion] = useState(''),
    [pid, setPid] = useState(access.office),
    [result, setResult] = useState<Result | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [last, setLast] = useState('')
  const [useMemory,setUseMemory]=useState(false)
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([])
  async function send() {
    setBusy(true)
    setError('')
    try {
      const r = await api(
        access,
        { question, useMemory, history: result?.history, language: lang, ...(pid ? { provider: pid } : {}) },
        '/api/assistant',
      )
      if (result) setHistory((h) => [...h.slice(-7), { question: last, answer: result.answer }])
      setResult(r)
      setLast(question)
      setQuestion('')
    } catch {
      setError(t('Could not sync. Try again.', 'Koneksyon an pa mache. Eseye ankò.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <p>
        {t(
          'Ask about your appointments, updates or your provider’s information.',
          'Poze kesyon sou randevou, mizajou oswa enfòmasyon konpayi an.',
        )}
      </p>
      <label>
        {t('Provider', 'Konpayi')}
        <select
          disabled={busy}
          value={pid}
          onChange={(e) => {
            setPid(e.target.value)
            setUseMemory(false)
            setResult(null)
            setHistory([])
            setQuestion('')
            setError('')
          }}
        >
          <option value="">{t('My workspace', 'Espas mwen')}</option>
          {partners
            .filter((p) => !access.office || p.id === access.office)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      {history.map((turn, i) => (
        <React.Fragment key={i}>
          <div className="bubble mine">{turn.question}</div>
          <div className="bubble" dir="auto">
            {turn.answer}
          </div>
        </React.Fragment>
      ))}
      {result && (
        <>
          <div className="bubble mine">{last}</div>
          <div className="bubble" role="status" lang={lang} dir="auto">
            {result.answer}
          </div>
          <small>
            {result.mode === 'records' || result.mode === 'fallback'
              ? t('Record lookup · AI is unavailable', 'Dosye aktyèl · AI pa disponib')
              : t('AI response · verify important details', 'Repons AI · verifye detay enpòtan yo')}
          </small>
          {result.facts.map((f) => (
            <article className="serviceSummary" key={f.id}>
              <strong>{f.organization}</strong>
              <span>
                {f.status} · {new Date(f.appointment).toLocaleString(lang)}
              </span>
              <small>
                {t('Estimated finish', 'Lè yo prevwa fini')} ·{' '}
                {new Date(f.estimate).toLocaleString(lang)}
              </small>
            </article>
          ))}
          {!!result.memories?.length && <details><summary>{t('Saved preference context (not verified evidence)','Memwa preferans (pa prèv verifye)')}</summary><ul>{result.memories.map(m=><li key={m.id}>{m.content}</li>)}</ul></details>}
          {result.sources.length > 0 && (
            <ul>
              {result.sources.map((s) => (
                <li key={s.id}>{s.title}</li>
              ))}
            </ul>
          )}
          {pid && (
            <button
              disabled={busy}
              className="ghost"
              onClick={async () => {
                if (
                  !window.confirm(
                    t('Send this question to the team?', 'Voye kesyon sa a bay ekip la?') + '\n' + last,
                  )
                )
                  return
                setBusy(true)
                try {
                  await api(access, { op: 'handoff', provider: pid, message: last })
                  setError(
                    t('Your request has been sent to the team.', 'Demann ou an rive jwenn ekip la.'),
                  )
                } catch {
                  setError(t('Please try again.', 'Tanpri eseye ankò.'))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {t('Ask a team member', 'Mande yon moun nan ekip la')}
            </button>
          )}
        </>
      )}
      <VoiceInput key={JSON.stringify([access.user.id, access.office, pid])} lang={lang} disabled={busy} onTranscript={setQuestion} answer={result?.answer || ''} />
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <label>
          {t('Your question', 'Kesyon ou')}
          <textarea
            required
            maxLength={2000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
          />
        </label>
        {access.office && <label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={useMemory} onChange={e=>setUseMemory(e.target.checked)} disabled={busy}/>{t('Use my saved workspace memories (may be sent to the configured AI provider)','Itilize memwa mwen yo (yo ka ale jwenn modèl AI konfigire a)')}</label>}
        <button className="primary" disabled={busy || !question.trim()}>
          {busy ? '…' : t('Send', 'Voye')}
        </button>
      </form>
      {error && <p role="status">{error}</p>}
    </div>
  )
}
export default function Platform({ access, lang }: { access: Access; lang: string }) {
  const t = translate(lang, {}),
    [tab, setTab] = useState('contact'),
    [industryId,setIndustryId]=useState('technology_it'),
    [industryServices,setIndustryServices]=useState(industryById('technology_it')!.services.join('\n')),
    [data, setData] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [codes, setCodes] = useState<string[]>([]),
    [items, setItems] = useState<any[]>([]),
    [passkeyItems,setPasskeyItems]=useState<{id:string;credentialId:string;createdAt:number;lastUsed:number|null}[]>([]),
    [knowledgeEdit,setKnowledgeEdit]=useState<{id:string;version:number;title:string;text:string;audience:'customer'|'staff'}|null>(null),
    [knowledgeHistory,setKnowledgeHistory]=useState<{version:number;title:string;text:string;audience:'customer'|'staff';createdAt:number}[]>([])
  const manager = access.user.memberships.some((m) => m.office === access.office && m.role === 'manager')
  const refresh = () => api(access, { op: 'overview' }).then(setData)
  useEffect(() => {
    void refresh().catch(() => setMessage(t('Please try again.', 'Tanpri eseye ankò.')))
  }, [])
  async function run(body: object) {
    setBusy(true)
    setMessage('')
    try {
      const r = await api(access, body)
      setMessage(t('Saved', 'Anrejistre'))
      await refresh()
      return r
    } catch (e) {
      const code = (e as Error).message
      setMessage(
        code === 'knowledge_version_conflict'
          ? t('This document changed in another session. Reload it before saving.', 'Dokiman sa a chanje nan yon lòt sesyon. Rechaje li anvan ou anrejistre.')
          : code.includes('unconfigured')
          ? t('This service has not been connected yet.', 'Sèvis sa a poko konekte.')
          : code === 'mfa_required'
            ? t(
                'Verify your identity in Account & access first.',
                'Aktive verifikasyon an de etap nan Kont ak aksè anvan.',
              )
            : t('Check the information and try again.', 'Verifye enfòmasyon yo epi eseye ankò.'),
      )
    } finally {
      setBusy(false)
    }
  }
  function form(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
  }
  function download(name: string, contents: string, type: string) {
    const url = URL.createObjectURL(new Blob([contents], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const choices = [
    ['contact', t('Notifications', 'Notifikasyon')],
    ['business', t('Create a business', 'Kreye yon biznis')],
    ['access', t('Recovery & phone', 'Rekiperasyon ak telefòn')],
    ['integrations', t('Connected services', 'Sèvis konekte')],
    ...(manager ? [['team', t('Knowledge & requests', 'Dokiman ak demann')]] : []),
  ]
  return (
    <div className="stack">
      <div className="pills">
        {choices.map(([id, label]) => (
          <button
            key={id}
            className={id === tab ? 'selected' : ''}
            onClick={() => {
              setTab(id)
              setCodes([])
              setMessage('')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'contact' && (
        <>
          <p>
            {t(
              'Verify your contact details and choose which alerts to receive.',
              'Verifye kontak ou epi chwazi alèt ou vle resevwa.',
            )}
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              const f = form(e)
              void run({
                op: 'contact',
                channel: f.channel,
                address: f.address,
                consent: f.consent === 'on',
                calls: f.calls === 'on',
              })
            }}
          >
            <label>
              {t('Channel', 'Kanal')}
              <select name="channel">
                <option value="email">Email</option>
                <option value="sms">SMS</option>
              </select>
            </label>
            <label>
              {t('Email or phone number', 'Email oswa nimewo telefòn')}
              <input name="address" required maxLength={254} placeholder="+12125550100" />
            </label>
            <label className="checkbox">
              <input type="checkbox" name="consent" />
              {t('Send me account updates', 'Voye mizajou kont mwen')}
            </label>
            <label className="checkbox">
              <input type="checkbox" name="calls" />
              {t('Allow a call when I request one', 'Pèmèt yon apèl lè mwen mande li')}
            </label>
            <button disabled={busy} className="primary">
              {t('Send verification code', 'Voye kòd verifikasyon')}
            </button>
          </form>
          <form
            className="stack"
            onSubmit={(e) => {
              const f = form(e)
              void run({ op: 'verifyContact', channel: f.channel, code: f.code })
            }}
          >
            <select name="channel" aria-label="Verification channel">
              <option value="email">Email</option>
              <option value="sms">SMS</option>
            </select>
            <label>
              {t('Verification code', 'Kòd verifikasyon')}
              <input
                name="code"
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
              />
            </label>
            <button disabled={busy} className="ghost">
              {t('Verify', 'Verifye')}
            </button>
          </form>
          {data?.contacts.map((c: any) => (
            <div className="row" key={c.channel}>
              <strong className="grow">
                {c.channel} · {c.verified ? t('Verified', 'Verifye') : t('Pending', 'Annatant')}
              </strong>
              <button onClick={() => run({ op: 'unsubscribe', channel: c.channel })}>
                {t('Unsubscribe', 'Dezabòne')}
              </button>
            </div>
          ))}
          <button
            className="ghost"
            disabled={busy || !data?.services.push}
            onClick={async () => {
              setMessage('')
              try {
                if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw Error()
                const registration = await navigator.serviceWorker.ready
                const key = Uint8Array.from(
                  atob(data.services.pushKey.replace(/-/g, '+').replace(/_/g, '/')),
                  (c) => c.charCodeAt(0),
                )
                const subscription =
                  (await registration.pushManager.getSubscription()) ||
                  (await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: key,
                  }))
                const value = subscription.toJSON()
                await run({ op: 'push', subscription: { endpoint: value.endpoint, keys: value.keys } })
              } catch {
                setMessage(
                  t(
                    'Push notifications are unavailable on this device.',
                    'Notifikasyon push pa disponib sou aparèy sa a.',
                  ),
                )
              }
            }}
          >
            {t('Enable device notifications', 'Aktive notifikasyon aparèy')}
          </button>
          <small>
            {t('Connected channels', 'Kanal konekte')} ·{' '}
            {['email', 'sms', 'voice', 'push'].filter((c) => data?.services[c]).join(', ') ||
              t('None yet', 'Okenn poko')}
          </small>
          {data?.deliveries.map((d: any) => (
            <div className="between" key={d.id}>
              <span>
                {d.channel} · {new Date(Number(d.due)).toLocaleString(lang)}
              </span>
              <span>{d.state === 'pending' ? 'queued' : d.state}</span>
            </div>
          ))}
        </>
      )}
      {tab === 'business' && (
        <form
          className="stack"
          onSubmit={async (e) => {
            const f = form(e)
            const r = await run({
              op: 'business',
              business: {
                name: f.name,
                area: f.area,
                industry: f.industry,
                sector: industryById(f.industry)?.sector || 'tech',
                companySize:f.companySize,
                objectives:new FormData(e.currentTarget).getAll('objectives'),
                preferredLanguage:f.preferredLanguage,
                private: f.private === 'on',
                services: f.services
                  .split('\n')
                  .filter(Boolean)
                  .map((s) => [s, s]),
                hours: f.hours.split(',').map(Number),
              },
            })
            if (r) access.refresh()
          }}
        >
          <p>
            {t(
              'The account owner becomes the manager. Verify your identity first.',
              'Pwopriyetè kont lan ap vin manadjè a. Aktive verifikasyon an de etap anvan.',
            )}
          </p>
          <label>
            {t('Business name', 'Non biznis')}
            <input name="name" required minLength={2} maxLength={80} />
          </label>
          <label>
            {t('Location', 'Kote')}
            <input name="area" required maxLength={100} />
          </label>
          <label>Company size<select name="companySize" defaultValue="small"><option value="small">Small business</option><option value="medium">Medium business</option><option value="enterprise">Enterprise</option></select></label>
          <label>Preferred language<select name="preferredLanguage" defaultValue="en"><option value="en">English</option><option value="fr">French</option><option value="ht">Haitian Creole</option><option value="es">Spanish</option></select></label>
          <fieldset className="industry-objectives"><legend>Business objectives</legend>{[
            ['customer_service','Improve customer service'],['automation','Automate repetitive work'],
            ['knowledge','Centralize knowledge'],['productivity','Improve productivity'],
            ['growth','Support growth'],['security','Strengthen security'],
          ].map(([value,label])=><label key={value}><input type="checkbox" name="objectives" value={value}/>{label}</label>)}</fieldset>
          <label>
            {t('Industry', 'Sektè')}
            <select name="industry" value={industryId} onChange={e=>{setIndustryId(e.target.value);setIndustryServices(industryById(e.target.value)?.services.join('\n')||'')}}>
              {industries.map(industry=><option key={industry.id} value={industry.id}>{industry.label}</option>)}
            </select>
          </label>
          <div className="industry-preview">
            <strong>{industryById(industryId)?.label} operating profile</strong>
            <small>Agents: {industryById(industryId)?.agents.join(' · ')}</small>
            <small>Workflows: {industryById(industryId)?.workflows.join(' · ')}</small>
            <small>Integration requirements: {industryById(industryId)?.integrations.join(' · ')}</small>
            <small>Compliance configuration: {industryById(industryId)?.compliance.join(' · ')}</small>
          </div>
          <label>
            {t('Services, one per line (up to 7)', 'Sèvis, youn chak liy (jiska 7)')}
            <textarea name="services" required rows={3} value={industryServices} onChange={e=>setIndustryServices(e.target.value)} />
          </label>
          <label>
            {t('Opening hours in New York time', 'Lè ouvèti selon lè New York')}
            <input name="hours" required defaultValue="9,10,11,12,13,14,15,16,17" />
          </label>
          <label className="checkbox">
            <input type="checkbox" name="private" defaultChecked />
            {t('Customers need an invitation', 'Kliyan yo bezwen envitasyon')}
          </label>
          <button disabled={busy} className="primary">
            {t('Create business', 'Kreye biznis')}
          </button>
        </form>
      )}
      {tab === 'access' && (
        <>
          <p>
            {t(
              'Keep recovery codes somewhere private. Each code is a single-use independent recovery proof.',
              'Konsève kòd rekiperasyon yo an prive. Chak kòd ka sèvi yon sèl fwa.',
            )}
          </p>
          <button
            className="ghost"
            disabled={busy}
            onClick={async () => {
              const r = await run({ op: 'recovery' })
              if (r) setCodes(r.codes)
            }}
          >
            {t('Create recovery codes', 'Kreye kòd rekiperasyon')}
          </button>
          {codes.length > 0 && (
            <>
              <pre className="recoveryCodes">{codes.join('\n')}</pre>
              <button
                className="ghost"
                onClick={() => download('nexus-recovery.txt', codes.join('\n'), 'text/plain')}
              >
                {t('Save codes privately', 'Konsève kòd yo an prive')}
              </button>
            </>
          )}
          <form
            className="stack"
            onSubmit={async (e) => {
              const f = form(e)
              const r = await run({ op: 'phoneCode', provider: f.provider })
              if (r) setMessage(t('Phone code', 'Kòd telefòn') + ' ' + r.code + ' · 5 min')
            }}
          >
            <label>
              {t('Provider', 'Konpayi')}
              <select disabled={busy} name="provider">
                {partners
                  .filter((p) => p.id === data?.voiceOffice)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <button className="ghost" disabled={busy || !data?.voiceOffice || !data?.services.voice}>
              {t('Create phone access code', 'Kreye kòd aksè telefòn')}
            </button>
          </form>
          <button
            className="ghost"
            disabled={busy}
            onClick={() =>
              window.confirm(t('Call your verified number now?', 'Rele nimewo verifye ou kounye a?')) &&
              run({ op: 'callMe' })
            }
          >
            {t('Request a call to my verified phone', 'Mande yon apèl sou telefòn verifye mwen')}
          </button>
        </>
      )}
      {tab === 'integrations' && (
        <>
          <button
            className="ghost"
            onClick={async () => {
              const r = await run({ op: 'calendar' })
              if (r) download('nexus-appointments.ics', r.ics, 'text/calendar')
            }}
          >
            {t('Export my calendar', 'Ekspòte kalandriye mwen')}
          </button>
          <section className="passkey-panel">
            <h3>Passkeys & device verification</h3>
            <p>Use a device passkey such as Face ID, Touch ID, Windows Hello, or a FIDO security key. Your device performs biometric verification locally; NEXUS stores public-key credential metadata, never raw biometric data.</p>
            <p>Passkeys can sign in with supported discoverable credentials or reauthenticate a signed-in account. Touch ID and other device verification are handled by the browser and device; no biometric data is stored by Nexus.</p>
            <div className="passkey-actions">
              <button className="ghost" disabled={busy} onClick={async()=>{
                setBusy(true);setMessage('')
                try{
                  if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
                  const options=await api(access,{op:'registerOptions'},'/api/passkey')
                  const credential=await navigator.credentials.create({publicKey:{
                    ...options,challenge:fromBase64url(options.challenge),
                    user:{...options.user,id:fromBase64url(options.user.id)},
                    excludeCredentials:options.excludeCredentials.map((entry:any)=>({...entry,id:fromBase64url(entry.id)})),
                  }})
                  if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
                  const response=credential.response as AuthenticatorAttestationResponse
                  const saved=await api(access,{op:'registerVerify',response:{
                    id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,
                    response:{
                      clientDataJSON:toBase64url(response.clientDataJSON),
                      attestationObject:toBase64url(response.attestationObject),
                      transports:response.getTransports?.()||[],
                    },
                    clientExtensionResults:credential.getClientExtensionResults(),
                  }},'/api/passkey')
                  if(saved.ok){setMessage('Passkey registered on this device.');setPasskeyItems((await api(access,{op:'list'},'/api/passkey')).credentials)}
                }catch(err){setMessage((err as Error).message)}
                finally{setBusy(false)}
              }}>Add a passkey</button>
              <button className="ghost" disabled={busy} onClick={async()=>{
                setBusy(true);setMessage('')
                try{
                  if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
                  const options=await api(access,{op:'authenticateOptions'},'/api/passkey')
                  const credential=await navigator.credentials.get({publicKey:{
                    ...options,challenge:fromBase64url(options.challenge),
                    allowCredentials:options.allowCredentials.map((entry:any)=>({...entry,id:fromBase64url(entry.id)})),
                  }})
                  if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
                  const response=credential.response as AuthenticatorAssertionResponse
                  const result=await api(access,{op:'authenticateVerify',response:{
                    id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,
                    response:{
                      clientDataJSON:toBase64url(response.clientDataJSON),
                      authenticatorData:toBase64url(response.authenticatorData),
                      signature:toBase64url(response.signature),
                      userHandle:response.userHandle?toBase64url(response.userHandle):null,
                    },
                    clientExtensionResults:credential.getClientExtensionResults(),
                  }},'/api/passkey')
                  if(result.verified){setMessage('Passkey reauthentication complete.');access.refresh()}
                }catch(err){setMessage((err as Error).message)}
                finally{setBusy(false)}
              }}>Reauthenticate with passkey</button>
              <button className="ghost" disabled={busy} onClick={async()=>{
                setBusy(true)
                try{setPasskeyItems((await api(access,{op:'list'},'/api/passkey')).credentials)}
                catch(err){setMessage((err as Error).message)}
                finally{setBusy(false)}
              }}>Refresh passkeys</button>
            </div>
            {passkeyItems.map(item=><div className="passkey-entry" key={item.credentialId}>
              <small>Passkey {item.id} · registered {new Date(item.createdAt).toLocaleDateString()}{item.lastUsed?` · last used ${new Date(item.lastUsed).toLocaleDateString()}`:''}</small>
              <button className="ghost" disabled={busy} onClick={async()=>{
                if(!window.confirm(`Remove passkey ${item.id} from this account?`))return
                setBusy(true);setMessage('')
                try{
                  await api(access,{op:'revoke',credentialId:item.credentialId},'/api/passkey')
                  setPasskeyItems((await api(access,{op:'list'},'/api/passkey')).credentials)
                  setMessage('Passkey removed.')
                }catch(err){setMessage((err as Error).message)}
                finally{setBusy(false)}
              }}>Remove</button>
            </div>)}
            {message&&<p role="status">{message}</p>}
          </section>
          <form
            className="stack"
            onChange={() => {
              setItems([])
              setMessage('')
            }}
            onSubmit={async (e) => {
              const f = form(e)
              setItems([])
              const r = await run({ op: 'integration', provider: f.provider, kind: f.kind })
              if (r) setItems(r.items)
            }}
          >
            <label>
              {t('Provider', 'Konpayi')}
              <select disabled={busy} name="provider">
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Service', 'Sèvis')}
              <select disabled={busy} name="kind">
                <option value="fhir">FHIR appointments</option>
                <option value="insurance">Insurance claims</option>
              </select>
            </label>
            <button className="primary" disabled={busy}>
              {t('Check my records', 'Tcheke dosye mwen')}
            </button>
          </form>
          {items.map((r, i) => (
            <article className="serviceSummary" key={i}>
              <strong>{r.id}</strong>
              <span>{r.status}</span>
              <small>{r.start || r.updated}</small>
            </article>
          ))}
          {manager && (
            <form
              className="stack"
              onSubmit={(e) => {
                const f = form(e)
                void run({
                  op: 'linkIntegration',
                  uid: Number(f.uid),
                  remoteId: f.remoteId,
                  kind: f.kind,
                })
              }}
            >
              <h3>{t('Link a customer record', 'Lye dosye yon kliyan')}</h3>
              <label>
                {t('Customer account ID', 'ID kont kliyan')}
                <input name="uid" required type="number" min="1" />
              </label>
              <label>
                {t('External record ID', 'ID dosye ekstèn')}
                <input name="remoteId" required />
              </label>
              <select name="kind" aria-label="Record system">
                <option value="fhir">FHIR</option>
                <option value="insurance">Insurance</option>
              </select>
              <button className="ghost" disabled={busy}>
                {t('Save link', 'Anrejistre lyen')}
              </button>
            </form>
          )}
        </>
      )}
      {tab === 'team' && manager && (
        <>
          <form
            className="stack"
            onSubmit={(e) => {
              const f = form(e)
              void run({ op: 'knowledge', title: f.title, text: f.text, audience: f.audience })
            }}
          >
            <h3>{t('Company knowledge', 'Dokiman konpayi')}</h3>
            <label>
              {t('Title', 'Tit')}
              <input name="title" required maxLength={100} />
            </label>
            <label>
              {t('Information', 'Enfòmasyon')}
              <textarea name="text" rows={6} required maxLength={18000} />
            </label>
            <select name="audience" aria-label="Audience">
              <option value="customer">Customers and staff</option>
              <option value="staff">Staff only</option>
            </select>
            <button className="primary" disabled={busy}>
              {t('Add document', 'Ajoute dokiman')}
            </button>
          </form>
          {data?.knowledge.map((k: any) => (
            <div className="row" key={k.id}>
              <span className="grow">
                {k.title} · {k.audience} · v{k.version}
              </span>
              <button disabled={busy} onClick={async()=>{
                setBusy(true);setMessage('')
                try{
                  const result=await api(access,{op:'knowledgeVersions',id:k.id})
                  setKnowledgeHistory(result.versions)
                  const current=result.versions[0]
                  setKnowledgeEdit({id:k.id,version:current.version,title:current.title,text:current.text,audience:current.audience})
                }catch(e){setMessage((e as Error).message)}
                finally{setBusy(false)}
              }}>{t('Edit / history','Modifye / istwa')}</button>
              <button disabled={busy} onClick={() => run({ op: 'deleteKnowledge', id: k.id })}>
                {t('Remove', 'Retire')}
              </button>
            </div>
          ))}
          {knowledgeEdit&&(
            <section className="stack" aria-label="Knowledge document editor">
              <h3>{t('Edit document','Modifye dokiman')} · v{knowledgeEdit.version}</h3>
              <label>{t('Title','Tit')}<input maxLength={100} value={knowledgeEdit.title} onChange={e=>setKnowledgeEdit({...knowledgeEdit,title:e.target.value})}/></label>
              <label>{t('Information','Enfòmasyon')}<textarea rows={6} maxLength={18000} value={knowledgeEdit.text} onChange={e=>setKnowledgeEdit({...knowledgeEdit,text:e.target.value})}/></label>
              <label>{t('Audience','Odyans')}<select value={knowledgeEdit.audience} onChange={e=>setKnowledgeEdit({...knowledgeEdit,audience:e.target.value as 'customer'|'staff'})}><option value="customer">Customers and staff</option><option value="staff">Staff only</option></select></label>
              <button className="primary" disabled={busy||!knowledgeEdit.title.trim()||!knowledgeEdit.text.trim()} onClick={async()=>{
                const result=await run({op:'knowledgeUpdate',...knowledgeEdit})
                if(result){setKnowledgeEdit(null);setKnowledgeHistory([])}
              }}>{t('Save new version','Anrejistre nouvo vèsyon')}</button>
              {knowledgeHistory.length>1&&<div className="stack"><h4>{t('Version history','Istwa vèsyon')}</h4>{knowledgeHistory.slice(1).map(v=><button className="ghost" key={v.version} disabled={busy} onClick={()=>setKnowledgeEdit({...knowledgeEdit,title:v.title,text:v.text,audience:v.audience})}>{t('Load version','Chaje vèsyon')} {v.version} · {new Date(v.createdAt).toLocaleString(lang)}</button>)}</div>}
              <button className="ghost" disabled={busy} onClick={()=>{setKnowledgeEdit(null);setKnowledgeHistory([])}}>{t('Close editor','Fèmen editè')}</button>
            </section>
          )}
          <h3>{t('Customer requests', 'Demann kliyan')}</h3>
          {data?.tickets.map((ticket: any) => (
            <article className="serviceSummary" key={ticket.id}>
              <strong>
                {ticket.state} · #{ticket.uid}
              </strong>
              <p>{ticket.message}</p>
              {ticket.state === 'open' && (
                <button onClick={() => run({ op: 'closeTicket', id: ticket.id })}>
                  {t('Mark completed', 'Make fini')}
                </button>
              )}
            </article>
          ))}
        </>
      )}
      {message && (
        <p role="status" className="inlineToast">
          {message}
        </p>
      )}
    </div>
  )
}
