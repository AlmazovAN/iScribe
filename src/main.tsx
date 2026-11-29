import {startMemoryProfiler} from './performance/memoryProfiler';
import {createRoot} from 'react-dom/client';
import {App} from './App';
startMemoryProfiler();
createRoot(document.getElementById('root')!).render(<App/>);
