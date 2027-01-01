import React from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { QueryProvider } from './app/providers/QueryProvider';
import { ThemeProvider } from './app/providers/ThemeProvider';
import { Router } from './app/router/Router';
import { startBrowserSessionLifecycle } from './state/useAuthStore';
import { MotionProvider } from './components/motion/MotionProvider';
import { ToastContainer } from './components/feedback/Toast';
const App: React.FC = () => {
  React.useEffect(startBrowserSessionLifecycle, []);
  return (
    <HelmetProvider>
      <QueryProvider>
        <ThemeProvider>
          <MotionProvider>
            <Router />
            <ToastContainer />
          </MotionProvider>
        </ThemeProvider>
      </QueryProvider>
    </HelmetProvider>
  );
};

export default App;
