import React, { useState, useEffect } from 'react'
import {
  ShieldCheck,
  ChevronRight,
  LogOut,
  Copy,
  KeyRound,
  Building2,
  Check,
  Globe2,
  UserRound,
} from 'lucide-react'
import { provider,partners } from '../lib/hub'
import { native, translate } from '../lib/languages'
import Home, { Logo } from './page'

export type User = {
  id: number
  login: string
  name: string
  mfa: boolean
  memberships: { office: string; role: 'manager' | 'employee' }[]
}
export type Access = {
  user: User
  office: string
  select: (office: string) => void
  refresh: () => void
}
type Tr = ReturnType<typeof translate>
function message(e: unknown, t: Tr) {
  const code = (e as Error).message
  const messages: Record<string, string> = {
    credentials: t('Check your username and password.', 'Verifye non itilizatè w ak modpas ou.'),
    unavailable_name: t('Choose another username.', 'Chwazi yon lòt non itilizatè.'),
    incorrect_otp: t(
      'Enter a new code from your authenticator.',
      'Mete yon nouvo kòd ki soti nan aplikasyon otantifikasyon w lan.',
    ),
    mfa_required: t(
      'Enable two-step verification before joining the team.',
      'Aktive verifikasyon an de etap anvan w antre nan ekip la.',
    ),
    reauth: t('Sign out and sign in again to continue.', 'Dekonekte epi konekte ankò pou kontinye.'),
    invitation: t(
      'This code has expired, was used, or belongs to another account.',
      'Kòd la ekspire, li deja sèvi oswa li pou yon lòt kont.',
    ),
    already_member: t('You already belong to this team.', 'Ou deja nan ekip sa a.'),
    recipient: t('Enter another registered username.', 'Antre non yon lòt itilizatè ki gen kont.'),
    slow_down: t('Too many attempts. Try again later.', 'Twòp tantativ. Eseye ankò pita.'),
    invalid: t('Check the fields and try again.', 'Tcheke enfòmasyon yo epi eseye ankò.'),
  }
  return messages[code] || t('Could not sync. Try again.', 'Koneksyon an pa mache. Eseye ankò.')
}
export async function account(data: object, uid?: number) {
  const r = await fetch('/api/account', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Nexus': 'hub',
      'X-Nexus-Account': String(uid || 0),
    },
    body: JSON.stringify(data),
  })
  const result = await r.json()
  if (!r.ok) throw Error(result.error)
  return result
}
async function passkeyRequest(uid:number,data:object){
  const r=await fetch('/api/passkey',{method:'POST',headers:{
    'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(uid),
  },body:JSON.stringify(data)})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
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
function initialLang() {
  try {
    const l =
      JSON.parse(localStorage.getItem('nexus-lang-v1') || 'null')?.code ||
      navigator.language.split('-')[0]
    return native[l] ? l : 'en'
  } catch {
    return 'en'
  }
}
export default function Gate({onAuthenticated}:{onAuthenticated?:()=>void}) {
  const [session, setSession] = useState<{
    user: (User & { challenge?: boolean;passkey?:boolean }) | null
    sso: boolean
  } | null>(null)
  const [lang, setLang] = useState(initialLang),
    [signup, setSignup] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [office, setOffice] = useState(''),
    [version, setVersion] = useState(0)
  const [passkeyBusy,setPasskeyBusy]=useState(false)
  const t = translate(lang)
  const load = async (target = '') => {
    try {
      const r = await fetch('/api/session', { cache: 'no-store' })
      if (!r.ok) throw Error()
      const s = await r.json()
      if(Array.isArray(s.catalog))partners.splice(0,partners.length,...s.catalog)
      setOffice(s.user?.memberships?.some((x: { office: string }) => x.office === target) ? target : '')
      if(s.user&&!s.user.challenge)onAuthenticated?.()
      setSession(s)
      setVersion((x) => x + 1)
      setError('')
      setSignup(false)
    } catch {
      setSession(null)
      setError(t('Could not sync. Try again.', 'Koneksyon an pa mache. Eseye ankò.'))
    }
  }
  useEffect(() => {
    void load()
    const changed = (e: StorageEvent) => {
      if (e.key === 'nexus:session') {
        setSession(null)
        void load()
      }
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  function refresh() {
    setSession(null)
    try {
      localStorage.setItem('nexus:session', String(Date.now()))
    } catch {}
    void load()
  }
  const changeLanguage = (code: string) => {
    setLang(code)
    document.documentElement.lang = code
    try {
      localStorage.setItem('nexus-lang-v1', JSON.stringify({ code, data: {} }))
    } catch {}
  }
  if (session?.user && !session.user.challenge) {
    if(onAuthenticated)return null
    const access = {
      user: session.user,
      office,
      select: (target: string) => {
        setSession(null)
        void load(target)
      },
      refresh,
    }
    return <Home access={access} key={version} />
  }
  if (!session)
    return (
      <div className="splash">
        <Logo />
        {error ? (
          <>
            <p>{error}</p>
            <button className="primary" onClick={() => void load()}>
              {t('Retry', 'Eseye ankò')}
            </button>
          </>
        ) : (
          <span className="loader" />
        )}
      </div>
    )
  const challenge = !!session.user?.challenge
  const hasChallengePasskey=!!session.user?.passkey
  const challengeUid=session.user?.id||0
  const title = challenge
    ? t('Verify your sign-in', 'Konfime koneksyon an')
    : signup
      ? t('Create your account', 'Kreye kont ou')
      : t('Welcome back', 'Byen retounen')
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    try {
      await account({ op: challenge ? 'verify' : signup ? 'register' : 'login', ...fields })
      refresh()
    } catch (e) {
      setError(message(e, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="authScreen">
      <div className="authHeader">
        <Logo />
        <label className="authLanguage">
          <Globe2 size={18} />
          <select
            aria-label={t('Language', 'Lang')}
            value={lang}
            onChange={(e) => changeLanguage(e.target.value)}
          >
            {Object.entries(native).map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="authGrid">
        <section className="authPanel">
          <h1>{title}</h1>
          <p>
            {challenge
              ? t(
                  'Use the six-digit code from your authenticator.',
                  'Mete sis chif ki nan aplikasyon otantifikasyon w lan.',
                )
              : t(
                  'One account for your appointments, updates and team.',
                  'Yon sèl kont pou randevou, mizajou ak ekip ou.',
                )}
          </p>
          <form className="stack" onSubmit={submit} key={title}>
            {challenge ? (
              <Code t={t} />
            ) : (
              <>
                {signup && (
                  <label>
                    {t('Display name', 'Non pou afiche')}
                    <input name="name" required maxLength={60} autoComplete="name" />
                  </label>
                )}
                <label>
                  {t('Username', 'Non itilizatè')}
                  <input
                    name="login"
                    required
                    minLength={3}
                    maxLength={48}
                    autoCapitalize="none"
                    autoComplete="username"
                    pattern={'[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,47}'}
                  />
                  {signup && (
                    <small>
                      {t(
                        '3–48 letters, numbers, dots, dashes or underscores.',
                        '3–48 lèt, chif, pwen, tirè oswa souliye.',
                      )}
                    </small>
                  )}
                </label>
                <label>
                  {t('Password', 'Modpas')}
                  <input
                    name="password"
                    required
                    type="password"
                    autoComplete={signup ? 'new-password' : 'current-password'}
                    minLength={signup ? 15 : 1}
                    maxLength={160}
                  />
                  {signup && <small>{t('At least 15 characters.', 'Omwen 15 karaktè.')}</small>}
                </label>
              </>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              {busy
                ? '…'
                : challenge
                  ? t('Verify', 'Verifye')
                  : signup
                    ? t('Create account', 'Kreye kont')
                    : t('Sign in', 'Konekte')}
              <ChevronRight size={18} />
            </button>
            {!challenge && session.sso && (
              <a className="ghost" href="/auth/sso">
                {t('Company sign-in', 'Koneksyon konpayi')}
              </a>
            )}
          </form>
          {challenge&&hasChallengePasskey&&<button className="ghost" disabled={passkeyBusy} onClick={async()=>{
            setPasskeyBusy(true);setError('')
            try{
              if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
              const options=await passkeyRequest(challengeUid,{op:'authenticateOptions'})
              const credential=await navigator.credentials.get({publicKey:{
                ...options,challenge:fromBase64url(options.challenge),
                allowCredentials:options.allowCredentials.map((entry:any)=>({...entry,id:fromBase64url(entry.id)})),
              }})
              if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
              const response=credential.response as AuthenticatorAssertionResponse
              const result=await passkeyRequest(challengeUid,{op:'authenticateVerify',response:{
                id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,
                response:{
                  clientDataJSON:toBase64url(response.clientDataJSON),
                  authenticatorData:toBase64url(response.authenticatorData),
                  signature:toBase64url(response.signature),
                  userHandle:response.userHandle?toBase64url(response.userHandle):null,
                },
                clientExtensionResults:credential.getClientExtensionResults(),
              }})
              if(result.verified)refresh()
            }catch(err){setError(message(err,t))}
            finally{setPasskeyBusy(false)}
          }}>{passkeyBusy?'…':t('Use passkey instead','Itilize kle pas')}</button>}
          <details className="recoveryForm"><summary>{t('Recover account','Rekipere kont')}</summary>
            <form className="stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await account({op:'recover',...Object.fromEntries(new FormData(e.currentTarget))});refresh()}catch{setError(t('Check your recovery code and username.','Verifye kòd rekiperasyon an ak non itilizatè w.'))}finally{setBusy(false)}}}>
              <label>{t('Username','Non itilizatè')}<input name="login" required autoComplete="username"/></label>
              <label>{t('Recovery code','Kòd rekiperasyon')}<input name="code" required type="password" minLength={43} maxLength={43} autoComplete="off"/></label>
              <label>{t('New password','Nouvo modpas')}<input name="password" required type="password" minLength={15} maxLength={160} autoComplete="new-password"/></label>
              <button className="ghost" disabled={busy}>{t('Recover account','Rekipere kont')}</button>
            </form>
          </details>
          {challenge ? (
            <button
              className="link"
              onClick={async () => {
                await account({ op: 'logout' })
                refresh()
              }}
            >
              {t('Back to sign in', 'Retounen sou koneksyon')}
            </button>
          ) : (
            <button
              className="link"
              onClick={() => {
                setSignup(!signup)
                setError('')
              }}
            >
              {signup
                ? t('Already registered? Sign in', 'Ou gen kont deja? Konekte')
                : t('Create your account', 'Kreye kont ou')}
            </button>
          )}
          <small className="testnote">
            <ShieldCheck size={15} />{' '}
            {t(
              'Test accounts only. Do not enter health information.',
              'Sèvi ak kont tès sèlman. Pa antre done medikal.',
            )}
          </small>
        </section>
        <section className="authArt">
          <div className="authArtText">
            <span>
              <Check size={17} />
              {t('Service tracking', 'Swivi sèvis')}
            </span>
            <h2>{t('Know when your car is ready.', 'Konnen kilè machin ou pare.')}</h2>
            <p>
              {t(
                'See the latest pickup time directly from the garage.',
                'Gade dènye lè garaj la ba w pou w vin pran machin ou.',
              )}
            </p>
          </div>
          <img src="/garage.png" alt="" />
        </section>
      </div>
    </div>
  )
}
function Code({ t }: { t: Tr }) {
  return (
    <label>
      {t('Authenticator code', 'Kòd otantifikasyon')}
      <input
        required
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="[0-9]{6}"
        maxLength={6}
        name="code"
        placeholder="000000"
      />
    </label>
  )
}
export function Workspaces({ access, t, initial = '' }: { access: Access; t: Tr; initial?: string }) {
  const { user, office, select, refresh } = access
  const [mode, setMode] = useState(initial),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [invite, setInvite] = useState(''),
    [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null)
  const manager = user.memberships.some((x) => x.office === office && x.role === 'manager')
  async function run(op: string, fields: Record<string, string> = {}) {
    setError('')
    setBusy(true)
    try {
      const result = await account({ op, ...fields, ...(op === 'invite' ? { office } : {}) }, user.id)
      if (op === 'setup') {
        setSetup(result)
        setMode('verify')
      }
      if (op === 'invite') setInvite(result.code)
      if (op === 'join') {
        if(result.role==='customer') refresh()
        else select(result.office)
      }
      if (op === 'logout' || op === 'verify') refresh()
    } catch (e) {
      setError(message(e, t))
    } finally {
      setBusy(false)
    }
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void run(mode, Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)
  }
  return (
    <div className="stack">
      <div>
        <strong>{user.name}</strong>
        <small>@{user.login}</small>
      </div>
      {!mode ? (
        <>
          <button className={'row ' + (!office ? 'selected' : '')} onClick={() => select('')}>
            <UserRound size={19} />
            {t('Personal', 'Pèsonèl')}
          </button>
          {user.memberships.map((m) => (
            <button
              className={'row ' + (office === m.office ? 'selected' : '')}
              key={m.office}
              onClick={() => select(m.office)}
            >
              <Building2 size={18} />
              <span className="grow">
                <strong>{provider(m.office).name}</strong>
                <small>
                  {m.role === 'manager' ? t('Manager', 'Manadjè') : t('Employee', 'Anplwaye')}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {manager && (
            <button className="primary" onClick={() => setMode('invite')}>
              {t('Invite a member', 'Envite yon manm')}
            </button>
          )}
          <button className="ghost" onClick={() => setMode('join')}>
            {t('Use invitation code', 'Itilize kòd envitasyon')}
          </button>
          {user.mfa ? (
            <small>
              <ShieldCheck size={16} />{' '}
              {t('Two-step verification enabled', 'Verifikasyon an de etap aktive')}
            </small>
          ) : (
            <button disabled={busy} className="link" onClick={() => run('setup')}>
              <KeyRound size={16} />
              {t('Enable two-step verification', 'Aktive verifikasyon an de etap')}
            </button>
          )}
          <button className="link warn" onClick={() => run('logout')}>
            <LogOut size={17} />
            {t('Sign out', 'Dekonekte')}
          </button>
        </>
      ) : (
        <>
          <form className="stack" onSubmit={submit}>
            {setup && mode === 'verify' && (
              <>
                <p>
                  {t(
                    'Scan with your authenticator or enter this key. Keep it private.',
                    'Eskane ak aplikasyon otantifikasyon w oswa mete kle sa a. Kenbe l sekrè.',
                  )}
                </p>
                <img className="qr" src={setup.qr} alt="QR" />
                <code className="codeText">{setup.secret}</code>
                <Code t={t} />
              </>
            )}
            {mode === 'invite' && !invite && (
              <>
                <label>
                  {t('Username', 'Non itilizatè')}
                  <input required name="login" autoComplete="off" />
                </label>
                <label>
                  {t('Access', 'Aksè')}
                  <select name="role">
                    <option value="employee">{t('Employee', 'Anplwaye')}</option>
                    <option value="customer">{t('Customer', 'Kliyan')}</option>
                  </select>
                </label>
              </>
            )}
            {mode === 'join' && (
              <>
                <label>
                  {t('Invitation code', 'Kòd envitasyon')}
                  <input name="code" required autoComplete="off" maxLength={43} />
                </label>
                {!user.mfa && (
                  <small>
                    {t(
                      'Team members must enable two-step verification first.',
                      'Manm ekip yo dwe aktive verifikasyon an de etap anvan.',
                    )}
                  </small>
                )}
              </>
            )}
            {invite ? (
              <>
                <small>
                  {t(
                    'Share privately with the recipient. Expires in 24 hours.',
                    'Voye l an prive bay moun nan. L ap ekspire nan 24 èdtan.',
                  )}
                </small>
                <code className="codeText">{invite}</code>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => navigator.clipboard?.writeText(invite)}
                >
                  <Copy size={17} />
                  {t('Copy code', 'Kopye kòd')}
                </button>
              </>
            ) : (
              <button className="primary" disabled={busy}>
                {mode === 'verify'
                  ? t('Verify', 'Verifye')
                  : mode === 'invite'
                    ? t('Generate invitation', 'Kreye envitasyon')
                    : t('Join', 'Antre')}
              </button>
            )}
          </form>
          <button
            className="link"
            type="button"
            onClick={() => {
              setMode('')
              setError('')
              setInvite('')
              setSetup(null)
            }}
          >
            {t('Back', 'Retounen')}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  )
}
