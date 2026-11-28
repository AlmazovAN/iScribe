import type {TranscriptSegment} from '@yourdevice/engine';
export type ComparedBackend='wasm'|'webgpu';
export type ComparisonSample={backend:ComparedBackend;window:number;seconds:number;ms:number;segments:number;textMatches?:boolean};
export type BackendComparison={status:'running'|'complete'|'failed';samples:ComparisonSample[];initializationMs:Partial<Record<ComparedBackend,number>>};
export function comparisonReport(value:BackendComparison|undefined){
 if(!value)return null;
 const samples=value.samples.slice(0,8).map(s=>({backend:s.backend,window:s.window,seconds:s.seconds,ms:s.ms,segments:s.segments,textMatches:s.textMatches??null}));
 return {status:value.status,samples,initializationMs:{wasm:value.initializationMs.wasm??null,webgpu:value.initializationMs.webgpu??null},totals:['wasm','webgpu'].map(backend=>{const rows=samples.filter(s=>s.backend===backend);const seconds=rows.reduce((a,s)=>a+s.seconds,0),ms=rows.reduce((a,s)=>a+s.ms,0);return {backend,count:rows.length,ms,rtf:seconds?ms/1000/seconds:null}})};
}
export function comparisonText(s:TranscriptSegment[]){return s.map(x=>x.text).join(' ').normalize('NFC').replace(/\s+/gu,' ').trim()}
