import {startMemoryProfiler} from './performance/memoryProfiler';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import favicon from './favicon.svg?raw';

const icon=document.createElement('link');
icon.rel='icon';
icon.type='image/svg+xml';
icon.href='data:image/svg+xml,'+encodeURIComponent(favicon);
document.head.append(icon);

startMemoryProfiler();
createRoot(document.getElementById('root')!).render(<App/>);
