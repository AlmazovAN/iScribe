import {openWeights} from './gigaStorage';
import {gigaFiles,gigaFp16Encoder} from './gigaFiles';
export type GigaId=keyof typeof gigaFiles;
export function isGiga(id:string):id is GigaId{return Object.hasOwn(gigaFiles,id)}
export function gigaSize(id:GigaId){return Object.values(gigaFiles[id]).reduce((n,f)=>n+f.size,0)}
export async function gigaInfo(id:GigaId){
 const bytes=gigaSize(id);
 const cache=await openWeights().catch(()=>undefined);
 try{
  const files=Object.values(gigaFiles[id]);
  for(const f of files)if(!await cache?.has(f))return {cached:false,bytes,partial:await cache?.containsParts(files)};
  return {cached:true,bytes};
 }catch{return {cached:false,bytes}}finally{cache?.close()}
}

export async function removeGigaFiles(id:GigaId){
 const cache=await openWeights();
 try{await cache.remove([...Object.values(gigaFiles[id]),...(id==='gigaam-v4-rnnt'?[gigaFp16Encoder]:[])])}finally{cache.close()}
}
