// Periodic Hann, 20 ms frames, 10 ms stride, 64 HTK filters, no centering.
const bins=Array.from({length:66},(_,i)=>700*(Math.pow(1+8000/700,i/65)-1)/50);
const hann=Float32Array.from({length:320},(_,i)=>.5-.5*Math.cos(Math.PI*i/160));
const basis=Array.from({length:161},(_,k)=>({
 cos:Float32Array.from(hann,(h,i)=>h*Math.cos(Math.PI*k*i/160)),
 sin:Float32Array.from(hann,(h,i)=>h*Math.sin(Math.PI*k*i/160))
}));
export function features(audio:Float32Array){
 const frames=Math.floor((audio.length-320)/160)+1;
 const data=new Float32Array(frames*64),power=new Float32Array(161);
 for(let t=0;t<frames;t++){
  for(let k=1;k<160;k++){
   const {cos,sin}=basis[k];
   let re=0,im=0;
   for(let i=0;i<320;i++){const x=audio[160*t+i];re+=cos[i]*x;im+=sin[i]*x}
   power[k]=re*re+im*im;
  }
  for(let b=0;b<64;b++){
   const l=bins[b],m=bins[b+1],r=bins[b+2];
   let sum=0;
   for(let k=Math.ceil(l);k<r&&k<161;k++)sum+=power[k]*Math.min((k-l)/(m-l),(r-k)/(r-m));
   data[b*frames+t]=Math.log(Math.min(1e9,Math.max(1e-9,sum)));
  }
 }
 return {frames,data};
}
export function words(tokens:{piece:string,time:number}[],duration:number){
 const result:{start:number,end:number,text:string}[]=[];
 for(const {piece,time} of tokens){
  if(!piece||piece==='<unk>'||time>=duration)continue;
  const last=result.at(-1),text=piece.replaceAll('▁',' ');
  if(last&&(!text.startsWith(' ')||time<=last.start)){
   last.text+=text;last.end=Math.min(duration,time+.08);
  }else{
   if(last)last.end=Math.min(last.end,time);
   result.push({start:time,end:Math.min(duration,time+.08),text:text.trimStart()});
  }
 }
 return result.filter(w=>w.text.trim());
}
