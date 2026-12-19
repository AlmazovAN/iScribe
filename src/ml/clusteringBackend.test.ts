import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {rustCluster,measuredClustering,readClusteringObservation,type ClusteringObservation} from './clusteringBackend';
import {patchComputeClustering,patchComputeDiarize} from '../../scripts/compute-optimization.mjs';

// Compare to the real pinned engine including its current JS linkage memo.
// Use the same JS realm for a fair synthetic timing comparison, exercising
// the build-time hook rather than a reimplemented reference.
function engine(hook?:ReturnType<typeof measuredClustering>){
 const read=(name:string)=>readFileSync(new URL('../../node_modules/@yourdevice/engine/dist/'+name,import.meta.url),'utf8');
 const clustering=patchComputeClustering(read('clustering.js')).replaceAll('export function ','function ');
 const diarize=patchComputeDiarize(read('diarize.js')).replace(/^import .*clustering\.js';\s*$/m,'').replaceAll('export function ','function ').replaceAll('export async function ','async function ').replaceAll('export const ','const ');
 return new Function('globalThis',clustering+'\n'+diarize+'\n;return clusterEmbeddings')({__iscribeClusterEmbeddings:hook}) as typeof rustCluster;
}
const js=engine();
let seed=123456;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const random=(n:number,d:number)=>Array.from({length:n},()=>Float32Array.from({length:d},()=>rand()*2-1));
describe('Rust/WASM clustering ABI and parity',()=>{
 it('matches exact JS labels including empty, zero, tied, collapse and threshold equality',()=>{
  const fixtures=[[],[[1,0]],[[1,0],[1,0]],[[0,0],[0,0],[1,0]],[[1,0],[1,0],[0,1],[0,1]],[[1,0],[-1,0],[0,1],[0,-1]]];
  for(const rows of fixtures)for(const threshold of [0,.3,.6,1,2])expect(rustCluster(rows,threshold,400)).toEqual(Array.from(js(rows,threshold,400)));
 });
 it('matches randomized vectors and downsample + float32 centroid reassignment',()=>{
  for(const n of [2,8,25,90,401]){
   for(const cap of [7,400]){
    const rows=random(n,32);
    for(const threshold of [0,.3,.6,1,2])expect(rustCluster(rows,threshold,cap)).toEqual(Array.from(js(rows,threshold,cap)));
   }
  }
 },30000);
 it('matches realistic 256-dimensional embedding groups with a 400 sample cap',()=>{
  const rows=Array.from({length:850},(_,i)=>Float32Array.from({length:256},(_,j)=>(i%4===j%4?1:-.2)+(rand()-.5)*.4));
  expect(rustCluster(rows,.6,400)).toEqual(Array.from(js(rows,.6,400)));
 });
 it('routes through the real engine hook, measures selected path, and falls back on Rust failure',()=>{
  const rows=random(20,16),observations:ClusteringObservation[]=[];
  const expected=Array.from(js(rows,.6,400));
  for(const requested of ['js','rust'] as const){
   const run=engine(measuredClustering(requested,v=>observations.push(v)));
   expect(Array.from(run(rows,.6,400))).toEqual(expected);
  }
  const fallback=engine(measuredClustering('rust',v=>observations.push(v),()=>{throw new Error('simulated WASM error')}));
  expect(Array.from(fallback(rows,.6,400))).toEqual(expected);
  expect(observations.map(v=>[v.requested,v.actual,v.fallback])).toEqual([['js','js',false],['rust','rust',false],['rust','js',true]]);
  expect(observations.every(v=>readClusteringObservation(v)!==null)).toBe(true);
  expect(observations[0].rustMs).toBeNull();expect(observations[1].jsMs).toBeNull();
  expect(observations[2].jsMs).not.toBeNull();expect(observations[2].rustMs).not.toBeNull();
 });
});

it('records comparable synthetic timings (same vectors, selected implementation only)',()=>{
 const rows=Array.from({length:1200},(_,i)=>Float32Array.from({length:256},(_,j)=>(i%7===j%7?1:-.1)+(rand()-.5)*.8));
 const samples:{js:number[];rust:number[]}={js:[],rust:[]};
 const expected=Array.from(js(rows,.6,400));
 // Alternate ordering and repeat; no performance assertion across machines.
 for(let trial=0;trial<5;trial++){
  for(const name of (trial%2===0?['js','rust']:['rust','js']) as ('js'|'rust')[]){
   const labels=measuredClustering(name,v=>{
    const time=name==='js'?v.jsMs:v.rustMs;
    expect(v.actual).toBe(name);expect(time).not.toBeNull();samples[name].push(time!);
   })(js,rows,.6,400);
   expect(Array.from(labels)).toEqual(expected);
  }
 }
 const median=(values:number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
 console.log('Synthetic clustering only; 1200 x 256, cap 400, 5 repetitions:',JSON.stringify({jsMs:median(samples.js),rustMs:median(samples.rust)}));
},30000);
