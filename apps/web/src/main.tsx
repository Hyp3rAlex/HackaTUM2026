import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import '@fontsource-variable/geist';
import './styles/app.css';
import './styles/ui.css';
import './styles/consultation.css';
import './styles/notes.css';
import './styles/student.css';
import './styles/analytics.css';
import './styles/history.css';
import './styles/glass.css';
import './styles/theme.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
