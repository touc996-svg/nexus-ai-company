/** Bound received audio queues and keep speaker echo away from the provider. */
export const MAX_LIVE_PLAYBACK_SECONDS=45
export function livePlaybackTail(now:number,queuedSeconds:number){return now+Math.max(0,queuedSeconds)*1000+350}
export function allowLiveCapture({ready,muted,headphones,queued,now,tailUntil,responding=false}:{ready:boolean;muted:boolean;headphones:boolean;queued:number;now:number;tailUntil:number;responding?:boolean}){
 return ready&&!muted&&(headphones||(!responding&&queued===0&&now>=tailUntil))
}
export function canDrainLiveAudio(reason:string){
 return ['session_limit','turn_limit','provider_session_ended','playback_queue_limit'].includes(reason)
}
