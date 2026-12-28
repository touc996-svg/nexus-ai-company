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
  passwordStepUp?:boolean
  passkeyBootstrap?:boolean
  strong?:boolean
  contactAuthenticated?:boolean
  contactChannel?:'email'|'sms'|null
  passkey?:boolean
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
    credentials: t('Check your email or username and password.', 'Verifye non itilizatè w ak modpas ou.'),
    unavailable_name: t('Choose another username.', 'Chwazi yon lòt non itilizatè.'),
    mfa_required: t(
      'Verify your identity before joining the team.',
      'Verifye idantite w anvan w antre nan ekip la.',
    ),
    reauth: t('Verify your password or use a fresh security verification to continue.', 'Verifye modpas ou oswa fè yon nouvo verifikasyon sekirite.'),
    invitation: t(
      'This code has expired, was used, or belongs to another account.',
      'Kòd la ekspire, li deja sèvi oswa li pou yon lòt kont.',
    ),
    already_member: t('You already belong to this team.', 'Ou deja nan ekip sa a.'),
    recipient: t('Enter another registered username.', 'Antre non yon lòt itilizatè ki gen kont.'),
    slow_down: t('Too many attempts. Try again later.', 'Twòp tantativ. Eseye ankò pita.'),
    invalid_code:t('That code is invalid, expired or already used. Request a new code if needed.','Kòd la pa bon, li ekspire oswa li deja sèvi.'),
    delivery_unconfigured:t('This delivery channel is not configured. Use your existing sign-in method or contact support.','Mwayen sa a poko disponib. Itilize lòt fason koneksyon an.'),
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
    contactAuth?:{email:boolean;sms:boolean}
  } | null>(null)
  const [lang, setLang] = useState(initialLang),
    [signup, setSignup] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [office, setOffice] = useState(''),
    [version, setVersion] = useState(0)
  const [passkeyBusy,setPasskeyBusy]=useState(false)
  const [rememberPasskey,setRememberPasskey]=useState(false)
  const [contactMode,setContactMode]=useState<'login'|'register'|'recover'|null>(null)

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
      if(s.user)setContactMode(null)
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
      const remember = fields.remember === 'on'
      delete fields.remember
      await account({ op: signup ? 'register' : 'login', ...fields, ...(!challenge && !signup ? {remember} : {}) })
      refresh()
    } catch (e) {
      setError(message(e, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="authScreen omega-auth-experience">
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
                  'Verify with your previously registered email and password, passkey, or saved recovery credential.',
                  'Verifye ak imèl ou, modpas ou oswa kle pas ou.',
                )
              : t(
                  'One account for your appointments, updates and team.',
                  'Yon sèl kont pou randevou, mizajou ak ekip ou.',
                )}
          </p>
          {challenge?(session.user?.contactChannel?<ContactVerification purpose="stepup" uid={challengeUid} channels={session.contactAuth} preferredChannel={session.user.contactChannel} onDone={refresh} t={t}/>:<p>Use a registered passkey or a saved recovery credential below. If neither is available, contact the operator for independently verified account recovery.</p>):!challenge&&contactMode ? <ContactVerification purpose={contactMode} channels={session.contactAuth} onDone={contactMode==='recover'?()=>{setContactMode('login');setError('Password updated. Sign in using your verified contact.')}:refresh} t={t} key={contactMode}/> :
          <form className="stack" onSubmit={submit} key={title}>
            {(
              <>
                {signup && (
                  <label>
                    {t('Display name', 'Non pou afiche')}
                    <input name="name" required maxLength={60} autoComplete="name" />
                  </label>
                )}
                <label>
                  {signup?t('Username','Non itilizatè'):t('Email or username','Imèl oswa non itilizatè')}
                  <input
                    name="login"
                    required
                    minLength={3}
                    maxLength={signup?48:254}
                    autoCapitalize="none"
                    autoComplete="username"
                    pattern={signup?'[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,47}':undefined}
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
            {!challenge && !signup && <label className="rememberDevice"><input type="checkbox" name="remember" /> {t("Keep me signed in on this private device (up to 30 days)", "Kenbe koneksyon mwen sou aparèy prive sa a (jiska 30 jou)")}</label>}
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
          </form>}
          {!challenge&&<div className="auth-methods">
            {contactMode?<button className="ghost" onClick={()=>{setContactMode(null);setSignup(false)}}>Email or username / password</button>:null}
            <button className="link" onClick={()=>setContactMode('register')}>Register with verified email or phone</button>
            <button className="link" onClick={()=>setContactMode('recover')}>Reset password using verified contact</button>
            <button className="link" onClick={()=>setContactMode('login')}>Sign in with verified contact code</button>
          </div>}
          {!challenge&&!signup&&<div className="auth-methods"><button className="ghost" disabled={passkeyBusy} onClick={async()=>{
            setPasskeyBusy(true);setError('')
            try{await signInPasskey(rememberPasskey);refresh()}catch{setError('Passkey sign-in failed or was cancelled. Try password and verified email instead.')}finally{setPasskeyBusy(false)}
          }}>Sign in with passkey / Touch ID</button><label className="rememberDevice"><input type="checkbox" checked={rememberPasskey} onChange={e=>setRememberPasskey(e.target.checked)}/> Remember passkey session (up to 30 days)</label></div>}
          {error&&contactMode&&<p role="alert" className="error">{error}</p>}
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
          {!signup && !contactMode && <details className="recoveryForm"><summary>{t('Recover account','Rekipere kont')}</summary>
            <form className="stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await account({op:'recover',...Object.fromEntries(new FormData(e.currentTarget))});refresh()}catch{setError(t('Check your recovery code and username.','Verifye kòd rekiperasyon an ak non itilizatè w.'))}finally{setBusy(false)}}}>
              <label>{t('Username','Non itilizatè')}<input name="login" required autoComplete="username"/></label>
              <label>{t('Recovery code','Kòd rekiperasyon')}<input name="code" required type="password" minLength={43} maxLength={43} autoComplete="off"/></label>
              <label>{t('New password','Nouvo modpas')}<input name="password" required type="password" minLength={15} maxLength={160} autoComplete="new-password"/></label>
              <button className="ghost" disabled={busy}>{t('Recover account','Rekipere kont')}</button>
            </form>
          </details>}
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
          ) : !contactMode ? (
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
          ) : null}
          <small className="testnote">
            <ShieldCheck size={15} />{' '}
            {t(
              'Use your own contact information. Never share verification codes.',
              'Itilize pwòp enfòmasyon ou. Pa pataje kòd verifikasyon.',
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
export function Workspaces({ access, t, initial = '' }: { access: Access; t: Tr; initial?: string }) {
  const { user, office, select, refresh } = access
  const [mode, setMode] = useState(initial),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [invite, setInvite] = useState('')
  const [showContact,setShowContact]=useState(false)
  const [showStepUp,setShowStepUp]=useState(false)
  const [devices,setDevices]=useState<{id:string;issued:number;lastSeen:number;remembered:boolean;current:boolean}[]|null>(null)
  const manager = user.memberships.some((x) => x.office === office && x.role === 'manager')
  async function run(op: string, fields: Record<string, string> = {}) {
    setError('')
    setBusy(true)
    try {
      const result = await account({ op, ...fields, ...(op === 'invite' ? { office } : {}) }, user.id)
      if (op === 'invite') setInvite(result.code)
      if (op === 'join') {
        if(result.role==='customer') refresh()
        else select(result.office)
      }
      if (op === 'logout' || op==='stepUp') refresh()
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
          {user.passwordStepUp&&<button className="ghost" disabled={busy} onClick={()=>setMode('stepUp')}>Verify password for manager access</button>}
          {user.contactChannel&&<><button className="ghost" onClick={()=>setShowStepUp(!showStepUp)}>Verify password + email/SMS code for manager access</button>{showStepUp&&<ContactVerification purpose="stepup" uid={user.id} preferredChannel={user.contactChannel||undefined} onDone={()=>{setShowStepUp(false);refresh()}} t={t}/>}</>}
          {user.passkeyBootstrap&&<button className="ghost" disabled={busy} onClick={async()=>{setBusy(true);try{await enrollPasskey(user.id);await authenticatePasskey(user.id);refresh()}catch(e){setError(message(e,t))}finally{setBusy(false)}}}>Set up passkey for company access</button>}
          {user.passkey&&<button className="ghost" disabled={busy} onClick={async()=>{setBusy(true);try{await authenticatePasskey(user.id);refresh()}catch(e){setError(message(e,t))}finally{setBusy(false)}}}>Verify using passkey / Touch ID</button>}
          {user.contactChannel?<small>Verified sign-in channel: {user.contactChannel==='email'?'Email':'SMS'}. Contact replacement requires a separate recovery process.</small>:<button className="ghost" onClick={()=>setShowContact(!showContact)}>Link verified email or phone</button>}
          {showContact&&!user.contactChannel&&<ContactVerification purpose="bind" uid={user.id} onDone={()=>{setShowContact(false);refresh()}} t={t}/>}
          <button className="ghost" disabled={busy} onClick={async()=>{try{setDevices((await account({op:'devices'},user.id)).devices)}catch(e){setError(message(e,t))}}}>Manage signed-in devices</button>
          {devices&&<div className="stack device-list">{devices.length===0&&<small>No active devices.</small>}{devices.map(d=><div key={d.id} className="device-row"><span>{d.current?'This device':'Other session'} · {d.remembered?'Remembered':'Standard'}<small>Last active {new Date(d.lastSeen).toLocaleString()}</small></span><button className="ghost" onClick={async()=>{try{await account({op:'revokeDevice',id:d.id},user.id);if(d.current)refresh();else setDevices(devices.filter(x=>x.id!==d.id))}catch(e){setError(message(e,t))}}}>Revoke</button></div>)}</div>}
          <button className="link warn" onClick={() => run('logout')}>
            <LogOut size={17} />
            {t('Sign out', 'Dekonekte')}
          </button>
        </>
      ) : (
        <>
          <form className="stack" onSubmit={submit}>
            {mode==='stepUp'&&<label>Confirm your password<input name="password" required type="password" autoComplete="current-password" maxLength={160}/></label>}
            {mode === 'invite' && !invite && (
              <>
                <label>
                  {t('Username','Non itilizatè')}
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
                {!user.strong && (
                  <small>
                    {t(
                      'Team members must verify using password reauthentication, verified contact or passkey.',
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
                {mode==='stepUp'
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


export async function authenticatePasskey(uid:number){
  if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
  const options=await passkeyRequest(uid,{op:'authenticateOptions'})
  const credential=await navigator.credentials.get({publicKey:{...options,challenge:fromBase64url(options.challenge),allowCredentials:options.allowCredentials.map((entry:any)=>({...entry,id:fromBase64url(entry.id)}))}})
  if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
  const r=credential.response as AuthenticatorAssertionResponse
  const result=await passkeyRequest(uid,{op:'authenticateVerify',response:{id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,response:{clientDataJSON:toBase64url(r.clientDataJSON),authenticatorData:toBase64url(r.authenticatorData),signature:toBase64url(r.signature),userHandle:r.userHandle?toBase64url(r.userHandle):null},clientExtensionResults:credential.getClientExtensionResults()}})
  if(!result.verified)throw Error('passkey_invalid')
}

export function ContactVerification({purpose,uid,channels,preferredChannel,onDone,t}:{purpose:'login'|'register'|'recover'|'bind'|'stepup';uid?:number;channels?:{email:boolean;sms:boolean};preferredChannel?:'email'|'sms';onDone:()=>void;t:Tr}){
 const [channel,setChannel]=useState<'email'|'sms'>(preferredChannel||(channels?.email===false&&channels.sms?'sms':'email'))
 const [address,setAddress]=useState('')
 const [id,setId]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [retryAt,setRetryAt]=useState(0)
 const [seconds,setSeconds]=useState(0)
 useEffect(()=>{const timer=setInterval(()=>setSeconds(Math.max(0,Math.ceil((retryAt-Date.now())/1000))),500);return()=>clearInterval(timer)},[retryAt])
 async function request(data:object){
  const response=await fetch('/api/contact-auth',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(uid||0)},body:JSON.stringify(data)})
  const result=await response.json()
  if(!response.ok)throw Error(result.error)
  return result
 }
 return <section className="contact-auth">
  <form className="stack" onSubmit={async e=>{
   e.preventDefault();setBusy(true);setError('')
   const fields=Object.fromEntries(new FormData(e.currentTarget))
   try{
    if(id){await request({op:'finish',purpose,channel,address,id,code:fields.code,...(purpose==='register'?{name:fields.name,password:fields.password}:purpose==='recover'?{password:fields.password,...(fields.recoveryCode?{recoveryCode:fields.recoveryCode}:{})}:purpose==='login'?{password:fields.password}:{}),remember:fields.remember==='on'});onDone()}
    else{const result=await request({op:'start',purpose,channel,address,...((purpose==='bind'||purpose==='stepup')?{password:fields.password}:{})});setId(result.id);setRetryAt(Date.now()+60000);setSeconds(60)}
   }catch(e){setError(message(e,t))}finally{setBusy(false)}
  }}>
   {!id?<><label>Verification method<select value={channel} onChange={e=>{setChannel(e.target.value as 'email'|'sms');setAddress('')}}><option value="email">Email</option><option value="sms">SMS</option></select></label>
    {channels&&channels[channel]===false&&<p role="status">This channel is not configured by the operator.</p>}
    <label>{channel==='email'?'Email address':'Phone number (international format)'}<input required type={channel==='email'?'email':'tel'} autoComplete={channel==='email'?'email':'tel'} placeholder={channel==='sms'?'+12125550123':undefined} maxLength={254} value={address} onChange={e=>setAddress(e.target.value)}/></label>
    {(purpose==='bind'||purpose==='stepup')&&<label>Current password<input name="password" required type="password" autoComplete="current-password" maxLength={160}/></label>}
   </>:<>
    <p role="status">If this address is eligible and delivery is available, a six-digit code will arrive. It expires in five minutes.</p>
    <label>Verification code<input name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}/></label>
    {purpose==='register'&&<label>Display name<input name="name" required maxLength={60} autoComplete="name"/></label>}
    {(purpose==='register'||purpose==='recover')&&<label>New password<input name="password" required type="password" autoComplete="new-password" minLength={15} maxLength={160}/></label>}
    {purpose==='login'&&<label>Current password<input name="password" required type="password" autoComplete="current-password" maxLength={160}/></label>}
    {purpose==='recover'&&<label>Recovery code (required for team members or accounts with an independent security factor)<input name="recoveryCode" type="password" autoComplete="off" minLength={43} maxLength={43}/></label>}
    {(purpose==='login'||purpose==='register')&&<label className="rememberDevice"><input type="checkbox" name="remember"/> Remember this private device (up to 30 days)</label>}
   </>}
   {error&&<p role="alert" className="error">{error}</p>}
   <button className="primary" disabled={busy||(!id&&channels?.[channel]===false)}>{busy?'…':id?'Verify code':'Request verification code'}</button>
   {id&&<button className="ghost" type="button" disabled={busy||seconds>0} onClick={()=>{setId('');setError('')}}>{seconds>0?'Request again in '+seconds+'s':'Request a new code / change address'}</button>}
  </form>
 </section>
}


async function signInPasskey(remember:boolean){
 if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
 async function request(body:object){
  const r=await fetch('/api/passkey-login',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub'},body:JSON.stringify(body)})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
 }
 const options=await request({op:'loginOptions'})
 const credential=await navigator.credentials.get({publicKey:{...options,challenge:fromBase64url(options.challenge)}})
 if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
 const r=credential.response as AuthenticatorAssertionResponse
 const result=await request({op:'loginVerify',remember,response:{id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,response:{clientDataJSON:toBase64url(r.clientDataJSON),authenticatorData:toBase64url(r.authenticatorData),signature:toBase64url(r.signature),userHandle:r.userHandle?toBase64url(r.userHandle):null},clientExtensionResults:credential.getClientExtensionResults()}})
 if(!result.verified)throw Error('passkey_invalid')
}

async function enrollPasskey(uid:number){
 if(!window.PublicKeyCredential||!navigator.credentials)throw Error('passkey_unavailable')
 const options=await passkeyRequest(uid,{op:'registerOptions'})
 const credential=await navigator.credentials.create({publicKey:{...options,challenge:fromBase64url(options.challenge),user:{...options.user,id:fromBase64url(options.user.id)},excludeCredentials:options.excludeCredentials?.map((entry:any)=>({...entry,id:fromBase64url(entry.id)}))}})
 if(!(credential instanceof PublicKeyCredential))throw Error('passkey_cancelled')
 const r=credential.response as AuthenticatorAttestationResponse
 await passkeyRequest(uid,{op:'registerVerify',response:{id:credential.id,rawId:toBase64url(credential.rawId),type:credential.type,response:{clientDataJSON:toBase64url(r.clientDataJSON),attestationObject:toBase64url(r.attestationObject),transports:r.getTransports?.()||[]},clientExtensionResults:credential.getClientExtensionResults()}})
}
