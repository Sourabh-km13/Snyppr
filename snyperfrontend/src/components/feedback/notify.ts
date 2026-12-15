import { useUIStore, type ToastItem } from '../../state/useUIStore.ts';

type Message = string | { title: string; description?: string };
type Tone = 'success' | 'error' | 'warning' | 'info' | 'loading';

function content(tone: Tone, message: Message): Pick<ToastItem, 'type' | 'title' | 'message'> {
  return {
    type: tone === 'error' ? 'danger' : tone,
    title: typeof message === 'string' ? message : message.title,
    message: typeof message === 'string' ? '' : (message.description ?? ''),
  };
}

const send = (tone: Tone, message: Message) => useUIStore.getState().addToast(content(tone, message));
const update = (id: string, tone: Tone, message: Message) => useUIStore.getState().updateToast(id, content(tone, message));

export const notify = {
  success: (message: Message) => send('success', message),
  error: (message: Message) => send('error', message),
  warning: (message: Message) => send('warning', message),
  info: (message: Message) => send('info', message),
  loading: (message: Message) => send('loading', message),
  update,
  dismiss: (id: string) => useUIStore.getState().removeToast(id),
  async promise<T>(operation: Promise<T>, messages: {
    loading: Message; success: Message | ((value: T) => Message); error: Message | ((error: unknown) => Message);
  }) {
    const id = send('loading', messages.loading);
    let result: T;
    try {
      result = await operation;
    } catch (error) {
      update(id, 'error', typeof messages.error === 'function' ? messages.error(error) : messages.error);
      throw error;
    }
    update(id, 'success', typeof messages.success === 'function' ? messages.success(result) : messages.success);
    return result;
  },
};
