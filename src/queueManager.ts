// Shared ordering: active job is never preempted; FIFO within each priority.
export type QueuePriority='normal'|'high';
export type QueueEntry={id:string;queueOrder?:number;queuePriority?:QueuePriority};
export type QueueControl={revision:1;paused:boolean;serial:number};
export function validQueueOrder(value:unknown):value is number{return typeof value==='number'&&Number.isSafeInteger(value)&&value>0}
export function queuePriority(value:unknown):QueuePriority{return value==='high'?'high':'normal'}
export function orderQueue<T extends QueueEntry>(entries:readonly T[],activeId:string|null=null):T[]{
 return entries.filter(x=>validQueueOrder(x.queueOrder)).slice().sort((a,b)=>{
  if(a.id===activeId&&b.id!==activeId)return -1;
  if(b.id===activeId&&a.id!==activeId)return 1;
  return Number(queuePriority(b.queuePriority)==='high')-Number(queuePriority(a.queuePriority)==='high')||
   a.queueOrder!-b.queueOrder!||(a.id<b.id?-1:a.id>b.id?1:0);
 });
}
export function readQueueControl(value:unknown):QueueControl{
 if(value===undefined)return {revision:1,paused:false,serial:0};
 if(!value||typeof value!=='object')throw new Error('Некорректное состояние очереди.');
 const c=value as QueueControl;
 if(c.revision!==1||typeof c.paused!=='boolean'||!Number.isSafeInteger(c.serial)||c.serial<0)throw new Error('Некорректное состояние очереди.');
 return {revision:1,paused:c.paused,serial:c.serial};
}
export function nextQueueControl(previous:QueueControl,paused:boolean):QueueControl{
 const p=readQueueControl(previous);
 if(typeof paused!=='boolean'||p.serial===Number.MAX_SAFE_INTEGER)throw new Error('Некорректное изменение очереди.');
 return p.paused===paused?p:{revision:1,paused,serial:p.serial+1};
}
export function nextQueueOrder(current:number):number{
 if(!Number.isSafeInteger(current)||current<0||current===Number.MAX_SAFE_INTEGER)throw new Error('Лимит порядковых номеров очереди исчерпан.');
 return current+1;
}
