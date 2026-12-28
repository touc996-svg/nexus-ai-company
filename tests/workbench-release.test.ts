import {test} from 'node:test'
import assert from 'node:assert/strict'
import React,{act} from 'react'
import {createRoot} from 'react-dom/client'
import {JSDOM} from 'jsdom'
import {CreativeStudio} from '../app/creative-studio.tsx'
import {SynapseCenter} from '../app/synapse-center.tsx'
import type {Access} from '../app/access.ts'
test('workbench controls render separate operational actions and authorized document checklist',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:3000'})
 const descriptors=new Map(['window','document','IS_REACT_ACT_ENVIRONMENT'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
 Object.defineProperty(globalThis,'window',{value:dom.window,configurable:true})
 Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true})
 Object.defineProperty(globalThis,'IS_REACT_ACT_ENVIRONMENT',{value:true,configurable:true})
 const oldFetch=globalThis.fetch
 const access:Access={user:{id:1,login:'fixture',name:'Fixture',memberships:[{office:'fixture',role:'manager'}]},office:'fixture',select:()=>{},refresh:()=>{}}
 const calls:string[]=[]
 globalThis.fetch=async (url,init)=>{
  assert.equal((init?.headers as Record<string,string>)['X-Nexus-Office'],'fixture')
  const body=JSON.parse(String(init?.body));calls.push(body.op)
  if(url==='/api/creative')return Response.json({jobs:[{id:'fixture-job',kind:'poster',status:'queued'}],sources:[{id:'s1',title:'Authorized document',version:2}]})
  return Response.json({sources:1,eligibleChunks:2,indexedChunks:0,model:null,storage:'local',role:'manager'})
 }
 const host=dom.window.document.getElementById('root')!,root=createRoot(host)
 try{
  await act(async()=>root.render(React.createElement(CreativeStudio,{access})))
  const actions=Array.from(host.querySelectorAll('.ncc-actions button')).map(b=>b.textContent)
  assert.ok(actions.includes('Run local job'));assert.ok(actions.includes('Cancel'));assert.ok(actions.includes('Generate now (local)'));assert.ok(actions.includes('Queue for later'))
  const select=host.querySelector('select')!
  await act(async()=>{select.value='report';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}))})
  const row=host.querySelector('.omega-check-row');assert.ok(row?.querySelector('input[type=checkbox]'));assert.match(row!.textContent!,/Authorized document/)
  await act(async()=>root.render(React.createElement(SynapseCenter,{access})))
  const buttons=Array.from(host.querySelectorAll('.ncc-actions button'))
  assert.equal(buttons.find(b=>b.textContent==='Search')?.getAttribute('type'),'submit')
  assert.equal(buttons.find(b=>b.textContent==='Refresh index status')?.getAttribute('type'),'button')
  assert.ok(calls.includes('list')&&calls.includes('status'))
 }finally{await act(async()=>root.unmount());globalThis.fetch=oldFetch;dom.window.close();for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):Reflect.deleteProperty(globalThis,k)}
})
