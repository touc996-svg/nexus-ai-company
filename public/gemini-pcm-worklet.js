// Capture in the explicitly requested 16 kHz AudioContext, mono PCM16 little endian.
class NexusGeminiPCM extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new ArrayBuffer(3200);this.view=new DataView(this.buffer);this.index=0;this.energy=0;}
  process(inputs){const samples=inputs[0]?.[0];if(!samples)return true;for(const value of samples){const v=Math.max(-1,Math.min(1,value));this.view.setInt16(this.index*2,v<0?v*32768:v*32767,true);this.energy+=v*v;if(++this.index===1600){this.port.postMessage({pcm:this.buffer,level:Math.sqrt(this.energy/1600)},[this.buffer]);this.buffer=new ArrayBuffer(3200);this.view=new DataView(this.buffer);this.index=0;this.energy=0;}}return true;}
}
registerProcessor('nexus-gemini-pcm',NexusGeminiPCM);
