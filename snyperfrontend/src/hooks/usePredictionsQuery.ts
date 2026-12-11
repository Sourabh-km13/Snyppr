import { useQuery } from '@tanstack/react-query';
import { mockPredictionApi as signalsService } from '../preview/data';

export function usePredictions(filters?: {
  instrument?: string;
  direction?: string;
  status?: string;
  timeframe?: string;
  traderId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  return useQuery({
    queryKey: ['predictions', filters],
    queryFn: () => signalsService.getPredictions(filters),
    staleTime: 1000 * 60 * 2, // 2 minutes
  });
}
