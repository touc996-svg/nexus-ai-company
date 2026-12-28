import {NexusMark,WorkspaceShortcut} from './omega-experience'
import {Sparkles,BriefcaseBusiness,LayoutGrid} from 'lucide-react'
import React, { useEffect, useState } from 'react'
import Gate, { account, Workspaces, type User, type Access } from './access'
import Home from './page'
import { api } from './platform'
import { partners, day } from '../lib/hub'
import { translate } from '../lib/languages'
import CommandCenter,{type ModuleKey} from './command-center'
import PublicDemo from './public-demo'
import ReauthenticationBoundary,{reauthCompleteEvent} from './reauth'
import { industries, industryById } from '../lib/industries'

export default function Portal() {
 return <ReauthenticationBoundary><PortalContent/></ReauthenticationBoundary>
}
function PortalContent() {
  const [page, setPage] = useState('public')
  const [demo,setDemo]=useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [office, setOffice] = useState('')
  const [dashboardModule,setDashboardModule]=useState<ModuleKey>('mission')
  const [business, setBusiness] = useState(false)
  const [catalog,setCatalog] = useState([...partners])
  const [query, setQuery] = useState('')
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [industryId,setIndustryId]=useState('technology_it')
  const [industryServices,setIndustryServices]=useState(industryById('technology_it')!.services.join('\n'))

  const sequence = React.useRef(0)
  const [install,setInstall] = useState<(Event & { prompt(): Promise<void> }) | null>(null)
  useEffect(() => {
    const offer = (event: Event) => {
      event.preventDefault()
      setInstall(event as Event & { prompt(): Promise<void> })
    }
    window.addEventListener('beforeinstallprompt', offer)
    return () => window.removeEventListener('beforeinstallprompt', offer)
  }, [])
  async function session() {
    const request = ++sequence.current
    try {
      const r = await fetch('/api/session', { cache: 'no-store' })
      if (!r.ok) throw Error('Connection unavailable')
      const s = await r.json()
      if (request !== sequence.current) return
      if (s.catalog) {partners.splice(0, partners.length, ...s.catalog);setCatalog(s.catalog)}

      const u = s.user?.challenge ? null : s.user
      setUser(u)
      if (!u || (user && user.id !== u.id)) {
        setOffice('')
        setData(null)
        if (page !== 'login') setPage('public')
      }

      if (u && office && !u.memberships.some((m:any)=>m.office===office)) {
        setOffice('')
        setData(null)
        if(page==='dashboard')setPage('workspace')
      }
      if (u && page === 'login') {
        const manager = u.memberships.find((m: any) => m.role === 'manager')
        setOffice(business && manager ? manager.office : '')
        setPage(business ? manager ? 'dashboard' : 'business' : 'workspace')
      }
    } catch {
      setError('Unable to connect. Please try again.')
    }
  }

  useEffect(() => {
    if(demo)return
    void session()
    const changed = (e: StorageEvent) => { if (e.key === 'nexus:session') void session() }
    window.addEventListener('storage', changed)
    window.addEventListener('pageshow', session)
    window.addEventListener(reauthCompleteEvent,session)
    const timer = page === 'login' ? setInterval(session, 1500) : page==='business'?setInterval(session,30000):undefined
    return () => {
      sequence.current++
      clearInterval(timer)
      window.removeEventListener('storage', changed)
      window.removeEventListener('pageshow', session)
      window.removeEventListener(reauthCompleteEvent,session)
    }
  }, [page, business,office,demo])

  useEffect(() => {
    if (page !== 'dashboard' || !user || !office) return
    let active = true
    setData(null)

    async function refresh() {
      try {
        const r = await fetch('/api/hub', {
          cache: 'no-store',
          headers: {
            'X-Nexus-Account': String(user!.id),
            'X-Nexus-Office': office,
          },
        })
        const result = await r.json()
        if (active && [401,403].includes(r.status)) { setData(null); setOffice(''); setPage('public'); return }
        if (!r.ok) throw Error()
        if (active) {
          setData(result.data)
          setError('')
        }
      } catch {
        if (active) {
          setData(null)
          setError('Workspace unavailable. Check your account access.')
        }
      }
    }

    void refresh()
    const timer = setInterval(refresh, 15000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [page, user?.id, office])

  const access: Access = {
    user: user!,
    office,
    select: target => {
      if(target===office)void session()
      setOffice(target)
      setData(null)
      setDashboardModule('mission')
      setPage(user?.memberships.some(m=>m.office===target && m.role==='manager') ? 'dashboard' : 'workspace')
    },
    refresh: () => {
      try { localStorage.setItem('nexus:session',String(Date.now())) } catch {}
      void session()
    },
  }

  function enterBusiness() {
    setDashboardModule('mission')
    setData(null)
    setBusiness(true)
    const membership = user?.memberships.find(m => m.role === 'manager')
    setOffice(membership?.office || '')
    setPage(!user ? 'login' : membership ? 'dashboard' : 'business')
  }

  function enterAccount() {
    setBusiness(false)
    setOffice('')
    setPage(user ? 'workspace' : 'login')
  }

  const brand = <span className="nx-brand">NEXUS<span>AI COMPANY</span></span>

  if (page === 'login') return <>
    <button className="nx-back nx-button" onClick={() => setPage('public')}>
      ← Explore Nexus
    </button>
    <Gate onAuthenticated={()=>void session()} />
  </>

  if (page === 'workspace' && user) return <>
    <div className="nx-workbar">
      <button onClick={() => setPage('public')}>Explore services</button>
      <button onClick={enterBusiness}>Manager portal ↗</button>
    </div>
    <Home access={access} key={`${user.id}:${office}`} />
  </>

  if (page === 'business' && user) return (
    <div className="nx-onboarding omega-onboarding-experience">
      {brand}
      <button onClick={() => setPage('public')}>← Explore services</button>
      <span className="nx-eyebrow">BUSINESS WORKSPACE</span>
      <h1>Build your company’s home.</h1>
      <p>Your team, customers and operations in one workspace.</p>

      {(!user.strong) ? (
        <section className="nx-panel">
          <h2>Secure your manager account</h2>
          <p>Verify your password, registered email/SMS, or passkey to create your company.</p>
          <Workspaces access={access} t={translate('en')} initial="" />
        </section>
      ) : (
        <form className="nx-panel stack" onSubmit={async e => {
          e.preventDefault()
          const f = Object.fromEntries(new FormData(e.currentTarget))
          setBusy(true)
          setError('')
          try {
            const result = await api(access, {
              op: 'business',
              business: {
                name: f.name,
                area: f.area,
                industry: f.industry,
                sector: industryById(String(f.industry))?.sector || 'tech',
                companySize:f.companySize,
                objectives:new FormData(e.currentTarget).getAll('objectives'),
                preferredLanguage:f.preferredLanguage,
                private: true,
                services: String(f.services).split('\n')
                  .filter(s => s.trim()).map(s => [s.trim(), s.trim()]),
                hours: String(f.hours).trim().split(/[, ]+/).map(Number),
              },
            })
            await session()
            setOffice(result.id)
            setPage('dashboard')
          } catch {
            setError('Check your information and try again.')
          } finally {
            setBusy(false)
          }
        }}>
          <label>Company name<input name="name" required maxLength={80} /></label>
          <label>Location<input name="area" required maxLength={100} /></label>
          <label>Company size<select name="companySize" defaultValue="small"><option value="small">Small business</option><option value="medium">Medium business</option><option value="enterprise">Enterprise</option></select></label>
          <label>Preferred language<select name="preferredLanguage" defaultValue="en"><option value="en">English</option><option value="fr">French</option><option value="ht">Haitian Creole</option><option value="es">Spanish</option></select></label>
          <fieldset className="industry-objectives"><legend>Business objectives</legend>{[
            ['customer_service','Improve customer service'],['automation','Automate repetitive work'],
            ['knowledge','Centralize knowledge'],['productivity','Improve productivity'],
            ['growth','Support growth'],['security','Strengthen security'],
          ].map(([value,label])=><label key={value}><input type="checkbox" name="objectives" value={value}/>{label}</label>)}</fieldset>
          <label>Industry<select name="industry" value={industryId} onChange={e=>{setIndustryId(e.target.value);setIndustryServices(industryById(e.target.value)?.services.join('\n')||'')}}>
            {industries.map(industry=><option key={industry.id} value={industry.id}>{industry.label}</option>)}
          </select></label>
          <div className="industry-preview">
            <strong>{industryById(industryId)?.label} operating profile</strong>
            <small>Agents: {industryById(industryId)?.agents.join(' · ')}</small>
            <small>Workflows: {industryById(industryId)?.workflows.join(' · ')}</small>
            <small>Integration requirements: {industryById(industryId)?.integrations.join(' · ')}</small>
            <small>Compliance configuration: {industryById(industryId)?.compliance.join(' · ')}</small>
          </div>
          <label>Services — one per line, up to seven
            <textarea
              name="services"
              required
              rows={4}
              value={industryServices}
              style={{ background: '#11111b', color: '#f4f4fa', borderColor: 'rgba(255,255,255,.12)' }}
              onChange={e=>setIndustryServices(e.target.value)}
            />
          </label>
          <label>Booking hours (New York time, 0–23)<input required name="hours" defaultValue="9,10,11,12,13,14,15,16,17" pattern="[0-9]+(, *[0-9]+)*" /></label>
          <button className="nx-button" disabled={busy}>
            {busy ? 'Creating…' : 'Create company workspace →'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )

  if (page === 'dashboard' && user) {
    const company = partners.find(p => p.id === office)
    const access: Access = {
      user,
      office,
      select: target => {if(user.memberships.some(m=>m.office===target&&m.role==='manager')){setData(null);setOffice(target)}},
      refresh: () => void session(),
    }
    return <CommandCenter key={user.id+':'+office} access={access} data={data} company={company} initialModule={dashboardModule} onCompanySwitch={(target,module)=>{if(target!==office&&user.memberships.some(m=>m.office===target&&m.role==='manager')){setDashboardModule(module);setData(null);setOffice(target)}}}/>
  }

  if(demo)return <PublicDemo onExit={()=>setDemo(false)}/>

  const filtered = catalog.filter(p =>
    `${p.name} ${p.sector} ${p.area} ${p.services.flat().join(' ')}`.toLowerCase().includes(query.toLowerCase())
  )

  return <div className="nx-public omega-public-experience">
    <header className="nx-public-nav">
      {brand}
      <div role="navigation" aria-label="Main navigation">
        {install&&<button onClick={()=>{void install.prompt();setInstall(null)}}>Install Nexus</button>}
        <a href="#services">Explore services</a>
        <a href="#solutions">Platform</a>
        <button onClick={enterBusiness}>For businesses</button>
      </div>
      <button className="nx-button" onClick={enterAccount}>{user ? 'My account ↗' : 'Sign in ↗'}</button>
    </header>

    <section className="nx-hero omega-public-hero">
      <div>
        <span className="nx-eyebrow">AUTONOMOUS ENTERPRISE INTELLIGENCE</span>
        <h1>One Platform.<br /><span className="nx-hero-accent">Infinite Intelligence.</span></h1>
        <p>Connect customer experiences, workforce operations and AI-assisted intelligence in one secure workspace. Configure specialized agents and guided workflows for your organization.</p>
        <div className="nx-hero-actions"><button className="nx-button nx-hero-secondary" onClick={()=>document.getElementById('solutions')?.scrollIntoView?.({behavior:'smooth'})}>Explore Platform</button><button className="nx-button" onClick={()=>setDemo(true)}>Try Live Demo</button><button className="nx-button" onClick={enterAccount}>Personal workspace ↗</button><button className="nx-button nx-hero-secondary" onClick={enterBusiness}>For your business ↗</button></div>
        <small>Connect. Automate. Understand. Evolve.</small>
      </div>
      <div className="omega-public-system">
        <div className="omega-public-core"><NexusMark size="large"/><div><h2>NEXUS ΩMEGA</h2><p>Connected intelligence workspaces</p></div></div>
        <div className="omega-public-paths">
          <WorkspaceShortcut label="Personal AI workspace" description="Services, appointments and reminders" icon={Sparkles} open={enterAccount}/>
          <WorkspaceShortcut label="Enterprise operations" description="Customers, workforce and approvals" icon={BriefcaseBusiness} open={enterBusiness}/>
          <WorkspaceShortcut label="Explore the public demo" description="Isolated, fictional data and interactive previews" icon={LayoutGrid} open={()=>setDemo(true)}/>
        </div>
      </div>
    </section>

    <section id="services" className="nx-directory">
      <div className="nx-title">
        <div><span className="nx-eyebrow">EXPLORE THE DIRECTORY</span><h2>What can we help you with?</h2></div>
        <input aria-label="Search services" placeholder="Search services or providers…" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <div className="nx-provider-grid">
        {filtered.map(p => <article className="nx-provider" key={p.id}>
          <div className="nx-provider-top"><span>{p.sector}</span><span>↗</span></div>
          <h3>{p.name}</h3><p>{p.area}</p>
          <details><summary>View services</summary>{p.services.map((s, i) => <p key={i}>{s[0]}</p>)}</details>
          <button onClick={enterAccount}>{p.private ? 'Sign in for access' : 'Continue to booking'} →</button>
        </article>)}
      </div>
      {!filtered.length && <p>No matching services. Try another search.</p>}
      <small className="nx-directory-note">The initial directory includes fictional providers for testing.</small>
    </section>

    <section className="nx-business-banner">
      <div><span className="nx-eyebrow">FOR YOUR BUSINESS</span><h2>Your team. Your operations.<br />One clear view.</h2><p>Review customer requests, coordinate assignments, and manage approval-gated workflows in a private company workspace.</p></div>
      <button className="nx-button" onClick={enterBusiness}>Open manager portal ↗</button>
    </section>

    <section className="nx-solutions" id="solutions">
      <span className="nx-eyebrow">NEXUS AI COMPANY</span>
      <h2>One Platform. Infinite Intelligence.</h2>
      <h3>Customer experience and operations, connected.</h3>
      <p className="nx-solutions-tagline">Connect. Automate. Understand. Evolve.</p>
      <p>Explore the capabilities available across NEXUS personal and company workspaces. Features that depend on integrations, external AI providers, or regulatory requirements must be configured and verified for each organization.</p>
      <div className="nx-solutions-grid">{[
        'Personal service directory and provider connections',
        'Appointment booking, rescheduling and service updates',
        'Customer and employee workspace views',
        'Request tracking, team assignment and recorded activity',
        'Approval-gated workflows for configured events',
        'Bounded missions with execution traces and manager review',
        'Tenant-scoped knowledge and enterprise records',
        'Role-based access, MFA and passkey reauthentication',
        'Provider usage and budget controls when configured',
        'Industry profiles to help configure a workspace',
      ].map(solution=><article key={solution}><strong>{solution}</strong></article>)}</div>
      <small>AI execution is not live by default and requires a configured provider. Usage and cost reporting depend on returned provider data; no live voice service or automated savings are implied.</small>
      <small>Manager workspaces display measurable counts from their own recorded requests, assignments, customer connections, and execution events.</small>
      <button className="nx-button" onClick={enterBusiness}>Explore the Business Solutions Center ↗</button>
    </section>
  </div>
}
