import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authenticatedRequest, useAuthStore } from '@/state/useAuthStore';

export type ConsultationNotification = {
  consultationId: string;
  event: 'SCHEDULED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'COMPLETED' | 'DID_NOT_TAKE_PLACE' | 'UNVERIFIED';
  createdAt: string;
  startAt: string | null;
  reason: string | null;
  read: boolean;
};

type NotificationFeed = { items: ConsultationNotification[]; unreadCount: number; hasMore: boolean };
const path = '/consultations/notifications';
const notificationKey = (userId: string | undefined) => ['consultation-notifications', userId] as const;

export function useNotifications(page = 1, unread = false, live = false) {
  const userId = useAuthStore(state => state.currentUser?.adminAccess ? undefined : state.currentUser?.id);
  const params = new URLSearchParams({ page: String(page), ...(unread && { unread: 'true' }) });
  return useQuery({
    queryKey: [...notificationKey(userId), page, unread],
    queryFn: ({ signal }) => authenticatedRequest<NotificationFeed>(`${path}?${params}`, { signal }),
    enabled: Boolean(userId), staleTime: 30_000,
    refetchOnWindowFocus: live ? 'always' : false,
    refetchInterval: live ? 30_000 : false,
    refetchIntervalInBackground: false,
  });
}

function useNotificationReadMutation<T>(mutationFn: (data: T) => Promise<void>) {
  const queryClient = useQueryClient();
  const userId = useAuthStore(state => state.currentUser?.id);
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKey(userId) }) });
}

export function useMarkNotificationAsRead() {
  return useNotificationReadMutation(({ consultationId, event }: ConsultationNotification) =>
    authenticatedRequest<void>(`${path}/${consultationId}/${event}/read`, { method: 'POST' }));
}

export function useMarkAllNotificationsAsRead() {
  return useNotificationReadMutation(() => authenticatedRequest<void>(`${path}/read-all`, { method: 'POST' }));
}
