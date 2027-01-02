export type CopilotGroqRoutingMode = 'round_robin' | 'failover';

export type CopilotGroqRotationEvent = {
  fromKey: string;
  toKey: string;
  model: string;
  status?: number;
  reason: 'rate_limit' | 'auth_error' | 'server_error' | 'network_error';
  cooldownMs?: number;
};

export type CopilotGroqSlotStatus = {
  id: string;
  status: 'healthy' | 'cooldown' | 'invalid';
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  inFlight: number;
  cooldownRemainingMs: number;
  activeModelCooldowns: Record<string, number>;
};

export type CopilotGroqPoolOptions = {
  apiKeys: readonly string[];
  keyIds?: readonly string[];
  routingMode?: CopilotGroqRoutingMode;
  transport?: typeof fetch;
  defaultTpmLimit?: number;
  failureThreshold?: number;
  circuitResetMs?: number;
  transientCooldownMs?: number;
  maxWaitMs?: number;
  now?: () => number;
  onRotate?: (event: CopilotGroqRotationEvent) => void;
};

type TokenEvent = { ts: number; tokens: number };

type ModelBucket = {
  tpmLimit: number;
  events: TokenEvent[];
};

type KeySlot = {
  id: string;
  apiKey: string;
  invalid: boolean;
  cooldownUntil: number;
  modelCooldowns: Map<string, number>;
  consecutiveFailures: number;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  circuitOpenedAt: number;
  inFlight: number;
  buckets: Map<string, ModelBucket>;
};

const defaultModelKey = '__default__';
const tokenWindowMs = 60_000;
const defaultRateLimitCooldownMs = 5_000;
const defaultTransientCooldownMs = 5_000;
const defaultTpmLimit = 8_000;
const defaultFailureThreshold = 3;
const defaultCircuitResetMs = 60_000;
const defaultMaxWaitMs = 3_000;

export function parseGroqDurationMs(raw: string | null | undefined, nowMs = Date.now()): number | undefined {
  if (!raw) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1_000) : undefined;
  }

  let matched = false;
  let totalMs = 0;
  const unitPattern = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let remaining = value;
  for (const match of value.matchAll(unitPattern)) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2]!.toLowerCase();
    if (!Number.isFinite(amount) || amount < 0) return undefined;
    if (unit === 'h') totalMs += amount * 3_600_000;
    else if (unit === 'm') totalMs += amount * 60_000;
    else if (unit === 's') totalMs += amount * 1_000;
    else totalMs += amount;
    remaining = remaining.replace(match[0], '');
  }
  if (matched && remaining.trim() === '') return Math.ceil(totalMs);

  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) return Math.max(0, Math.ceil(dateMs - nowMs));
  return undefined;
}

export function parseRateLimitCooldownMs(headers: Headers, bodyText?: string, nowMs = Date.now()): number {
  const retryAfter = parseGroqDurationMs(headers.get('retry-after'), nowMs);
  if (retryAfter !== undefined) return retryAfter;

  const remainingRequests = headers.get('x-ratelimit-remaining-requests')?.trim();
  const remainingTokens = headers.get('x-ratelimit-remaining-tokens')?.trim();
  const resetRequests = parseGroqDurationMs(headers.get('x-ratelimit-reset-requests'), nowMs);
  const resetTokens = parseGroqDurationMs(headers.get('x-ratelimit-reset-tokens'), nowMs);

  if (remainingRequests === '0' && resetRequests !== undefined) return resetRequests;
  if (remainingTokens === '0' && resetTokens !== undefined) return resetTokens;

  const resets = [resetRequests, resetTokens].filter((value): value is number => value !== undefined);
  if (resets.length > 0) return Math.max(...resets);

  if (bodyText) {
    const match = /try again in\s+([0-9hms.]+)/i.exec(bodyText);
    const parsed = parseGroqDurationMs(match?.[1]?.replace(/\.+$/, ''), nowMs);
    if (parsed !== undefined) return parsed;
  }

  return defaultRateLimitCooldownMs;
}

function waitWithSignal(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractRequestMeta(init?: RequestInit): { model: string; estimatedTokens: number } {
  const body = init?.body;
  if (typeof body !== 'string') return { model: defaultModelKey, estimatedTokens: 250 };
  const estimatedTokens = Math.max(100, Math.ceil(Buffer.byteLength(body, 'utf8') / 4));
  try {
    const parsed = JSON.parse(body) as { model?: unknown };
    if (typeof parsed.model === 'string' && parsed.model.trim()) {
      return { model: parsed.model.trim(), estimatedTokens };
    }
  } catch { /* Non-JSON request body falls back to default bucket. */ }
  return { model: defaultModelKey, estimatedTokens };
}

function withSlotApiKey(input: RequestInfo | URL, init: RequestInit | undefined, apiKey: string): RequestInit {
  const source = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  const headers = new Headers(source);
  headers.set('authorization', `Bearer ${apiKey}`);
  return { ...init, headers };
}

function createPoolError(status: number, message: string, retryAfterMs?: number): Error & { status: number; headers?: Headers } {
  const error = new Error(message) as Error & { status: number; headers?: Headers };
  error.status = status;
  if (retryAfterMs !== undefined) {
    error.headers = new Headers({ 'retry-after': String(Math.max(1, Math.ceil(retryAfterMs / 1_000))) });
  }
  return error;
}

export class CopilotGroqPool {
  private readonly slots: KeySlot[];
  private readonly routingMode: CopilotGroqRoutingMode;
  private readonly baseFetch: typeof fetch;
  private readonly defaultTpmLimit: number;
  private readonly failureThreshold: number;
  private readonly circuitResetMs: number;
  private readonly transientCooldownMs: number;
  private readonly maxWaitMs: number;
  private readonly now: () => number;
  private readonly onRotate?: (event: CopilotGroqRotationEvent) => void;
  private nextIndex = 0;

  constructor(options: CopilotGroqPoolOptions) {
    const seen = new Set<string>();
    const slots: KeySlot[] = [];
    for (const [index, rawKey] of options.apiKeys.entries()) {
      const apiKey = rawKey.trim();
      if (!apiKey || seen.has(apiKey)) continue;
      seen.add(apiKey);
      const id = options.keyIds?.[index]?.trim() || `KEY_${slots.length + 1}`;
      slots.push({
        id,
        apiKey,
        invalid: false,
        cooldownUntil: 0,
        modelCooldowns: new Map(),
        consecutiveFailures: 0,
        circuitState: 'CLOSED',
        circuitOpenedAt: 0,
        inFlight: 0,
        buckets: new Map(),
      });
    }
    if (slots.length === 0) {
      throw new Error('CopilotGroqPool requires at least one non-empty API key');
    }
    this.slots = slots;
    this.routingMode = options.routingMode ?? 'round_robin';
    this.baseFetch = options.transport ?? fetch;
    this.defaultTpmLimit = options.defaultTpmLimit ?? defaultTpmLimit;
    this.failureThreshold = options.failureThreshold ?? defaultFailureThreshold;
    this.circuitResetMs = options.circuitResetMs ?? defaultCircuitResetMs;
    this.transientCooldownMs = options.transientCooldownMs ?? defaultTransientCooldownMs;
    this.maxWaitMs = options.maxWaitMs ?? defaultMaxWaitMs;
    this.now = options.now ?? Date.now;
    this.onRotate = options.onRotate;
  }

  get size(): number {
    return this.slots.length;
  }

  getStatus(): CopilotGroqSlotStatus[] {
    const nowMs = this.now();
    return this.slots.map(slot => {
      this.refreshSlot(slot, nowMs);
      const activeModelCooldowns: Record<string, number> = {};
      for (const [model, until] of slot.modelCooldowns) {
        if (until > nowMs) activeModelCooldowns[model] = until - nowMs;
      }
      const cooldownRemainingMs = Math.max(0, slot.cooldownUntil - nowMs);
      const status = slot.invalid ? 'invalid'
        : cooldownRemainingMs > 0 || Object.keys(activeModelCooldowns).length > 0 || slot.circuitState === 'OPEN'
          ? 'cooldown'
          : 'healthy';
      return {
        id: slot.id,
        status,
        circuitState: slot.circuitState,
        inFlight: slot.inFlight,
        cooldownRemainingMs,
        activeModelCooldowns,
      };
    });
  }

  private getBucket(slot: KeySlot, model: string): ModelBucket {
    let bucket = slot.buckets.get(model);
    if (!bucket) {
      bucket = { tpmLimit: this.defaultTpmLimit, events: [] };
      slot.buckets.set(model, bucket);
    }
    return bucket;
  }

  private pruneBucket(bucket: ModelBucket, nowMs: number): number {
    const cutoff = nowMs - tokenWindowMs;
    if (bucket.events.length > 0) {
      bucket.events = bucket.events.filter(event => event.ts > cutoff);
    }
    let total = 0;
    for (const event of bucket.events) total += event.tokens;
    return total;
  }

  private updateTokenLimitFromHeaders(slot: KeySlot, model: string, headers: Headers) {
    const rawLimit = headers.get('x-ratelimit-limit-tokens');
    if (!rawLimit) return;
    const limit = Number(rawLimit.trim());
    if (Number.isInteger(limit) && limit > 0) {
      this.getBucket(slot, model).tpmLimit = limit;
    }
  }

  private refreshSlot(slot: KeySlot, nowMs: number) {
    if (slot.cooldownUntil <= nowMs) slot.cooldownUntil = 0;
    for (const [model, until] of slot.modelCooldowns) {
      if (until <= nowMs) slot.modelCooldowns.delete(model);
    }
    if (slot.circuitState === 'OPEN' && nowMs - slot.circuitOpenedAt >= this.circuitResetMs) {
      slot.circuitState = 'HALF_OPEN';
    }
  }

  private isEligible(slot: KeySlot, model: string, nowMs: number): boolean {
    this.refreshSlot(slot, nowMs);
    if (slot.invalid || slot.cooldownUntil > nowMs || slot.circuitState === 'OPEN') return false;
    return (slot.modelCooldowns.get(model) ?? 0) <= nowMs;
  }

  private soonestRetryMs(model: string, nowMs: number): number | undefined {
    let soonest: number | undefined;
    for (const slot of this.slots) {
      this.refreshSlot(slot, nowMs);
      if (slot.invalid) continue;
      const modelUntil = slot.modelCooldowns.get(model) ?? 0;
      const circuitUntil = slot.circuitState === 'OPEN' ? slot.circuitOpenedAt + this.circuitResetMs : 0;
      const readyAt = Math.max(slot.cooldownUntil, modelUntil, circuitUntil);
      const wait = Math.max(0, readyAt - nowMs);
      if (soonest === undefined || wait < soonest) soonest = wait;
    }
    return soonest;
  }

  private selectSlotIndex(model: string, estimatedTokens: number, tried: ReadonlySet<number>, nowMs: number): number | undefined {
    const start = this.routingMode === 'round_robin' ? this.nextIndex : 0;
    const candidates: { index: number; usage: number; hasHeadroom: boolean }[] = [];

    for (let offset = 0; offset < this.slots.length; offset++) {
      const index = (start + offset) % this.slots.length;
      if (tried.has(index)) continue;
      const slot = this.slots[index]!;
      if (!this.isEligible(slot, model, nowMs)) continue;
      const bucket = this.getBucket(slot, model);
      const usage = this.pruneBucket(bucket, nowMs);
      const hasHeadroom = usage + estimatedTokens <= bucket.tpmLimit;
      candidates.push({ index, usage, hasHeadroom });
    }

    if (candidates.length === 0) return undefined;

    const chosen = candidates.find(candidate => candidate.hasHeadroom)
      ?? (this.routingMode === 'round_robin'
        ? candidates.reduce((best, current) => current.usage < best.usage ? current : best)
        : candidates[0]!);

    if (this.routingMode === 'round_robin') {
      this.nextIndex = (chosen.index + 1) % this.slots.length;
    }
    return chosen.index;
  }

  private hasMoreEligible(model: string, tried: ReadonlySet<number>, nowMs: number): boolean {
    for (let index = 0; index < this.slots.length; index++) {
      if (tried.has(index)) continue;
      if (this.isEligible(this.slots[index]!, model, nowMs)) return true;
    }
    return false;
  }

  private recordTransientFailure(slot: KeySlot, nowMs: number) {
    slot.consecutiveFailures += 1;
    slot.cooldownUntil = Math.max(slot.cooldownUntil, nowMs + this.transientCooldownMs);
    if (slot.circuitState === 'HALF_OPEN' || slot.consecutiveFailures >= this.failureThreshold) {
      slot.circuitState = 'OPEN';
      slot.circuitOpenedAt = nowMs;
    }
  }

  private recordSuccess(slot: KeySlot, model: string) {
    slot.consecutiveFailures = 0;
    slot.cooldownUntil = 0;
    slot.circuitState = 'CLOSED';
    slot.modelCooldowns.delete(model);
  }

  private releaseReservation(bucket: ModelBucket, reservation: TokenEvent) {
    const idx = bucket.events.indexOf(reservation);
    if (idx >= 0) bucket.events.splice(idx, 1);
  }

  private reconcileUsage(response: Response, bucket: ModelBucket, reservation: TokenEvent) {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return;
    response.clone().json().then(body => {
      const total = (body as { usage?: { total_tokens?: unknown } } | null)?.usage?.total_tokens;
      if (typeof total === 'number' && Number.isFinite(total) && total >= 0) {
        reservation.tokens = Math.round(total);
        this.pruneBucket(bucket, this.now());
      }
    }).catch(() => { /* Keep conservative estimate if response body cannot be parsed. */ });
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const { model, estimatedTokens } = extractRequestMeta(init);
    const tried = new Set<number>();
    let lastResponse: Response | undefined;
    let lastError: unknown;
    let waitedOnce = false;

    while (tried.size < this.slots.length) {
      init?.signal?.throwIfAborted();
      const nowMs = this.now();
      const slotIndex = this.selectSlotIndex(model, estimatedTokens, tried, nowMs);

      if (slotIndex === undefined) {
        if (tried.size > 0) break;
        const waitMs = this.soonestRetryMs(model, nowMs);
        if (waitMs === undefined) {
          throw createPoolError(401, 'All configured Groq Co-pilot API keys were rejected.');
        }
        if (!waitedOnce && waitMs <= this.maxWaitMs) {
          waitedOnce = true;
          if (waitMs > 0) await waitWithSignal(waitMs, init?.signal);
          continue;
        }
        throw createPoolError(429, 'All configured Groq Co-pilot API keys are temporarily rate-limited.', waitMs);
      }

      const slot = this.slots[slotIndex]!;
      const bucket = this.getBucket(slot, model);
      const reservation: TokenEvent = { ts: nowMs, tokens: estimatedTokens };
      bucket.events.push(reservation);
      slot.inFlight += 1;
      tried.add(slotIndex);

      let response: Response;
      try {
        response = await this.baseFetch(input, withSlotApiKey(input, init, slot.apiKey));
      } catch (error) {
        slot.inFlight -= 1;
        if (init?.signal?.aborted) {
          this.releaseReservation(bucket, reservation);
          throw error;
        }
        const failNow = this.now();
        this.recordTransientFailure(slot, failNow);
        lastError = error;
        const nextIndex = this.peekNextEligible(model, tried, failNow);
        if (nextIndex !== undefined) {
          this.onRotate?.({
            fromKey: slot.id,
            toKey: this.slots[nextIndex]!.id,
            model,
            reason: 'network_error',
            cooldownMs: this.transientCooldownMs,
          });
          continue;
        }
        break;
      }

      slot.inFlight -= 1;
      this.updateTokenLimitFromHeaders(slot, model, response.headers);

      if (response.ok) {
        this.recordSuccess(slot, model);
        const reset = response.headers.get('x-ratelimit-remaining-requests')?.trim() === '0'
          ? parseGroqDurationMs(response.headers.get('x-ratelimit-reset-requests'), this.now()) : undefined;
        if (reset !== undefined && reset > 0) slot.modelCooldowns.set(model, this.now() + reset);
        this.reconcileUsage(response, bucket, reservation);
        return response;
      }

      // Payload/schema errors (400/404/422) will fail identically on any key.
      if (response.status === 400 || response.status === 404 || response.status === 422) {
        this.releaseReservation(bucket, reservation);
        return response;
      }

      if (response.status === 401 || response.status === 403) {
        this.releaseReservation(bucket, reservation);
        slot.invalid = true;
        const nextIndex = this.peekNextEligible(model, tried, this.now());
        if (nextIndex !== undefined) {
          response.body?.cancel().catch(() => {});
          this.onRotate?.({
            fromKey: slot.id,
            toKey: this.slots[nextIndex]!.id,
            model,
            status: response.status,
            reason: 'auth_error',
          });
          continue;
        }
        return response;
      }

      if (response.status === 429) {
        const failNow = this.now();
        const needsBody = !response.headers.get('retry-after')
          && !response.headers.get('x-ratelimit-reset-tokens')
          && !response.headers.get('x-ratelimit-reset-requests');
        const bodyText = needsBody ? await response.clone().text().catch(() => '') : undefined;
        const cooldownMs = parseRateLimitCooldownMs(response.headers, bodyText, failNow);
        slot.modelCooldowns.set(model, Math.max(slot.modelCooldowns.get(model) ?? 0, failNow + cooldownMs));
        if (this.hasMoreEligible(model, tried, failNow)) {
          const nextIndex = this.peekNextEligible(model, tried, failNow)!;
          response.body?.cancel().catch(() => {});
          this.onRotate?.({
            fromKey: slot.id,
            toKey: this.slots[nextIndex]!.id,
            model,
            status: response.status,
            reason: 'rate_limit',
            cooldownMs,
          });
          continue;
        }
        lastResponse = response;
        break;
      }

      if (response.status >= 500 && response.status < 600) {
        const failNow = this.now();
        this.recordTransientFailure(slot, failNow);
        const nextIndex = this.peekNextEligible(model, tried, failNow);
        if (nextIndex !== undefined) {
          response.body?.cancel().catch(() => {});
          this.onRotate?.({
            fromKey: slot.id,
            toKey: this.slots[nextIndex]!.id,
            model,
            status: response.status,
            reason: 'server_error',
            cooldownMs: this.transientCooldownMs,
          });
          continue;
        }
        lastResponse = response;
        break;
      }

      this.releaseReservation(bucket, reservation);
      return response;
    }

    if (lastResponse) return lastResponse;
    throw lastError ?? createPoolError(503, 'No healthy Groq Co-pilot API key is available.');
  };

  private peekNextEligible(model: string, tried: ReadonlySet<number>, nowMs: number): number | undefined {
    const start = this.routingMode === 'round_robin' ? this.nextIndex : 0;
    for (let offset = 0; offset < this.slots.length; offset++) {
      const index = (start + offset) % this.slots.length;
      if (tried.has(index)) continue;
      if (this.isEligible(this.slots[index]!, model, nowMs)) return index;
    }
    return undefined;
  }
}

export function createCopilotGroqPool(options: CopilotGroqPoolOptions): CopilotGroqPool {
  return new CopilotGroqPool(options);
}
