import { post } from '../../api/http';
import { authenticatedRequest } from '../../state/useAuthStore';

export interface ContactReceipt {
  id: string;
  subject: string;
  category: string;
  message: string;
  createdAt: string;
  sentAt: string | null;
}

export interface ContactPayload {
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  source: 'public' | 'in-app' | 'developer' | 'ai-assistant';
}

export function submitContactMessage(payload: ContactPayload) {
  return post<{ id: string }>('/contact', payload);
}

export type SupportPayload = Omit<ContactPayload, 'name' | 'email'>;

export function submitSupportRequest(payload: SupportPayload) {
  return authenticatedRequest<{ id: string }>('/contact/requests', {
    method: 'POST', body: JSON.stringify(payload),
  });
}

export function getSupportRequests(page: number, signal: AbortSignal) {
  return authenticatedRequest<{ items: ContactReceipt[]; hasMore: boolean }>('/contact/requests?page=' + page, { signal });
}
