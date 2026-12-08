import { createRoot } from 'react-dom/client';
import './styles/shell.css';
import { App } from './app/App.tsx';

createRoot(document.getElementById('root')!).render(<App />);
