function isLoopback(host: string) {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

export function isLocalDevelopmentDatabase(databaseUrl: string) {
  const url = new URL(databaseUrl);
  return isLoopback(url.hostname) && url.port === '55432' && url.pathname === '/snyper' && url.search === '';
}

export function allowsDevelopmentAdmin(environment: string | undefined, host: string, origin: string, databaseUrl: string) {
  return environment === 'development' && isLoopback(host) && isLoopback(new URL(origin).hostname)
    && isLocalDevelopmentDatabase(databaseUrl);
}
