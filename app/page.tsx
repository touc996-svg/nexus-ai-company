'use client'
import React, { useEffect, useRef, useState } from 'react'
import {
  LayoutGrid,
  CalendarDays,
  Compass,
  Bell,
  History,
  Settings,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Clock3,
  Check,
  ShieldCheck,
  Scissors,
  CarFront,
  Hospital,
  Wrench,
  Laptop,
  MapPin,
  Users,
  Plus,
  Search,
  Mail,
  MessageSquareText,
  CheckCheck,
  Building2,
  Stethoscope,
  X,
  Menu,
  Sparkles,
  Timer,
  CalendarPlus,
  CalendarCheck,
  ClipboardList,
  Activity,
  LockKeyhole,
  ArrowUp,
  AlarmClock,
  Globe2,
  UserRound,
  Info,
  Mic,
  Volume2,
  RefreshCw,
  LogIn,
  UserPlus,
  Boxes,
  Pill,
  FileCheck2,
  Car,
  House,
  BriefcaseBusiness,
  type LucideIcon,
} from 'lucide-react'
import {
  partners,
  provider,
  lines,
  profileNames,
  day,
  instant,
  hours,
  stages,
  flow,
  closed,
  notice,
  texts,
  zone,
  type Copy,
  type Booking,
  type EventItem,
  type Provider,
} from '../lib/hub'
import {
  labels,
  roster,
  ownerLabel,
  type Action,
  type View,
  type Role,
  type Reminder,
} from '../lib/engine'
import {
  native,
  translate,
  nameOfDate,
  understand,
  extra,
  alphabet,
  languageName,
  type Intent,
  type Understanding,
} from '../lib/languages'

const symbols: Record<string, LucideIcon> = {
  auto: CarFront,
  hospital: Stethoscope,
  plan: ShieldCheck,
  barber: Scissors,
  home: House,
  tech: Laptop,
}
function Badge({ kind, small = false }: { kind: string; small?: boolean }) {
  const Icon = symbols[kind] || CalendarDays
  return (
    <span className={'badge ' + kind + (small ? ' small' : '')}>
      <Icon size={small ? 18 : 23} strokeWidth={1.9} />
    </span>
  )
}
function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 42 40" width="39" height="38" aria-hidden>
        <path d="M2 36V10Q2 4 8 4H14L40 31Q40 36 35 36H29L12 18V29Q12 36 2 36" fill="#6747ec" />
        <path d="M40 32V4Q30 4 30 11V22L14 4H9Q4 4 3 8L29 36H34Q39 36 40 32" fill="#8c78ff" />
        <path d="M30 22L40 32V4Q30 4 30 11Z" fill="#5934ce" />
      </svg>
      <div>
        Nexus<span>AI COMPANY</span>
      </div>
    </div>
  )
}
function Dialog({
  title,
  close,
  children,
  dismiss,
}: {
  dismiss: string
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <header className="sheetHead">
          <h2 id="modal-title">{title}</h2>
          <button className="round" aria-label={dismiss} onClick={close}>
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
const empty: View = {
  actor: { role: 'customer', office: 'tire', employee: 0, who: 0 },
  orders: [],
  busy: {},
  registered: [],
  reminders: [],
  log: [],
  me: null,
  revision: 0,
}
const today = () => day(Date.now())
const clock = (t: number) =>
  new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
    hour12: true,
  }).format(t)
function local(t: number) {
  return (
    day(t) +
    'T' +
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: zone,
      hourCycle: 'h23',
    }).format(t)
  )
}
function fromLocal(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return 0
  const t = instant(s.slice(0, 10), Number(s.slice(11, 13))) + Number(s.slice(14)) * 60000
  return [t, t - 3600000, t + 3600000].find((x) => local(x) === s) ?? 0
}
const initials = (name: string) =>
  name.startsWith('WB-')
    ? 'WB'
    : name
        .split(' ')
        .map((a) => a[0])
        .join('')
const moreTime = (m: number) => Date.now() + m * 60000
const recent = (w: View) =>
  w.orders.flatMap((o) => o.events.map((e) => ({ o, e }))).sort((a, b) => b.e.at - a.e.at)

function MemberPicker({
  office,
  value,
  onChange,
  title,
  search,
}: {
  office: string
  value: number
  onChange: (id: number) => void
  title: string
  search: string
}) {
  const [filter, setFilter] = useState('')
  const staff = roster(office)
  const available = staff
    .map((name, id) => ({ name, id }))
    .filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <div className="stackSmall">
      {staff.length > 25 && (
        <label>
          {search} · {staff.length}
          <input
            type="search"
            placeholder="WB-1200"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      )}
      <label>
        {title}
        <select
          value={value}
          onChange={(e) => {
            onChange(+e.target.value)
            setFilter('')
          }}
        >
          <option value={value}>{staff[value]} ✓</option>
          {available
            .filter((m) => m.id !== value)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </select>
      </label>
    </div>
  )
}
export default function Home() {
  const [v, setV] = useState<View>(empty),
    [page, setPage] = useState('home'),
    [panel, setPanel] = useState(''),
    [lang, setLang] = useState('en'),
    [dict, setDict] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState(''),
    [toast, setToast] = useState(''),
    [wait, setWait] = useState(false),
    [nav, setNav] = useState(false),
    [warning, setWarning] = useState('')
  const [oid, setOid] = useState(''),
    [pid, setPid] = useState('tire'),
    [service, setService] = useState(0),
    [date, setDate] = useState(''),
    [slot, setSlot] = useState(0),
    [old, setOld] = useState('')
  const [filter, setFilter] = useState('all'),
    [q, setQ] = useState(''),
    [when, setWhen] = useState(''),
    [note, setNote] = useState(0),
    [rem, setRem] = useState(0)
  const [chosen, setChosen] = useState(empty.actor),
    [signup, setSignup] = useState(2),
    [pick, setPick] = useState('de'),
    [progress, setProgress] = useState('')
  const [ask, setAsk] = useState(''),
    [answer, setAnswer] = useState<({ q: string } & Understanding) | null>(null),
    [thinking, setThinking] = useState(false),
    [mic, setMic] = useState(false)
  const active = useRef<Promise<void> | null>(null),
    writing = useRef(false),
    version = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    recognizer = useRef<any>(null)
  const turn = useRef(0)
  const [now, setNow] = useState(0)
  const t = translate(lang, dict),
    txt = (s: Copy) => t(...s)
  const { actor: a, orders, reminders: rs } = v,
    client = a.role === 'customer',
    manager = a.role === 'manager',
    me = v.me
  const team = roster(a.office)
  const [limit, setLimit] = useState(25)
  const roleName = (role: Role) =>
    role === 'customer'
      ? t('Customer', 'Kliyan')
      : role === 'manager'
        ? t('Manager', 'Manadjè')
        : t('Employee', 'Anplwaye')
  const user = ownerLabel(a),
    business = provider(a.office),
    p = provider(pid),
    o = orders.find((b) => b.id === oid)
  const med = rs.filter((r) => !r.done).sort((x, y) => x.at - y.at),
    due = med.filter((r) => r.fired)
  const updates = recent(v),
    unread = updates.filter((x) => !x.e.seen).length + (client ? due.length : 0)
  const openJobs = orders.filter((o) => !closed(o.stage)).sort((x, y) => x.slot - y.slot)
  const up = openJobs.filter((o) => o.stage === 'confirmed')
  const running = openJobs.filter((o) => o.stage !== 'confirmed'),
    live = running.find((x) => provider(x.pid).sector === 'auto') ?? running[0]
  const dateLabel = (ts: number) =>
    day(ts) === today()
      ? t('Today', 'Jodi a')
      : day(ts) === day(Date.now(), 1)
        ? t('Tomorrow', 'Demen')
        : nameOfDate(ts, lang, { month: 'short', day: 'numeric' })
  const stamp = (ts: number) => dateLabel(ts) + ' · ' + clock(ts)
  const elapsed = (at: number) => {
    const min = Math.floor((now - at) / 60000)
    return min < 1
      ? t('Just now', 'Kounye a')
      : min < 60
        ? min + ' ' + t('min ago', 'min pase')
        : min < 1440
          ? Math.floor(min / 60) + ' ' + t('hr ago', 'èdtan pase')
          : dateLabel(at)
  }
  function notify(s: string) {
    if (timer.current) clearTimeout(timer.current)
    setToast(s)
    timer.current = setTimeout(() => setToast(''), 3600)
  }
  function modal(x: string) {
    setWarning('')
    setNav(false)
    setPanel(x)
    if (x !== 'ask') {
      turn.current++
      setThinking(false)
      recognizer.current?.abort()
      window.speechSynthesis?.cancel()
      setAsk('')
      setAnswer(null)
      setMic(false)
    }
  }
  function go(x: string, f = 'all') {
    modal('')
    setPage(x)
    setLimit(25)
    setFilter(f)
    setQ('')
    window.scrollTo({ top: 0 })
  }
  function setLanguage(code: string, data: Record<string, string> = {}) {
    setLang(code)
    setDict(data)
    document.documentElement.lang = code
    document.documentElement.dir = ['ar', 'he', 'ur', 'fa'].includes(code) ? 'rtl' : 'ltr'
    try {
      localStorage.setItem('nexus-lang-v1', JSON.stringify({ code, data }))
    } catch {}
    modal('')
  }
  const errorMsg = (code: string) =>
    code === 'time'
      ? t('Choose a future time within 90 days.', 'Chwazi yon lè k ap vini nan 90 jou.')
      : code === 'busy'
        ? t('This time is taken. Choose another.', 'Lè sa a okipe. Chwazi yon lòt.')
        : code === 'forbidden'
          ? t('This action is outside your role.', 'Ou pa gen dwa fè aksyon sa a.')
          : code === 'conflict'
            ? t(
                'Data changed in another tab. Review and retry.',
                'Done yo chanje. Verifye epi eseye ankò.',
              )
            : t('Could not sync. Try again.', 'Koneksyon an pa mache. Eseye ankò.')
  async function sync(c?: Action) {
    if (active.current) {
      if (!c) return
      if (writing.current) return
      await active.current
      if (version.current !== v.revision) {
        notify(errorMsg('conflict'))
        return
      }
      if (writing.current) return
    }
    let release!: () => void
    active.current = new Promise<void>((resolve) => {
      release = resolve
    })
    writing.current = !!c
    if (c) {
      setWait(true)
      setWarning('')
    }
    try {
      const res = await fetch(
        '/api/hub',
        c
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Nexus': 'hub' },
              body: JSON.stringify({ revision: version.current, command: c }),
            }
          : { cache: 'no-store' },
      )
      const data = (await res.json()) as { data?: View; id?: string; error?: string }
      if (data.data) {
        const nw: View = data.data
        if (
          !c &&
          version.current &&
          JSON.stringify(nw.actor) !== JSON.stringify(a) &&
          version.current !== nw.revision
        )
          go('home')
        version.current = nw.revision
        setV(nw)
        setFailed('')
        setNow(Date.now())
      }
      if (!res.ok) throw new Error(data.error)
      return data as { data: View; id?: string }
    } catch (e) {
      const code = (e as Error).message
      if (!version.current) setFailed(code)
      else if (c) {
        setWarning(errorMsg(code))
        notify(errorMsg(code))
        if (code === 'conflict') setTimeout(() => sync(), 10)
      } else setFailed(code)
    } finally {
      active.current = null
      writing.current = false
      release()
      if (c) setWait(false)
    }
  }
  const refresh = useRef(sync)
  refresh.current = sync
  useEffect(() => {
    try {
      const l = JSON.parse(localStorage.getItem('nexus-lang-v1') || 'null')
      if (l?.code) setLanguage(l.code, l.data)
      else {
        const preferred = navigator.language.split('-')[0]
        if (native[preferred]) setLanguage(preferred)
      }
    } catch {}
    void refresh.current()
    const interval = setInterval(() => {
      setNow(Date.now())
      if (!document.hidden) void refresh.current()
    }, 20000)
    const focus = () => {
      void refresh.current()
    }
    window.addEventListener('focus', focus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', focus)
    }
  }, [])
  async function act(c: Action, success = '', close = false) {
    const result = await sync(c)
    if (result) {
      if (success) notify(success)
      if (close) modal('')
    }
    return result
  }
  async function detail(b: Booking) {
    setOid(b.id)
    setPid(b.pid)
    setNote(0)
    setWhen(local(Math.max(moreTime(30), b.due, b.slot + 3600000)))
    modal('detail')
    await sync({ op: 'open', id: b.id })
  }
  function switcher() {
    setChosen(a)
    modal('workspace')
  }
  function book(biz: string, previous?: Booking) {
    setPid(biz)
    setService(previous?.service ?? 0)
    setOld(previous?.id ?? '')
    setSlot(0)
    setDate(day(Date.now(), instant(today(), 17) > Date.now() ? 0 : 1))
    modal('book')
  }
  function addReminder(typ = 0) {
    setRem(typ)
    setWhen(local(moreTime(60)))
    modal('add')
  }
  async function confirmBooking() {
    const result = await act(
      old ? { op: 'move', id: old, slot } : { op: 'book', slot, pid, service },
      old
        ? t('Appointment rescheduled', 'Randevou deplase')
        : t('Booking confirmed', 'Randevou konfime'),
    )
    if (result) {
      setOid(result.id || old)
      modal('detail')
    }
  }
  async function enter() {
    const r = await act({ op: 'switch', ...chosen })
    if (r) go('home')
  }
  async function speak(q: string) {
    if (!q.trim() || thinking) return
    setWarning('')
    setThinking(true)
    setAsk('')
    const ticket = ++turn.current
    try {
      const i = suggestions.indexOf(q)
      const r =
        !native[lang] && i !== -1
          ? {
              intent: (['vehicle', 'next', 'booking', 'reminder'] as const)[i],
              model: false,
              locale: lang,
              sector: ['auto', 'all', 'barber', 'all'][i],
            }
          : await understand(q.trim().slice(0, 200), lang, answer ?? undefined)
      if (turn.current === ticket) setAnswer({ q, ...r })
    } finally {
      if (turn.current === ticket) setThinking(false)
    }
  }
  function listen() {
    if (mic) {
      recognizer.current?.stop()
      return
    }
    const w = window as any,
      Voice = w.SpeechRecognition ?? w.webkitSpeechRecognition
    const fallback = () => {
      setMic(false)
      setWarning(
        t(
          'Local dictation is unavailable. Type or tap a question.',
          'Dikte lokal pa disponib. Ekri oswa chwazi yon kesyon.',
        ),
      )
    }
    if (!Voice) return fallback()
    const s = new Voice()
    if (!('processLocally' in s)) return fallback()
    s.processLocally = true
    s.lang =
      ({ en: 'en-US', ht: 'ht-HT', fr: 'fr-FR', es: 'es-US' } as Record<string, string>)[lang] || lang
    s.onresult = (e: any) => {
      setAsk(e.results[0][0].transcript)
    }
    s.onerror = fallback
    s.onend = () => setMic(false)
    recognizer.current = s
    try {
      s.start()
      setMic(true)
    } catch {
      fallback()
    }
  }
  function play(text: string, voiceLang: string) {
    const voice = window.speechSynthesis
      ?.getVoices()
      .find((x) => x.localService && x.lang.split('-')[0] === voiceLang.split('-')[0])
    if (!voice)
      return setWarning(t('No local voice for this language.', 'Pa gen vwa lokal pou lang sa a.'))
    const audio = new SpeechSynthesisUtterance(text)
    audio.voice = voice
    audio.lang = voice.lang
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(audio)
  }
  async function moreLanguages() {
    setWarning('')
    const tr = (window as any).Translator
    if (!tr)
      return setWarning(
        t(
          'This browser only supports the four built-in languages here.',
          'Navigatè sa a ka itilize kat lang ki deja disponib yo sèlman.',
        ),
      )
    const options = { sourceLanguage: 'en', targetLanguage: pick }
    let model: any
    try {
      setProgress('…')
      model = await tr.create({
        ...options,
        monitor: (m: any) =>
          m.addEventListener('downloadprogress', (e: any) =>
            setProgress(Math.round(e.loaded * 100) + '%'),
          ),
      })
      const reverse = await tr.create({ sourceLanguage: pick, targetLanguage: 'en' })
      reverse.destroy()
      const list = alphabet(),
        result: Record<string, string> = {}
      for (const x of list) {
        result[x] = await model.translate(x)
        setProgress(Object.keys(result).length + ' / ' + list.length)
      }
      setLanguage(pick, result)
    } catch {
      setWarning(
        t(
          'Translation unavailable. Choose a built-in language.',
          'Tradiksyon pa disponib. Chwazi yon lang ki deja la.',
        ),
      )
    } finally {
      model?.destroy()
      setProgress('')
    }
  }
  if (!v.revision)
    return (
      <div className="splash">
        <Logo />
        {failed ? (
          <>
            <p>{errorMsg(failed)}</p>
            <button className="primary" onClick={() => sync()}>
              {t('Retry', 'Eseye ankò')}
            </button>
          </>
        ) : (
          <span className="loader" />
        )}
      </div>
    )
  const tabs: [string, LucideIcon, string][] = [
    ['home', LayoutGrid, t('Overview', 'Akèy')],
    [
      'bookings',
      client ? CalendarDays : ClipboardList,
      client ? t('My bookings', 'Randevou m yo') : t('Work queue', 'Dosye travay'),
    ],
    ...((client
      ? [
          ['explore', Compass, t('Find services', 'Chèche sèvis')],
          ['reminders', AlarmClock, t('Reminders', 'Rapèl')],
          ['updates', Bell, t('Notifications', 'Notifikasyon')],
        ]
      : manager
        ? [
            ['team', Users, t('My team', 'Ekip mwen')],
            ['monitor', Activity, t('Monitoring', 'Siveyans')],
          ]
        : []) as [string, LucideIcon, string][]),
    ['history', History, t('Activity log', 'Istorik')],
  ]
  const head =
    page === 'home'
      ? client
        ? t('Welcome back,', 'Byen retounen,') + ' ' + user.split(' ')[0]
        : business.name
      : tabs.find((x) => x[0] === page)?.[2]
  const navigation = (
    <>
      <div className="logorow">
        <Logo />
        <button className="mobile round" onClick={() => setNav(false)} aria-label={t('Close', 'Fèmen')}>
          <X />
        </button>
      </div>
      <button className="switcher" onClick={switcher}>
        <span className="swicon">
          {client ? <UserRound size={18} /> : <BriefcaseBusiness size={18} />}
        </span>
        <span>{client ? t('Personal', 'Pèsonèl') : roleName(a.role)}</span>
        <ChevronDown size={16} />
      </button>
      <nav>
        {tabs.map(([key, Icon, label]) => (
          <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}>
            <Icon size={19} />
            {label}
            {key === 'updates' && unread > 0 ? <b className="count">{unread}</b> : null}
          </button>
        ))}
      </nav>
      {client ? (
        <div className="subnav">
          <h4>{t('My providers', 'Patnè mwen yo')}</h4>
          {me?.links.slice(0, 5).map((k) => {
            const b = provider(k)
            return (
              <button
                key={k}
                onClick={() => {
                  setPid(k)
                  modal('provider')
                }}
              >
                <Badge kind={b.sector} small />
                {b.name}
              </button>
            )
          })}
          <button className="mutebtn" onClick={() => go('explore')}>
            <Plus size={18} />
            {t('Add provider', 'Ajoute patnè')}
          </button>
        </div>
      ) : (
        <div className="subnav">
          <h4>{t('Current location', 'Kote w ye')}</h4>
          <button onClick={switcher}>
            <Badge small kind={business.sector} />
            {business.name}
          </button>
        </div>
      )}
      <div className="sidefoot">
        <button
          onClick={() => {
            setChosen({ ...a, role: client ? 'manager' : 'customer' })
            modal('workspace')
          }}
        >
          {client ? <Building2 size={19} /> : <UserRound size={19} />}
          {client ? t('Business portal', 'Espas biznis') : t('Personal portal', 'Espas pèsonèl')}
        </button>
        <button onClick={() => modal('settings')}>
          <Settings size={19} />
          {t('Settings', 'Paramèt')}
        </button>
        <div className="demoline">
          <LockKeyhole size={14} />
          {t('Local workspace', 'Espas lokal')}
        </div>
      </div>
    </>
  )
  const status = (b: Booking) => (
    <span className={'status ' + b.stage}>
      <i />
      {txt(stages(provider(b.pid))[b.stage])}
    </span>
  )
  function row(b: Booking) {
    const biz = provider(b.pid)
    return (
      <button key={b.id} className="row" onClick={() => detail(b)}>
        <Badge kind={biz.sector} />
        <div className="grow">
          <strong>{txt(biz.services[b.service])}</strong>
          <small>{client ? biz.name : profileNames[b.who] + ' · ' + b.id}</small>
        </div>
        {page === 'home' && client && b.stage === 'confirmed' ? (
          <div className="right">
            <strong>{dateLabel(b.slot)}</strong>
            <small>{clock(b.slot)}</small>
          </div>
        ) : (
          <div className="right">
            {status(b)}
            <small>{stamp(b.slot)}</small>
          </div>
        )}
        <ChevronRight size={17} className="chev" />
      </button>
    )
  }
  function update({ o: b, e }: { o: Booking; e: EventItem }) {
    const biz = provider(b.pid),
      Icon =
        e.change === 'working'
          ? Wrench
          : e.change === 'confirmed'
            ? CalendarCheck
            : e.change === 'note'
              ? MessageSquareText
              : e.change === 'delay'
                ? Timer
                : FileCheck2
    return (
      <button key={e.id} className="row upRow" onClick={() => detail(b)}>
        <span className={'updateIcon ' + biz.sector}>
          <Icon size={19} />
        </span>
        <span className="grow">
          <strong>
            {txt(notice(b, e))}
            {!e.seen && <i className="dot" />}
          </strong>
          <small>{biz.name}</small>
        </span>
        <time>{elapsed(e.at)}</time>
      </button>
    )
  }
  const section = (title: string, to: string, extra?: number) => (
    <div className="sectionhead">
      <h2>
        {title}
        {extra !== undefined && <span className="tally">{extra}</span>}
      </h2>
      <button className="link" onClick={() => go(to)}>
        {t('View all', 'Wè tout')}
      </button>
    </div>
  )
  const no = (caption: string) => (
    <div className="blank">
      <CalendarDays size={26} />
      <p>{caption}</p>
      {client && (
        <button className="link" onClick={() => go('explore')}>
          {t('Find services', 'Chèche sèvis')}
        </button>
      )}
    </div>
  )
  const home = (
    <>
      {live ? (
        <section className={'hero ' + (provider(live.pid).sector === 'auto' ? 'automotive' : '')}>
          {provider(live.pid).sector === 'auto' ? (
            <div className="art" aria-hidden />
          ) : (
            <div className="altArt">
              <Badge kind={provider(live.pid).sector} />
            </div>
          )}
          <div className="heroText">
            {status(live)}
            <h2>{txt(provider(live.pid).services[live.service])}</h2>
            <div className="shop">
              <MapPin size={17} />
              {provider(live.pid).name}
            </div>
            {live.stage !== 'ready' && !provider(live.pid).private && (
              <div className="eta">
                <Clock3 size={17} />
                {['auto', 'tech'].includes(provider(live.pid).sector)
                  ? t('Est. pickup', 'Lè yo prevwa a')
                  : t('Est. finish', 'Lè sèvis la ap fini')}
                <strong>{stamp(live.due)}</strong>
              </div>
            )}
            <button className="dark" onClick={() => detail(live)}>
              <Activity size={17} />
              {t('Track progress', 'Suiv pwogrè')}
            </button>
          </div>
        </section>
      ) : (
        <section className="hero alt">
          <div className="altArt">
            <Badge kind={up[0] ? provider(up[0].pid).sector : 'calendar'} />
          </div>
          <div className="heroText">
            <h4>{up[0] ? stamp(up[0].slot) : t('Welcome to Nexus', 'Byenveni sou Nexus')}</h4>
            <h2>
              {up[0]
                ? txt(provider(up[0].pid).services[up[0].service])
                : t('Find your next service', 'Chèche pwochen sèvis ou')}
            </h2>
            <p>
              {up[0]
                ? provider(up[0].pid).name
                : t(
                    'Connect with a provider to book your first visit.',
                    'Konekte ak yon patnè pou premye randevou w.',
                  )}
            </p>
            <button className="dark" onClick={() => (up[0] ? detail(up[0]) : go('explore'))}>
              {up[0] ? t('View details', 'Wè detay') : t('Find services', 'Chèche sèvis')}
            </button>
          </div>
        </section>
      )}
      {due.length > 0 && (
        <button className="banner" onClick={() => go('reminders')}>
          <AlarmClock size={19} />
          {t('Reminder due', 'Lè rapèl la rive')} · {txt(labels[due[0].type])}
          <ChevronRight size={18} />
        </button>
      )}
      <section className="categories">
        {section(t('Book a service', 'Rezève yon sèvis'), 'explore')}
        <div className="tiles">
          {Object.keys(lines)
            .slice(0, 5)
            .map((kind) => (
              <button key={kind} onClick={() => go('explore', kind)}>
                <Badge kind={kind} />
                <strong>{txt(lines[kind])}</strong>
              </button>
            ))}
        </div>
      </section>
      <div className="columns">
        <section className="card">
          {section(t('Upcoming bookings', 'Randevou k ap vini'), 'bookings', up.length)}
          {up.length
            ? up.slice(0, 3).map(row)
            : no(t('No upcoming bookings', 'Pa gen randevou k ap vini'))}
        </section>
        <section className="card">
          {section(t('Recent updates', 'Dènye mizajou'), 'updates')}
          {updates.length
            ? updates.slice(0, 3).map(update)
            : no(t('No updates yet', 'Pa gen mizajou pou kounye a'))}
        </section>
      </div>
    </>
  )

  function pills(items: [string, string][]) {
    return (
      <div className="pills">
        {items.map(([id, label]) => (
          <button key={id} className={filter === id ? 'selected' : ''} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </div>
    )
  }
  const searched = (x: string) => x.toLowerCase().includes(q.toLowerCase().trim())
  const search = (
    <label className="search">
      <Search size={19} />
      <input
        aria-label={t('Search', 'Chèche')}
        placeholder={t('Search', 'Chèche')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {q && (
        <button onClick={() => setQ('')}>
          <X size={18} />
        </button>
      )}
    </label>
  )
  const people = partners.filter(
    (x) =>
      (filter === 'all' || x.sector === filter) &&
      searched([x.area, x.name, txt(lines[x.sector]), ...x.services.map(txt)].join(' ')),
  )
  const explore = (
    <>
      {search}
      {pills([
        ['all', t('All services', 'Tout sèvis')],
        ...Object.entries(lines).map(([id, label]) => [id, txt(label)] as [string, string]),
      ])}
      <div className="grid">
        {people.map((b) => (
          <div key={b.id} className="card biz">
            <div className="between">
              <Badge kind={b.sector} />
              {me?.links.includes(b.id) ? (
                <span className="linked">
                  <Check size={14} />
                  {t('Connected', 'Konekte')}
                </span>
              ) : (
                <span className="hint">{txt(lines[b.sector])}</span>
              )}
            </div>
            <h3>{b.name}</h3>
            <small>
              <MapPin size={15} />
              {b.area}, NY
            </small>
            <p>{b.services.map(txt).join(' · ')}</p>
            <div className="buttons">
              <button className="primary" onClick={() => book(b.id)}>
                {me?.links.includes(b.id)
                  ? t('Book now', 'Rezève')
                  : t('Connect & book', 'Konekte epi rezève')}
              </button>
              <button
                className="ghost"
                onClick={() => {
                  setPid(b.id)
                  modal('provider')
                }}
              >
                {t('Details', 'Detay')}
              </button>
            </div>
          </div>
        ))}
      </div>
      {people.length === 0 && (
        <p className="blank">{t('No matching services', 'Pa gen sèvis ki koresponn')}</p>
      )}
    </>
  )
  const visible = [...orders]
    .sort((x, y) => Number(closed(x.stage)) - Number(closed(y.stage)) || x.slot - y.slot)
    .filter(
      (b) =>
        (filter === 'all' ||
          (filter === 'active' && !closed(b.stage)) ||
          (filter === 'past' && closed(b.stage)) ||
          filter === 'emp' + b.assignee) &&
        searched(
          [
            provider(b.pid).name,
            txt(provider(b.pid).services[b.service]),
            b.id,
            client ? '' : profileNames[b.who],
          ].join(' '),
        ),
    )
  const bookings = (
    <>
      {search}
      {pills([
        ['all', t('All', 'Tout')],
        ['active', t('Active', 'Aktif')],
        ['past', t('Past', 'Achiv')],
        ...(manager
          ? team.flatMap((n, i) =>
              team.length < 20 || filter === 'emp' + i || openJobs.some((b) => b.assignee === i)
                ? [['emp' + i, n] as [string, string]]
                : [],
            )
          : []),
      ])}
      <section className="card">
        {visible.length
          ? visible.map(row)
          : no(t('No matching bookings', 'Pa gen randevou ki koresponn'))}
      </section>
    </>
  )
  function reminderLine(r: Reminder) {
    return (
      <div key={r.id} className="row wrap">
        <span className="badge barber">{r.type === 0 ? <Pill /> : <AlarmClock />}</span>
        <div className="grow">
          <strong>{txt(labels[r.type])}</strong>
          <small>
            {stamp(r.at)} ·{' '}
            {r.done
              ? t('Acknowledged', 'Ou konfime')
              : r.fired
                ? t('Reminder due', 'Lè rapèl la rive')
                : t('Scheduled', 'Pwograme')}
          </small>
          {r.fired && (
            <small>
              {t('Simulated alerts', 'Alèt simile')} · {r.channels.join(' · ').toUpperCase()}
            </small>
          )}
        </div>
        {!r.done && (
          <div className="buttons">
            <button
              className="ghost"
              onClick={() =>
                act({ op: 'snooze', id: r.id }, t('Postponed by 10 minutes', 'Ranvwaye pou 10 minit'))
              }
            >
              +10 min
            </button>
            <button
              className="primary"
              onClick={() => act({ op: 'complete', id: r.id }, t('Acknowledged', 'Ou konfime'))}
            >
              <Check size={17} />
              {t('Dismiss', 'Konfime')}
            </button>
            <button
              className="round"
              aria-label={t('Remove reminder', 'Efase rapèl')}
              onClick={() => act({ op: 'remove', id: r.id }, t('Reminder removed', 'Rapèl efase'))}
            >
              <X size={18} />
            </button>
          </div>
        )}
      </div>
    )
  }
  const reminders = (
    <>
      <div className="callout">
        <Info />
        {t(
          'Personal reminders only. Use fictional data. Alerts refresh while this demo is open.',
          'Rapèl pèsonèl sèlman. Itilize done fiktif. Alèt yo parèt pandan demo a ouvè.',
        )}
      </div>
      <button className="primary" onClick={() => addReminder()}>
        <Plus />
        {t('Add reminder', 'Ajoute rapèl')}
      </button>
      <section className="card gap">
        {med.length ? (
          med.map(reminderLine)
        ) : (
          <p className="blank">{t('No pending reminders', 'Pa gen rapèl annatant')}</p>
        )}
      </section>
      {rs.some((r) => r.done) && (
        <>
          <h2 className="gap">{t('Acknowledged', 'Ou konfime')}</h2>
          <section className="card gap">{rs.filter((r) => r.done).map(reminderLine)}</section>
        </>
      )}
    </>
  )
  const updatesPage = (
    <>
      <div className="between">
        <button className="link" onClick={() => modal('settings')}>
          <Settings size={17} />
          {t('Alert preferences', 'Paramèt alèt')}
        </button>
        <button
          className="ghost"
          onClick={() =>
            act({ op: 'read' }, t('Booking updates marked as read', 'Mizajou randevou yo make kòm li'))
          }
        >
          <CheckCheck size={17} />
          {t('Mark all as read', 'Make tout kòm li')}
        </button>
      </div>
      <div className="callout">
        <LockKeyhole />
        {t(
          'Email and SMS are previews. Private messages only direct you to sign in.',
          'Imèl ak SMS yo se egzanp. Mesaj prive yo di w konekte sèlman.',
        )}
      </div>
      {due.map(reminderLine)}
      <section className="card">
        {updates.length
          ? updates.map(({ o: b, e }) => (
              <button className="row wrap" key={e.id} onClick={() => detail(b)}>
                <Badge kind={provider(b.pid).sector} />
                <span className="grow">
                  <strong>
                    {txt(notice(b, e))}
                    {!e.seen && <i className="dot" />}
                  </strong>
                  <small>
                    {provider(b.pid).name} · {stamp(e.at)}
                  </small>
                  {e.channels.length > 1 && (
                    <small className="preview">
                      {e.channels.slice(1).join(' / ').toUpperCase()} ·{' '}
                      {provider(b.pid).private
                        ? t(
                            'A private update is available. Sign in to view it.',
                            'Gen yon mizajou prive. Konekte pou w wè li.',
                          )
                        : provider(b.pid).name +
                          ' · ' +
                          txt(notice(b, e)) +
                          (e.change === 'delay' ? ' · ' + stamp(e.due) : '')}
                    </small>
                  )}
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          : no(t('No updates yet', 'Pa gen mizajou pou kounye a'))}
      </section>
    </>
  )
  const events: Record<string, string> = {
    switch: t('Workspace opened', 'Espas ouvè'),
    signup: t('Profile created', 'Pwofil kreye'),
    connect: t('Provider connected', 'Patnè konekte'),
    open: t('Booking viewed', 'Dosye konsilte'),
    move: t('Appointment rescheduled', 'Randevou deplase'),
    cancel: t('Canceled', 'Anile'),
    assign: t('Assigned', 'Asiyen'),
    message: t('Update sent', 'Mizajou voye'),
    preferences: t('Alert preferences changed', 'Paramèt alèt chanje'),
    read: t('Notifications read', 'Notifikasyon li'),
    remind: t('Reminder created', 'Rapèl kreye'),
    complete: t('Reminder dismissed', 'Rapèl konfime'),
    remove: t('Reminder removed', 'Rapèl efase'),
    snooze: t('Reminder postponed', 'Rapèl ranvwaye'),
    alert: t('Reminder triggered', 'Rapèl aktive'),
    eta: t('Estimated time updated', 'Lè yo prevwa a chanje'),
    ...Object.fromEntries(Object.entries(stages(business)).map(([k, x]) => [k, txt(x)])),
  }
  const logs = v.log.filter(
    (l) =>
      searched([l.by, l.ref, events[l.action] ?? l.action, provider(l.office)?.name].join(' ')) &&
      (filter === 'all' || filter === l.outcome),
  )
  function audit(slice = false) {
    return (
      <section className="card gap">
        {(slice ? logs.slice(0, 5) : logs).map((l, i) => (
          <div className="row" key={i}>
            <span className={'updateIcon ' + (l.outcome === 'blocked' ? 'barber' : 'plan')}>
              {l.outcome === 'blocked' ? <LockKeyhole size={18} /> : <Activity size={18} />}
            </span>
            <span className="grow">
              <strong>
                {l.outcome === 'blocked' ? t('Blocked', 'Bloke') + ' · ' : ''}
                {events[l.action] ?? l.action} {l.ref ? ' · ' + l.ref : ''}
              </strong>
              <small>
                {l.by}
                {l.office ? ' · ' + provider(l.office).name : ''}
              </small>
            </span>
            <small className="right">{stamp(l.at)}</small>
          </div>
        ))}
        {logs.length === 0 && (
          <p className="blank">{t('No matching activity', 'Pa gen aktivite ki koresponn')}</p>
        )}
      </section>
    )
  }
  const history = (
    <>
      {search}
      {!client &&
        pills([
          ['all', t('All', 'Tout')],
          ['ok', t('Successful', 'Reyisi')],
          ['blocked', t('Blocked', 'Bloke')],
        ])}
      {audit()}
    </>
  )
  const directory =
    page === 'team' ? team.map((name, i) => ({ name, i })).filter((m) => searched(m.name)) : []
  const teamPage = (
    <>
      {search}
      <div className="between">
        <h3>{t('My team', 'Ekip mwen')}</h3>
        <small>
          {directory.length} / {team.length} · {t('Demo profiles', 'Pwofil fiktif')}
        </small>
      </div>
      <section className="card gap">
        {directory.slice(0, limit).map(({ name, i }) => (
          <div key={name} className="row wrap">
            <span className="avatar">{initials(name)}</span>
            <div className="grow">
              <strong>{name}</strong>
              <small>
                {openJobs.filter((x) => x.assignee === i).length} ·{' '}
                {t('Active assignments', 'Dosye aktif')}
              </small>
            </div>
            <button className="ghost" onClick={() => go('bookings', 'emp' + i)}>
              {t('View work', 'Wè travay')}
            </button>
          </div>
        ))}
        <div className="pad hint">
          {t(
            'Open a booking to reassign it. Each employee sees only their assigned work.',
            'Louvri yon dosye pou chanje responsab la. Chak anplwaye wè travay pa li sèlman.',
          )}
        </div>
        {limit < directory.length && (
          <button className="link pad" onClick={() => setLimit((n) => n + 25)}>
            {t('Show more', 'Montre plis')}
          </button>
        )}
      </section>
    </>
  )
  const staff = (
    <>
      {page === 'monitor' && (
        <div className="callout">
          <Info />
          {t(
            'Local audit view for this provider. AWS CloudWatch is not connected.',
            'Istorik lokal pou patnè sa a. AWS CloudWatch pa konekte.',
          )}
        </div>
      )}
      <div className="grid stats">
        {(page === 'monitor'
          ? [
              [t('Events', 'Evènman'), v.log.length],
              [t('Blocked', 'Bloke'), v.log.filter((l) => l.outcome === 'blocked').length],
              [
                t('Updates', 'Mizajou'),
                v.log.filter((l) => ['eta', 'message'].includes(l.action)).length,
              ],
            ]
          : [
              [t('Open bookings', 'Dosye ouvè'), openJobs.length],
              [t('In progress', 'An kou'), running.length],
              [t('Completed', 'Fini'), orders.filter((x) => x.stage === 'closed').length],
            ]
        ).map(([k, n]) => (
          <div className="card pad" key={k}>
            <small>{k}</small>
            <h2>{n}</h2>
          </div>
        ))}
      </div>
      {page !== 'monitor' && (
        <section className="card gap">
          {section(t('Work queue', 'Dosye travay'), 'bookings')}
          {openJobs.length
            ? openJobs.slice(0, 6).map(row)
            : no(t('No active bookings', 'Pa gen dosye aktif'))}
        </section>
      )}
      <div className="gap">
        {section(t('Activity log', 'Istorik'), 'history')}
        {audit(true)}
      </div>
    </>
  )
  function serviceInfo(b: Booking) {
    const biz = provider(b.pid),
      next = flow[flow.indexOf(b.stage) + 1],
      done = closed(b.stage)
    return (
      <>
        <div className="row plain">
          <Badge kind={biz.sector} />
          <div className="grow">
            <strong>{txt(biz.services[b.service])}</strong>
            <small>{biz.name}</small>
          </div>
          {status(b)}
        </div>
        <div className="infobox">
          <div>
            <small>{client ? t('Location', 'Adrès') : t('Customer', 'Kliyan')}</small>
            <strong>{client ? biz.area + ', NY' : profileNames[b.who]}</strong>
          </div>
          <div>
            <small>{t('Appointment', 'Randevou')}</small>
            <strong>{stamp(b.slot)}</strong>
          </div>
          {!done && !biz.private && b.stage !== 'ready' && (
            <div>
              <small>{t('Estimated finish', 'Lè sèvis la ap fini')}</small>
              <strong>{stamp(b.due)}</strong>
            </div>
          )}
          {!client && (
            <div>
              <small>{t('Assigned to', 'Responsab')}</small>
              <strong>{team[b.assignee ?? 0]}</strong>
            </div>
          )}
        </div>
        {client && b.stage === 'confirmed' && (
          <div className="buttons">
            <button className="ghost" onClick={() => book(b.pid, b)}>
              {t('Reschedule', 'Chanje lè')}
            </button>
            <button className="ghost warn" onClick={() => modal('cancel')}>
              {t('Cancel booking', 'Anile randevou')}
            </button>
          </div>
        )}
        {!client && !done && (
          <div className="stack actions">
            {manager && (
              <MemberPicker
                key={b.id}
                office={b.pid}
                title={t('Assign employee', 'Chwazi anplwaye')}
                search={t('Search', 'Chèche')}
                value={b.assignee ?? 0}
                onChange={(employee) =>
                  act({ op: 'assign', id: b.id, employee }, t('Assigned', 'Asiyen'))
                }
              />
            )}
            <button
              className="primary"
              onClick={() => act({ op: 'advance', id: b.id }, t('Status updated', 'Estati chanje'))}
            >
              <CheckCheck size={18} />
              {t('Next status', 'Pwochen etap')} · {txt(stages(biz)[next])}
            </button>
            {b.stage !== 'ready' && !biz.private && (
              <label>
                {t('Estimated finish', 'Lè sèvis la ap fini')} (ET)
                <div className="inline">
                  <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  <button
                    className="ghost"
                    onClick={() =>
                      act(
                        { op: 'eta', id: b.id, at: fromLocal(when) },
                        t('Estimated time updated', 'Lè yo prevwa a chanje'),
                      )
                    }
                  >
                    {t('Update', 'Chanje')}
                  </button>
                </div>
              </label>
            )}
            <label>
              {t('Send portal update', 'Voye mizajou sou pòtay la')}
              <div className="inline">
                <select value={note} onChange={(e) => setNote(+e.target.value)}>
                  {texts.map((m, i) => (
                    <option value={i} key={i}>
                      {txt(m)}
                    </option>
                  ))}
                </select>
                <button
                  className="ghost"
                  onClick={() =>
                    act({ op: 'message', id: b.id, note }, t('Update sent', 'Mizajou voye'))
                  }
                >
                  {t('Send', 'Voye')}
                </button>
              </div>
            </label>
          </div>
        )}
        {client && (
          <div className="buttons gapSmall">
            {done ? (
              <button className="primary" onClick={() => book(b.pid)}>
                {t('Book again', 'Rezève ankò')}
              </button>
            ) : (
              <button className="link" onClick={() => addReminder(biz.private ? 4 : 3)}>
                <AlarmClock size={17} />
                {t('Add reminder', 'Ajoute rapèl')}
              </button>
            )}
            {biz.sector === 'hospital' && (
              <button className="link" onClick={() => addReminder(0)}>
                <Pill size={17} />
                {t('Medication reminder', 'Rapèl medikaman')}
              </button>
            )}
          </div>
        )}
        <h3 className="gap">{t('Service history', 'Istorik sèvis la')}</h3>
        <div className="timeline">
          {[...b.events].reverse().map((e) => (
            <div key={e.id}>
              <span>
                <Check size={13} />
              </span>
              <strong>{txt(notice(b, e))}</strong>
              <small>
                {stamp(e.at)}
                {e.change === 'delay'
                  ? ' · ' + stamp(e.due)
                  : e.change === 'rescheduled'
                    ? ' · ' + stamp(e.slot)
                    : ''}
              </small>
            </div>
          ))}
        </div>
        {biz.private && (
          <div className="callout">
            <LockKeyhole />
            {t(
              'Fictional records only. No medical advice or coverage decisions.',
              'Done fiktif sèlman. Pa gen konsèy medikal oswa desizyon sou asirans.',
            )}
          </div>
        )}
      </>
    )
  }

  const panelTitle: Record<string, string> = {
    book: old ? t('Reschedule', 'Chanje lè') : t('Book a service', 'Rezève yon sèvis'),
    detail: oid,
    settings: t('Settings', 'Paramèt'),
    provider: p.name,
    add: t('Add reminder', 'Ajoute rapèl'),
    cancel: t('Cancel booking?', 'Anile randevou a?'),
    workspace: t('Switch workspace', 'Chanje espas'),
    language: t('Language', 'Lang'),
    ask: t('Ask Nexus', 'Mande Nexus'),
    signup: t('Create a demo profile', 'Kreye yon pwofil demo'),
  }
  const linked = me?.links.includes(pid)
  const actorModal = (
    <div className="stack">
      <div className="callout">
        <Info />
        {t(
          'You control all roles in this private simulation. Each role has a different view.',
          'Se ou ki kontwole tout wòl nan demo prive sa a. Chak wòl gen pwòp espas li.',
        )}
      </div>
      <div className="roles">
        {(['customer', 'employee', 'manager'] as Role[]).map((role) => (
          <button
            key={role}
            className={chosen.role === role ? 'selected' : ''}
            onClick={() => setChosen({ ...chosen, role })}
          >
            {roleName(role)}
          </button>
        ))}
      </div>
      {chosen.role === 'customer' ? (
        <>
          <label>
            {t('Profile', 'Pwofil')}
            <select value={chosen.who} onChange={(e) => setChosen({ ...chosen, who: +e.target.value })}>
              {v.registered.map((k) => (
                <option value={k} key={k}>
                  {profileNames[k]}
                </option>
              ))}
            </select>
          </label>
          {client && v.registered.length < profileNames.length && (
            <button
              className="link"
              onClick={() => {
                setSignup(profileNames.findIndex((_, i) => !v.registered.includes(i)))
                modal('signup')
              }}
            >
              <UserPlus size={16} />
              {t('Create a demo profile', 'Kreye yon pwofil demo')}
            </button>
          )}
        </>
      ) : (
        <>
          <label>
            {t('Provider', 'Patnè')}
            <select
              value={chosen.office}
              onChange={(e) => setChosen({ ...chosen, office: e.target.value, employee: 0 })}
            >
              {partners.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          {chosen.role === 'employee' ? (
            <MemberPicker
              key={chosen.office}
              office={chosen.office}
              title={t('Employee', 'Anplwaye')}
              search={t('Search', 'Chèche')}
              value={chosen.employee}
              onChange={(employee) => setChosen({ ...chosen, employee })}
            />
          ) : (
            <small>{t('Manager', 'Manadjè')} · Jamie Park</small>
          )}
        </>
      )}
      <button className="primary" onClick={enter}>
        {t('Open workspace', 'Louvri espas la')}
      </button>
    </div>
  )
  const bookingPanel = (
    <div className="stack">
      <div className="row plain">
        <Badge kind={p.sector} />
        <div>
          <strong>{p.name}</strong>
          <small>{p.area}, NY · ET</small>
        </div>
      </div>
      {!linked ? (
        <>
          <div className="callout">
            <ShieldCheck />
            {p.private
              ? t(
                  'Simulate a verified membership with this fictional provider. No patient information is collected.',
                  'Simile yon manm verifye ak patnè fiktif sa a. Nou pa kolekte enfòmasyon pasyan.',
                )
              : t(
                  'Add this provider to your profile to manage bookings and updates in one place.',
                  'Ajoute patnè sa a sou pwofil ou pou jere randevou ak mizajou yo ansanm.',
                )}
          </div>
          <button
            className="primary"
            onClick={() => act({ op: 'connect', pid }, t('Provider connected', 'Patnè konekte'))}
          >
            {p.private
              ? t('Simulate verification', 'Simile verifikasyon')
              : t('Connect provider', 'Konekte ak patnè')}
          </button>
        </>
      ) : (
        <>
          <label>
            {t('Service', 'Sèvis')}
            <select disabled={!!old} value={service} onChange={(e) => setService(+e.target.value)}>
              {p.services.map((x, k) => (
                <option key={k} value={k}>
                  {txt(x)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Date', 'Dat')}
            <input
              type="date"
              value={date}
              min={today()}
              max={day(Date.now(), 89)}
              onChange={(e) => {
                setDate(e.target.value)
                setSlot(0)
              }}
            />
          </label>
          <div>
            <strong>{t('Available times', 'Lè ki disponib')} (ET)</strong>
            <div className="slots">
              {hours.map((h) => {
                const s = date ? instant(date, h) : 0
                const disabled =
                  !s ||
                  s <= now ||
                  orders.some((b) => !closed(b.stage) && Math.abs(b.slot - s) < 3600000) ||
                  (v.busy[pid] ?? []).some((x) => Math.abs(x - s) < 3600000)
                return (
                  <button
                    className={slot === s ? 'selected' : ''}
                    key={h}
                    disabled={disabled}
                    onClick={() => setSlot(s)}
                  >
                    {clock(s || instant(today(), h))}
                  </button>
                )
              })}
            </div>
          </div>
          <button
            disabled={!slot || slot <= now || day(slot) !== date || date > day(Date.now(), 89)}
            className="primary"
            onClick={confirmBooking}
          >
            {old ? t('Confirm new time', 'Konfime nouvo lè') : t('Confirm booking', 'Konfime randevou')}
            {slot ? ' · ' + clock(slot) : ''}
          </button>
        </>
      )}
    </div>
  )
  const suggestions = [
    t('When is my car ready?', 'Ki lè machin mwen an ap pare?'),
    t('My next appointment', 'Pwochen randevou mwen'),
    t('Book a haircut', 'Rezève pou koupe cheve'),
    t('My reminders', 'Rapèl mwen yo'),
  ]
  function result(key: Intent) {
    const loc = answer!.locale,
      tr = translate(loc, dict),
      copy = (s: Copy) => tr(...s)
    const time = (ts: number) => {
      const d =
        day(ts) === today()
          ? tr('Today', 'Jodi a')
          : day(ts) === day(Date.now(), 1)
            ? tr('Tomorrow', 'Demen')
            : nameOfDate(ts, loc, { month: 'long', day: 'numeric' })
      const hour =
        loc === 'ht'
          ? clock(ts)
              .replace(/ AM$/, ' nan maten')
              .replace(
                / PM$/,
                Number(clock(ts).split(':')[0]) >= 6 && Number(clock(ts).split(':')[0]) !== 12
                  ? ' nan aswè'
                  : ' nan apremidi',
              )
          : new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', timeZone: zone }).format(
              ts,
            )
      const prefix =
        day(ts) !== today() && day(ts) !== day(Date.now(), 1)
          ? loc === 'es'
            ? 'el '
            : loc === 'fr'
              ? 'le '
              : loc === 'en'
                ? 'on '
                : ''
          : ''
      const join = loc === 'ht' && day(ts) === today() ? ', ' : ' ' + tr('at', 'a') + ' '
      return prefix + d.toLocaleLowerCase(loc) + join + hour
    }
    const cat = answer!.sector
    const list = key === 'next' || key === 'manage' ? up.filter((b) => b.slot > now) : openJobs
    const matches = list.filter((b) => cat === 'all' || provider(b.pid).sector === cat)
    if (key === 'manage' && matches.length !== 1)
      return {
        text: tr(
          'Open a confirmed booking to change it. Nothing has changed yet.',
          'Louvri yon randevou ki konfime pou w chanje l. Anyen poko chanje.',
        ),
        cta: tr('My bookings', 'Randevou m yo'),
        fn: () => go('bookings'),
      }
    const target = ['next', 'manage', 'vehicle', 'plan', 'hair', 'health', 'tech', 'home'].includes(key)
    if (target && key !== 'next' && matches.length > 1)
      return {
        text: tr(
          'I found several bookings. Which one do you mean?',
          'Mwen jwenn plizyè randevou. Kilès ou vle di?',
        ),
        cta: tr('My bookings', 'Randevou m yo'),
        fn: () => go('bookings'),
      }
    if (target && matches.length) {
      const b = matches[0],
        biz = provider(b.pid),
        estimated = !biz.private && ['arrived', 'working'].includes(b.stage)
      let text = biz.name + ' · ' + copy(biz.services[b.service]) + ' · ' + copy(stages(biz)[b.stage])
      if (b.stage === 'confirmed')
        text =
          tr('Your appointment with', 'Ou gen randevou avèk') +
          ' ' +
          biz.name +
          ' ' +
          time(b.slot) +
          '.'
      if (biz.sector === 'auto' && b.stage === 'ready')
        text =
          tr('Your car is ready for pickup at', 'Ou ka al pran machin ou kounye a nan') +
          ' ' +
          biz.name +
          '.'
      if (estimated)
        text =
          b.due < now
            ? tr(
                'The estimate has passed. I don’t have a new time yet.',
                'Lè yo te bay la pase. Mwen poko jwenn yon lòt lè.',
              )
            : biz.name +
              ' ' +
              (biz.sector === 'auto'
                ? tr('expects your car to be ready', 'prevwa machin ou ap pare')
                : tr('expects to finish', 'prevwa l ap fini')) +
              ' ' +
              time(b.due) +
              '.'
      if (key === 'manage')
        text +=
          ' ' +
          tr(
            'You can review the change before confirming.',
            'Ou ka verifye chanjman an anvan w konfime.',
          )
      return { text, cta: tr('View details', 'Wè detay'), fn: () => detail(b) }
    }
    if (target)
      return {
        text: tr('No matching upcoming service.', 'Mwen pa jwenn yon sèvis konsa ki pwograme.'),
        cta: tr('Book a service', 'Rezève yon sèvis'),
        fn: () => go('explore', cat),
      }
    if (key === 'reminder')
      return {
        text: med.length
          ? copy(labels[med[0].type]) + ' · ' + time(med[0].at)
          : tr('No pending reminders', 'Pa gen rapèl annatant'),
        cta: tr('Reminders', 'Rapèl'),
        fn: () => go('reminders'),
      }
    if (key === 'booking')
      return {
        text: tr('Choose a provider, then confirm the time.', 'Chwazi patnè a epi konfime lè a.'),
        cta: tr('Book a service', 'Rezève yon sèvis'),
        fn: () => go('explore', cat),
      }
    if (key === 'activity')
      return {
        text: tr('Review your recent activity.', 'Tcheke dènye aktivite w yo.'),
        cta: tr('Activity log', 'Istorik'),
        fn: () => go('history'),
      }
    if (key === 'updates') {
      const u = updates.find((x) => cat === 'all' || provider(x.o.pid).sector === cat)
      return {
        text: u
          ? provider(u.o.pid).name +
            ' · ' +
            copy(notice(u.o, u.e)) +
            (u.e.change === 'delay' ? ' · ' + time(u.e.due) : '')
          : tr('No updates yet', 'Pa gen mizajou pou kounye a'),
        cta: tr('Notifications', 'Notifikasyon'),
        fn: () => go('updates'),
      }
    }
    return {
      text: tr(
        'Which service do you mean? I can check bookings, updates and reminders.',
        'Ki sèvis ou vle di? Mwen ka tcheke randevou, mizajou ak rapèl.',
      ),
      cta: tr('Find services', 'Chèche sèvis'),
      fn: () => go('explore'),
    }
  }
  const answerInfo = answer ? result(answer.intent) : null
  const askPanel = (
    <div className="stack">
      <div className="aihead">
        <Sparkles size={26} />
        <h3>{t('How can I help?', 'Kijan m ka ede w?')}</h3>
      </div>
      <small>
        {t(
          'Ask in English, Creole, French or Spanish. Use fictional details only. No medical advice.',
          'Ekri an kreyòl, anglè, fransè oswa panyòl. Sèvi ak done fiktif sèlman. Pa gen konsèy medikal.',
        )}
      </small>
      {answer && answerInfo && (
        <>
          <div className="bubble mine" dir="auto">
            {answer.q}
          </div>
          <div className="bubble" lang={answer.locale} dir="auto" role="status">
            {answerInfo.text}
            <div className="between gapSmall">
              <button className="link" onClick={answerInfo.fn}>
                {answerInfo.cta}
              </button>
              <button
                className="round"
                aria-label={t('Listen', 'Koute')}
                onClick={() => play(answerInfo.text, answer.locale)}
              >
                <Volume2 size={17} />
              </button>
            </div>
          </div>
          <small>
            {answer.model
              ? t('On-device language model', 'Modèl lang sou aparèy la')
              : t('Local service lookup', 'Rechèch sèvis lokal')}
          </small>
        </>
      )}
      <div className="pills ask">
        {suggestions.map((s) => (
          <button key={s} onClick={() => speak(s)}>
            {s}
          </button>
        ))}
      </div>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault()
          speak(ask)
        }}
      >
        <input
          dir="auto"
          aria-label={t('Ask about a service…', 'Poze yon kesyon sou sèvis…')}
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          maxLength={200}
          placeholder={t('Ask about a service…', 'Poze yon kesyon sou sèvis…')}
        />
        <button
          className={mic ? 'round recording' : 'round'}
          type="button"
          onClick={listen}
          aria-label={t('Dictate', 'Dikte')}
        >
          <Mic size={18} />
        </button>
        <button
          className="primary send"
          disabled={thinking || !ask.trim()}
          aria-label={t('Send', 'Voye')}
        >
          {thinking ? '…' : <ArrowUp size={18} />}
        </button>
      </form>
    </div>
  )
  const content: Record<string, React.ReactNode> = {
    workspace: actorModal,
    book: bookingPanel,
    ask: askPanel,
    signup: (
      <div className="stack">
        <small>
          {t(
            'Choose a fictional name. Your new profile starts with no bookings.',
            'Chwazi yon non fiktif. Pwofil la pap gen okenn randevou.',
          )}
        </small>
        <select value={signup} onChange={(e) => setSignup(+e.target.value)}>
          {profileNames.map((n, i) =>
            v.registered.includes(i) ? null : (
              <option key={i} value={i}>
                {n}
              </option>
            ),
          )}
        </select>
        <button
          className="primary"
          onClick={async () => {
            if (await act({ op: 'signup', who: signup })) go('explore')
          }}
        >
          {t('Create profile', 'Kreye pwofil')}
        </button>
      </div>
    ),
    detail: o ? serviceInfo(o) : <p>{t('Booking unavailable', 'Dosye a pa disponib')}</p>,
    provider: (
      <div className="stack">
        <div className="row plain">
          <Badge kind={p.sector} />
          <div>
            <strong>{txt(lines[p.sector])}</strong>
            <small>{p.area}, NY</small>
          </div>
        </div>
        {p.services.map((x) => (
          <strong key={x[0]}>{txt(x)}</strong>
        ))}
        <button className="primary" onClick={() => book(pid)}>
          {linked ? t('Book now', 'Rezève') : t('Connect & book', 'Konekte epi rezève')}
        </button>
        {orders.filter((b) => b.pid === pid).map(row)}
      </div>
    ),
    cancel: o && (
      <div className="stack">
        <p>
          {txt(p.services[o.service])} · {stamp(o.slot)}
        </p>
        <button
          className="primary danger"
          onClick={() => act({ op: 'cancel', id: oid }, t('Booking canceled', 'Randevou anile'), true)}
        >
          {t('Yes, cancel booking', 'Wi, anile randevou a')}
        </button>
        <button className="ghost" onClick={() => modal('detail')}>
          {t('Keep booking', 'Kenbe randevou a')}
        </button>
      </div>
    ),
    add: (
      <div className="stack">
        <label>
          {t('Reminder', 'Rapèl')}
          <select value={rem} onChange={(e) => setRem(+e.target.value)}>
            {labels.map((x, i) => (
              <option value={i} key={i}>
                {txt(x)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Date and time', 'Dat ak lè')} (ET)
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <small>
          {t(
            'One-time reminder. No prescription or dosage data.',
            'Yon sèl rapèl. Pa gen enfòmasyon sou preskripsyon oswa dòz.',
          )}
        </small>
        <button
          className="primary"
          disabled={!fromLocal(when)}
          onClick={async () => {
            if (
              await act(
                { op: 'remind', type: rem, at: fromLocal(when) },
                t('Reminder created', 'Rapèl kreye'),
              )
            )
              go('reminders')
          }}
        >
          {t('Save reminder', 'Anrejistre rapèl')}
        </button>
      </div>
    ),
    language: (
      <div className="stack">
        {Object.entries(native).map(([id, n]) => (
          <button
            className={'row ' + (id === lang ? 'selected' : '')}
            key={id}
            onClick={() => setLanguage(id)}
            disabled={!!progress}
          >
            {n}
            {id === lang && <Check size={18} />}
          </button>
        ))}
        <label>
          {t('More languages on this device', 'Plis lang sou aparèy sa a')}
          <select disabled={!!progress} value={pick} onChange={(e) => setPick(e.target.value)}>
            {extra.map((code) => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </select>
        </label>
        <small>
          {t(
            'Optional machine translation. Your browser may need a language pack.',
            'Tradiksyon otomatik si posib. Navigatè a ka bezwen telechaje lang lan.',
          )}
        </small>
        <button className="ghost" onClick={moreLanguages} disabled={!!progress}>
          {progress || t('Try on-device translation', 'Eseye tradiksyon lokal')}
        </button>
      </div>
    ),
    settings: (
      <div className="stack">
        <button className="row" onClick={switcher}>
          <span className="avatar">{initials(user)}</span>
          <span className="grow">
            <strong>{user}</strong>
            <small>
              {roleName(a.role)} · {t('Switch workspace', 'Chanje espas')}
            </small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button className="row" onClick={() => modal('language')}>
          <Globe2 size={20} />
          <strong className="grow">{t('Language', 'Lang')}</strong>
          {languageName(lang)}
          <ChevronRight size={17} />
        </button>
        {client && me && (
          <>
            <h3>{t('Alert preferences', 'Paramèt alèt')}</h3>
            {(['email', 'sms'] as const).map((k) => (
              <button
                role="switch"
                aria-checked={me[k]}
                className="row"
                key={k}
                onClick={() =>
                  act(
                    { op: 'preferences', email: me.email, sms: me.sms, [k]: !me[k] },
                    t('Preferences saved', 'Paramèt anrejistre'),
                  )
                }
              >
                {k === 'email' ? <Mail /> : <MessageSquareText />}
                <strong className="grow">{k === 'email' ? 'Email' : 'SMS'}</strong>
                <span className={'toggle ' + (me[k] ? 'yes' : '')} />
              </button>
            ))}
            <small>
              {t(
                'In-app updates stay on. Email and SMS are simulated. No real messages are sent.',
                'Mizajou nan aplikasyon an toujou aktive. Imèl ak SMS yo simile. Pa gen mesaj reyèl ki pati.',
              )}
            </small>
          </>
        )}
        <div className="callout">
          <LockKeyhole />
          {t(
            'Private demo. All businesses, people and services here are fictional. Times are shown in New York time.',
            'Demo prive. Tout biznis, moun ak sèvis yo fiktif. Lè yo se lè New York.',
          )}
        </div>
      </div>
    ),
  }
  return (
    <div className={'app ' + (wait ? 'waiting' : '')}>
      {nav && <div className="scrim" onClick={() => setNav(false)} />}
      <aside className={nav ? 'visible' : ''}>{navigation}</aside>
      <main>
        <div className="container">
          <div className="mobile mobilebar">
            <button aria-label="Menu" onClick={() => setNav(true)}>
              <Menu />
            </button>
            <Logo />
            <button className="avatar" onClick={() => modal('settings')}>
              {initials(user)}
            </button>
          </div>
          <header className="top">
            <div className="heading">
              <h1>{head}</h1>
              <div>
                {page === 'home'
                  ? client
                    ? nameOfDate(now, lang, {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : roleName(a.role) + ' · ' + user
                  : client
                    ? user + ' · Brooklyn, NY'
                    : business.name + ' · ' + roleName(a.role)}
              </div>
            </div>
            <div className="controls">
              {client && (
                <button className="ai" onClick={() => modal('ask')}>
                  <Sparkles size={17} />
                  {t('Ask Nexus', 'Mande Nexus')}
                </button>
              )}
              <button
                title={t('Language', 'Lang')}
                className="round globe"
                onClick={() => modal('language')}
              >
                <Globe2 size={18} />
                <span>{lang.toUpperCase()}</span>
              </button>
              {client ? (
                <button
                  aria-label={t('Notifications', 'Notifikasyon')}
                  className="round bell"
                  onClick={() => go('updates')}
                >
                  <Bell size={20} />
                  {unread > 0 && <i />}
                </button>
              ) : (
                <button aria-label={t('Refresh', 'Rafrechi')} className="round" onClick={() => sync()}>
                  <RefreshCw size={18} />
                </button>
              )}
              <button className="avatar" onClick={() => modal('settings')}>
                {initials(user)}
              </button>
            </div>
          </header>
          {failed && (
            <button className="banner" onClick={() => sync()}>
              <RefreshCw size={15} />
              {errorMsg(failed)}
            </button>
          )}
          {page === 'home'
            ? client
              ? home
              : staff
            : page === 'bookings'
              ? bookings
              : page === 'explore'
                ? explore
                : page === 'reminders'
                  ? reminders
                  : page === 'updates'
                    ? updatesPage
                    : page === 'history'
                      ? history
                      : page === 'team'
                        ? teamPage
                        : staff}
          <footer>
            <span>
              {t('Demo data', 'Done demo')} · {t('New York time', 'Lè New York')}
            </span>
            <button onClick={switcher}>
              {t('Switch workspace', 'Chanje espas')} <ChevronDown size={14} />
            </button>
          </footer>
        </div>
      </main>
      {panel && (
        <Dialog dismiss={t('Close', 'Fèmen')} title={panelTitle[panel]} close={() => modal('')}>
          {content[panel]}
          {warning && (
            <p className="error" role="alert">
              {warning}
            </p>
          )}
          {toast && (
            <div className="inlineToast" role="status">
              {toast}
            </div>
          )}
        </Dialog>
      )}
      {!panel && toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
