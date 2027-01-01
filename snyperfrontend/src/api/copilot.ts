import { authenticatedRequest, browserSessionSignals, handleSessionError, useAuthStore } from '../state/useAuthStore';
import { ApiError } from './http';
import { browserSessionId } from './session-identity';
import type { MemoryChange, PreferenceField, ReplyPresentation, SavedPreference } from '../features/ai-copilot/chat/copilot-reply';

export type CopilotAnswers = Record<string, string | string[]>;
type Condition = { question: string; value: string; not?: boolean };
export type CopilotQuestion = { id: string; label: string; when?: Condition; optional?: boolean } & (
  { kind: 'single' | 'multiple' | 'select'; options: { value: string; label: string }[] } |
  { kind: 'text'; help: string; maxLength: number; placeholder: string }
);
export type CopilotSection = { id: string; title: string; description?: string; when?: Condition; questions: CopilotQuestion[] };
type Versioned = { revision: string; answers: CopilotAnswers; bankVersion: number; consentVersion: number; consentedAt: string; updatedAt: string };
export type CopilotDraft = Versioned & { step: string };
export type CopilotProfile = Versioned & {
  noteConsent: boolean; noteStatus: 'disabled' | 'pending' | 'ready' | 'failed';
  noteObservations: { field: string; text: string }[] | null;
};
export type CopilotQuestionnaire = {
  bankVersion: number; consentVersion: number; sections: CopilotSection[]; notesEnabled: boolean; draft: CopilotDraft | null; flow?: 'mentor';
};
export type CopilotBootstrap = {
  chatEnabled: boolean;
  plan: string; monthlyIncludedCredits: number; onboardingStatus: 'required' | 'in_progress' | 'complete';
  chatAccess: 'onboarding_required' | 'unavailable' | 'available';
};

export type CopilotChat = { id: string; title: string; updatedAt: string };
export type CopilotConversation = Omit<CopilotChat, 'updatedAt'> & {
  turns: number; tokens: number; nearLimit: boolean; locked: boolean; activeTurnId: string | null;
  messages: { id: string; role: 'user' | 'assistant'; content: string; createdAt: string; presentation?: ReplyPresentation | null }[];
};
export type CopilotTurn = { id: string; chatId: string; state: 'queued' | 'working' | 'replied' | 'care' | 'redirected' | 'failed' | 'stopped';
  phase: 'waiting' | 'reasoning' | 'compacting' | 'searching' | 'using' | 'working' | 'retrying' | 'reviewing'; eventVersion: number;
  reason: string | null; reply: string | null; replyId: string | null; updatedAt: string; presentation?: ReplyPresentation | null };
export type ChatNotice = { type: 'notice'; severity: 'care' | 'warning'; text: string };

function request<T>(path: string, init?: RequestInit) {
  const { currentUser, accessToken } = useAuthStore.getState();
  const owner = currentUser?.id;
  const session = browserSessionId(accessToken, owner);
  const sameSession = (token: string | null) => Boolean(session && browserSessionId(token, owner) === session);
  return authenticatedRequest<T>('/copilot' + path, init, token => {
    const auth = useAuthStore.getState();
    return auth.currentUser?.id === owner && sameSession(auth.accessToken) && sameSession(token);
  }).catch(error => {
    if (!sameSession(useAuthStore.getState().accessToken)) throw new Error('Your sign-in changed. Open Co-pilot again.');
    throw error;
  });
}

export async function getCopilotBootstrap(signal?: AbortSignal) {
  try {
    return await request<CopilotBootstrap>('/bootstrap', { signal });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

export const getCopilotQuestionnaire = (signal?: AbortSignal) => request<CopilotQuestionnaire>('/onboarding/draft?flow=mentor', { signal });
export const getCopilotProfile = (signal?: AbortSignal) => request<CopilotProfile>('/profile', { signal });
export const saveCopilotDraft = (input: { revision: string | null; answers: CopilotAnswers; step: string; bankVersion: number; consentVersion: number; flow?: 'mentor' }, signal?: AbortSignal) =>
  request<CopilotDraft>('/onboarding/draft', { method: 'PUT', body: JSON.stringify({ ...input, consentAccepted: true }), signal });
export const saveCopilotProfile = (edit: boolean, input: { revision: string; answers: CopilotAnswers; bankVersion: number; noteConsent: boolean; flow?: 'mentor' }, signal?: AbortSignal) =>
  request<CopilotProfile>(edit ? '/profile' : '/onboarding/complete', { method: edit ? 'PATCH' : 'POST', body: JSON.stringify(input), signal });
export const deleteCopilotProfile = (revision: string, signal?: AbortSignal) =>
  request<void>('/profile', { method: 'DELETE', body: JSON.stringify({ revision }), signal });
export const deleteCopilotDraft = (revision: string, signal?: AbortSignal) =>
  request<void>('/onboarding/draft', { method: 'DELETE', body: JSON.stringify({ revision }), signal });
export const exportCopilotProfile = (signal?: AbortSignal) => request<{
  profile: CopilotProfile | null; draft: CopilotDraft | null; chats: unknown[]; messages: unknown[]; journal: unknown[];
  learning: unknown; reports: unknown[];
}>('/data-export', { signal });

export const getCopilotChats = (signal?: AbortSignal) => request<CopilotChat[]>('/chats', { signal });
export const getCopilotChat = (id: string, signal?: AbortSignal) => request<CopilotConversation>(`/chats/${id}`, { signal });
export type Carryover = { summary: string; revision: string };
export const createCopilotChat = (carry?: { from: string; revision: string }) => request<Pick<CopilotChat, 'id' | 'title'>>('/chats', { method: 'POST', body: JSON.stringify({ carry }) });
export const renameCopilotChat = (id: string, title: string) => request<Pick<CopilotChat, 'id' | 'title'>>(`/chats/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) });
export const deleteCopilotChat = (id: string) => request<void>(`/chats/${id}`, { method: 'DELETE' });
export const previewCopilotCarryover = (id: string) => request<Carryover>(`/chats/${id}/carryover-preview`);
export const sendCopilotTurn = (id: string, input: { requestKey: string } & ({ text: string } | { retryOf: string })) =>
  request<{ turnId: string } | ChatNotice>(`/chats/${id}/turns`, { method: 'POST', body: JSON.stringify(input) });
export const cancelCopilotTurn = (id: string) => request<{ state: CopilotTurn['state'] }>(`/turns/${id}/cancel`, { method: 'POST' });
export const getCopilotTurn = (id: string, signal?: AbortSignal) => request<CopilotTurn>(`/turns/${id}`, { signal });
export const getCopilotSupport = (signal?: AbortSignal) => request<{ text: string }>('/support', { signal });
export const checkCopilotSupport = (text: string, chatId?: string, establishConversation = false) =>
  request<{ notice: ChatNotice | null; chatId?: string }>('/support/check', {
  method: 'POST', body: JSON.stringify({ text, chatId, ...(establishConversation ? { establishConversation } : {}) }),
});
export const getCopilotCredits = (signal?: AbortSignal) => request<{ available: number; includedExpiresAt: string | null; rechargeAvailable: boolean }>('/credits', { signal });
export const grantCopilotCreditsByEmail = (email: string, amount: number, requestKey: string) =>
  request<{ id: string; amount: number }>('/admin/credits/grants', { method: 'POST', body: JSON.stringify({ email, amount, requestKey }) });
export const calculateCopilot = (id: string, inputs: Record<string, string | number>) =>
  request<{ assumption: string; values: { label: string; value: number; unit: string }[] }>(`/calculators/${id}`, { method: 'POST', body: JSON.stringify(inputs) });
export type Habit = 'followed_plan' | 'moved_stop' | 'chased_loss' | 'unplanned_add' | 'skipped_review' | 'paused';
export type JournalMarket = 'spot' | 'perps' | 'options' | 'memes' | 'defi';
export const getCopilotJournal = (signal?: AbortSignal) => request<{
  entries: { id: string; habit: Habit; occurredAt: string; market: JournalMarket | null; riskMultiple: string | null }[];
  aggregate: { habit: Habit; count: number }[];
  score: number | null; positiveCount: number; total: number; streak: number;
}>('/journal', { signal });
export const recordCopilotHabit = (record: { habit: Habit; requestKey: string; market?: JournalMarket; riskMultiple?: number }) =>
  request('/journal', { method: 'POST', body: JSON.stringify(record) });
export const deleteCopilotHabit = (id: string) => request<void>(`/journal/${id}`, { method: 'DELETE' });
export const getCopilotLearning = (signal?: AbortSignal) => request<{ enabled: boolean; preference: { focus: Habit | null; preferences?: SavedPreference[] } | null }>('/learning', { signal });
export const saveCopilotLearning = (focus: Habit) => request<void>('/learning', { method: 'PUT', body: JSON.stringify({ consent: true, focus }) });
export const deleteCopilotLearning = () => request<void>('/learning', { method: 'DELETE' });
export const saveCopilotPreference = (change: MemoryChange, signal?: AbortSignal) =>
  request<void>('/learning/preferences', { method: 'PATCH', body: JSON.stringify({ consent: true, change }), signal });
export const deleteCopilotPreference = (field: PreferenceField, signal?: AbortSignal) =>
  request<void>(`/learning/preferences/${field}`, { method: 'DELETE', signal });
export const clearCopilotJournal = (signal?: AbortSignal) =>
  request<void>('/journal', { method: 'DELETE', body: JSON.stringify({ confirm: true }), signal });
export const reportCopilotReply = (id: string) =>
  request<void>(`/reports/${id}`, { method: 'POST', body: JSON.stringify({ consent: true }) });
export const getCopilotReview = (signal?: AbortSignal) =>
  request<{ reports: { id: string; createdAt: string }[]; outcomes: { state: string; count: number; inputTokens: number; outputTokens: number }[] }>('/admin/review', { signal });
export const openCopilotReport = (id: string, signal?: AbortSignal) => request<{ text: string }>(`/admin/review/${id}`, { signal });

export async function watchCopilotTurn(turnId: string, callerSignal: AbortSignal, onTurn: (turn: CopilotTurn) => void) {
  const { signal, release } = browserSessionSignals(callerSignal);
  try {
    await watchTurnStream(turnId, signal, onTurn);
  } finally {
    release();
  }
}

async function watchTurnStream(turnId: string, signal: AbortSignal, onTurn: (turn: CopilotTurn) => void) {
  const initial = await getCopilotTurn(turnId, signal);
  onTurn(initial);
  if (initial.state !== 'queued' && initial.state !== 'working') return;
  const { currentUser, accessToken, generation } = useAuthStore.getState();
  const session = browserSessionId(accessToken, currentUser?.id);
  if (!session || !accessToken) throw new Error('Sign in again to reconnect.');
  const response = await fetch(`/api/v1/copilot/turns/${turnId}/events`, { credentials: 'same-origin', signal,
    headers: { Authorization: `Bearer ${accessToken}`, 'Last-Event-ID': String(initial.eventVersion) } });
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/event-stream') || !response.body) {
    if (response.status === 401 || response.status === 409) {
      const payload = await response.json().catch(() => null);
      if (payload?.error?.code) handleSessionError(new ApiError(response.status, payload.error.code, payload.error.message, 0), generation);
    }
    throw new Error('The reply stream is unavailable. Reconnect to check its status.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      if (buffer.length > 40_000) throw new Error('The reply stream exceeded its size limit.');
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const line = event.split('\n').find(value => value.startsWith('data: '));
        if (!line) continue;
        const auth = useAuthStore.getState();
        if (auth.generation !== generation || auth.currentUser?.id !== currentUser?.id
          || browserSessionId(auth.accessToken, currentUser?.id) !== session) {
          throw new Error('Your sign-in changed. Open Co-pilot again.');
        }
        signal.throwIfAborted();
        const result = JSON.parse(line.slice(6)) as CopilotTurn;
        if (result.id !== turnId) throw new Error('Unexpected reply stream.');
        onTurn(result);
        if (result.state !== 'queued' && result.state !== 'working') return;
      }
    }
    const last = await getCopilotTurn(turnId, signal);
    onTurn(last);
    if (last.state === 'queued' || last.state === 'working') throw new Error('The reply is still in progress. Reconnect to check its status.');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
