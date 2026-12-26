import {expect,it} from 'vitest';
import {summarizeDiagnostics,observationsCsv} from './perf08-acceptance.mjs';
function fixture(mode='medium',revision='a'.repeat(40)){
 return {schema:'iscribe.diagnostics.v1',job:{model:'gigaam-v4-rnnt',language:'ru',diarizationEnabled:false,stage:'done',asrComplete:true,totalWindows:4,committedWindows:4,durationSeconds:105,fileSizeBytes:1234},
  finalQuality:{status:'verified',expectedWindows:4,committedWindows:4,speakerState:'disabled'},
  benchmark:{firstRunContext:{buildRevision:revision,launch:'standalone',mode,startCheckpoint:0,calibrationRequested:false},runs:1,resumedRuns:0,asrRtf:.5,asrWallRtf:.2,
   resourceManagement:{requestedWindowCounts:{[mode]:4}},asrCompute:{requestedMode:mode,peakActiveCpuWindows:2,peakActiveGpuWindows:2,peakConcurrentWindows:4,fourLaneOverlapObserved:true,successfulInferences:{webgpu2:1}}}};
}
it('PERF-08 reports all 15 cells, counts observations without claiming hardware PASS, and keeps unknown metrics null',()=>{
 const summary=summarizeDiagnostics([{schema:'iscribe.diagnostics.v2',recordings:[fixture(),fixture('eco')]},fixture('max','b'.repeat(40))]);
 expect(summary.hardwareAcceptance).toBe('NOT TESTED');
 expect(summary.matrices).toHaveLength(2);
 expect(summary.matrices[0].cells).toHaveLength(15);
 expect(summary.matrices[0].cells.filter(c=>c.coverage==='complete')).toHaveLength(2);
 expect(summary.matrices[0].cells.filter(c=>c.coverage==='missing')).toHaveLength(13);
 expect(summary.observations[0]).toMatchObject({peakConcurrentWindows:4,fourLaneOverlap:true,heapPeakMiB:null,asrWallRtf:.2,asrAttemptRtf:.5});
 expect(summary.matrices[0].cells.find(c=>c.model==='whisper-small'&&c.mode==='max')?.peakFourLaneObserved).toBeNull();
});
it('excludes mixed modes, separates warnings and incomplete work, and rejects unsupported files',()=>{
 const mixed=fixture();mixed.benchmark.resourceManagement.requestedWindowCounts.eco=1;
 const incomplete=fixture();incomplete.job.committedWindows=3;
 const warnings=fixture();warnings.finalQuality.status='warnings';
 const legacy=fixture();delete legacy.benchmark.asrCompute.fourLaneOverlapObserved;
 const summary=summarizeDiagnostics([mixed,incomplete,warnings,legacy,{}]);
 expect(summary.observations.map(r=>r.status)).toEqual(['unattributed','incomplete','complete-with-warnings','complete']);
 expect(summary.observations[3].fourLaneOverlap).toBeNull();
 expect(summary.rejected).toEqual([{source:5,reason:'invalid-or-unsupported-diagnostics'}]);
 expect(summary.matrices[0].cells.find(c=>c.model==='gigaam-v4-rnnt'&&c.mode==='medium')).toMatchObject({observations:3,complete:1,withWarnings:1,incomplete:1});
});
it('does not export arbitrary text, paths, source identifiers or CSV formulas',()=>{
 const report=fixture();report.job.name='=SECRET';report.events=[{text:'PRIVATE-TRANSCRIPT'}];report.benchmark.asrCompute.lastGpuBinding={state:'=MALICIOUS',adapter:{description:'PRIVATE-ADAPTER'}};
 const summary=summarizeDiagnostics([report]);
 for(const secret of ['=SECRET','PRIVATE-TRANSCRIPT','=MALICIOUS','PRIVATE-ADAPTER']){
  expect(JSON.stringify(summary)).not.toContain(secret);
  expect(observationsCsv(summary)).not.toContain(secret);
 }
 expect(observationsCsv(summary)).toContain('peakConcurrentWindows;fourLaneOverlap');
});
