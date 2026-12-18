# Market news backend

The signed-in market wire stores each official headline, publication time and publisher link. It retains no article body, summary or raw feed payload. All three customer plans have the `market_news` feature. Active administrators can also read registered features.

## Official publishers

| Publisher | Feeds and attribution |
| --- | --- |
| Federal Reserve Board | [Policy releases](https://www.federalreserve.gov/feeds/press_monetary.xml) and [speeches and testimony](https://www.federalreserve.gov/feeds/speeches_and_testimony.xml). Credit the Board of Governors of the Federal Reserve System and link to its [disclaimer](https://www.federalreserve.gov/disclaimer.htm). Board-origin material is generally public domain. Exclude third-party content. |
| European Central Bank | [Press releases](https://www.ecb.europa.eu/rss/press.html). Credit the ECB and link to its [disclaimer](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html). Use headlines and links only and review reuse terms before production. |
| Bank of Canada | [Press releases](https://www.bankofcanada.ca/content_type/press-releases/feed/) and [speeches](https://www.bankofcanada.ca/content_type/speeches/feed/). Credit the Bank of Canada under its [terms](https://www.bankofcanada.ca/terms/). |

Forex Factory, its `nfs.faireconomy.media` mirror, JBlanked and scraper services do not provide redistribution rights. FXStreet and investingLive/ForexLive RSS lack reuse rights. Bank of England RSS permits non-commercial use only. RBA RSS and the BLS schedule pages and iCalendar endpoint reject automated access with 403. GDELT returns 429. Marketaux, Finnhub and Alpha Vantage free tiers restrict use to personal or non-commercial use. TradingView requires a commercial agreement. The news worker uses only the configured official feeds. It respects access denials and rate limits.

## Activation and rollback

1. On Node 24, run `npm run db:migrate` through `0014_market_news`, then `npm run db:seed`.
2. Set `NEWS_ENABLED` to enable the API and `NEWS_SYNC_ENABLED` to enable the worker. Both flags default off. Set `NEWS_CONTACT_URL` to the organisation's public HTTPS contact page, without credentials, a query string or personal information. `NEWS_FEEDS` optionally narrows the comma-separated list of allowed feed keys. The default is `fed-policy,fed-speeches,ecb-press,boc-press,boc-speeches`. The list controls reads and imports.
3. Run `npm run news:sync` against the intended database. Verify that each enabled feed has a `last_success` in `news_feed_state` and confirm the authenticated endpoint returns real items. The command processes due feeds only and exits nonzero if an attempted sync fails.
4. To roll back, turn both flags off and restart. Keep the tables. Remove an individual feed from the allowlist to hide its retained items and stop polling it.

```sql
SELECT feed, last_success, next_due_at, failure, failures
FROM news_feed_state ORDER BY feed;
```

The worker checks due feeds at startup and every 30 seconds after each pass. Successful feeds become due after two minutes plus up to 15 seconds of jitter. Conditional requests use ETag and Last-Modified where provided. A 90-second lease prevents concurrent writers from committing the same feed. Failures preserve the prior snapshot and back off exponentially with jitter, respecting longer Retry-After directives. Transport failures (DNS, reset, timeout, rejected redirect) cap at one hour and record a sanitized code such as `network:ECONNRESET` in `failure` and the log. Publisher errors cap at six hours. Access denials wait at least 24 hours. Daily retention removes headlines published more than 90 days ago.

## API

`GET /api/v1/news` uses the current [session and entitlement guards](AUTH.md#entitlement-contract) and sends `Cache-Control: no-store`. It accepts an optional `limit` from 1 to 100 (default 50) and optional comma-separated `source` list with `fed`, `ecb` and `boc`. Unknown, repeated or invalid query parameters return 400. The response contains newest-first `items` and `meta` with `serverNow`, enabled feed status and publisher credits. A feed is fresh for 30 minutes after its last success. Continued failures mark it degraded. If no enabled feed has ever succeeded the route returns 503.
