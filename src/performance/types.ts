import type {AdaptiveBudgetSnapshot} from './adaptiveBudget';
import type {PrefetchPhase} from './adaptivePrefetch';
export type PerformanceMode='eco'|'medium'|'max';
export type ResourcePolicy={
 requested:PerformanceMode;effective:PerformanceMode;
 targetWasmThreads:number;targetPrefetchWindows:0|1|2|4;
 pauseRatio:number;maxPauseMs:number;
 prefetchAdaptation?:{phase:PrefetchPhase;readyStreak:number;missStreak:number};
 maxPrefetchTrial?:'observe'|'expanded'|'locked-one'|'locked-two';
 adaptiveBudget?:AdaptiveBudgetSnapshot;
 reasons:('prefetch-adaptive'|'prefetch-max-trial'|'recovery-cap'|'thread-prerequisites'|'memory-hint'|'cpu-hint'|'adaptive-budget')[];
};
export type ResourceObservations={
 version:1;windowCounts:Record<PerformanceMode,number>;
 requestedWindowCounts:Record<PerformanceMode,number>;
 lastPolicy:ResourcePolicy;pauseCount:number;pauseMs:number;
};
export function isPerformanceMode(value:unknown):value is PerformanceMode{
 return value==='eco'||value==='medium'||value==='max';
}
