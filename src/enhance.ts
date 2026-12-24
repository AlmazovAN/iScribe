export const modes={off:'Откл',auto:'Авто',max:'Макс'} as const;
export type Enhancement=keyof typeof modes;

// Only mutate Whisper's private 16 kHz copy. No lookahead delay or duration change.
export function enhance(samples:Float32Array<ArrayBuffer>,mode:Enhancement='off'){
 if(mode==='off'||samples.length<320)return samples;
 const block=320,levels:number[]=[];
 let low=0,bass=0,total=0;
 for(let start=0;start<samples.length;start+=block){
  let power=0;
  const end=Math.min(start+block,samples.length);
  for(let i=start;i<end;i++){
   const x=samples[i];
   low+=.026*(x-low);
   bass+=low*low;
   power+=x*x;
  }
  total+=power;
  levels.push(Math.sqrt(power/(end-start)));
 }
 const sorted=[...levels].sort((a,b)=>a-b);
 const floor=sorted[Math.floor(sorted.length*.15)],voice=sorted[Math.floor(sorted.length*.9)];
 if(voice<.0001)return samples;
 // Avoid treating quiet speech as noise when there is no distinct background.
 const suppress=floor>.0002&&voice>floor*3;
 const cutBass=bass>total*.12;
 const balance=mode==='max'&&voice>floor*2;
 if(!cutBass&&!suppress&&mode==='auto')return samples;
 let gain=1;
 low=0;
 for(let j=0;j<levels.length;j++){
  const rms=levels[j];
  // Limit attenuation to 4 dB. Use the same ceiling in both modes.
  let target=suppress?1-.36*Math.min(1,(floor/Math.max(rms,floor))**2):1;
  if(balance&&rms>Math.max(.0005,floor*2))target*=Math.min(1.7,Math.max(.75,(.08/rms)**.3));
  const end=Math.min(samples.length,(j+1)*block);
  for(let i=j*block;i<end;i++){
   let x=samples[i];
   if(mode==='max'&&i>0&&i+1<samples.length&&Math.abs(x)>Math.max(.15,rms*8)
     &&Math.abs(samples[i-1])+Math.abs(samples[i+1])<Math.abs(x)*.2)x=(samples[i-1]+samples[i+1])/2;
   low+=.026*(x-low);
   gain+=(target-gain)*(target>gain?.015:.002);
   const y=(cutBass?x-low:x)*gain;
   samples[i]=Math.abs(y)<=.92?y:Math.sign(y)*(.92+.08*Math.tanh((Math.abs(y)-.92)/.08));
  }
 }
 return samples;
}
