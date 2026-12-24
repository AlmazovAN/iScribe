import {it,expect,vi,afterEach} from 'vitest';
import {downloadDrive,parseDriveLink} from './googleDrive';
import {validateFile,MAX_FILE_BYTES} from './audio';
import {enhance} from './enhance';

afterEach(()=>vi.unstubAllGlobals());
it.each(['MOV','mp4','3gp','m4a','amr','MKV','webm'])('allows %s at the size boundary',ext=>{
 const name='mobile.'+ext;
 expect(()=>validateFile({name,size:MAX_FILE_BYTES})).not.toThrow();
 expect(()=>validateFile({name,size:MAX_FILE_BYTES+1})).toThrow();
});
it('keeps clean audio and the original source intact, reduces background without shifting samples',()=>{
 const source=Float32Array.from({length:32000},(_,i)=>(i<16000?.004:.1)*Math.sin(i*.4));
 const original=source.slice();
 expect(enhance(source)).toBe(source);
 const auto=enhance(source.slice(),'auto');
 expect(auto.length).toBe(source.length);
 expect(Math.abs(auto[12000])).toBeLessThan(Math.abs(source[12000]));
 expect(source).toEqual(original);
 expect(enhance(auto.slice(),'max').every(x=>Number.isFinite(x)&&Math.abs(x)<=1)).toBe(true);
});
const link='https://drive.google.com/file/d/test_123/view?resourcekey=0-abc';
it('only parses individual Drive files',()=>{
 expect(parseDriveLink(link)).toEqual({id:'test_123',resource:'0-abc'});
 expect(parseDriveLink('https://drive.google.com/open?id=test_123').id).toBe('test_123');
 expect(()=>parseDriveLink('https://drive.google.com/drive/folders/foo')).toThrow();
 expect(()=>parseDriveLink(link.replace('.com','.com.invalid'))).toThrow();
});
it('streams Drive media and forwards the resource key without URL credentials',async()=>{
 const fetch=vi.fn().mockResolvedValueOnce(Response.json({name:'video.mov',size:'4'})).mockResolvedValueOnce(new Response('abcd'));
 vi.stubGlobal('fetch',fetch);
 const file=await downloadDrive(link,'fake-key',new AbortController().signal,vi.fn());
 expect(file.name).toBe('video.mov');
 expect(file.size).toBe(4);
 expect(fetch.mock.calls[1][0]).not.toContain('fake-key');
 expect(fetch.mock.calls[1][1].headers.get('X-Goog-Drive-Resource-Keys')).toBe('test_123/0-abc');
});
it.each([3,5,MAX_FILE_BYTES+1])('rejects invalid Drive sizes %i',async size=>{
 const fetch=vi.fn().mockResolvedValueOnce(Response.json({name:'file.wav',size})).mockResolvedValueOnce(new Response('abcd'));
 vi.stubGlobal('fetch',fetch);
 await expect(downloadDrive(link,'fake-key',new AbortController().signal,vi.fn())).rejects.toThrow();
 if(size>MAX_FILE_BYTES)expect(fetch).toHaveBeenCalledTimes(1);
});
