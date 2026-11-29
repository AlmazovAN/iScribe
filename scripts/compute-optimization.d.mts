import type {Plugin} from 'vite';
export function patchComputeWorker(source:string):string;
export function patchComputeDiarize(source:string):string;
export function patchComputeClustering(source:string):string;
export function computeOptimization():Plugin;
