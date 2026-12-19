import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const originalHash='ad44c6e41ff23fd5b01fa3fe08199a0440a35711dc9f80a31132fcce08fbd432';
const initialPatchHash='4e1a5852de97e18fd9d7a568f1aa8fd3093b5553ba52cce76ade852e9ed93c70';
const patchedHash='3bf40787a10c14f5ed41639ea7a13f4d729629d5b058f3e0579d2216a4925cb5';
const checksum=text=>createHash('sha256').update(text).digest('hex');

// The replacement is embedded into the pinned browser bundle, in the scope
// of the original timestamp loop. Normal generations use the original path.
function patchWhisperSeekInitial(source){
 const replace=(text,anchor,replacement)=>{
  if(text.split(anchor).length!==2)throw new Error('Whisper seek patch anchor mismatch: '+anchor);
  return text.replace(anchor,replacement);
 };
 let text=replace(source,
  '    while (seek < total_frames) {\n      const seek_end = Math.min(seek + num_segment_frames, total_frames);',
  [
   '    let shortSeekSteps = 0;',
   '    let recoveringSeek = false;',
   '    let acceptedEnd = seek;',
   '    const framesPerSecond = 100;',
   '    const recoveryFrames = 12 * framesPerSecond;',
   '    const overlapFrames = 2 * framesPerSecond;',
   '    const reportSeek = (start, end, next, reason) => globalThis.__iscribeObserveWhisperSeek?.(start, end, next, reason);',
   '    while (seek < total_frames) {',
   '      const seek_end = Math.min(seek + (recoveringSeek ? recoveryFrames : num_segment_frames), total_frames);',
   '      reportSeek(seek, seek_end, seek, recoveringSeek ? "fallback-start" : "start");'
  ].join('\n'));
 text=replace(text,
  '      if (generated_tokens.length === 0) {\n        break;\n      }\n      const is_timestamp =',
  [
   '      if (generated_tokens.length === 0 && !recoveringSeek) {',
   '        reportSeek(seek, seek_end, seek_end, "empty");',
   '        break;',
   '      }',
   '      const is_timestamp ='
  ].join('\n'));
 text=replace(text,
  '      const timestamp_offset = Math.floor(seek / input_stride);',
  [
   '      if (!recoveringSeek) {',
   '        const invalid = !Number.isSafeInteger(segment_offset) || segment_offset <= 0 || segment_offset > seek_end - seek;',
   '        shortSeekSteps = segment_offset < 25 && seek + segment_offset < seek_end ? shortSeekSteps + 1 : 0;',
   '        if (invalid || shortSeekSteps >= 2) {',
   '          reportSeek(seek, seek_end, Number.isSafeInteger(segment_offset) ? seek + segment_offset : seek, invalid ? "invalid-step" : "short-steps");',
   '          // Revisit only the uncommitted suffix, including the rejected pass.',
   '          recoveringSeek = true;',
   '          acceptedEnd = seek;',
   '          continue;',
   '        }',
   '      } else {',
   '        let next = seek_end === total_frames ? seek_end : seek_end - overlapFrames;',
   '        let start = -1;',
   '        const segments = [];',
   '        for (let i = 0; i < generated_tokens.length; i++) {',
   '          if (!is_timestamp[i]) continue;',
   '          const frame = Math.min(seek_end, seek + (generated_tokens[i] - timestamp_begin) * input_stride);',
   '          if (start >= 0 && i > start + 1) segments.push({start, end: i + 1, frame});',
   '          start = i;',
   '        }',
   '        const frameAt = index => Math.min(seek_end, seek + (generated_tokens[index] - timestamp_begin) * input_stride);',
   '        if (generated_tokens.length && !is_timestamp[0]) {',
   '          reportSeek(seek, seek_end, seek, "invalid-recovery");',
   '          throw new Error("Whisper timestamp recovery could not place speech");',
   '        }',
   '        if (start >= 0 && start + 1 < generated_tokens.length) {',
   '          // An unfinished phrase must be offered again on the next overlapping slice.',
   '          if (seek_end < total_frames) {',
   '            next = Math.min(next, frameAt(start));',
   '            if (next - seek < overlapFrames) {',
   '              reportSeek(seek, seek_end, next, "invalid-recovery");',
   '              throw new Error("Whisper timestamp recovery could not advance");',
   '            }',
   '          } else {',
   '            segments.push({start, end: generated_tokens.length, frame: seek_end});',
   '          }',
   '        }',
   '        for (const segment of segments) {',
   '          const from = frameAt(segment.start);',
   '          // The left slice owns phrases starting before the seam. Suppress',
   '          // an overlapping duplicate when most of it was already accepted.',
   '          if (seek_end < total_frames && from >= next) continue;',
   '          if (segment.frame <= from) {',
   '            reportSeek(seek, seek_end, seek, "invalid-recovery");',
   '            throw new Error("Whisper timestamp recovery found an invalid speech interval");',
   '          }',
   '          if ((from + segment.frame) / 2 <= acceptedEnd) continue;',
   '          for (let i = segment.start; i < segment.end; i++) {',
   '            allTokens.push(is_timestamp[i] ? timestamp_begin + Math.min(1500, Math.floor(Math.max(acceptedEnd, frameAt(i)) / input_stride)) : generated_tokens[i]);',
   '            if (seek_token_timestamps) allTokenTimestamps.push(seek_token_timestamps[i]);',
   '          }',
   '          acceptedEnd = segment.frame;',
   '        }',
   '        reportSeek(seek, seek_end, next, "fallback");',
   '        seek = next;',
   '        continue;',
   '      }',
   '      reportSeek(seek, seek_end, seek + segment_offset, "advance");',
   '      const timestamp_offset = Math.floor(seek / input_stride);'
  ].join('\n'));
 return text;
}

export function patchShortWhisperTail(source){
 const replace=(text,anchor,replacement)=>{
  if(text.split(anchor).length!==2)throw new Error('Whisper tail patch anchor mismatch: '+anchor);
  return text.replace(anchor,replacement);
 };
 let text=replace(source,'          acceptedEnd = seek;\n          continue;',
  '          acceptedEnd = seek;\n          if (total_frames - seek < overlapFrames) seek = Math.max(0, seek - overlapFrames);\n          continue;');
 text=replace(text,'          if (seek_end < total_frames && from >= next) continue;',
  '          if (from >= seek_end || (from < acceptedEnd && segment.frame <= acceptedEnd) || (seek_end < total_frames && from >= next)) continue;');
 return text;
}

export function patchInstalledWhisper(root){
 const packageRoot=resolve(root,'node_modules/@huggingface/transformers');
 const {version}=JSON.parse(readFileSync(resolve(packageRoot,'package.json'),'utf8'));
 if(version!=='4.3.1')throw new Error('Whisper seek patch requires Transformers.js 4.3.1');
 const path=resolve(packageRoot,'dist/transformers.web.js');
 const source=readFileSync(path,'utf8');
 const hash=checksum(source);
 if(hash===patchedHash)return;
 if(hash!==originalHash&&hash!==initialPatchHash)throw new Error('Whisper seek patch refused an unexpected browser bundle');
 const updated=patchShortWhisperTail(hash===originalHash?patchWhisperSeekInitial(source):source);
 if(checksum(updated)!==patchedHash)throw new Error('Whisper seek patch output checksum mismatch');
 writeFileSync(path,updated);
}
