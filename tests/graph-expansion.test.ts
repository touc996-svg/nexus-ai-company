import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expandDocumentMentions } from '../backend/graph.ts'
test('graph expansion follows one documented shared concept without transitive drift',()=>{
  const rows=[{id:'a',concept:'alpha'},{id:'a',concept:'beta'},{id:'b',concept:'beta'},{id:'b',concept:'gamma'},{id:'c',concept:'gamma'}]
  assert.deepEqual(expandDocumentMentions(rows,'Alpha'),['a','b'])
  assert.deepEqual(expandDocumentMentions(rows,'unknown'),[])
})
test('graph expansion is bounded and deterministic',()=>{
  const rows=Array.from({length:150},(_,i)=>({id:String(i).padStart(3,'0'),concept:'alpha'}))
  assert.equal(expandDocumentMentions(rows,'alpha').length,100)
  assert.deepEqual(expandDocumentMentions(rows,'alpha'),expandDocumentMentions([...rows].reverse(),'alpha'))
})
