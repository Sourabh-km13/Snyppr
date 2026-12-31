import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { useUIStore } from './state/useUIStore'
import { GlobalErrorBoundary } from './app/errors/GlobalErrorBoundary'
import { recordVitePreloadError } from './app/errors/chunk-recovery'

document.documentElement.setAttribute('data-theme', useUIStore.getState().theme);
window.addEventListener('vite:preloadError', recordVitePreloadError);

createRoot(document.getElementById('root')!, {
  // Each boundary reports a fixed message in production. React's default also logs the raw error.
  onCaughtError: import.meta.env.PROD ? () => {} : undefined,
}).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <App />
    </GlobalErrorBoundary>
  </StrictMode>,
)
