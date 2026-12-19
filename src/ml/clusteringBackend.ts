import {clusteringWasmBase64} from './clusteringWasm.generated';

export type ClusteringBackend='js'|'rust';
export type ClusteringObservation={
 requested:ClusteringBackend;actual:ClusteringBackend;embeddings:number;dimension:number;
 jsMs:number|null;rustMs:number|null;fallback:boolean;
};
type Vector=ArrayLike<number>;
type Cluster=(vectors:readonly Vector[],threshold:number,maxSamples:number)=>number[];
type ClusterExports={
 memory:WebAssembly.Memory;
 allocate:(len:number)=>number;
 release:(ptr:number,len:number)=>void;
 cluster_in_place:(ptr:number,n:number,dim:number,threshold:number,maxSamples:number)=>number;
};
export function clusteringBackend(value:unknown):ClusteringBackend{return value==='rust'?'rust':'js'}

export function rustCluster(vectors:readonly Vector[],threshold:number,maxSamples:number):number[]{
 const n=vectors.length;if(n===0)return [];
 const dim=vectors[0].length,len=n*dim;
 if(!Number.isInteger(maxSamples)||maxSamples<1||maxSamples>400||
  n>20000||!Number.isInteger(dim)||dim<1||dim>2048||len>10_000_000||!Number.isFinite(threshold))
  throw new Error('Unsupported clustering shape');
 // Inline WASM works offline in both the classic file:// worker and web build.
 // Instantiate only on a Rust request; never add a download to the JS path.
 const bytes=Uint8Array.from(atob(clusteringWasmBase64),c=>c.charCodeAt(0));
 const api=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as ClusterExports;
 const ptr=api.allocate(len);
 try{
  const input=new Float64Array(api.memory.buffer,ptr,len);
  for(let i=0;i<n;i++){
   const v=vectors[i];if(v.length!==dim)throw new Error('Unequal embedding dimensions');
   for(let j=0;j<dim;j++){
    const x=v[j];if(!Number.isFinite(x)||Math.abs(x)>3.4028234663852886e38)throw new Error('Invalid embedding');
    input[i*dim+j]=x;
   }
  }
  if(api.cluster_in_place(ptr,n,dim,threshold,maxSamples)!==1)throw new Error('Rust clustering rejected input');
  // Rust may grow linear memory; refresh view after the call.
  const labels=Array.from(new Float64Array(api.memory.buffer,ptr,n));
  if(labels.some(x=>!Number.isInteger(x)||x<0||x>=Math.min(n,maxSamples)))throw new Error('Invalid cluster labels');
  return labels;
 }finally{api.release(ptr,len)}
}

export function measuredClustering(requested:ClusteringBackend,observe:(value:ClusteringObservation)=>void,runRust:Cluster=rustCluster,now=()=>performance.now()){
 return (original:Cluster,vectors:readonly Vector[],threshold:number,maxSamples:number):number[]=>{
  const observation:ClusteringObservation={requested,actual:'js',embeddings:vectors.length,dimension:vectors[0]?.length??0,jsMs:null,rustMs:null,fallback:false};
  if(requested==='rust'){
   const start=now();
   try{
    const labels=runRust(vectors,threshold,maxSamples);
    observation.actual='rust';observation.rustMs=Math.max(0,now()-start);observe(observation);
    return labels;
   }catch{
    observation.rustMs=Math.max(0,now()-start);observation.fallback=true;
   }
  }
  const start=now();
  const labels=original(vectors,threshold,maxSamples);
  observation.jsMs=Math.max(0,now()-start);observe(observation);
  return labels;
 };
}
// Only numeric measurements and backend flags are accepted from the worker.
export function readClusteringObservation(value:unknown):ClusteringObservation|null{
 if(!value||typeof value!=='object')return null;
 const v=value as ClusteringObservation;
 if(!['js','rust'].includes(v.requested)||!['js','rust'].includes(v.actual)||typeof v.fallback!=='boolean'||
 !Number.isSafeInteger(v.embeddings)||v.embeddings<0||!Number.isSafeInteger(v.dimension)||v.dimension<0||
 [v.jsMs,v.rustMs].some(n=>n!==null&&(typeof n!=='number'||!Number.isFinite(n)||n<0))||
 (v.requested==='js'&&(v.actual!=='js'||v.rustMs!==null||v.fallback))||
 (v.requested==='rust'&&(v.rustMs===null||v.fallback!==(v.actual==='js')))||
 (v.actual==='js'&&v.jsMs===null)||(v.actual==='rust'&&v.jsMs!==null))return null;
 return {requested:v.requested,actual:v.actual,embeddings:v.embeddings,dimension:v.dimension,jsMs:v.jsMs,rustMs:v.rustMs,fallback:v.fallback};
}
