export const marketBriefModes = ['competitive','swot','pricing','opportunity'] as const
export type MarketBriefMode = typeof marketBriefModes[number]
const instructions: Record<MarketBriefMode,string> = {
 competitive:'Compare named competitors, offerings and positioning.',
 swot:'Separate strengths, weaknesses, opportunities and threats; label internal assumptions.',
 pricing:'Compare only explicitly documented prices, currencies, dates and terms.',
 opportunity:'Identify potential market opportunities, risks and next research steps.'
}
export function marketBriefObjective(subject:string,mode:MarketBriefMode):string {
 return `Research ${subject.trim().slice(0,150)||'our market'}. ${instructions[mode]} Use authorized saved public news and reviewed excerpts. Cite evidence for each factual claim. Headlines are not verified facts. Distinguish hypotheses and missing evidence; never invent prices, market share or trends.`
}
