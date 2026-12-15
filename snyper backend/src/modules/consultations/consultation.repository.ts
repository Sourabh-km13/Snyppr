import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import type { ConsultationList } from './consultation.validator.ts';

const table = consultations;
export const consultationNow = sql`statement_timestamp()`;
const requested = eq(table.status, 'REQUESTED');
const scheduled = sql`${table.status} = 'SCHEDULED'`;
const sectionCondition = {
  requested,
  upcoming: and(scheduled, gt(table.endAt, consultationNow)),
  awaiting: and(scheduled, lte(table.endAt, consultationNow)),
  history: inArray(table.status, ['REJECTED', 'COMPLETED', 'CANCELLED']),
};

const emailStatus = sql<'sent' | 'failed' | 'pending' | null>`CASE
  WHEN ${consultationEmails.event} IS NULL THEN NULL
  WHEN ${consultationEmails.sentAt} IS NOT NULL THEN 'sent'
  WHEN ${consultationEmails.failedAt} IS NOT NULL THEN 'failed'
  ELSE 'pending' END`;
const activeEmail = and(eq(consultationEmails.consultationId, table.id), eq(consultationEmails.event, sql`${table.status}`));
const { adminId, ...ownerFields } = getTableColumns(table);
const ownerColumns = { ...ownerFields, meetingUrl: sql<string | null>`CASE WHEN ${table.status} = 'SCHEDULED' THEN ${table.meetingUrl} END`, emailStatus };
const adminColumns = { ...getTableColumns(table), emailStatus, user: { id: users.id, name: users.fullName, email: users.email, plan: effectivePlanCode } };

function adminQuery(db: Database | Transaction) {
  return db.select(adminColumns).from(table).innerJoin(users, eq(users.id, table.userId))
    .leftJoin(subscriptions, effectiveSubscriptionJoin).leftJoin(consultationEmails, activeEmail);
}

export async function readOwnedConsultation(db: Database | Transaction, userId: string, id: string) {
  const [record] = await db.select(ownerColumns).from(table).leftJoin(consultationEmails, activeEmail)
    .where(and(eq(table.userId, userId), eq(table.id, id)));
  return record;
}

export async function listOwnedConsultations(db: Database, userId: string, page: ConsultationList) {
  const [items, [active]] = await Promise.all([
    db.select(ownerColumns).from(table).leftJoin(consultationEmails, activeEmail)
      .where(and(eq(table.userId, userId), sectionCondition.history))
      .orderBy(...sortList(page)).limit(page.limit + 1).offset(page.offset),
    db.select(ownerColumns).from(table).leftJoin(consultationEmails, activeEmail)
      .where(and(eq(table.userId, userId), inArray(table.status, ['REQUESTED', 'SCHEDULED']))),
  ]);
  return { ...paged(items, page), active: active ?? null };
}

export async function readAdminConsultation(db: Database | Transaction, id: string) {
  const [record] = await adminQuery(db).where(eq(table.id, id));
  return record;
}

export async function listAdminConsultations(db: Database, page: ConsultationList) {
  const time = page.section === 'requested' ? sql`${table.createdAt}` : sql`coalesce(${table.startAt}, ${table.createdAt})`;
  const search = page.search?.toLowerCase();
  const items = await adminQuery(db).where(and(
    page.section ? sectionCondition[page.section] : undefined,
    page.status ? eq(table.status, page.status) : undefined,
    page.from ? gte(time, page.from.toISOString()) : undefined,
    page.to ? lt(time, page.to.toISOString()) : undefined,
    search ? or(sql`strpos(lower(${users.fullName}), ${search}) > 0`, sql`strpos(lower(${users.email}), ${search}) > 0`) : undefined,
  )).orderBy(...sortList(page)).limit(page.limit + 1).offset(page.offset);
  return paged(items, page);
}

const sortList = (page: ConsultationList) => {
  const order = (page.sort ?? (page.section === 'upcoming' || page.section === 'awaiting' ? 'oldest' : 'newest')) === 'oldest' ? asc : desc;
  return [order(page.section === 'upcoming' || page.section === 'awaiting' ? table.startAt : table.createdAt), order(table.id)];
};

const paged = <T>(items: T[], { page, limit }: ConsultationList) => ({ items: items.slice(0, limit), page, limit, hasMore: items.length > limit });

export async function consultationCounts(db: Database) {
  const [counts] = await db.select({
    requested: sql<number>`count(*) FILTER (WHERE ${sectionCondition.requested})`.mapWith(Number),
    upcoming: sql<number>`count(*) FILTER (WHERE ${sectionCondition.upcoming})`.mapWith(Number),
    awaiting: sql<number>`count(*) FILTER (WHERE ${sectionCondition.awaiting})`.mapWith(Number),
    history: sql<number>`count(*) FILTER (WHERE ${sectionCondition.history})`.mapWith(Number),
  }).from(table);
  return counts!;
}

const intersects = (from: Date, to: Date) => and(lt(table.startAt, to), gt(table.endAt, from));

export async function hasMeetingConflict(tx: Transaction, start: Date, end: Date) {
  const [conflict] = await tx.select({ id: table.id }).from(table).where(and(scheduled, intersects(start, end))).limit(1);
  return Boolean(conflict);
}

export function listCalendarMeetings(db: Database, { from, to }: { from: Date; to: Date }) {
  return db.select({ id: table.id, startAt: table.startAt, endAt: table.endAt, durationMinutes: table.durationMinutes,
    status: table.status, name: users.fullName }).from(table).innerJoin(users, eq(users.id, table.userId))
    .where(and(inArray(table.status, ['SCHEDULED', 'COMPLETED']), intersects(from, to)))
    .orderBy(asc(table.startAt), asc(table.id));
}
