import JSZip from 'jszip'
export type Source={id:string;title:string;version:number;excerpt:string}
const xml=(v:string)=>v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;')
export function wrap(v:string,n=70):string[]{return v.split(/\r?\n/).flatMap(line=>{const out:string[]=[];let cur='';for(const word of line.match(/\s+|\S+/gu)||[]){if(cur&&Array.from(cur+word).length>n){out.push(cur.trimEnd());cur=''}for(const ch of word){if(Array.from(cur).length>=n){out.push(cur);cur=''}cur+=ch}}out.push(cur);return out})}
const packageTypes=(overrides:string)=>`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`
const rels=(items:string)=>`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`
const officeRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const rel=(id:string,type:string,target:string)=>`<Relationship Id="${id}" Type="${officeRel+type}" Target="${target}"/>`
const override=(part:string,type:string)=>`<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`

export async function reportOffice(format:'xlsx'|'pptx',rowsInput:string[][],sections:{heading:string;body:string[]}[]){
  const z=new JSZip(), hdr='<?xml version="1.0" encoding="UTF-8"?>'
  if(format==='xlsx'){
   z.file('[Content_Types].xml',packageTypes(override('/xl/workbook.xml','spreadsheetml.sheet.main')+override('/xl/worksheets/sheet1.xml','spreadsheetml.worksheet')+override('/xl/styles.xml','spreadsheetml.styles')))
   z.file('_rels/.rels',rels(rel('rId1','officeDocument','xl/workbook.xml')))
   z.file('xl/workbook.xml',hdr+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+officeRel.slice(0,-1)+'"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>')
   z.file('xl/_rels/workbook.xml.rels',rels(rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','styles','styles.xml')))
   z.file('xl/styles.xml',hdr+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF172536"/></font><font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF087C85"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
   const rows=rowsInput
   z.file('xl/worksheets/sheet1.xml',hdr+'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="4" width="90" customWidth="1"/></cols><sheetData>'+rows.map((r,i)=>`<row r="${i+1}">${r.map((v,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" s="${i===0?2:1}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`).join('')}</row>`).join('')+'</sheetData></worksheet>')
  }else{
   const slides=sections.flatMap(s=>{const parts=s.body.flatMap(v=>wrap(v,70));return Array.from({length:Math.max(1,Math.ceil(parts.length/10))},(_,i)=>({title:s.heading,body:parts.slice(i*10,(i+1)*10)}))})
   const pres='http://schemas.openxmlformats.org/presentationml/2006/main',draw='http://schemas.openxmlformats.org/drawingml/2006/main'
   z.file('[Content_Types].xml',packageTypes(override('/ppt/presentation.xml','presentationml.presentation.main')+slides.map((_,i)=>override('/ppt/slides/slide'+(i+1)+'.xml','presentationml.slide')).join('')))
   z.file('_rels/.rels',rels(rel('rId1','officeDocument','ppt/presentation.xml')))
   z.file('ppt/presentation.xml',hdr+`<p:presentation xmlns:p="${pres}" xmlns:r="${officeRel.slice(0,-1)}"><p:sldIdLst>${slides.map((_,i)=>`<p:sldId id="${256+i}" r:id="rId${i+1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`)
   z.file('ppt/_rels/presentation.xml.rels',rels(slides.map((_,i)=>rel('rId'+(i+1),'slide','slides/slide'+(i+1)+'.xml')).join('')))
   for(let i=0;i<slides.length;i++){const s=slides[i];const para=(v:string,sz:number)=>`<a:p><a:r><a:rPr lang="en-US" sz="${sz}"><a:solidFill><a:srgbClr val="${sz===2400?'087C85':'172536'}"/></a:solidFill></a:rPr><a:t>${xml(v)}</a:t></a:r><a:endParaRPr/></a:p>`
    z.file('ppt/slides/slide'+(i+1)+'.xml',hdr+`<p:sld xmlns:p="${pres}" xmlns:a="${draw}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Report content"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="400000" y="300000"/><a:ext cx="11392000" cy="6258000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${para(s.title+' · '+(i+1)+'/'+slides.length,2400)}${s.body.map(v=>para(v,1800)).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
   }
  }
  return await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
}
