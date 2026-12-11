import { useQuery } from '@tanstack/react-query';
import { getMyContactMessages } from '../preview/contact';

// User: own past submissions
export function useMyContacts() {
  return useQuery({
    queryKey: ['myContacts'],
    queryFn: () => getMyContactMessages(),
    staleTime: 1000 * 60,
  });
}
