import test from 'node:test'
import assert from 'node:assert/strict'
import React,{act} from 'react'
import {createRoot} from 'react-dom/client'
import {JSDOM} from 'jsdom'
import {ExperienceNavigation,VoiceCore,navigationGroups} from '../app/omega-experience'
import {SingularityCenter} from '../app/singularity-center'
import CommandCenter from '../app/command-center'
import {singularityCatalog} from '../backend/singularity'
import type {Access} from '../app/access'

// These assertions exercise rendered controls and handlers, not visual layout or hardware audio.
async function withDom(run:(host:HTMLElement,root:ReturnType<typeof createRoot>)=>Promise<void>){
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:3000'})
 const names=['window','document','IS_REACT_ACT_ENVIRONMENT'] as const
 const old=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name))
 for(const [name,value] of [['window',dom.window],['document',dom.window.document],['IS_REACT_ACT_ENVIRONMENT',true]] as const)Object.defineProperty(globalThis,name,{value,writable:true,configurable:true})
 const host=dom.window.document.getElementById('root')!,root=createRoot(host)
 try{await run(host,root)}finally{
  await act(async()=>root.unmount())
  dom.window.close()
  names.forEach((name,i)=>old[i]?Object.defineProperty(globalThis,name,old[i]!):Reflect.deleteProperty(globalThis,name))
 }
}
test('redesigned grouped navigation retains every route, filters, and activates actual callback',async()=>{
 const modules=[['mission','Mission Control'],['voice','NEXUS Ω LIVE'],['graph','Knowledge Graph'],['unknown','Other module']] as const
 assert.deepEqual(navigationGroups(modules).flatMap(g=>g.modules).map(([k])=>k).sort(),modules.map(([k])=>k).sort())
 assert.deepEqual(navigationGroups(modules,'voice').flatMap(g=>g.modules).map(([k])=>k),['voice'])
 assert.deepEqual(navigationGroups(modules,'NEXUS Ω LIVE').flatMap(g=>g.modules).map(([k])=>k),['voice'])
 assert.deepEqual(navigationGroups(modules,'Live Voice Center').flatMap(g=>g.modules).map(([k])=>k),['voice'])
 await withDom(async(host,root)=>{
  let selected=''
  await act(async()=>root.render(React.createElement(ExperienceNavigation,{modules,active:'mission',query:'',setQuery:()=>{},onSelect:(key:string)=>selected=key})))
  assert.equal(host.querySelectorAll('nav button').length,4)
  assert.equal(host.querySelector('[aria-current=page]')?.getAttribute('aria-label'),'Mission Control')
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="NEXUS Ω LIVE"]')!.click())
  assert.equal(selected,'voice')
 })
})
test('voice stage has truthful bounded microphone meter and working start and stop callbacks',async()=>{
 await withDom(async(host,root)=>{
  let starts=0,stops=0
  const start=()=>starts++,stop=()=>stops++
  await act(async()=>root.render(React.createElement(VoiceCore,{active:false,phase:'Standby',level:0,start,stop})))
  assert.equal(host.querySelector('meter')?.value,0)
  await act(async()=>host.querySelector<HTMLButtonElement>('button')!.click())
  assert.equal(starts,1)
  await act(async()=>root.render(React.createElement(VoiceCore,{active:true,phase:'Listening',level:0.1,start,stop})))
  assert.equal(host.querySelector('meter')?.value,0.5)
  assert.equal(host.querySelector('.voice-core')?.getAttribute('data-state'),'listening')
  await act(async()=>host.querySelector<HTMLButtonElement>('button')!.click())
  assert.equal(stops,1)
  await act(async()=>root.render(React.createElement(VoiceCore,{active:true,phase:'Speaking',level:99,start,stop})))
  assert.equal(host.querySelector('meter')?.value,1)
  assert.equal(host.querySelector('.voice-core')?.getAttribute('data-state'),'speaking')
 })
})
test('all 25 catalog centers render from authorized API data, select scoped tools and return to gallery',async()=>{
 const catalog=singularityCatalog(),calls:string[]=[]
 const access:Access={user:{id:1,login:'fixture',name:'Fixture',memberships:[{office:'fixture-office',role:'manager'}]},office:'fixture-office',select:()=>{},refresh:()=>{}}
 const previousFetch=globalThis.fetch
 globalThis.fetch=async(input,init)=>{
  assert.equal(input,'/api/omega')
  assert.equal((init?.headers as Record<string,string>)['X-Nexus-Office'],'fixture-office')
  const body=JSON.parse(String(init?.body));calls.push(body.op)
  if(body.op==='singularityCatalog')return Response.json(catalog)
  if(body.op==='singularityActivity')return Response.json({counts:{recorded:0},centers:catalog.centers.map(c=>({id:c.id,recorded:0,revoked:0,lastRunAt:null})),recent:[],sampleLimit:50,scope:'Fixture activity'})
  throw Error('Unexpected request')
 }
 try{
  await withDom(async(host,root)=>{
   await act(async()=>root.render(React.createElement(SingularityCenter,{access,artifacts:[],refresh:async()=>{},agents:[]})))
   assert.equal(host.querySelectorAll('.singularity-center-grid button').length,26)
   const section=host.querySelector<HTMLElement>('.singularity-directory')!
   assert.equal(section.hidden,false)
   const selected=catalog.centers.find(c=>catalog.capabilities.some(cap=>cap.center===c.id&&cap.tools.length))!
   const card=[...host.querySelectorAll<HTMLButtonElement>('.singularity-center-grid button')].find(btn=>btn.textContent?.includes(selected.title))!
   await act(async()=>card.click())
   assert.equal(section.hidden,true)
   assert.equal(host.querySelector('.singularity-active h3')!.textContent,selected.title)
   const toolIds=new Set(catalog.capabilities.filter(c=>c.center===selected.id).flatMap(c=>c.tools))
   const toolSelect=[...host.querySelectorAll('select')].find(el=>el.parentElement?.textContent?.startsWith('Analysis tool'))!
   assert.deepEqual([...toolSelect.options].map(o=>o.value).filter(Boolean).sort(),[...toolIds].sort())
   await act(async()=>host.querySelector<HTMLButtonElement>('.omega-back-centers')!.click())
   assert.equal(section.hidden,false)
   assert.deepEqual(calls.sort(),['singularityActivity','singularityCatalog'])
  })
 }finally{globalThis.fetch=previousFetch}
})

test('dark experience CSS keeps voice inspector in flow, navigation selected and transcript/service cards readable',async()=>{
 const {readFile}=await import('node:fs/promises')
 const {VirtualConsole}=await import('jsdom')
 const css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8')
 const dom=new JSDOM('<html><head></head><body><div class="omega-experience"><aside class="ncc-rail omega-command-rail"><nav class="omega-module-navigation"><button class="active" aria-current="page">Voice</button></nav></aside><section class="omega-live-workspace"><div class="omega-live-grid"><aside class="omega-live-inspector">Settings</aside><section class="omega-live-conversation"><div class="ncc-transcript"><div><p>Local response</p></div></div></section></div></section></div><div class="omega-personal-experience"><div class="tiles"><button class="ncc-panel"><strong>Auto care</strong></button></div></div></body></html>',{virtualConsole:new VirtualConsole()})
 try{
  const style=dom.window.document.createElement('style')
  style.textContent=css;dom.window.document.head.appendChild(style)
  const computed=(selector:string)=>dom.window.getComputedStyle(dom.window.document.querySelector(selector)!)
  assert.equal(computed('.omega-command-rail').position,'fixed')
  assert.equal(computed('.omega-live-inspector').position,'static')
  assert.equal(computed('.omega-live-inspector').display,'grid')
  const luminance=(rgb:string)=>{
   const channels=rgb.match(/\d+(?:\.\d+)?/g)!.slice(0,3).map(n=>{const v=Number(n)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4})
   return .2126*channels[0]+.7152*channels[1]+.0722*channels[2]
  }
  const readable=(foreground:string,background:string)=>{
   const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a)
   assert.ok((values[0]+.05)/(values[1]+.05)>=4.5,foreground+' on '+background)
  }
  const selected=computed('.omega-module-navigation button')
  readable(selected.color,selected.backgroundColor)
  readable(computed('.ncc-transcript p').color,computed('.ncc-transcript>div').backgroundColor)
  const tile=computed('.tiles button'),tileText=computed('.tiles strong').color
  const stops=tile.background.match(/rgb\([^)]+\)/g)!
  assert.ok(tile.background.includes('linear-gradient')&&stops.length>=2)
  stops.forEach(stop=>readable(tileText,stop))
 }finally{dom.window.close()}
})

test('account and shared dialogs retain dark surfaces, readable controls and selected workspace styling',async()=>{
 const {readFile}=await import('node:fs/promises')
 const {VirtualConsole}=await import('jsdom')
 const css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8')
 const dom=new JSDOM('<html><head></head><body><div class="omega-personal-experience"><dialog class="omega-dialog" open><div class="sheet"><header class="sheetHead"><h2>Account &amp; access</h2><button class="round">Close</button></header><button class="row selected">Personal</button><button class="row"><strong>Manager</strong><small>Workspace</small></button><button class="ghost">Manage devices</button><form class="contact-auth"><label>Current password<input type="password"/></label><select><option>Email</option></select><button class="primary">Verify</button><p class="error">Invalid code</p></form><div class="infobox">Booking information</div></div></dialog></div><dialog class="nx-reauth-dialog" open><button class="ghost">Cancel</button></dialog></body></html>',{virtualConsole:new VirtualConsole()})
 try{
  const style=dom.window.document.createElement('style');style.textContent=css;dom.window.document.head.appendChild(style)
  const computed=(selector:string)=>dom.window.getComputedStyle(dom.window.document.querySelector(selector)!)
  const luminance=(rgb:string)=>{
   const channels=rgb.match(/\d+(?:\.\d+)?/g)!.slice(0,3).map(n=>{const v=Number(n)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4})
   return .2126*channels[0]+.7152*channels[1]+.0722*channels[2]
  }
  const readable=(foreground:string,background:string)=>{
   const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a)
   assert.ok((values[0]+.05)/(values[1]+.05)>=4.5,foreground+' on '+background)
  }
  const sheet=computed('.sheet')
  assert.equal(sheet.backgroundColor,'rgb(20, 34, 56)')
  readable(computed('.sheetHead h2').color,sheet.backgroundColor)
  for(const selector of ['.sheet .round','.sheet .row.selected','.sheet .row:not(.selected)','.sheet .ghost','.sheet input','.sheet select','.sheet .primary','.sheet .infobox','.nx-reauth-dialog .ghost']){
   const style=computed(selector);readable(style.color,style.backgroundColor)
  }
  readable(computed('.sheet label').color,sheet.backgroundColor)
  readable(computed('.sheet .error').color,sheet.backgroundColor)
 }finally{dom.window.close()}
})

import {LiveOperations,type LiveSnapshot} from '../app/live-operations'
test('live operations navigation exposes actual workspace data, launches only on explicit submission and labels disconnected state',async()=>{
 const snapshot={at:Date.now(),windowStart:Date.now()-86400000,telemetry:[],missions:[{status:'queued',count:2}],tasks:[{status:'running',count:1}],taskRows:[],dependencies:[],customRuns:[],customAgents:[],departments:[],calls:[],callEvents:[],workflowRuns:[],workflows:[],leads:[{stage:'won',count:1,value_cents:5000}],appointments:3,costs:[],connectors:[],mcp:[],approvals:[{kind:'mission',count:1}],knowledge:0,memories:0,voice:[],voiceLatency:{sampleCount:0,p50:null,p95:null,p99:null,firstTokenP50:null},alerts:[]} as LiveSnapshot
 await withDom(async(host,root)=>{
  let workspace:any='overview',open='',created=0
  const render=()=>root.render(React.createElement(LiveOperations,{snapshot,connection:'reconnecting',workspace,setWorkspace:(w:any)=>{workspace=w;render()},events:[],open:module=>open=module,refresh:()=>{},voiceActive:false,stopVoice:()=>{},createMission:async()=>{created++}}))
  await act(async()=>render())
  assert.equal(host.querySelectorAll('.liveops-nav button').length,10)
  assert.match(host.textContent||'',/Showing last received snapshot/)
  assert.match(host.textContent||'',/Upcoming appointments3/)
  const buttons=()=>[...host.querySelectorAll<HTMLButtonElement>('button')]
  await act(async()=>buttons().find(b=>b.textContent?.includes('Business Intelligence'))!.click())
  assert.match(host.textContent||'',/5000/)
  assert.match(host.textContent||'',/not realized revenue/)
  await act(async()=>buttons().find(b=>b.textContent?.includes('Open full workspace'))!.click())
  assert.equal(open,'crm');assert.equal(created,0)
  await act(async()=>buttons().find(b=>b.textContent?.includes('Agent Operations'))!.click())
  assert.equal(host.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled,true)
  assert.equal(created,0)
 })
})

test('manager NEXUS Ω LIVE opens Gemini directly, never renders the local provider selector and retains operations navigation',async()=>{
 const access:Access={user:{id:1,login:'fixture',name:'Fixture',memberships:[{office:'fixture-office',role:'manager'}]},office:'fixture-office',select:()=>{},refresh:()=>{}}
 const previousFetch=globalThis.fetch
 globalThis.fetch=async()=>Response.json({})
 try{await withDom(async(host,root)=>{
  const click=async(label:string)=>{const btn=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.trim()===label||b.getAttribute('aria-label')===label);assert.ok(btn,label);await act(async()=>btn.click())}
  await act(async()=>root.render(React.createElement(CommandCenter,{access,data:{},company:{name:'Fixture'}})))
  await click('NEXUS Ω LIVE')
  const gemini=()=>host.querySelector('[aria-label="NEXUS Ω LIVE conversation"]')
  assert.ok(gemini())
  assert.equal(gemini()!.querySelector('h2')?.textContent,'NEXUS Ω LIVE')
  assert.match(gemini()!.textContent!,/Real-time Multimodal Intelligence/)
  assert.match(gemini()!.querySelector('label')!.textContent!,/sending microphone audio and typed messages to Google Gemini/)
  assert.match(gemini()!.querySelector('details')!.textContent!,/Conversational engine: Google Gemini Live/)
  assert.match(gemini()!.querySelector('details')!.textContent!,/opt-in sampled camera or screen frames\. Visual analysis is not continuous video/)
  assert.ok(gemini()!.querySelector('[aria-label="Live Conversation transcript"]'))
  assert.doesNotMatch(gemini()!.textContent!,/Gemini Live Intelligence|Start Gemini conversation|NEXUS via Gemini/)
  assert.equal(host.querySelector('[aria-label="Voice provider selection"]'),null)
  assert.equal(host.querySelector('.omega-live-workspace'),null)
  const start=()=>[...gemini()!.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Start Live Session'))!
  assert.equal(start().disabled,true)
  await act(async()=>gemini()!.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  assert.equal(start().disabled,false)
  await click('Department Monitoring')
  assert.equal(gemini(),null)
  await click('Live Conversation')
  assert.ok(gemini())
  assert.equal(start().disabled,true)
  await click('Mission Control')
  await click('NEXUS Ω LIVE')
  assert.ok(gemini())
 })}finally{globalThis.fetch=previousFetch}
})
