import test from 'node:test'
import assert from 'node:assert/strict'
import React,{act} from 'react'
import {createRoot} from 'react-dom/client'
import {JSDOM} from 'jsdom'
import {CompanySwitcher} from '../app/company-switcher'
import type {Access} from '../app/access'
import {partners} from '../lib/hub'
test('company switcher exposes only manager memberships and selects the requested authorized company',async()=>{
 const dom=new JSDOM('<div id="root"></div>')
 const keys=['window','document','IS_REACT_ACT_ENVIRONMENT'] as const
 const before=keys.map(k=>Object.getOwnPropertyDescriptor(globalThis,k))
 for(const [k,v] of [['window',dom.window],['document',dom.window.document],['IS_REACT_ACT_ENVIRONMENT',true]] as const)Object.defineProperty(globalThis,k,{value:v,configurable:true})
 const original=partners.slice()
 const host=dom.window.document.getElementById('root')!,root=createRoot(host),selected:string[]=[]
 const access:Access={user:{id:1,name:'Fixture',login:'fixture',memberships:[{office:'fixture-hotel',role:'manager'},{office:'fixture-gym',role:'manager'},{office:'fixture-dental',role:'employee'}]},office:'fixture-hotel',select:()=>{},refresh:()=>{}}
 try{
   partners.push({id:'fixture-hotel',name:'Hotel',sector:'hotel',area:'Synthetic',services:[]},{id:'fixture-gym',name:'Gym',sector:'fitness',area:'Synthetic',services:[]},{id:'fixture-dental',name:'Dental',sector:'dental',area:'Synthetic',services:[]})
   await act(async()=>root.render(React.createElement(CompanySwitcher,{access,onSelect:office=>selected.push(office),live:true})))
   const select=host.querySelector('select')!
   assert.equal(select.getAttribute('aria-label'),'Live company context')
   assert.deepEqual([...select.options].map(x=>[x.value,x.text]),[['fixture-hotel','Hotel'],['fixture-gym','Gym']])
   assert.equal(select.value,'fixture-hotel')
   await act(async()=>{select.value='fixture-gym';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}))})
   assert.deepEqual(selected,['fixture-gym'])
   await act(async()=>{select.value='fixture-dental';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}))})
   assert.deepEqual(selected,['fixture-gym'])
   assert.match(host.textContent!,/Start a new session/)
 }finally{await act(async()=>root.unmount());partners.splice(0,partners.length,...original);dom.window.close();keys.forEach((k,i)=>before[i]?Object.defineProperty(globalThis,k,before[i]!):Reflect.deleteProperty(globalThis,k))}
})
