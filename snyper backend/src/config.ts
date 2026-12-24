import { URL } from 'node:url';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export function readDatabaseUrl(value: string | undefined, name = 'DATABASE_URL'): string {
  if (!value) throw new Error(name + ' is required');

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(name + ' must be a PostgreSQL URL with a host and database name');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length <= 1) {
    throw new Error(name + ' must be a PostgreSQL URL with a host and database name');
  }

  return value;
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const databaseUrl = readDatabaseUrl(env.DATABASE_URL);
  const portText = env.PORT ?? '4000';
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  const isRenderWebService = env.RENDER === 'true' && env.RENDER_SERVICE_TYPE === 'web';
  const host = isRenderWebService ? '0.0.0.0' : (env.HOST ?? '127.0.0.1');
  if (!host || /[\s/]/.test(host)) throw new Error('HOST must be a hostname or an IP address');

  const level = env.LOG_LEVEL ?? 'info';
  const logLevel = logLevels.find((entry) => entry === level);
  if (!logLevel) throw new Error('LOG_LEVEL must be a supported Pino level');

  return { databaseUrl, host, port, logLevel };
}
