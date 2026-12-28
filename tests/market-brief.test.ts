import {test} from 'node:test'
import assert from 'node:assert/strict'
import {marketBriefObjective,marketBriefModes} from '../lib/market-brief.ts'
test('market brief templates are bounded and explicitly distinguish evidence from assumptions',()=>{
 const objectives=marketBriefModes.map(mode=>marketBriefObjective('x'.repeat(1000),mode))
 assert.equal(new Set(objectives).size,4)
 for(const objective of objectives){assert.ok(objective.length<=500);assert.match(objective,/Cite evidence/);assert.match(objective,/never invent prices/)}
 assert.match(marketBriefObjective('', 'pricing'),/explicitly documented prices/)
})
