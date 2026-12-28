// Proposed commercial tiers only; never used for authorization or billing.
export const proposedTiers = [
  {name:'Free', description:'Explore the workspace'},
  {name:'Starter', description:'Small business operations'},
  {name:'Professional', description:'Advanced automation and analytics'},
  {name:'Enterprise', description:'Organization-specific requirements'},
] as const

type UsageRow = {input_tokens?:unknown; output_tokens?:unknown; cost_usd?:unknown}
function measured(value:unknown):number|null {
  if(typeof value!=='number' && (typeof value!=='string'||!value.trim()))return null
  const n=Number(value)
  return Number.isFinite(n)&&n>=0?n:null
}
export function summarizeUsage(rows:readonly UsageRow[]) {
  let tokens=0, tokenRows=0, cost=0, pricedRows=0
  for(const row of rows){
    const input=measured(row.input_tokens), output=measured(row.output_tokens), price=measured(row.cost_usd)
    if(input!==null&&output!==null){tokens+=input+output;tokenRows++}
    if(price!==null){cost+=price;pricedRows++}
  }
  return {responses:rows.length,tokens:tokenRows?tokens:null,tokenRows,cost:pricedRows?cost:null,pricedRows}
}
