/** Explicit, bounded visual input. Limits apply across source changes in one session. */
export const LIVE_VISION_MAX_FRAMES=60
export const LIVE_VISION_INTERVAL_MS=2200
export const LIVE_VISION_MIN_INTERVAL_MS=1800
export const LIVE_VISION_MAX_BASE64=56000
export const LIVE_VISION_MAX_DIMENSION=960
export type VisionSource='camera'|'screen'
export function createVisionGate(){
 let source:VisionSource|null=null,accepted=0,last=-Infinity
 return {
  start(next:VisionSource){if(accepted>=LIVE_VISION_MAX_FRAMES)return false;source=next;return true},
  stop(){source=null},
  get remaining(){return LIVE_VISION_MAX_FRAMES-accepted},
  get active(){return source!==null},
  admit(now:number):'accepted'|'inactive'|'rate_limit'|'frame_limit'{
   if(accepted>=LIVE_VISION_MAX_FRAMES){source=null;return 'frame_limit'}
   if(!source)return 'inactive'
   if(!Number.isFinite(now)||now-last<LIVE_VISION_MIN_INTERVAL_MS)return 'rate_limit'
   last=now;accepted++;return 'accepted'
  }
 }
}
export function fitVisionFrame(width:number,height:number,max=LIVE_VISION_MAX_DIMENSION){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null
 const scale=Math.min(1,max/Math.max(width,height))
 return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))}
}
