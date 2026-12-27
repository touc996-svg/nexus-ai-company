/** Speaker playback is not a user interruption. Headsets explicitly opt in to barge-in. */
export function liveActivityHandling(headphones=false): 'START_OF_ACTIVITY_INTERRUPTS'|'NO_INTERRUPTION' {
 return headphones?'START_OF_ACTIVITY_INTERRUPTS':'NO_INTERRUPTION'
}
