import {useEffect,useState} from 'react';
import type {ModelManager,WhisperDownloadProgress,AsrModelId} from './ml/manager';
export function useModels(manager:ModelManager,busy:boolean,speakerDownload:'idle'|'pending'|'loading'){
 const [cached,setCached]=useState<Partial<Record<AsrModelId,boolean>>>({});
 const [partial,setPartial]=useState<Partial<Record<AsrModelId,boolean>>>({});
 const [sizes,setSizes]=useState<Partial<Record<AsrModelId,number>>>({});
 const [downloads,setDownloads]=useState<Partial<Record<AsrModelId,WhisperDownloadProgress>>>({});
 const [speakers,setSpeakers]=useState({segmentation:'Проверка кэша',embedding:'Проверка кэша',ready:false});
 useEffect(()=>{
  manager.onWhisperProgress=(id,progress)=>{
   if(progress.phase==='ready'&&progress.loadedBytes)setSizes(s=>({...s,[id]:progress.loadedBytes}));
   setDownloads(d=>({...d,[id]:progress}));
   if(progress.phase==='ready'&&progress.cachedAfter!==undefined)setCached(s=>({...s,[id]:progress.cachedAfter}));
  };
  manager.onSpeakerProgress=(id,status)=>setSpeakers(s=>({...s,[id]:status}));
  return()=>{manager.onWhisperProgress=()=>{};manager.onSpeakerProgress=()=>{}};
 },[manager]);
 useEffect(()=>{
  if(busy)return;let alive=true;
  void Promise.all((['whisper-base','whisper-small','whisper-large-v3','gigaam-v4-rnnt','gigaam-multilingual-v2'] as const).map(async id=>{
   const info=await manager.cacheInfo(id);
   if(!alive)return;
   setPartial(s=>({...s,[id]:Boolean(info.partial)}));
   setCached(s=>({...s,[id]:info.cached}));
   if(info.bytes||!info.cached)setSizes(s=>({...s,[id]:info.bytes}));
  }));
  return()=>{alive=false};
 },[manager,busy]);
 useEffect(()=>{
  if(speakerDownload==='loading')return;
  let alive=true;
  void manager.speakersCached().then(c=>{if(alive)setSpeakers({segmentation:c.segmentation?'В кэше':'Не скачана',embedding:c.embedding?'В кэше':'Не скачана',ready:c.segmentation&&c.embedding})});
  return()=>{alive=false};
 },[manager,busy,speakerDownload]);
 return {cached,partial,sizes,downloads,speakers};
}
