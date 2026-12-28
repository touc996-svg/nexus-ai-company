import test from 'node:test'
import assert from 'node:assert/strict'
import {createVisionGate,fitVisionFrame,LIVE_VISION_MAX_FRAMES,LIVE_VISION_MIN_INTERVAL_MS,LIVE_VISION_MAX_BASE64} from '../lib/gemini-vision'
import {validLiveJpeg} from '../backend/gemini-vision'
export const fixtureJpeg='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjaKKK+8OU/9k='
test('visual sharing is opt-in, rate bounded, stops immediately and cannot reset the session cap',()=>{
 const gate=createVisionGate()
 assert.equal(gate.admit(0),'inactive')
 assert.equal(gate.start('camera'),true)
 assert.equal(gate.admit(0),'accepted')
 assert.equal(gate.admit(1),'rate_limit')
 gate.stop();assert.equal(gate.admit(2000),'inactive')
 assert.equal(gate.start('screen'),true);assert.equal(gate.admit(1),'rate_limit')
 for(let i=1;i<LIVE_VISION_MAX_FRAMES;i++)assert.equal(gate.admit(i*LIVE_VISION_MIN_INTERVAL_MS),'accepted')
 assert.equal(gate.remaining,0);assert.equal(gate.admit(120000),'frame_limit');assert.equal(gate.active,false)
 assert.equal(gate.start('camera'),false)
})
test('frame fitting preserves aspect ratio and rejects unavailable dimensions',()=>{
 assert.deepEqual(fitVisionFrame(1920,1080),{width:960,height:540})
 assert.deepEqual(fitVisionFrame(720,1280),{width:540,height:960})
 assert.deepEqual(fitVisionFrame(320,240),{width:320,height:240})
 assert.equal(fitVisionFrame(0,1080),null)
})
test('only canonical size-bounded JPEG frames with valid dimensions are admitted',()=>{
 assert.equal(validLiveJpeg(fixtureJpeg),true)
 assert.equal(validLiveJpeg('A'.repeat(LIVE_VISION_MAX_BASE64+4)),false)
 assert.equal(validLiveJpeg('data:image/jpeg;base64,'+fixtureJpeg),false)
 assert.equal(validLiveJpeg(Buffer.from('not a jpeg').toString('base64')),false)
 const bytes=Buffer.from(fixtureJpeg,'base64'),offset=bytes.indexOf(Buffer.from([0xff,0xc0]));assert.ok(offset>0)
 bytes.writeUInt16BE(4000,offset+7)
 assert.equal(validLiveJpeg(bytes.toString('base64')),false)
 assert.equal(validLiveJpeg(fixtureJpeg.slice(0,-4)),false)
})
