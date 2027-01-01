import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../../state/useAuthStore';

export const QueryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  useEffect(() => useAuthStore.subscribe((state, previous) => {
    if (state.generation !== previous.generation) {
      void queryClient.cancelQueries();
      queryClient.clear();
      return;
    }
    if (state.currentUser && previous.currentUser
      && (state.currentUser.subscriptionTier !== previous.currentUser.subscriptionTier
        || state.currentUser.adminAccess !== previous.currentUser.adminAccess)) {
      void queryClient.invalidateQueries();
    }
  }), [queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};
