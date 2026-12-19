// D-04: transforms the pinned engine distribution after its checksum-verified
// preparation. No package version, dtype, model weights or thresholds change.
// Unknown anchors fail the build rather than silently claim an optimization.
function once(source,anchor,replacement){
 if(source.split(anchor).length!==2)throw new Error('D-04 engine anchor mismatch: '+anchor.slice(0,100));
 return source.replace(anchor,replacement);
}
export function patchComputeWorker(source){
 const chunk='chunk_length_s: WINDOW_SECONDS';
 if(source.split(chunk).length!==3)throw new Error('D-04 Whisper options anchor mismatch');
 // Host already owns the 30s/25s windows. Experimental no inner stride.
 // Never apply to a larger engine request or to other models/backends.
 let result=source.replaceAll(chunk,'chunk_length_s: (globalThis.__iscribeSingleChunk === true && (activeModelId === "whisper-small" || activeModelId === "whisper-base") && activeDevice === "webgpu" && audio.length <= WINDOW_SECONDS * TARGET_SAMPLE_RATE ? 0 : WINDOW_SECONDS)');
 result=once(result,'    const totalSeconds = audio.length / TARGET_SAMPLE_RATE;','    globalThis.__iscribeObserveAsrOptions?.(asrOptions.chunk_length_s === 0);\n    const totalSeconds = audio.length / TARGET_SAMPLE_RATE;');
 for(const arg of ['audio','slice']){
  const call='const output = await asr('+arg+', asrOptions);';
  result=once(result,call,'globalThis.__iscribeObserveAsrPipeline?.();\n        '+call);
 }
 // The pinned diarization algorithm completes all segmentation before the
 // first embedding. Do not retain both models or load the second unnecessarily.
 const init='    const [segModel, segProcessor, embModel, embProcessor] = await withRetry';
 const segRunner='    const runSegmentation = async (windowAudio) => {';
 if(result.split(init).length!==2||result.split(segRunner).length!==2)throw new Error('D-04 speaker init anchors mismatch');
 const start=result.indexOf(init),stop=result.indexOf(segRunner,start),block=result.slice(start,stop);
 if(stop<start||!['DIARIZATION_SEG_REPO','DIARIZATION_EMB_REPO','progress_callback','Promise.all'].every(key=>block.includes(key)))throw new Error('D-04 unsupported model init');
 const lazyInit=`    let segModel = await withRetry(() => AutoModelForAudioFrameClassification.from_pretrained(DIARIZATION_SEG_REPO, { device, dtype, progress_callback }));
    let segProcessor;
    try { segProcessor = await withRetry(() => AutoProcessor.from_pretrained(DIARIZATION_SEG_REPO)); }
    catch (error) { await segModel.dispose(); throw error; }
    let embModel = null, embProcessor = null, embeddingInit = null;
    const ensureEmbedding = () => embeddingInit ??= (async () => {
        if (segModel !== null) {
            await segModel.dispose();
            segModel = null;
            segProcessor = null;
        }
        const model = await withRetry(() => AutoModel.from_pretrained(DIARIZATION_EMB_REPO, { device, dtype, progress_callback }));
        try {
            const processor = await withRetry(() => AutoProcessor.from_pretrained(DIARIZATION_EMB_REPO));
            embModel = model;
            embProcessor = processor;
            return { model, processor };
        } catch (error) { await model.dispose(); throw error; }
    })();
`;
 result=result.slice(0,start)+lazyInit+result.slice(stop);
 result=once(result,'        const inputs = await embProcessor(audio);','        await ensureEmbedding();\n        const inputs = await embProcessor(audio);');
 result=once(result,'        await Promise.all([segModel.dispose(), embModel.dispose()]);',`        const pending = [];
        if (segModel !== null) pending.push(segModel.dispose());
        if (embModel !== null) pending.push(embModel.dispose());
        segModel = null; segProcessor = null; embModel = null; embProcessor = null; embeddingInit = null;
        await Promise.all(pending);`);
 const embedding='    const runEmbedding = async (audio) => {';
 if(result.split(embedding).length!==2)throw new Error('D-04 embedding runner anchor mismatch');
 // Add a bounded, single-session batching method. The helper is installed in
 // the host worker before any speaker request and verifies numerical parity.
 const release='    diarizer = { runSegmentation, runEmbedding, release };';
 result=once(result,release,`    if (typeof globalThis.__iscribeAttachEmbeddingBatch === 'function') {
        globalThis.__iscribeAttachEmbeddingBatch(runEmbedding, async audio => (await ensureEmbedding()).processor(audio), async inputs => (await ensureEmbedding()).model(inputs));
    }
`+release);
 // The original CPU runners own temporary tensors. Dispose only after the
 // original JS output is materialized; skip aliases by identity.
 const seg='        return output.logits.tolist()[0];';
 result=once(result,seg,`        try { return output.logits.tolist()[0]; }
        finally { globalThis.__iscribeReleaseSpeakerTensors?.(inputs, output); }`);
 const emb='        return Float32Array.from(tensor.tolist()[0]);';
 result=once(result,emb,`        try { return Float32Array.from(tensor.tolist()[0]); }
        finally { globalThis.__iscribeReleaseSpeakerTensors?.(inputs, output); }`);
 return result;
}
export function patchComputeDiarize(source){
 const begin='    for (const win of plan) {';
 const end='    if (embeddings.length === 0)';
 if(source.split(begin).length!==2||source.split(end).length!==2)throw new Error('D-04 diarize loop anchor mismatch');
 const a=source.indexOf(begin),b=source.indexOf(end,a);
 if(b<a||!source.slice(a,b).includes('embeddings.push(await runEmbedding(')||!source.slice(a,b).includes('onProgress?.('))throw new Error('D-04 unsupported embedding loop');
 // Original path is kept byte-for-byte when no batch callback is attached.
 const original=source.slice(a,b);
 const accelerated=`    if (typeof runEmbedding.batch === 'function') {
        let pending = [];
        const flush = async () => {
            if (!pending.length) return;
            const current = pending;
            pending = [];
            const vectors = await runEmbedding.batch(current.map(w => audio.subarray(w.startSample, w.endSample)));
            if (!Array.isArray(vectors) || vectors.length !== current.length) throw new Error('Invalid embedding batch');
            for (let i = 0; i < current.length; i++) {
                embeddings.push(vectors[i]);
                embWindows.push({ startSec: current[i].startSec, endSec: current[i].endSec });
            }
        };
        for (const win of plan) {
            if (shouldAbort?.()) return [];
            const winLen = win.endSec - win.startSec;
            const need = Math.max(config.minSpeechFraction * winLen, Math.min(config.minSpeechSec, winLen));
            if (speechOverlapSeconds(speechRegions, win.startSec, win.endSec) >= need) {
                pending.push(win);
                if (pending.length === 2) await flush();
            }
            if (win === plan[plan.length - 1]) await flush();
            if (shouldAbort?.()) return [];
            onProgress?.(embeddings.length, plan.length);
        }
        await flush();
    } else {
`+original+`    }
`;
 let result=source.slice(0,a)+accelerated+source.slice(b);
 for(const [anchor,stage] of [
  ['    const vadWinSamples =', 'speech'],
  ['    const plan = planEmbedWindows(audio.length, config);', 'embeddings'],
  ['    const rawLabels = clusterEmbeddings(', 'clustering'],
  ['    const labels = smoothLabels(rawLabels,', 'assembly']
 ])result=once(result,anchor,'    globalThis.__iscribeSpeakerStage?.('+JSON.stringify(stage)+');\n'+anchor);
 return result;
}
// Cache linkage only for pairs of clusters whose member lists are unchanged.
// New clusters use the original summation order; strict tie-breaking remains.
export function patchComputeClustering(source){
 const anchor='    const linkage = (a, b) => {';
 let result=once(source,anchor,'    const linkageMemo = new WeakMap();\n'+anchor+'\n        let cached = linkageMemo.get(a);\n        if (!cached) { cached = new WeakMap(); linkageMemo.set(a, cached); }\n        if (cached.has(b)) return cached.get(b);');
 const finish='        return sum / (a.length * b.length);';
 return once(result,finish,'        const value = sum / (a.length * b.length);\n        cached.set(b, value);\n        return value;');
}
export function computeOptimization(){
 const targets=new Set(['worker.js','diarize.js','clustering.js']),seen=new Set();
 return {name:'iscribe-d04-compute',enforce:'pre',
  transform(code,id){
   const path=id.replaceAll('\\','/');
   const match=path.match(/\/@yourdevice\/engine\/dist\/(worker\.js|diarize\.js|clustering\.js)$/);
   if(!match)return null;
   const file=match[1];seen.add(file);
   const patched=file==='worker.js'?patchComputeWorker(code):file==='diarize.js'?patchComputeDiarize(code):patchComputeClustering(code);
   return {code:patched,map:null};
  },
  buildEnd(error){if(!error&&[...targets].some(f=>!seen.has(f)))this.warn('D-04: some pinned engine transforms were not reached in this worker bundle');}
 };
}
