import {LIVE_VISION_MAX_BASE64,LIVE_VISION_MAX_DIMENSION} from '../lib/gemini-vision'
/** Validate bounded, canonical JPEG data and dimensions before forwarding; no host decoding or storage. */
export function validLiveJpeg(data:string){
 if(data.length<16||data.length>LIVE_VISION_MAX_BASE64||data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return false
 const bytes=Buffer.from(data,'base64')
 if(bytes.toString('base64')!==data||bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return false
 let i=2
 while(i+3<bytes.length){
  if(bytes[i++]!==255)return false
  while(bytes[i]===255)i++
  const marker=bytes[i++]
  if(marker===0xda||marker===0xd9)return false
  if(i+2>bytes.length)return false
  const length=bytes.readUInt16BE(i)
  if(length<2||i+length>bytes.length)return false
  if([0xc0,0xc1,0xc2].includes(marker)){
   if(length<8)return false
   const height=bytes.readUInt16BE(i+3),width=bytes.readUInt16BE(i+5)
   return width>0&&height>0&&width<=LIVE_VISION_MAX_DIMENSION&&height<=LIVE_VISION_MAX_DIMENSION
  }
  i+=length
 }
 return false
}
