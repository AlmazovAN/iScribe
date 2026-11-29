// ENGINE-05: presentation only, never changes recognition, session or checkpoint policy.
export type RenderMode='normal'|'static'|'isolated';
export type RenderObservation=RenderMode|'unavailable';
export const DEFAULT_RENDER_MODE:RenderMode='static';
export function readRenderMode(doc:Document|null):RenderObservation{
 const mode=doc?.querySelector('[data-iscribe-render-mode]')?.getAttribute('data-iscribe-render-mode');
 return mode==='normal'||mode==='static'||mode==='isolated'?mode:'unavailable';
}
export function effectiveRenderMode(selected:RenderMode,recognizing:boolean):RenderMode{
 return selected==='isolated'&&!recognizing?'static':selected;
}
export type StateChange<T extends string>={atMs:number;state:T};
export function stateDuring<T extends string>(initial:T,changes:readonly StateChange<T>[],start:number,end:number):T|'transition'{
 let state=initial;
 for(const change of changes){
  if(change.atMs<=start)state=change.state;
  else if(change.atMs<end)return 'transition';
  else break;
 }
 return state;
}
