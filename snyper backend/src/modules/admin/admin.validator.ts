import { AuthError } from '../auth/auth.errors.ts';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readPage(query: Record<string, unknown>) {
  if (Object.keys(query).some((key) => key !== 'page' && key !== 'limit')) {
    throw new AuthError(400, 'INVALID_INPUT', 'Use page and limit to paginate results.');
  }
  const page = positiveInteger(query.page ?? '1', 1_000_000);
  const limit = positiveInteger(query.limit ?? '25', 100);
  return { page, limit, offset: (page - 1) * limit };
}

function positiveInteger(value: unknown, max: number) {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value) || Number(value) > max) {
    throw new AuthError(400, 'INVALID_INPUT', `Enter a whole number from 1 to ${max}.`);
  }
  return Number(value);
}

export function readRevocation(id: string, body: unknown) {
  if (!uuid.test(id)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Enter a valid subscription ID.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length !== 1
    || !Object.hasOwn(body, 'reason') || !('reason' in body) || typeof body.reason !== 'string') {
    throw new AuthError(400, 'INVALID_INPUT', 'Provide a revocation reason.');
  }
  const reason = body.reason.trim();
  if (!reason || reason.length > 240 || /[\x00-\x1F\x7F]/.test(reason)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Use a single-line reason of 1 to 240 characters.');
  }
  return { id, reason };
}

export type Page = ReturnType<typeof readPage>;

export function readUsersQuery({ search, plan, ...pagination }: Record<string, unknown>) {
  if (search !== undefined && (typeof search !== 'string' || search.length > 254 || /[\x00-\x1F\x7F]/.test(search))) {
    throw new AuthError(400, 'INVALID_INPUT', 'Enter up to 254 characters to search by name or email.');
  }
  if (plan !== undefined && plan !== 'FREE' && plan !== 'STANDARD' && plan !== 'PREMIUM') {
    throw new AuthError(400, 'INVALID_INPUT', 'Choose Free, Standard, or Premium.');
  }
  return { ...readPage(pagination), search: search?.trim(), plan };
}

export function readAccountHistoryQuery({ userId, ...pagination }: Record<string, unknown>) {
  if (userId !== undefined && (typeof userId !== 'string' || !uuid.test(userId))) {
    throw new AuthError(400, 'INVALID_INPUT', 'Enter a valid account ID.');
  }
  return { ...readPage(pagination), userId };
}
