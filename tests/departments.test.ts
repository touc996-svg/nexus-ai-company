import {test} from 'node:test'
import assert from 'node:assert/strict'
import {departments,enterpriseConnectors,departmentObjective} from '../lib/departments.ts'
import {agentMarketplace} from '../lib/agent-marketplace.ts'
test('department catalog maps twelve unique departments to existing agent profiles',()=>{
 assert.equal(new Set(departments.map(d=>d[0])).size,12)
 for(const d of departments)assert.ok(agentMarketplace.some(a=>a.id===d[2]))
 assert.equal(new Set(enterpriseConnectors).size,9)
})
test('department review draft is bounded and requires manager review',()=>{
 assert.match(departmentObjective('sales','Review pipeline'),/manager review/)
 assert.throws(()=>departmentObjective('unknown','Review'))
 assert.throws(()=>departmentObjective('sales',' '))
 assert.throws(()=>departmentObjective('sales','x'.repeat(301)))
})
