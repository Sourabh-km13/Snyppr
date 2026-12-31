import { post } from '../../api/http';

export interface ContactReceipt {
  id: string;
  subject: string;
  category: string;
  message: string;
  sentAt: string;
}

export function submitContactMessage(payload: {
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  source: 'public' | 'in-app' | 'developer' | 'ai-assistant';
}) {
  return post<{ id: string }>('/contact', payload);
}
