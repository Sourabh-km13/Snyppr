import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.ts';
import { consultations } from '../../db/schemas/consultations.schema.ts';
import { consultationEmails } from '../../db/schemas/consultation-emails.schema.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';
import type { consultationStatuses } from './consultation.constants.ts';
import type { ConsultationList } from './consultation.validator.ts';

const table = consultations;
export const consultationNow = sql`statement_timestamp()`;
export const requestDeadline = sql`${table.createdAt} + interval '48 hours'`;
export const outcomeDeadline = sql`coalesce(${table.reviewDeadlineOverrideAt}, ${table.endAt} + interval '72 hours')`;
// All reads in the customer list share a snapshot and clock.
const readTime = sql`transaction_timestamp()`;
const scheduled = sql`${table.status} = 'SCHEDULED'`;
const effectiveStatus = sql<typeof consultationStatuses[number]>`CASE
  WHEN ${table.status} = 'REQUESTED' AND ${requestDeadline} <= ${readTime} THEN 'EXPIRED'
  WHEN ${table.status} IN ('SCHEDULED', 'AWAITING_OUTCOME') AND ${outcomeDeadline} <= ${readTime} THEN 'UNVERIFIED'
  WHEN ${scheduled} AND ${table.endAt} <= ${readTime} THEN 'AWAITING_OUTCOME'
  ELSE ${table.status} END`;
const serverTime = sql`${readTime}`.mapWith(table.createdAt);
const sectionCondition = {
  requested: eq(effectiveStatus, 'REQUESTED'),
  upcoming: eq(effectiveStatus, 'SCHEDULED'),
  awaiting: eq(effectiveStatus, 'AWAITING_OUTCOME'),
  history: inArray(effectiveStatus, ['REJECTED', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED']),
};

const emailStatus = sql<'sent' | 'failed' | 'pending' | null>`CASE
  WHEN ${consultationEmails.event} IS NULL THEN NULL
  WHEN ${consultationEmails.sentAt} IS NOT NULL THEN 'sent'
  WHEN ${consultationEmails.failedAt} IS NOT NULL THEN 'failed'
  ELSE 'pending' END`;
const activeEmail = and(eq(consultationEmails.consultationId, table.id), eq(consultationEmails.event, effectiveStatus));
const { adminId, reviewDeadlineOverrideAt, ...publicFields } = getTableColumns(table);
const consultationColumns = {
  ...publicFields, status: effectiveStatus, emailStatus,
  requestExpiresAt: sql`CASE WHEN ${table.status} IN ('REQUESTED', 'EXPIRED') THEN ${requestDeadline} END`.mapWith(table.createdAt),
  outcomeDueAt: sql`CASE WHEN ${table.status} IN ('SCHEDULED', 'AWAITING_OUTCOME') THEN ${outcomeDeadline} END`.mapWith(table.createdAt),
};
const ownerColumns = { ...consultationColumns, meetingUrl: sql<string | null>`CASE WHEN ${sectionCondition.upcoming} THEN ${table.meetingUrl} END` };
const adminColumns = { ...consultationColumns, adminId, serverTime, user: { id: users.id, name: users.fullName, email: users.email, plan: effectivePlanCode } };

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
  return db.transaction(async tx => {
    const items = await tx.select(ownerColumns).from(table).leftJoin(consultationEmails, activeEmail)
      .where(and(eq(table.userId, userId), or(sectionCondition.history, sectionCondition.awaiting)))
      .orderBy(...sortList(page)).limit(page.limit + 1).offset(page.offset);
    const [active] = await tx.select({ ...ownerColumns, serverTime }).from(table).leftJoin(consultationEmails, activeEmail)
      .where(and(eq(table.userId, userId), or(sectionCondition.requested, sectionCondition.upcoming)));
    return { ...paged(items, page), active: active ?? null, serverTime: active?.serverTime ?? null };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export async function readAdminConsultation(db: Database | Transaction, id: string) {
  const [record] = await adminQuery(db).where(eq(table.id, id));
  return record;
}

export function pendingAutomaticEmails(db: Database) {
  return adminQuery(db).where(and(
    inArray(consultationEmails.event, ['EXPIRED', 'UNVERIFIED']), isNull(consultationEmails.sentAt), isNull(consultationEmails.failedAt),
    or(isNull(consultationEmails.attemptedAt), sql`${consultationEmails.attemptedAt} < ${consultationNow} - interval '2 minutes'`),
  )).orderBy(asc(table.updatedAt), asc(table.id)).limit(20);
}

export async function listAdminConsultations(db: Database, page: ConsultationList) {
  const time = page.section === 'requested' ? sql`${table.createdAt}` : sql`coalesce(${table.startAt}, ${table.createdAt})`;
  const search = page.search?.toLowerCase();
  const items = await adminQuery(db).where(and(
    page.section ? sectionCondition[page.section] : undefined,
    page.status ? eq(effectiveStatus, page.status) : undefined,
    page.from ? gte(time, page.from.toISOString()) : undefined,
    page.to ? lt(time, page.to.toISOString()) : undefined,
    search ? or(sql`strpos(lower(${users.fullName}), ${search}) > 0`, sql`strpos(lower(${users.email}), ${search}) > 0`) : undefined,
  )).orderBy(...sortList(page)).limit(page.limit + 1).offset(page.offset);
  return paged(items, page);
}

const sortList = (page: ConsultationList) => {
  const { section } = page;
  const queueOldestFirst = section === 'requested' || section === 'awaiting';
  const order = queueOldestFirst || (page.sort ?? (section === 'upcoming' ? 'oldest' : 'newest')) === 'oldest' ? asc : desc;
  const time = section === 'awaiting' ? table.endAt : section === 'upcoming' ? table.startAt : table.createdAt;
  return [order(time), order(table.id)];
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
    status: effectiveStatus, name: users.fullName }).from(table).innerJoin(users, eq(users.id, table.userId))
    .where(and(inArray(effectiveStatus, ['SCHEDULED', 'AWAITING_OUTCOME', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED']), intersects(from, to)))
    .orderBy(asc(table.startAt), asc(table.id));
}
