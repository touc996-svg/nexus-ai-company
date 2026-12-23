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
