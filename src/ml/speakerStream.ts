// The speaker worker makes two sequential passes (speech regions, embeddings).
// Cache one block per worker and keep a single global clustering pass.
const BLOCK=30*16000;
export const MAX_SPEAKER_SAMPLES=20000*16000; // engine maxWindows, one-second stride
export type SpeakerSource={length:number;read:(start:number,end:number)=>Promise<Float32Array>};
function valid(start:number,end:number,length:number){
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<=length&&end-start<=BLOCK;
}
export function serveSpeakerSource(port:MessagePort,audio:SpeakerSource,fail:(error:unknown)=>void){
 let closed=false,busy=false;
 port.onmessage=async({data})=>{
  if(closed)return;
  if(busy||!valid(data?.start,data?.end,audio.length)){fail(new Error('Некорректный запрос аудио для разделения говорящих.'));return}
  busy=true;
  try{
   const pcm=await audio.read(data.start,data.end);
   if(closed)return;
   if(!(pcm instanceof Float32Array)||pcm.length!==data.end-data.start||!pcm.every(Number.isFinite))throw new Error('Неполный фрагмент для разделения говорящих.');
   const block=pcm.buffer instanceof ArrayBuffer&&pcm.byteLength===pcm.buffer.byteLength?pcm:pcm.slice();
   port.postMessage(block,[block.buffer]);
  }catch(error){if(!closed)fail(error)}
  finally{busy=false}
 };
 return ()=>{closed=true;port.close()};
}
export function speakerReader(port:MessagePort,length:number){
 let base=0,cache:Float32Array=new Float32Array();
 return {length,async subarray(start:number,end:number){
  if(!valid(start,end,length))throw new Error('Некорректные границы фрагмента.');
  if(start<base||end>base+cache.length){
   base=start;
   const limit=Math.min(length,start+BLOCK);
   cache=await new Promise<Float32Array>((resolve,reject)=>{
    port.onmessage=({data})=>{
     if(data instanceof Float32Array&&data.length===limit-start)resolve(data);
     else reject(new Error('Неверная длина аудиофрагмента.'));
    };
    port.postMessage({start,end:limit});
   });
  }
  return cache.subarray(start-base,end-base);
 }};
}
