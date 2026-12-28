export function pipelineForecast(closed:number,won:number,openCents:number){
 if(!Number.isSafeInteger(closed)||!Number.isSafeInteger(won)||!Number.isSafeInteger(openCents)||closed<10||won<0||won>closed||openCents<0)return null
 return Math.round(openCents*(won/closed))
}
export function campaignROI(costCents:number,revenueCents:number){
 if(!Number.isSafeInteger(costCents)||!Number.isSafeInteger(revenueCents)||costCents<=0||revenueCents<0)return null
 return (revenueCents-costCents)/costCents
}
