export interface ContactFormPayload {
  name: string;
  email: string;
  phone?: string;
  category: string;
  subject: string;
  message: string;
  source?: string;
}

export interface ContactMessage {
  id: string;
  user_id: string | null;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  source: string;
  status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED' | 'SPAM';
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactSubmitResult {
  success: boolean;
  id?: string;
  message?: string;
  error?: string;
}

const messages: ContactMessage[] = [{
  id: 'sample-message', user_id: 'preview-user', name: 'Demo Trader', email: 'demo@example.test',
  category: 'GENERAL', subject: 'Dashboard walkthrough', message: 'Where can I see my saved setups?',
  source: 'preview', status: 'NEW', admin_notes: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
}];

export async function submitContactMessage(payload: ContactFormPayload): Promise<ContactSubmitResult> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  messages.unshift({ ...payload, id, user_id: 'preview-user', source: payload.source ?? 'preview', status: 'NEW', admin_notes: null, created_at: now, updated_at: now });
  return { success: true, id, message: 'Added to this preview.' };
}

export async function getMyContactMessages() {
  return { data: [...messages] };
}
