// A separate database keeps model data independent of audio/job migrations.
const chunk=8*1024*1024;
type FileInfo={hash:string,size:number};
export async function openWeights(){
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('iscribe-gigaam-1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('weights');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
 function access(key:string,value?:Uint8Array|number){
  return new Promise<unknown>((resolve,reject)=>{
   const tx=db.transaction('weights',value===undefined?'readonly':'readwrite');
   const store=tx.objectStore('weights');
   const request=value===undefined?store.get(key):store.put(value,key);
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error);
  });
 }
 const has=async(f:FileInfo)=>await access(f.hash)===f.size;
 return {
  close:()=>db.close(),has,
  async containsParts(files:FileInfo[]){
   const store=db.transaction('weights').objectStore('weights');
   return new Promise<boolean>((resolve,reject)=>{
    const req=store.getAllKeys();
    req.onsuccess=()=>resolve(req.result.some(key=>files.some(f=>key===f.hash||String(key).startsWith(f.hash+':'))));
    req.onerror=()=>reject(req.error);
   });
  },
  async remove(files:FileInfo[]){
   return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('weights','readwrite');
    const store=tx.objectStore('weights');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    for(const {hash} of files){
     store.delete(hash);
     store.delete(IDBKeyRange.bound(hash+':',hash+';',false,true));
    }
   });
  },
  async read(f:FileInfo,target:Uint8Array){
   if(!await has(f))return false;
   for(let i=0;i<f.size;i+=chunk){
    const part=await access(f.hash+':'+i);
    if(!(part instanceof Uint8Array)||part.length!==Math.min(chunk,f.size-i))return false;
    target.set(part,i);
   }
   return true;
  },
  async write(f:FileInfo,data:Uint8Array){
   for(let i=0;i<f.size;i+=chunk)await access(f.hash+':'+i,data.slice(i,i+chunk));
   await access(f.hash,f.size);
  },
  invalidate:(f:FileInfo)=>access(f.hash,0)
 };
}
