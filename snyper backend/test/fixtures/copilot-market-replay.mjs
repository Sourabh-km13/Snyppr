// Load with node --import for a disposable local Playwright API process.
if (process.env.NODE_ENV !== 'development' || !/^postgresql:\/\/[^@]+@127\.0\.0\.1:55433\//.test(process.env.DATABASE_URL ?? '')
  || process.env.SETUP_WORKERS_ENABLED !== 'false') {
  throw new Error('The Co-Pilot market replay requires a disposable loopback database and disabled setup workers.');
}

const liveFetch = globalThis.fetch;
const prices = new Map([['SOLUSDT', 130], ['ETHUSDT', 1700], ['BTCUSDT', 67_100]]);
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const spot = url.hostname === 'data-api.binance.vision';
  const futures = url.hostname === 'fapi.binance.com';
  if (!spot && !futures) return liveFetch(input, init);
  init?.signal?.throwIfAborted();
  const symbol = url.searchParams.get('symbol');
  const price = prices.get(symbol);
  if (!price) return Promise.resolve(new Response(null, { status: 404 }));
  const time = Date.now();
  if (spot && url.pathname === '/api/v3/aggTrades') {
    return Promise.resolve(Response.json([{ p: String(price), T: time }]));
  }
  if (futures && url.pathname === '/fapi/v1/premiumIndex') {
    return Promise.resolve(Response.json({ symbol, time, markPrice: String(price + 2), indexPrice: String(price), lastFundingRate: '0.0001' }));
  }
  if (spot && url.pathname === '/api/v3/klines') {
    const duration = new Map([['1h', 3_600_000], ['4h', 14_400_000], ['1d', 86_400_000]]).get(url.searchParams.get('interval'));
    if (!duration) return Promise.resolve(new Response(null, { status: 404 }));
    const boundary = Math.floor(time / duration) * duration;
    const candles = Array.from({ length: 20 }, (_, index) => {
      const openTime = boundary - (20 - index) * duration;
      const open = price * (0.99 + index / 1000);
      return [openTime, open.toFixed(4), (open * 1.015).toFixed(4), (open * 0.99).toFixed(4),
        (open * 1.005).toFixed(4), '100', openTime + duration - 1];
    });
    return Promise.resolve(Response.json(candles));
  }
  return Promise.resolve(new Response(null, { status: 404 }));
};
