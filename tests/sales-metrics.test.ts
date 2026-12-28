import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pipelineForecast,campaignROI} from '../backend/sales-metrics.ts'
test('pipeline forecast requires sufficient closed deals and uses observed win rate',()=>{
 assert.equal(pipelineForecast(9,5,10000),null)
 assert.equal(pipelineForecast(10,4,10000),4000)
 assert.equal(pipelineForecast(10,0,10000),0)
 assert.equal(pipelineForecast(10,11,10000),null)
})
test('campaign revenue-based ROI handles loss, gain and zero cost',()=>{
 assert.equal(campaignROI(100,150),0.5)
 assert.equal(campaignROI(100,0),-1)
 assert.equal(campaignROI(0,100),null)
 assert.equal(campaignROI(100,-1),null)
})
