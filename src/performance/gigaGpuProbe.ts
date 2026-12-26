export const gigaGpuProbeSteps=['encoder','decoder','joint','argmax'] as const;
export type GigaGpuProbeStep=typeof gigaGpuProbeSteps[number];
type Outcome='not-tested'|'passed'|'failed';
type Location='none'|'cpu'|'gpu-buffer'|'other';
type Failure='cache'|'create'|'inputs'|'run'|'readback'|null;
export type GigaGpuProbeStage={run:Outcome;strict:Outcome;location:Location;failure:Failure;elapsedMs:number;kernelEvents:number|null;kernelTypes:string[]};
export type GigaGpuProbeStatus='completed'|'unavailable'|'cache-missing'|'budget-blocked'|'timeout'|'error';
export type GigaGpuProbeReport={
 version:1;status:GigaGpuProbeStatus;requested:'low-power'|'high-performance';actual:'low-power'|'high-performance'|'default'|null;
 stages:Record<GigaGpuProbeStep,GigaGpuProbeStage>;encoderFrameGpu:boolean;decoderStateGpu:boolean;decoderVectorGpu:boolean;
 jointEncoderInput:'real-gpu'|'synthetic-gpu'|'none';jointDecoderInput:'real-gpu'|'synthetic-gpu'|'none';
 syntheticArgmax:boolean|null;jointArgmaxMatchesReadback:boolean|null;
};
export function emptyGigaGpuProbe(requested:GigaGpuProbeReport['requested'],status:GigaGpuProbeStatus='unavailable'):GigaGpuProbeReport{
 const stage=():GigaGpuProbeStage=>({run:'not-tested',strict:'not-tested',location:'none',failure:null,elapsedMs:0,kernelEvents:null,kernelTypes:[]});
 return {version:1,status,requested,actual:null,stages:{encoder:stage(),decoder:stage(),joint:stage(),argmax:stage()},encoderFrameGpu:false,decoderStateGpu:false,decoderVectorGpu:false,jointEncoderInput:'none',jointDecoderInput:'none',syntheticArgmax:null,jointArgmaxMatchesReadback:null};
}
export function gigaGpuProbeRequested(hash:string):boolean{return new URLSearchParams(hash.replace(/^#/, '')).get('giga-gpu-probe')==='1'}
export function readGigaGpuProbe(value:unknown):GigaGpuProbeReport|undefined{
 if(!value||typeof value!=='object')return;
 const v=value as Partial<GigaGpuProbeReport>;
 if(v.version!==1||!['low-power','high-performance'].includes(v.requested??'')||!['completed','unavailable','cache-missing','budget-blocked','timeout','error'].includes(v.status??''))return;
 const r=emptyGigaGpuProbe(v.requested!,v.status);
 if(v.actual!==null&&!['low-power','high-performance','default'].includes(v.actual??''))return;
 r.actual=v.actual??null;
 for(const key of gigaGpuProbeSteps){
  const s=v.stages?.[key];if(!s||!['not-tested','passed','failed'].includes(s.run)||!['not-tested','passed','failed'].includes(s.strict)||!['none','cpu','gpu-buffer','other'].includes(s.location)||
   (s.failure!==null&&!['cache','create','inputs','run','readback'].includes(s.failure))||!Number.isFinite(s.elapsedMs)||s.elapsedMs<0||
   (s.kernelEvents!==null&&(!Number.isSafeInteger(s.kernelEvents)||s.kernelEvents<0))||!Array.isArray(s.kernelTypes)||s.kernelTypes.length>24||s.kernelTypes.some(k=>typeof k!=='string'||!/^[A-Za-z0-9_.:-]{1,48}$/.test(k)))return;
  r.stages[key]={run:s.run,strict:s.strict,location:s.location,failure:s.failure,elapsedMs:s.elapsedMs,kernelEvents:s.kernelEvents,kernelTypes:[...s.kernelTypes]};
 }
 for(const key of ['encoderFrameGpu','decoderStateGpu','decoderVectorGpu'] as const){if(typeof v[key]!=='boolean')return;r[key]=v[key]}
 for(const key of ['jointEncoderInput','jointDecoderInput'] as const){const n=v[key];if(n!=='real-gpu'&&n!=='synthetic-gpu'&&n!=='none')return;r[key]=n}
 for(const key of ['syntheticArgmax','jointArgmaxMatchesReadback'] as const){const n=v[key];if(n!==null&&typeof n!=='boolean')return;r[key]=n}
 return r;
}
