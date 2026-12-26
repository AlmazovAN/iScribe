// Bounded ORT callback observations; durations remain in callback-native units.
// They cannot be treated as GPU utilization, total GPU time or a CPU fallback map.
export type GigaOrtSample={
 status:'observed'|'no-events'|'unsupported'|'setup-error';
 timestampQuery:boolean;retryWithoutProfiling:boolean;
 events:number;timedEvents:number;rawDurationSum:number;rawDurationMax:number;
 kernelTypes:{type:string;events:number;rawDurationSum:number}[];
 queueStatus:'not-tested'|'passed'|'timeout'|'error';queueDrainMs:number|null;
};
const maxTypes=24,maxEvents=1000000,maxRaw=Number.MAX_SAFE_INTEGER;
const safeType=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,48}$/.test(x);
export function emptyGigaOrtSample(timestampQuery:boolean):GigaOrtSample{
 return {status:timestampQuery?'no-events':'unsupported',timestampQuery,retryWithoutProfiling:false,events:0,timedEvents:0,rawDurationSum:0,rawDurationMax:0,kernelTypes:[],queueStatus:'not-tested',queueDrainMs:null};
}
export function observeGigaOrtKernel(sample:GigaOrtSample,value:unknown){
 if(!value||typeof value!=='object'||sample.events>=maxEvents)return;
 const d=value as {kernelType?:unknown;startTime?:unknown;endTime?:unknown};
 sample.status='observed';sample.events++;
 const duration=typeof d.startTime==='number'&&typeof d.endTime==='number'?d.endTime-d.startTime:NaN;
 const timed=Number.isFinite(duration)&&duration>=0&&sample.rawDurationSum+duration<=maxRaw;
 if(timed){sample.timedEvents++;sample.rawDurationSum+=duration;sample.rawDurationMax=Math.max(sample.rawDurationMax,duration)}
 if(!safeType(d.kernelType))return;
 let row=sample.kernelTypes.find(k=>k.type===d.kernelType);
 if(!row&&sample.kernelTypes.length<maxTypes){row={type:d.kernelType,events:0,rawDurationSum:0};sample.kernelTypes.push(row)}
 if(row){row.events++;if(timed)row.rawDurationSum+=duration}
}
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=maxEvents;
const duration=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=maxRaw;
export function readGigaOrtSample(value:unknown):GigaOrtSample|undefined{
 if(!value||typeof value!=='object')return;
 const s=value as Partial<GigaOrtSample>;
 if(typeof s.timestampQuery!=='boolean'||typeof s.retryWithoutProfiling!=='boolean'||!['observed','no-events','unsupported','setup-error'].includes(s.status??'')||
 !count(s.events)||!count(s.timedEvents)||s.timedEvents>s.events||!duration(s.rawDurationSum)||!duration(s.rawDurationMax)||s.rawDurationMax>s.rawDurationSum||
 !['not-tested','passed','timeout','error'].includes(s.queueStatus??'')||(s.queueStatus==='passed'?!duration(s.queueDrainMs):s.queueDrainMs!==null)||
 !Array.isArray(s.kernelTypes)||s.kernelTypes.length>maxTypes)return;
 if((s.status==='observed')!==(s.events>0))return;
 const types:GigaOrtSample['kernelTypes']=[];
 for(const k of s.kernelTypes){if(!k||!safeType(k.type)||!count(k.events)||!duration(k.rawDurationSum)||k.events>s.events||k.rawDurationSum>s.rawDurationSum||types.some(t=>t.type===k.type))return;types.push({type:k.type,events:k.events,rawDurationSum:k.rawDurationSum})}
 if(types.reduce((n,k)=>n+k.events,0)>s.events)return;
 return {status:s.status!,timestampQuery:s.timestampQuery,retryWithoutProfiling:s.retryWithoutProfiling,events:s.events,timedEvents:s.timedEvents,rawDurationSum:s.rawDurationSum,rawDurationMax:s.rawDurationMax,kernelTypes:types,queueStatus:s.queueStatus!,queueDrainMs:s.queueDrainMs!};
}
