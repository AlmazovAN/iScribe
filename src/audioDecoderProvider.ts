import {openFfmpegStreamedAudio} from './ffmpegStreamedAudio';
import {openStreamedAudio,type StreamedAudio} from './streamedAudio';

import type {AudioDecoderKind} from './decoderDiagnostics';
export type {AudioDecoderKind} from './decoderDiagnostics';
export interface AudioDecoderProvider{
 readonly kind:AudioDecoderKind;
 openStream(file:File,signal?:AbortSignal):Promise<StreamedAudio>;
}
export const legacyAudioDecoder:AudioDecoderProvider={kind:'legacy',openStream:openStreamedAudio};
export const ffmpegAudioDecoder:AudioDecoderProvider={kind:'ffmpeg',openStream:openFfmpegStreamedAudio};
export function providerForDecoder(kind:AudioDecoderKind):AudioDecoderProvider{
 return kind==='ffmpeg'?ffmpegAudioDecoder:legacyAudioDecoder;
}
export function chooseAudioDecoder(search:string):AudioDecoderProvider{
 return providerForDecoder(new URLSearchParams(search).get('decoder')==='legacy'?'legacy':'ffmpeg');
}
// FFmpeg is the candidate default; legacy remains an explicit comparison/compatibility path.

export function openSelectedStream(file:File,signal?:AbortSignal):Promise<StreamedAudio>{
 return chooseAudioDecoder(typeof location==='undefined'?'':location.search).openStream(file,signal);
}
