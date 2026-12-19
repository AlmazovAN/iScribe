// FFmpeg accepts one request at a time. Never interrupt a running read.
// Queued ASR reads and decoder rotations take priority over speaker blocks.
export class StreamReadQueue{
 private busy=false;
 private foreground:(()=>void)[]=[];
 private background:(()=>void)[]=[];
 run<T>(operation:()=>Promise<T>,speaker=false):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
   const start=async()=>{
    this.busy=true;
    try{resolve(await operation())}catch(error){reject(error)}
    finally{
     this.busy=false;
     const next=this.foreground.shift()??this.background.shift();
     next?.();
    }
   };
   if(this.busy)(speaker?this.background:this.foreground).push(start);
   else void start();
  });
 }
}
