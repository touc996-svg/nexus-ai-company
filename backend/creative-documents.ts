import {reportPdf} from './report-pdf.ts'
import {reportOffice} from './report-office.ts'
import {buildReport} from './report-document.ts'
import {requireAccess} from './db.ts'
export type Source={id:string;title:string;version:number;excerpt:string}
const dataMime={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}
export async function buildSourceDocument(title:string,sources:Source[],format:keyof typeof dataMime,office:string,job:string,now:number){
 requireAccess(sources.length>0&&sources.length<=5,'studio_sources',400)
 const lines=['NEXUS | SOURCE EXCERPT REPORT',title,'Draft excerpts, not independently verified.',...sources.flatMap(s=>['',s.title+' | '+s.id+' | revision '+s.version,s.excerpt]),'', 'Workspace '+office]
 let data:Buffer
 if(format==='pdf'){
  data=reportPdf(lines.map((text,i)=>({text,kind:i===0?'title':'body'})))
 }else if(format==='docx'){
  const r=await buildReport({missionId:job,office,objective:title,status:'awaiting_approval',updatedAt:now,exportedAt:now,artifact:{keyFindings:sources.map(s=>s.title+' (rev '+s.version+')\n'+s.excerpt),citations:sources.map(s=>s.id),evidenceTimestamp:now,uncertainty:'Direct source excerpts; no independent verification.',limitations:['Excerpt report, not a model-generated conclusion.']},sourceNames:new Map(sources.map(s=>[s.id,s.title]))},'docx')
  data=Buffer.from(r.base64,'base64')
 }else{
  data=await reportOffice(format,[['Title',title],['Source ID','Title','Revision','Excerpt'],...sources.map(s=>[s.id,s.title,String(s.version),s.excerpt])],[{heading:title,body:['Draft source excerpts','NEXUS | '+office]},...sources.map(s=>({heading:'Source excerpt · revision '+s.version,body:[s.title,'Source '+s.id,s.excerpt]}))])
 }
 return {mime:dataMime[format],data,ext:format}
}
