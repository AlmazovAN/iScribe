import {openWeights} from './gigaStorage';
import {gigaFiles} from './gigaFiles';
export type GigaId=keyof typeof gigaFiles;
export function isGiga(id:string):id is GigaId{return Object.hasOwn(gigaFiles,id)}
export function gigaSize(id:GigaId){return Object.values(gigaFiles[id]).reduce((n,f)=>n+f.size,0)}
export async function gigaInfo(id:GigaId){
 const bytes=gigaSize(id);
 const cache=await openWeights().catch(()=>undefined);
 try{
  for(const f of Object.values(gigaFiles[id]))if(!await cache?.has(f))return {cached:false,bytes};
  return {cached:true,bytes};
 }catch{return {cached:false,bytes}}finally{cache?.close()}
}
