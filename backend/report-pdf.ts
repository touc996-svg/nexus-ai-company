import {existsSync,readFileSync} from 'node:fs'
import {deflateSync} from 'node:zlib'
import {Problem} from './db.ts'

export type ReportLine={text:string;kind:string}
const hex=(n:number)=>n.toString(16).padStart(4,'0').toUpperCase()
/** Embedded TrueType font with explicit CID-to-glyph and Unicode maps. */
export function reportPdf(lines:ReportLine[]):Buffer{
 const path=[process.env.NEXUS_REPORT_FONT,'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/System/Library/Fonts/Supplemental/Arial.ttf'].find(p=>p&&existsSync(p))
 if(!path)throw new Problem(422,'report_font_unavailable_use_docx')
 const font=readFileSync(path),tables=new Map<string,number>()
 for(let i=0;i<font.readUInt16BE(4);i++){const p=12+i*16;tables.set(font.toString('ascii',p,p+4),font.readUInt32BE(p+8))}
 const table=(name:string)=>{const p=tables.get(name);if(p===undefined)throw new Problem(422,'report_font_invalid_use_docx');return p}
 const head=table('head'),hhea=table('hhea'),hmtx=table('hmtx'),cmap=table('cmap'),units=font.readUInt16BE(head+18),metrics=font.readUInt16BE(hhea+34)
 const offsets=Array.from({length:font.readUInt16BE(cmap+2)},(_,i)=>cmap+font.readUInt32BE(cmap+8+i*8))
 const c12=offsets.find(p=>font.readUInt16BE(p)===12),c4=offsets.find(p=>font.readUInt16BE(p)===4)
 function glyph(cp:number){
  if(c12!==undefined){let l=0,r=font.readUInt32BE(c12+12)-1;while(l<=r){const m=(l+r)>>1,p=c12+16+m*12,a=font.readUInt32BE(p),b=font.readUInt32BE(p+4);if(cp<a)r=m-1;else if(cp>b)l=m+1;else return font.readUInt32BE(p+8)+cp-a}}
  if(c4!==undefined&&cp<=65535){const n=font.readUInt16BE(c4+6)/2,e=c4+14,s=e+n*2+2,d=s+n*2,o=d+n*2;for(let i=0;i<n;i++){if(cp>font.readUInt16BE(e+i*2))continue;if(cp<font.readUInt16BE(s+i*2))break;const delta=font.readInt16BE(d+i*2),off=font.readUInt16BE(o+i*2);if(!off)return (cp+delta)&65535;const g=font.readUInt16BE(o+i*2+off+2*(cp-font.readUInt16BE(s+i*2)));return g?(g+delta)&65535:0}}
  return 0
 }
 const entries=new Map<string,{cid:number;glyph:number;width:number}>()
 function entry(ch:string){let v=entries.get(ch);if(v)return v;const g=glyph(ch.codePointAt(0)!);if(!g)throw new Problem(422,'report_font_missing_glyph_use_docx');v={cid:entries.size+1,glyph:g,width:Math.round(font.readUInt16BE(hmtx+Math.min(g,metrics-1)*4)*1000/units)};entries.set(ch,v);return v}
 const encode=(s:string)=>Array.from(s,c=>hex(entry(c).cid)).join('')
 const width=(s:string,sz:number)=>Array.from(s,c=>entry(c).width*sz/1000).reduce((a,b)=>a+b,0)
 function wrap(s:string,sz:number){const rows:string[]=[];for(const paragraph of s.replaceAll('\t','    ').split(/\r?\n/)){let line='';for(const word of paragraph.match(/\s+|\S+/gu)||[]){if(line&&width(line+word,sz)>512){rows.push(line.trimEnd());line=''}if(width(word,sz)>512){for(const ch of word){if(width(line+ch,sz)>512){rows.push(line);line=''}line+=ch}}else if(line||word.trim())line+=word}rows.push(line.trimEnd())}return rows}
 const pages:string[][]=[[]];let y=714
 for(const row of lines){const sz=row.kind==='title'?21:row.kind==='heading'?15:11,leading=sz+6;for(const line of wrap(row.text,sz)){if(y<70){pages.push([]);y=714}pages.at(-1)!.push(`BT /F1 ${sz} Tf ${row.kind==='heading'?'0.02 0.38 0.41':'0.09 0.15 0.22'} rg 1 0 0 1 50 ${y} Tm <${encode(line)}> Tj ET`);y-=leading}y-=row.kind==='body'?3:9}
 if(pages.length>700)throw new Problem(422,'report_page_limit_use_docx')
 for(let i=0;i<pages.length;i++){pages[i].unshift(`BT /F1 10 Tf 0.02 0.38 0.41 rg 1 0 0 1 50 756 Tm <${encode('NEXUS OMEGA  |  INTELLIGENCE REPORT')}> Tj ET`);pages[i].push(`BT /F1 10 Tf 0.25 0.32 0.40 rg 1 0 0 1 50 35 Tm <${encode('Page '+(i+1)+' of '+pages.length)}> Tj ET`)}
 const stream=(data:Buffer,extra='')=>{const compressed=deflateSync(data);return Buffer.concat([Buffer.from(`<< /Length ${compressed.length} /Filter /FlateDecode ${extra} >>\nstream\n`),compressed,Buffer.from('\nendstream')])}
 const map=Buffer.alloc((entries.size+1)*2),unicode:string[]=[];for(const [ch,v] of entries){map.writeUInt16BE(v.glyph,v.cid*2);unicode.push('<'+hex(v.cid)+'> <'+Array.from({length:ch.length},(_,i)=>hex(ch.charCodeAt(i))).join('')+'>')}
 const toUnicode='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /NexusUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'+Array.from({length:Math.ceil(unicode.length/100)},(_,i)=>{const group=unicode.slice(i*100,i*100+100);return group.length+' beginbfchar\n'+group.join('\n')+'\nendbfchar\n'}).join('')+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
 const objs:(string|Buffer)[]=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type0 /BaseFont /NexusReport /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 8 0 R >>',`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NexusReport /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /CIDToGIDMap 7 0 R /W [1 [${[...entries.values()].map(v=>v.width).join(' ')}]] >>`, '<< /Type /FontDescriptor /FontName /NexusReport /Flags 32 /FontBBox [-1200 -600 2200 1800] /ItalicAngle 0 /Ascent 950 /Descent -250 /CapHeight 730 /StemV 80 /FontFile2 6 0 R >>',stream(font,'/Length1 '+font.length),stream(map),stream(Buffer.from(toUnicode))]
 const refs:number[]=[];for(const page of pages){const id=objs.length+1;refs.push(id);objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id+1} 0 R >>`,stream(Buffer.from(page.join('\n'))))}
 objs[1]=`<< /Type /Pages /Count ${pages.length} /Kids [${refs.map(n=>n+' 0 R').join(' ')}] >>`
 const chunks=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],positions=[0];let length=chunks[0].length
 for(let i=0;i<objs.length;i++){positions.push(length);const b=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(objs[i]),Buffer.from('\nendobj\n')]);chunks.push(b);length+=b.length}
 chunks.push(Buffer.from(`xref\n0 ${positions.length}\n0000000000 65535 f \n`+positions.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`))
 return Buffer.concat(chunks)
}
