import {test} from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import {buildReport,parseReportArtifact} from '../backend/report-document.ts'
test('report output escapes active content and distinguishes draft approval and unavailable evidence',async()=>{
 const artifact=parseReportArtifact({keyFindings:['<script>alert(1)</script> & evidence'],citations:['fixture-source'],sourceReferences:[{id:'fixture-source',title:'<img src=x onerror=alert(1)>'}],evidenceTimestamp:1700000000000,uncertainty:'Unverified',limitations:['No external research']})
 const report={missionId:'fcaac07c-8ac0-4d12-993c-efabd2cacc07',objective:'Review evidence',office:'fixture',status:'awaiting_approval' as const,artifact,updatedAt:1700000000000,exportedAt:1700000000100,sourceNames:new Map<string,string>()}
 const html=Buffer.from((await buildReport(report,'html')).base64,'base64').toString()
 assert.doesNotMatch(html,/<script>|<img/)
 assert.match(html,/&lt;script&gt;/)
 assert.match(html,/source no longer available/)
 assert.match(html,/DRAFT — MANAGER APPROVAL REQUIRED/)
 const docx=await buildReport({...report,status:'completed'},'docx')
 const zip=await JSZip.loadAsync(Buffer.from(docx.base64,'base64'))
 const xml=await zip.file('word/document.xml')!.async('string')
 assert.match(xml,/MANAGER APPROVED/)
 assert.match(xml,/&lt;script&gt;/)
 assert.doesNotMatch(xml,/<script>/)
 assert.doesNotMatch(await zip.file('_rels/.rels')!.async('string'),/TargetMode="External"/)
 const text=Buffer.from((await buildReport(report,'txt')).base64,'base64').toString()
 assert.match(text,/fixture-source/)
})

test('actual executive report exports preserve Unicode, complete paginated findings and source IDs',async()=>{
 const findings=Array.from({length:70},(_,i)=>'Ligne '+i+' — Résumé financier : 45 000 €, révision et bénéfices.')
 const report={missionId:'fcaac07c-8ac0-4d12-993c-efabd2cacc07',objective:'Évaluation financière',office:'fixture',status:'completed' as const,artifact:parseReportArtifact({keyFindings:[findings.join('\n')],citations:['fixture-source'],evidenceTimestamp:1700000000000,uncertainty:'Unverified',limitations:[]}),updatedAt:1700000000000,exportedAt:1700000000100,sourceNames:new Map([['fixture-source','Référence']])}
 const pdf=Buffer.from((await buildReport(report,'pdf')).base64,'base64')
 assert.match(pdf.toString('latin1'),/FontFile2/)
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
 const doc=await getDocument({data:new Uint8Array(pdf),useSystemFonts:false}).promise
 try{
  assert.ok(doc.numPages>1)
  const pages:string[]=[]
  for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);const content=await page.getTextContent();pages.push(content.items.map(x=>'str' in x?x.str:'').join(' '))}
  const content=pages.join(' ')
  assert.match(content,/Résumé financier/)
  assert.match(content,/Ligne 69/)
  assert.match(content,/fixture-source/)
 }finally{await doc.destroy()}
 for(const format of ['xlsx','pptx'] as const){
  const zip=await JSZip.loadAsync(Buffer.from((await buildReport(report,format)).base64,'base64'))
  const parts=await Promise.all(Object.values(zip.files).filter(f=>!f.dir&&f.name.endsWith('.xml')).map(f=>f.async('string')))
  assert.match(parts.join('\n'),/Résumé financier/)
  assert.match(parts.join('\n'),/Ligne 69/)
  assert.match(parts.join('\n'),/fixture-source/)
 }
})
