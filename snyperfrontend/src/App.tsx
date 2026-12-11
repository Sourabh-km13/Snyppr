import React from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { QueryProvider } from './app/providers/QueryProvider';
import { ThemeProvider } from './app/providers/ThemeProvider';
import { Router } from './app/router/Router';
import { restoreSession } from './state/useAuthStore';
const App: React.FC = () => {
  React.useEffect(() => { void restoreSession(); }, []);
  return (
    <HelmetProvider>
      <QueryProvider>
        <ThemeProvider>
          <Router />
        </ThemeProvider>
      </QueryProvider>
    </HelmetProvider>
  );
};

export default App;
