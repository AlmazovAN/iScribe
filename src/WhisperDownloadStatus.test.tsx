import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {WhisperDownloadStatus} from './WhisperDownloadStatus';
it('does not call bytes processed during model init a network download',()=>{
 const html=renderToStaticMarkup(<WhisperDownloadStatus name="Whisper Small" cached active={false} download={{phase:'initializing',cachedBefore:true,loadedBytes:337500000}}/>);
 expect(html).toContain('322 МБ');
 expect(html).toContain('model-loading');
 expect(html).toContain('В кэше');
 expect(html).toContain('Не готово');
 expect(html).not.toContain('HTTP');
});
it('shows zero before receiving progress and updates the bar',()=>{
 const status=(loadedBytes?:number)=>renderToStaticMarkup(<WhisperDownloadStatus name="Whisper Small" cached={false} active={false} download={{phase:'loading',loadedBytes,totalBytes:200*1024**2}}/>);
 expect(status()).toContain('0 МБ');
 expect(status(100*1024**2)).toContain('value="50"');
 expect(status(200*1024**2)).toContain('value="99"');
});
it('distinguishes running model from verified disk cache',()=>{
 const html=renderToStaticMarkup(<WhisperDownloadStatus name="Whisper Small" cached={false} active download={{phase:'ready',cachedAfter:false}}/>);
 expect(html).toContain('Не в кэше');
 expect(html).toContain('Готово');
 expect(html).toContain('value="100"');
});
