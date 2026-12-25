import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/spline-sans';
import '@fontsource-variable/spline-sans-mono';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);
