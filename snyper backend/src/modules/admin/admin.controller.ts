import type { RequestHandler } from 'express';
import type { Database } from '../../db/client.ts';
import type { AuthLocals } from '../auth/auth.middleware.ts';
import { adminDashboard, listAdminActivity, listAdminSubscriptions, listAdminUsers } from './admin.repository.ts';
import { revokePaidSubscription } from './admin.service.ts';
import { readAccountHistoryQuery, readRevocation, readUsersQuery } from './admin.validator.ts';
import type { Page } from './admin.validator.ts';

function pageResult<Item>(rows: Item[], { page, limit }: Page) {
  return { items: rows.slice(0, limit), page, limit, hasMore: rows.length > limit };
}

export function createAdminController(db: Database) {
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
    await revokePaidSubscription(db, res.locals.auth, id, reason);
    res.status(204).end();
  };
  return { dashboard, users, subscriptions, activity, revoke };
}
