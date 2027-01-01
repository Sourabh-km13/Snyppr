import type { RequestHandler } from 'express';
import type { Database } from '../../db/client.ts';
import type { AuthLocals, AuthenticatedHandler } from '../auth/auth.middleware.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import { adminDashboard, listAdminActivity, listAdminSubscriptions, listAdminUsers } from './admin.repository.ts';
import { revokePaidSubscription } from './admin.service.ts';
import { readAccountHistoryQuery, readPage, readRevocation, readUsersQuery } from './admin.validator.ts';
import type { Page } from './admin.validator.ts';

function pageResult<Item>(rows: Item[], { page, limit }: Page) {
  return { items: rows.slice(0, limit), page, limit, hasMore: rows.length > limit };
}

export function createAdminController(db: Database, sessions: SessionService) {
  const dashboard: RequestHandler = async (_req, res) => { res.json(await adminDashboard(db)); };
  const users: RequestHandler = async (req, res) => {
    const page = readUsersQuery(req.query);
    res.json(pageResult(await listAdminUsers(db, page), page));
  };
  const subscriptions: RequestHandler = async (req, res) => {
    const page = readAccountHistoryQuery(req.query);
    res.json(pageResult(await listAdminSubscriptions(db, page), page));
  };
  const activity: RequestHandler = async (req, res) => {
    const page = readAccountHistoryQuery(req.query);
    const events = await listAdminActivity(db, page);
    res.json(pageResult(events.map((event) => ({ ...event, occurredAt: new Date(event.occurredAt).toISOString() })), page));
  };
  const revoke: RequestHandler<{ id: string }, unknown, unknown, unknown, AuthLocals> = async (req, res) => {
    const { id, reason } = readRevocation(req.params.id, req.body);
    await revokePaidSubscription(db, sessions, res.locals.auth, id, reason);
    res.status(204).end();
  };
  const listSessions: RequestHandler<Record<string, string>, unknown, unknown, Record<string, unknown>, AuthLocals> = async (req, res) => {
    const page = readPage(req.query);
    res.json(pageResult(await sessions.adminSessions(res.locals.auth, page.limit + 1, page.offset), page));
  };
  const revokeSession: RequestHandler<{ id: string }, unknown, unknown, unknown, AuthLocals> = async (req, res) => {
    await sessions.revokeAdmin(res.locals.auth, req.params.id);
    res.status(204).end();
  };
  const revokeOtherSessions: AuthenticatedHandler = async (_req, res) => {
    await sessions.revokeAdmin(res.locals.auth);
    res.status(204).end();
  };
  return { dashboard, users, subscriptions, activity, revoke, listSessions, revokeSession, revokeOtherSessions };
}
