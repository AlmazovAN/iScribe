import type {GigaId} from './giga';
import type {GigaEncoderPrecision} from '../performance/gigaTrial';
type Request={type:'giga-init',id:GigaId,gpu:boolean,high?:boolean,encoderPrecision?:GigaEncoderPrecision,resident?:boolean}|{type:'giga-gpu-probe',high?:boolean}|{type:'giga-run',audio:Float32Array,language:'ru'|'en',diagnostics?:boolean};
let receive:(data:Request)=>void;
// Register before the generic engine listener so it never logs PCM as invalid input.
addEventListener('message',(event:MessageEvent<Request>)=>{
 if(event.data?.type!=='giga-init'&&event.data?.type!=='giga-run'&&event.data?.type!=='giga-gpu-probe')return;
 event.stopImmediatePropagation();
 receive(event.data);
});
export function receiveGiga(handler:typeof receive){receive=handler}
