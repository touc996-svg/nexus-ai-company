import {voiceVisualState} from './voice-lifecycle'
import React,{useEffect,useRef,useState} from 'react'
import {
 Activity, ArrowUpRight, Boxes, BriefcaseBusiness, CalendarDays, ChartNoAxesCombined,
 ChevronRight, CircleStop, Compass, Cpu, Database, Globe2, Layers, LayoutGrid, Mic,
 Network, Radio, Search, Settings, ShieldCheck, Sparkles, Users, Workflow, type LucideIcon,
} from 'lucide-react'

const groups = [
 {name:'Command', keys:['mission','omega','voice','swarm','feed','reports']},
 {name:'Enterprise', keys:['departments','business','customer','workforce','crm','marketing','receptionist','saas','solutions']},
 {name:'Intelligence', keys:['advanced','graph','memory','marketplace','evaluation','war','workflows']},
 {name:'System', keys:['security','cost','time','settings']},
] as const
const icons:Record<string,LucideIcon>={
 mission:Compass,omega:LayoutGrid,voice:Mic,swarm:Network,feed:Radio,reports:ChartNoAxesCombined,
 departments:Layers,business:BriefcaseBusiness,customer:Users,workforce:Users,crm:Database,marketing:Globe2,
 receptionist:CalendarDays,saas:ChartNoAxesCombined,solutions:Boxes,advanced:Cpu,graph:Network,memory:Database,
 marketplace:Boxes,evaluation:Activity,war:Compass,workflows:Workflow,security:ShieldCheck,cost:ChartNoAxesCombined,time:Activity,settings:Settings,
}
export function moduleIcon(key:string){return icons[key]||LayoutGrid}
export function navigationGroups<T extends string>(modules:readonly (readonly [T,string])[],query=''){
 const normalized=query.trim().toLowerCase()
 const result=groups.map(group=>({name:group.name,modules:group.keys.flatMap(key=>{
  const match=modules.find(m=>m[0]===key)
  return match&&(!normalized||match[1].toLowerCase().includes(normalized)||(key==='voice'&&'live voice center live conversation'.includes(normalized)))?[match]:[]
 })})).filter(group=>group.modules.length)
 const remaining=modules.filter(([key,label])=>!groups.some(g=>(g.keys as readonly string[]).includes(key))&&(!normalized||label.toLowerCase().includes(normalized)))
 return remaining.length?[...result,{name:'Other',modules:remaining}]:result
}
export function ExperienceNavigation<T extends string>({modules,active,query,setQuery,onSelect}:{modules:readonly (readonly [T,string])[];active:T;query:string;setQuery:(q:string)=>void;onSelect:(key:T)=>void}){
 const items=navigationGroups(modules,query)
 const searchRef=useRef<HTMLInputElement>(null)
 const [recent,setRecent]=useState<T[]>([]),[favorites,setFavorites]=useState<T[]>([])
 useEffect(()=>{setRecent(prev=>[active,...prev.filter(k=>k!==active)].slice(0,5))},[active])
 useEffect(()=>{const listener=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();searchRef.current?.focus();searchRef.current?.select()}};window.addEventListener('keydown',listener);return()=>window.removeEventListener('keydown',listener)},[])
 const available=(keys:T[])=>keys.flatMap(k=>{const m=modules.find(m=>m[0]===k);return m?[m]:[]})

 return <>
  <label className="omega-nav-search"><Search size={16}/><input ref={searchRef} aria-label="Search workspace modules" placeholder="Find a module · ⌘/Ctrl K" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&items.length){e.preventDefault();onSelect(items[0].modules[0][0]);setQuery('')}}}/></label>
  <details className="omega-quick-navigation"><summary>Shortcuts and recent</summary><button type="button" aria-pressed={favorites.includes(active)} onClick={()=>setFavorites(prev=>prev.includes(active)?prev.filter(k=>k!==active):[...prev,active])}>{favorites.includes(active)?'Remove current favorite':'Favorite current workspace'}</button>{available(favorites).length>0&&<div><small>Favorites</small>{available(favorites).map(([key,label])=><button type="button" key={key} onClick={()=>onSelect(key)}>{label}</button>)}</div>}{available(recent).length>0&&<div><small>Recently opened</small>{available(recent).map(([key,label])=><button key={key} type="button" onClick={()=>onSelect(key)}>{label}</button>)}</div>}</details>
  <nav aria-label="Workspace modules" className="omega-module-navigation">
    {items.map(group=><section key={group.name} className="omega-nav-group"><h2>{group.name}</h2>{group.modules.map(([key,label])=>{
     const Icon=moduleIcon(key)
     return <button key={key} type="button" title={label} aria-label={label} aria-current={active===key?'page':undefined} className={active===key?'active':''} onClick={()=>onSelect(key)}><Icon size={18} aria-hidden="true"/><span>{label}</span>{active===key&&<ChevronRight size={14} className="omega-nav-current" aria-hidden="true"/>}</button>
    })}</section>)}
    {!items.length&&<p role="status">No matching modules.</p>}
  </nav>
 </>
}
export function NexusMark({size='normal'}:{size?:'normal'|'large'}){
 return <span className={'omega-mark omega-mark-'+size} aria-hidden="true"><span>Ω</span></span>
}
export function VoiceCore({active,phase,level,start,stop}:{active:boolean;phase:string;level:number;start:()=>void;stop:()=>void}){
 const normalized=Number.isFinite(level)?Math.max(0,Math.min(1,level*5)):0
 return <div className="voice-core" data-state={voiceVisualState(active,phase)} style={{'--signal':normalized} as React.CSSProperties}>
  <div className="voice-core-caption"><span className="voice-core-dot"/><span>{active?phase:'Ready to start'}</span></div>
  <div className="voice-orbit-stage">
   <div className="voice-orbit-ring ring-outer" aria-hidden="true"/><div className="voice-orbit-ring ring-middle" aria-hidden="true"/><div className="voice-orbit-ring ring-inner" aria-hidden="true"/>
   <button type="button" className="voice-orbit-button" aria-label={active?'Stop voice conversation':'Start voice conversation'} onClick={active?stop:start}>{active?<CircleStop size={35} aria-hidden="true"/>:<Mic size={40} aria-hidden="true"/>}<span>{active?'End session':'Start conversation'}</span></button>
  </div>
  <div className="voice-signal"><span>Microphone level</span><meter aria-label="Measured microphone activity" min={0} max={1} value={normalized}/><span>{active?Math.round(normalized*100)+'%':'—'}</span></div>
  <p>{active?'Your session is active. The indicator follows the measured microphone level, not synthetic audio.':'Microphone activates only when you start a session.'}</p>
 </div>
}
export function WorkspaceShortcut({label,description,icon:Icon,open}:{label:string;description:string;icon:LucideIcon;open:()=>void}){
 return <button type="button" className="omega-workspace-shortcut" onClick={open}><span className="omega-shortcut-icon"><Icon size={21} aria-hidden="true"/></span><span><strong>{label}</strong><small>{description}</small></span><ArrowUpRight size={17} aria-hidden="true"/></button>
}
