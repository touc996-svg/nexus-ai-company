/** Speaker playback is not a user interruption. Headsets explicitly opt in to barge-in. */
export function liveActivityHandling(headphones=false): 'START_OF_ACTIVITY_INTERRUPTS'|'NO_INTERRUPTION' {
 return headphones?'START_OF_ACTIVITY_INTERRUPTS':'NO_INTERRUPTION'
}

/** Bounded demo allowance; Google project quotas and existing plan meters still apply. */
export const LIVE_DAILY_ATTEMPTS=20
export const LIVE_SESSION_SECONDS=300
export function liveRemainingAttempts(attempts:number){return Math.max(0,LIVE_DAILY_ATTEMPTS-attempts)}
