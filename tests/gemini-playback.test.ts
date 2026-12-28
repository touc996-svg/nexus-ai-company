import test from 'node:test'
import assert from 'node:assert/strict'
import {liveActivityHandling,LIVE_DAILY_ATTEMPTS,LIVE_SESSION_SECONDS,liveRemainingAttempts} from '../lib/gemini-live-policy'
import {allowLiveCapture,canDrainLiveAudio,livePlaybackTail,MAX_LIVE_PLAYBACK_SECONDS} from '../app/gemini-playback'
test('speaker capture rejects queued playback and echo tail; headphones allow interruption',()=>{
 const base={ready:true,muted:false,headphones:false,queued:0,now:1000,tailUntil:1000}
 assert.equal(allowLiveCapture(base),true)
 assert.equal(allowLiveCapture({...base,queued:1}),false)
 assert.equal(allowLiveCapture({...base,tailUntil:1001}),false)
 assert.equal(allowLiveCapture({...base,headphones:true,queued:1,tailUntil:5000}),true)
 assert.equal(allowLiveCapture({...base,ready:false,headphones:true}),false)
 assert.equal(allowLiveCapture({...base,muted:true,headphones:true}),false)
 assert.equal(livePlaybackTail(1000,2),3350)
 assert.equal(MAX_LIVE_PLAYBACK_SECONDS,45)
})
test('only graceful limits drain received audio; revocation and transport failure stop immediately',()=>{
 for(const reason of ['session_limit','turn_limit','provider_session_ended','playback_queue_limit'])assert.equal(canDrainLiveAudio(reason),true)
 for(const reason of ['authorization_ended','not_authorized_or_limit','client_ended','provider_connection_error','server_shutdown','audio_limit'])assert.equal(canDrainLiveAudio(reason),false)
})

test('speaker capture stays gated between audio chunks until turn completion; headphones explicitly opt in to interrupts',()=>{
 const base={ready:true,muted:false,headphones:false,queued:0,now:1000,tailUntil:0}
 assert.equal(allowLiveCapture({...base,responding:true}),false)
 assert.equal(allowLiveCapture({...base,responding:false}),true)
 assert.equal(allowLiveCapture({...base,responding:true,headphones:true}),true)
 assert.equal(liveActivityHandling(),'NO_INTERRUPTION')
 assert.equal(liveActivityHandling(true),'START_OF_ACTIVITY_INTERRUPTS')
})

test('bounded demo sessions report remaining attempts accurately',()=>{assert.equal(LIVE_DAILY_ATTEMPTS,20);assert.equal(LIVE_SESSION_SECONDS,300);assert.equal(liveRemainingAttempts(5),15);assert.equal(liveRemainingAttempts(20),0);assert.equal(liveRemainingAttempts(21),0)})
