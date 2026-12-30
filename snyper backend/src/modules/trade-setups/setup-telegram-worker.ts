import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { setupTelegramAlerts as alerts } from '../../db/schemas/setup-telegram.schema.ts';
import { telegramLinkChallenges } from '../../db/schemas/telegram-link-challenges.schema.ts';
import { telegramBotState, telegramChatPacing, telegramConsentEvents, telegramRateEvents, telegramUpdates } from '../../db/schemas/telegram-worker.schema.ts';
import type { TelegramConfig } from './setup-telegram.config.ts';
import { createTelegramSender, recordTelegramProviderState, reserveTelegramCode } from './setup-telegram-delivery.ts';
import { createTelegramLinkService } from './setup-telegram.service.ts';
import { createTelegramTransport, telegramPollDelay, telegramPollNeedsVerification } from './setup-telegram.transport.ts';

export function startSetupTelegram(db: Database, pool: Pool, logger: Logger, config?: TelegramConfig,
  transport = config ? createTelegramTransport(config) : undefined) {
  const shutdown = new AbortController();
  const inFlightChats = new Set<number>();
  let waitingForCode = false;
  const running = config && transport ? supervise(config, transport) : Promise.resolve();

  async function supervise(bot: TelegramConfig, api: NonNullable<typeof transport>) {
    while (!shutdown.signal.aborted) {
      await run(bot, api);
      await delay(2_000, undefined, { signal: shutdown.signal }).catch(() => {});
    }
  }

  async function run(bot: TelegramConfig, api: NonNullable<typeof transport>) {
    const ownership = new AbortController();
    const cycle = new AbortController();
    const signal = AbortSignal.any([shutdown.signal, ownership.signal, cycle.signal]);
    let lockClient;
    let locked = false;
    const key = 'snyppr:telegram-worker:' + bot.botId;
    const lockLost = () => {
      logger.error('Telegram worker lost its database lock');
      ownership.abort();
    };
    try {
      lockClient = await pool.connect();
      lockClient.on('error', lockLost);
      const result = await lockClient.query<{ acquired: boolean }>('select pg_try_advisory_lock(hashtextextended($1, 0)) as acquired', [key]);
      locked = !!result.rows[0]?.acquired;
      if (!locked || signal.aborted) return;
      await db.insert(telegramBotState).values({ botId: bot.botId, authorizationFailed: true })
        .onConflictDoUpdate({ target: telegramBotState.botId, set: { authorizationFailed: true } });
      while (!signal.aborted && !await api.verify(signal)) {
        if (signal.aborted) return;
        logger.error('Telegram bot identity or polling availability could not be verified');
        await delay(15_000, undefined, { signal });
      }
      if (signal.aborted) return;
      await db.update(telegramBotState).set({ authorizationFailed: false }).where(eq(telegramBotState.botId, bot.botId));
      logger.info('Telegram setup-alert worker ready');
      const heartbeat = setInterval(() => logger.info({ paused: bot.paused }, 'Telegram setup-alert worker heartbeat'), 60_000).unref();
      try {
        await Promise.allSettled([receive(bot, api, signal).finally(() => cycle.abort()), send(bot, api, signal).finally(() => cycle.abort())]);
      } finally {
        clearInterval(heartbeat);
      }
    } catch {
      if (!signal.aborted) logger.error('Telegram setup-alert worker could not start');
    } finally {
      if (lockClient) {
        if (locked && !ownership.signal.aborted) {
          await lockClient.query('update telegram_bot_state set authorization_failed = true where bot_id = $1', [bot.botId])
            .catch(() => logger.warn('Telegram worker could not record shutdown'));
        }
        const reusable = !locked || await lockClient.query('select pg_advisory_unlock(hashtextextended($1, 0))', [key])
          .then(() => !ownership.signal.aborted, () => false);
        lockClient.removeListener('error', lockLost);
        lockClient.release(!reusable || ownership.signal.aborted);
      }
    }
  }

  async function receive(bot: TelegramConfig, api: NonNullable<typeof transport>, signal: AbortSignal) {
    const links = createTelegramLinkService(db, bot);
    while (!signal.aborted) {
      try {
        const { rows: [checkpoint] } = await db.execute<{ last_update_id: number | string | null }>(sql`
          update telegram_bot_state set last_update_id = case
            when last_update_at < statement_timestamp() - interval '6 days' then null else last_update_id end
          where bot_id = ${bot.botId} returning last_update_id
        `);
        const offset = checkpoint?.last_update_id == null ? undefined : Number(checkpoint.last_update_id) + 1;
        const batch = await api.poll(offset, signal);
        for (const update of batch.sort((a, b) => a.update_id - b.update_id)) {
          if (signal.aborted) return;
          const proof = await links.receive(update);
          if (!proof) continue;
          waitingForCode = true;
          try {
            const started = performance.now();
            let wait = inFlightChats.has(proof.chatId) ? 250 : await reserveTelegramCode(db, bot, proof.chatId);
            while (wait > 0 && performance.now() - started + wait <= 250 && !signal.aborted) {
              await delay(wait, undefined, { signal });
              wait = inFlightChats.has(proof.chatId) ? 250 : await reserveTelegramCode(db, bot, proof.chatId);
            }
            if (signal.aborted) return;
            if (wait > 0) {
              await links.invalidateCode(proof.id);
              continue;
            }
            waitingForCode = false;
            inFlightChats.add(proof.chatId);
            const outcome = await api.send({
              chat_id: proof.chatId, text: 'Your Snyper verification code is ' + proof.code +
                '. Enter it only in the Snyper tab where you started connecting this chat. Never share it or enter an unsolicited code.',
            }, signal).catch(() => ({ kind: 'uncertain' as const })).finally(() => inFlightChats.delete(proof.chatId));
            await recordTelegramProviderState(db, bot.botId, outcome);
            if (outcome.kind !== 'sent' && outcome.kind !== 'uncertain') await links.invalidateCode(proof.id);
            logOutcome(outcome.kind);
          } finally {
            waitingForCode = false;
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        if (telegramPollNeedsVerification(error)) {
          await db.update(telegramBotState).set({ authorizationFailed: true }).where(eq(telegramBotState.botId, bot.botId));
          logger.error('Telegram rejected polling; the worker will verify the bot again');
          return;
        }
        logger.warn('Telegram receiving was deferred');
        let remaining = telegramPollDelay(error);
        while (remaining > 0 && !signal.aborted) {
          const step = Math.min(remaining, 60_000);
          await delay(step, undefined, { signal }).catch(() => {});
          remaining -= step;
        }
      }
    }
  }

  async function send(bot: TelegramConfig, api: NonNullable<typeof transport>, signal: AbortSignal) {
    const sender = createTelegramSender(db, bot, api);
    const active = new Set<Promise<void>>();
    try {
      while (!signal.aborted) {
        if (active.size >= 7) {
          await Promise.race(active);
          continue;
        }
        if (waitingForCode) {
          await delay(25, undefined, { signal }).catch(() => {});
          continue;
        }
        try {
          const job = await sender.claim(inFlightChats);
          if ('wait' in job) {
            if (job.wait > 0) await delay(Math.min(job.wait, 1_000), undefined, { signal }).catch(() => {});
            continue;
          }
          inFlightChats.add(job.chatId);
          const task = sender.send(job, signal).then(outcome => logOutcome(outcome.kind))
            .catch(() => logger.error('Telegram send result could not be saved'))
            .finally(() => { active.delete(task); inFlightChats.delete(job.chatId); });
          active.add(task);
        } catch {
          if (!signal.aborted) logger.warn('Telegram delivery was deferred');
          await delay(1_000, undefined, { signal }).catch(() => {});
        }
      }
    } finally {
      await Promise.allSettled(active);
    }
  }

  function logOutcome(kind: string) {
    if (kind === 'unauthorized' || kind === 'uncertain') logger.error({ outcome: kind }, 'Telegram message outcome requires review');
    else if (kind === 'throttled') logger.warn('Telegram requested a delivery cooldown');
  }

  return async () => { shutdown.abort(); await running; };
}

function boundedRows(table: PgTable, condition: SQL) {
  return sql`ctid in (select ctid from ${table} where ${condition} limit 500 for update skip locked)`;
}

export async function maintainTelegram(db: Database, logger: Logger, config?: TelegramConfig) {
  const [uncertain, expired] = await Promise.all([
    db.execute(sql`update ${alerts} set state = 'UNCERTAIN', recipient_chat_id = null,
      lease_id = null, lease_until = null, updated_at = statement_timestamp()
      where ${boundedRows(alerts, sql`state = 'SENDING' and lease_until <= statement_timestamp()`)}`),
    db.execute(sql`update ${alerts} set state = 'EXPIRED', recipient_chat_id = null, updated_at = statement_timestamp()
      where ${boundedRows(alerts, sql`state = 'PENDING' and expires_at <= statement_timestamp()`)}`),
    db.delete(telegramLinkChallenges).where(boundedRows(telegramLinkChallenges, sql`expires_at <= statement_timestamp()`)),
    db.delete(telegramRateEvents).where(boundedRows(telegramRateEvents, sql`at <= statement_timestamp() - interval '1 hour'`)),
    db.delete(telegramChatPacing).where(boundedRows(telegramChatPacing, sql`next_send_at < statement_timestamp() - interval '1 minute'`)),
    db.delete(telegramUpdates).where(boundedRows(telegramUpdates, sql`processed_at < statement_timestamp() - interval '48 hours'`)),
    db.delete(telegramConsentEvents).where(boundedRows(telegramConsentEvents, sql`at < statement_timestamp() - interval '90 days'`)),
    db.delete(alerts).where(boundedRows(alerts, sql`state not in ('PENDING', 'SENDING') and updated_at < statement_timestamp() - interval '30 days'`)),
  ]);
  if (uncertain.rowCount) logger.error({ uncertain: uncertain.rowCount }, 'Expired Telegram send leases were quarantined');
  if (!config) return;
  const counts = await db.execute<{ state: string; count: string; oldest_due_seconds: number | null }>(sql`
    select state, count(*)::text as count,
      extract(epoch from (statement_timestamp() - min(due_at) filter (where state = 'PENDING' and due_at <= statement_timestamp())))::float as oldest_due_seconds
    from ${alerts} where bot_id = ${config.botId} group by state
  `);
  logger.info({ outcomes: counts.rows, expired: expired.rowCount, paused: config.paused }, 'Telegram delivery summary');
}
