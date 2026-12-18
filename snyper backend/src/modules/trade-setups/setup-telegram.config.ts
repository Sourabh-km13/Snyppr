import { hkdfSync } from 'node:crypto';

export type TelegramConfig = {
  token: string;
  name: string;
  botId: number;
  linkOrigin: string;
  paused: boolean;
  codeKey: Buffer;
  rateKey: Buffer;
  contextKey: Buffer;
};

export function readSetupTelegram(env: NodeJS.ProcessEnv): TelegramConfig | undefined {
  function flag(key: string) {
    const value = env[key]?.trim();
    if (!value || value === 'false') return false;
    if (value === 'true') return true;
    throw new Error(`${key} must be true or false.`);
  }
  if (!flag('SETUP_TELEGRAM_ENABLED')) return;
  const token = env.SETUP_TELEGRAM_BOT_TOKEN?.trim();
  const name = env.SETUP_TELEGRAM_BOT_USERNAME?.trim();
  const botId = Number(token?.split(':')[0]);
  if (!token || !/^[1-9]\d*:[\w-]+$/.test(token) || !Number.isSafeInteger(botId)) throw new Error('SETUP_TELEGRAM_BOT_TOKEN must be a valid bot token.');
  if (!name || !/^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i.test(name)) throw new Error('SETUP_TELEGRAM_BOT_USERNAME must be a bot username without @.');
  const expectedId = env.SETUP_TELEGRAM_BOT_ID?.trim();
  if (expectedId && expectedId !== String(botId)) throw new Error('SETUP_TELEGRAM_BOT_ID must match the configured token.');
  const origin = env.SETUP_TELEGRAM_LINK_ORIGIN?.trim() ?? '';
  const url = URL.parse(origin);
  if (url?.protocol !== 'https:' || ![url.origin, `${url.origin}/`].includes(origin)) throw new Error('SETUP_TELEGRAM_LINK_ORIGIN must be an HTTPS workspace origin.');
  const secret = env.SETUP_TELEGRAM_LINK_SECRET?.trim();
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error('SETUP_TELEGRAM_LINK_SECRET must be a separate 32-byte hex secret.');
  const key = (purpose: string) => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'hex'), '', `snyppr:telegram:${purpose}:v1`, 32));
  return { token, name, botId, linkOrigin: url.origin, paused: flag('SETUP_TELEGRAM_SEND_PAUSED'),
    codeKey: key('code'), rateKey: key('rate'), contextKey: key('context') };
}

