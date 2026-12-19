// Classic worker helper. Index raw MPEG-1 Layer III streams in bounded reads.
// A new run must start independently of the preceding MP3 bit reservoir.
globalThis.indexRawMp3=function(file){
 const reader=new FileReaderSync();
 let base=-1,bytes;
 function at(i){
  if(i>=file.size)return -1;
  if(i<base||!bytes||i>=base+bytes.length){
   base=i;
   bytes=new Uint8Array(reader.readAsArrayBuffer(file.slice(i,i+1024*1024)));
  }
  return bytes[i-base];
 }
 if(at(0)!==255||(at(1)&254)!==250)return;
 const rate=[44100,48000,32000][(at(2)>>2)&3];
 if(!rate)return;
 const mono=(at(3)>>6)===3;
 const rates=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
 function frame(i){
  if(at(i)!==255||(at(i+1)&254)!==250)return 0;
  const h=at(i+2);
  if([44100,48000,32000][(h>>2)&3]!==rate||((at(i+3)>>6)===3)!==mono)return 0;
  const kbps=rates[h>>4];
  return kbps?Math.floor(144000*kbps/rate)+((h>>1)&1):0;
 }
 function independent(i){
  const side=i+4+((at(i+1)&1)?0:2);
  return at(side)===0&&at(side+1)<128;
 }
 if(!frame(0)||!independent(0))return;
 const first=String.fromCharCode(...bytes.subarray(0,Math.min(frame(0),100)));
 if(/Xing|Info|VBRI/.test(first))return; // preserve gapless metadata
 let offsets=new Uint32Array(8192),n=0,i=0,run=0,removed=0;
 const parts=[];
 while(i<file.size){
  const size=frame(i);
  if(size&&i+size<=file.size){
   if(n===offsets.length){
    const larger=new Uint32Array(n*2);larger.set(offsets);offsets=larger;
   }
   offsets[n++]=i-removed; i+=size;continue;
  }
  if(n<4)return;
  let j=i+1;
  for(;j<Math.min(file.size,i+65537);j++){
   const a=frame(j),b=a&&frame(j+a);
   if(b&&frame(j+a+b)){
    if(!independent(j))return;
    break;
   }
  }
  if(j>=Math.min(file.size,i+65537)){
   if(file.size-i>1024*1024)return;
   // Never discard a later run of audio as a trailer.
   for(;j<file.size;j++){const a=frame(j);if(a&&frame(j+a))return;}
   // Some recorders start a JSON trailer inside the final frame.
   const last=offsets[n-1]+removed;
   for(let p=last+4;p<i;p++){
    if(at(p)===123&&at(p+1)===34){
     const tail=new TextDecoder().decode(reader.readAsArrayBuffer(file.slice(p)));
     try{JSON.parse(tail.slice(0,tail.lastIndexOf('}')+1));i=last;n--;break}
     catch{continue}
    }
   }
   break;
  }
  if(parts.length>=16)return;
  parts.push(file.slice(run,i));removed+=j-i;run=i=j;
 }
 if(!parts.length&&i===file.size)return;
 if(n<4)return;
 parts.push(file.slice(run,i));
 const clean=new Blob(parts);
 return {clean,rate,length:Math.floor(n*1152*16000/rate),window(start,count){
  // At 44.1 kHz align to a whole output sample before resampling.
  const step=rate===44100?49:1;
  const k=Math.max(0,Math.floor((start-16000)*rate/(16000*1152*step))*step);
  const end=Math.ceil((start+count+16000)*rate/(16000*1152));
  return {blob:clean.slice(offsets[k],end<n?offsets[end]:clean.size),skip:start-k*1152*16000/rate};
 }};
};
