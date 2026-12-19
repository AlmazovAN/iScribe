import {Buffer} from 'node:buffer';
import {expect,it} from 'vitest';
import {recordingDate} from './audioMetadata';

it('selects the earliest valid media, filename or modification date',async()=>{
 const fmt=Buffer.alloc(24);
 fmt.write('fmt ');fmt.writeUInt32LE(16,4);fmt.writeUInt16LE(1,8);fmt.writeUInt16LE(1,10);
 fmt.writeUInt32LE(16000,12);fmt.writeUInt32LE(32000,16);fmt.writeUInt16LE(2,20);fmt.writeUInt16LE(16,22);
 const info=Buffer.alloc(32);
 info.write('LIST');info.writeUInt32LE(24,4);info.write('INFOICRD',8);info.writeUInt32LE(12,16);info.write('2026-11-09',20);
 const data=Buffer.alloc(12);data.write('data');data.writeUInt32LE(4,4);
 const header=Buffer.alloc(12);header.write('RIFF');header.writeUInt32LE(4+fmt.length+info.length+data.length,4);header.write('WAVE',8);
 const lastModified=new Date(2026,11,18,12).getTime();
 const audio=new File([new Uint8Array(Buffer.concat([header,fmt,info,data]))],'meeting.wav',{lastModified});
 expect(await recordingDate(audio.name,audio,lastModified)).toBe('2026-11-09');
 expect(await recordingDate('2026-11-08 Запись 2.wav',audio,lastModified)).toBe('2026-11-08');
 const unreadable=new File(['fixture'],'2026-02-31 Запись 2.mp3',{lastModified});
 expect(await recordingDate(unreadable.name,unreadable,lastModified)).toBe('2026-12-18');
});
