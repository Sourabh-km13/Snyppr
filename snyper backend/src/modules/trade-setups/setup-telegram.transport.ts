import { z } from 'zod';
import type { TelegramConfig } from './setup-telegram.config.ts';

const id = z.number().int().positive();
const privateChat = z.object({ type: z.literal('private'), id });
const person = z.object({ id, is_bot: z.literal(false) });
const message = z.object({ chat: privateChat, from: person, text: z.string(), date: z.number().int().positive() }).passthrough();
const member = z.object({ user: z.object({ id, is_bot: z.literal(true) }), status: z.enum(['member', 'kicked', 'left']) });
const membership = z.object({ chat: privateChat, from: person, date: z.number().int().positive(), old_chat_member: member, new_chat_member: member });
const update = z.object({ update_id: z.number().int().nonnegative() }).passthrough();
const envelope = z.object({
  ok: z.boolean(), result: z.unknown().optional(), error_code: z.number().int().optional(),
  description: z.string().optional(), parameters: z.object({ retry_after: z.number().int().positive() }).optional(),
});

export type TelegramUpdate = z.infer<typeof update>;
export type TelegramCommand =
  | { kind: 'start'; chatId: number; date: number; token: string }
  | { kind: 'stop' | 'blocked' | 'unblocked'; chatId: number; date: number };

export function readTelegramCommand(value: Record<string, unknown>, botId: number): TelegramCommand | undefined {
  if ('message' in value) {
    const parsed = message.safeParse(value.message);
    if (!parsed.success) return;
    const { chat, from, text, date } = parsed.data;
    if (chat.id !== from.id || ['forward_origin', 'forward_from', 'forward_from_chat', 'forward_date',
      'is_automatic_forward', 'sender_chat', 'via_bot', 'business_connection_id'].some(field => field in parsed.data)) return;
    if (text === '/stop') return { kind: 'stop', chatId: chat.id, date };
    if (text.length !== 53 || !/^\/start v1_[A-Za-z0-9_-]{43}$/.test(text)) return;
    return { kind: 'start', chatId: chat.id, date, token: text.slice(7) };
  }
  const parsed = membership.safeParse(value.my_chat_member);
  if (!parsed.success) return;
  const { chat, from, date, old_chat_member: before, new_chat_member: after } = parsed.data;
  if (chat.id !== from.id || before.user.id !== botId || after.user.id !== botId || before.status === after.status) return;
  return { kind: after.status === 'member' ? 'unblocked' : 'blocked', chatId: chat.id, date };
}

type TelegramMessage = {
  chat_id: number;
  text: string;
  link_preview_options?: { is_disabled: true };
  reply_markup?: { inline_keyboard: { text: string; url: string }[][] };
};
export type SendOutcome =
  | { kind: 'sent' | 'uncertain' | 'failed' | 'blocked' | 'unauthorized' }
  | { kind: 'throttled'; retryMs: number };

export type TelegramTransport = {
  verify(signal: AbortSignal): Promise<boolean>;
  poll(offset: number | undefined, signal: AbortSignal): Promise<TelegramUpdate[]>;
  send(message: TelegramMessage, signal: AbortSignal): Promise<SendOutcome>;
};

export function chartAlert(config: TelegramConfig, chatId: number, symbol: string): TelegramMessage {
  const link = new URL('/dashboard', config.linkOrigin);
  link.search = new URLSearchParams({ pair: symbol, source: 'telegram' }).toString();
  return {
    chat_id: chatId, text: 'A trade setup was published for ' + symbol.replace(/USDT$/, '/USDT') + '.',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: 'View setup', url: link.href }]] },
  };
}

async function readResponse(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) return;
      body += decoder.decode(value, { stream: true });
    }
    const parsed = envelope.safeParse(JSON.parse(body + decoder.decode()));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

class PollUnavailable extends Error {
  readonly delayMs: number;
  readonly verifyAgain: boolean;

  constructor(delayMs = 2_000, verifyAgain = false) {
    super('Telegram polling is unavailable.');
    this.delayMs = delayMs;
    this.verifyAgain = verifyAgain;
  }
}

export function telegramPollDelay(error: unknown) {
  return error instanceof PollUnavailable ? error.delayMs : 2_000;
}

export function telegramPollNeedsVerification(error: unknown) {
  return error instanceof PollUnavailable && error.verifyAgain;
}

export function createTelegramTransport(config: TelegramConfig, fetcher: typeof fetch = fetch): TelegramTransport {
  async function call(method: string, body: object, signal: AbortSignal, timeoutMs = 8_000) {
    try {
      const response = await fetcher('https://api.telegram.org/bot' + config.token + '/' + method, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), redirect: 'error',
      });
      return { status: response.status, data: await readResponse(response) };
    } catch {
      return {};
    }
  }
  return {
    async verify(signal) {
      const bot = await call('getMe', {}, signal);
      const identity = z.object({ id, is_bot: z.literal(true), username: z.string() }).safeParse(bot.data?.result);
      if (bot.status !== 200 || !bot.data?.ok || !identity.success || identity.data.id !== config.botId
        || identity.data.username.toLowerCase() !== config.name.toLowerCase()) return false;
      const hook = await call('getWebhookInfo', {}, signal);
      const info = z.object({ url: z.literal('') }).safeParse(hook.data?.result);
      return hook.status === 200 && hook.data?.ok === true && info.success;
    },
    async poll(offset, signal) {
      const { status, data } = await call('getUpdates', { offset, allowed_updates: ['message', 'my_chat_member'], timeout: 25, limit: 25 }, signal, 32_000);
      const batch = z.array(update).safeParse(data?.result);
      if (status !== 200 || !data?.ok || !batch.success) {
        throw new PollUnavailable(status === 429 ? retryDelay(data?.parameters?.retry_after) : undefined,
          status === 401 || status === 409);
      }
      return batch.data;
    },
    async send(body, signal) {
      const { status, data } = await call('sendMessage', body, signal);
      if (status === 200 && data?.ok) {
        const sent = z.object({ message_id: id, chat: privateChat }).safeParse(data.result);
        return { kind: sent.success && sent.data.chat.id === body.chat_id ? 'sent' : 'uncertain' };
      }
      if (data?.ok !== false || data.error_code !== status) return { kind: 'uncertain' };
      if (status === 429) return { kind: 'throttled', retryMs: retryDelay(data.parameters?.retry_after) };
      if (status === 401) return { kind: 'unauthorized' };
      if (status === 403 && /bot was blocked by the user|user is deactivated/i.test(data.description ?? '')) return { kind: 'blocked' };
      if (status === 400 || status === 403 || status === 404) return { kind: 'failed' };
      return { kind: 'uncertain' };
    },
  };
}

function retryDelay(seconds = 60) {
  // Timers are bounded separately. Keep the provider's full wait in PostgreSQL.
  return Math.min(seconds, 8_640_000_000) * 1000;
}
