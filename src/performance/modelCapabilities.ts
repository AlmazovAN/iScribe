// Current implementation capabilities, not theoretical model compatibility.
export const modelCapabilities = {
 'whisper-base': {family:'whisper', webgpu:true, parallelWasm:false, singleThreadWasm:false},
 'whisper-small': {family:'whisper', webgpu:true, parallelWasm:false, singleThreadWasm:false},
 'whisper-large-v3': {family:'whisper', webgpu:true, parallelWasm:false, singleThreadWasm:false},
 'gigaam-v4-rnnt': {family:'gigaam', webgpu:true, parallelWasm:true, singleThreadWasm:true},
 'gigaam-multilingual-v2': {family:'gigaam', webgpu:false, parallelWasm:false, singleThreadWasm:true},
} as const;
export function getModelCapabilities(id:string){
 return Object.prototype.hasOwnProperty.call(modelCapabilities,id)
  ?modelCapabilities[id as keyof typeof modelCapabilities]:null;
}
