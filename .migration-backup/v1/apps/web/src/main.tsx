import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@imperador/interface-engine/engine.css';
import '@imperador/interface-engine/command-palette.css';
import '@imperador/interface-engine/controls.css';
import './web.css';

createRoot(document.getElementById('root')!).render(<App />);
