import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, access } from 'node:fs/promises'
import { dirname } from 'node:path'
import { analyzeMedia } from '../backend/media.ts'

test('local audio pipeline uses bounded fixed process arguments and removes temporary media',async()=>{
  const wav=Buffer.alloc(44)
  wav.write('RIFF',0);wav.write('WAVE',8)
  let workdir=''
  const result=await analyzeMedia({whisperModel:'/operator/model.bin'},'', 'audio/wav',wav.toString('base64'),fetch,async(binary,args,limit)=>{
    assert.ok(limit<=180000)
    if(binary==='ffmpeg'){
      assert.ok(args.includes('30'));assert.ok(args.includes('file,pipe'))
      workdir=dirname(args.at(-1)!)
      await writeFile(args.at(-1)!,wav)
    }else{
      assert.equal(binary,'whisper-cli')
      assert.equal(args[args.indexOf('-m')+1],'/operator/model.bin')
      await writeFile(args[args.indexOf('-of')+1]+'.txt','A fictional transcript')
    }
  })
  assert.match(result,/A fictional transcript/)
  await assert.rejects(access(workdir))
  await assert.rejects(analyzeMedia({},'','audio/wav',wav.toString('base64')),/media_runtime_unconfigured/)
})
test('video samples are explicitly labeled, bounded and sent only to local vision',async()=>{
  const mp4=Buffer.alloc(20);mp4.write('ftyp',4)
  const fixture=Buffer.from([255,216,255,217])
  let calls=0
  const result=await analyzeMedia({},'fixture','video/mp4',mp4.toString('base64'),async(url,init)=>{
    calls++
    assert.equal(url,'http://127.0.0.1:11434/api/chat')
    assert.equal(JSON.parse(String(init?.body)).messages[1].images[0],fixture.toString('base64'))
    return Response.json({message:{content:'A sample image'}})
  },async(binary,args)=>{
    assert.equal(binary,'ffmpeg')
    assert.equal(args[args.indexOf('-frames:v')+1],'2')
    await writeFile(args.at(-1)!.replace('%02d','01'),fixture)
  })
  assert.equal(calls,1)
  assert.match(result,/Sampled frame 1/)
  assert.match(result,/Audio not analyzed/)
})
