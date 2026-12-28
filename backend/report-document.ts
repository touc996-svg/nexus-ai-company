import JSZip from 'jszip'
import {reportPdf} from './report-pdf.ts'
import {reportOffice} from './report-office.ts'
import { z } from 'zod'

const artifactSchema=z.object({
 keyFindings:z.array(z.string().max(12000)).min(1).max(20),
 citations:z.array(z.string().max(128)).max(100),
 evidenceTimestamp:z.coerce.number().finite(),
 uncertainty:z.string().max(12000),
 limitations:z.array(z.string().max(2000)).max(30),
 sourceReferences:z.array(z.object({id:z.string(),title:z.string()})).optional(),
})
export function parseReportArtifact(payload:unknown){return artifactSchema.parse(payload)}
type Artifact=z.infer<typeof artifactSchema>
type Report={missionId:string;objective:string;office:string;status:'completed'|'awaiting_approval';artifact:Artifact;exportedAt:number;updatedAt:number;sourceNames:Map<string,string>}
export const reportFormats=['docx','html','txt','pdf','xlsx','pptx'] as const
export type ReportFormat=(typeof reportFormats)[number]
const iso=(stamp:number)=>new Date(stamp).toISOString()
const clean=(s:string)=>s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
const escape=(s:string)=>clean(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;")
export async function buildReport(report:Report,format:ReportFormat){
 const approved=report.status==='completed'
 const approval=approved?'MANAGER APPROVED — not independently verified':'DRAFT — MANAGER APPROVAL REQUIRED'
 const refs=report.artifact.citations.map(id=>{
  const snapshot=report.artifact.sourceReferences?.find(ref=>ref.id===id)
  const current=report.sourceNames.get(id)
  return snapshot? `${snapshot.title} — source ID: ${id}`+(current?'':' (source no longer available)'):current?`${current} — source ID: ${id} (current title; historical revision not recorded)`:`Source ID: ${id} (source unavailable)`
 })
 const sections=[
  {heading:'Mission objective',body:[report.objective]},
  {heading:'Findings',body:report.artifact.keyFindings},
  {heading:'Evidence and uncertainty at generation',body:[report.artifact.uncertainty,...report.artifact.limitations]},
  {heading:'Cited workspace sources',body:refs.length?refs:['No source identifiers recorded.']},
  {heading:'Provenance',body:[`Workspace: ${report.office}`,`Mission: ${report.missionId}`,`Evidence timestamp: ${iso(report.artifact.evidenceTimestamp)}`,`Approval status: ${approval}`,...(approved?[`Approval recorded: ${iso(report.updatedAt)}`]:[]),`Exported: ${iso(report.exportedAt)}`,'AI-generated material. Verify the evidence before making business decisions.']},
 ]
 const lines=[{text:'NEXUS AI COMPANY • Intelligence report',kind:'title'},{text:approval,kind:'status'},...sections.flatMap(s=>[{text:s.heading,kind:'heading'},...s.body.flatMap(b=>b.split(/\r?\n/).map(text=>({text,kind:'body'})))])]
 let data:Buffer
 let mime:string
 if(format==='docx'){
  const zip=new JSZip()
  zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  const paragraphs=lines.map(({text,kind})=>`<w:p><w:pPr><w:spacing w:after="${kind==='body'?100:200}"/></w:pPr><w:r><w:rPr>${kind==='body'?'':'<w:b/>'}<w:color w:val="${kind==='status'?'9A3412':kind==='heading'?'087C85':'172536'}"/><w:sz w:val="${kind==='title'?42:kind==='heading'?28:22}"/></w:rPr><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`).join('')
  zip.file('word/document.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr></w:body></w:document>`)
  data=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
  mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
 }else if(format==='pdf'){
  data=reportPdf(lines);mime='application/pdf'
 }else if(format==='xlsx'||format==='pptx'){
  data=await reportOffice(format,[['Report','NEXUS Intelligence report'],['Status',approval],...sections.flatMap(s=>s.body.flatMap(text=>text.split(/\r?\n/).map(line=>[s.heading,line])))],[{heading:'NEXUS Intelligence report',body:[approval]},...sections]);mime=format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/vnd.openxmlformats-officedocument.presentationml.presentation'
 }else if(format==='html'){
  data=Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Nexus intelligence report</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#172536;max-width:780px;margin:48px auto;padding:0 24px}h1{font-size:32px;line-height:1.15}h2{color:#087c85;border-bottom:1px solid #dce5e5;padding-bottom:6px;font-size:20px}strong{color:#9a3412}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}section{margin:24px 0}@media print{body{margin:0;padding:0}h2{break-after:avoid}p{orphans:3;widows:3}}</style></head><body><header><h1>NEXUS AI COMPANY<br>Intelligence report</h1><strong>${escape(approval)}</strong></header>${sections.map(s=>`<section><h2>${escape(s.heading)}</h2>${s.body.map(b=>`<p>${escape(b)}</p>`).join('')}</section>`).join('')}</body></html>`)
  mime='text/html;charset=utf-8'
 }else{
  data=Buffer.from(lines.map(row=>clean(row.text)).join('\n'))
  mime='text/plain;charset=utf-8'
 }
 return {fileName:`nexus-${approved?'approved':'draft'}-${report.missionId}.${format}`,mime,base64:data.toString('base64')}
}
