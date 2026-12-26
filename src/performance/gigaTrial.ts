export type GigaEncoderPrecision='int8'|'fp16';
export function gigaTrialOptions(hash:string){
 const p=new URLSearchParams(hash.replace(/^#/,''));
 const encoder:GigaEncoderPrecision=p.get('giga-encoder')==='fp16'?'fp16':'int8';
 // FP16 requires more memory; one GPU session by default for the trial only.
 const gpuLanes=p.get('giga-gpu-lanes')==='2'?2:p.get('giga-gpu-lanes')==='1'||encoder==='fp16'?1:2;
 return {encoder,gpuLanes,resident:encoder==='int8'&&p.get('giga-rnnt')==='gpu'} as const;
}
export function capGigaLaneBudget<T extends {cpu:number;gpu:number}>(budget:T,model:string,hash:string):T{
 return model==='gigaam-v4-rnnt'&&gigaTrialOptions(hash).gpuLanes===1?{...budget,gpu:0}:budget;
}
export function gigaEncoderContract(model:string,hash:string){
 return model==='gigaam-v4-rnnt'&&gigaTrialOptions(hash).encoder==='fp16'?'gigaam-rnnt-fp16-trial-v1':'gigaam-rnnt-int8-v1';
}
// IEEE binary16 conversion for runtimes without native Float16Array.
export function halfToFloat(h:number){
 const sign=(h&0x8000)?-1:1,exp=(h>>>10)&31,fraction=h&1023;
 return exp===31?(fraction?NaN:sign*Infinity):exp===0?sign*fraction*2**-24:sign*(1+fraction/1024)*2**(exp-15);
}
export function floatToHalf(value:number){
 const sign=value<0||Object.is(value,-0)?0x8000:0;
 const x=Math.abs(value);
 if(Number.isNaN(x))return 0x7e00;
 if(x>=65520)return sign|0x7c00;
 const round=(n:number)=>{const a=Math.floor(n),f=n-a;return f>.5||f===.5&&a%2===1?a+1:a};
 if(x<2**-14)return sign|round(x*2**24);
 const exp=Math.floor(Math.log2(x));
 return sign|((exp+15)*1024+round((x/2**exp-1)*1024));
}
