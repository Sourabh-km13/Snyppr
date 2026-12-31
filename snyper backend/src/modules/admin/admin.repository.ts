import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { activityCutoff } from '../activity/activity-retention.service.ts';
import { activityEvents } from '../../db/schemas/activity-events.schema.ts';
import type { Database } from '../../db/client.ts';
import { subscriptions } from '../../db/schemas/subscriptions.schema.ts';
import { users } from '../../db/schemas/users.schema.ts';
import { effectivePlanCode, effectiveSubscriptionJoin } from '../subscriptions/subscription.repository.ts';

type PageWindow = { limit: number; offset: number };
type AccountIdentity = { fullName: string; email: string };
type AccountContact = AccountIdentity & { phone: string };

const accountContact = { fullName: users.fullName, email: users.email, phone: users.phone };

export async function adminDashboard(db: Database) {
  const rows = await db.select({ status: users.status, plan: effectivePlanCode, count: count() })
    .from(users).leftJoin(subscriptions, effectiveSubscriptionJoin).groupBy(users.status, effectivePlanCode);
  const accounts = { total: 0, active: 0, suspended: 0 };
  const byPlan: Record<string, number> = { FREE: 0, STANDARD: 0, PREMIUM: 0 };
  for (const row of rows) {
    accounts.total += row.count;
    accounts[row.status === 'ACTIVE' ? 'active' : 'suspended'] += row.count;
    if (Object.hasOwn(byPlan, row.plan)) byPlan[row.plan]! += row.count;
  }
  return { users: accounts, subscriptions: byPlan };
}

export async function listAdminUsers(db: Database, page: PageWindow & { search?: string; plan?: string }) {
  const search = page.search ? `%${page.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
  const rows = await db.select({
    id: users.id, ...accountContact,
    role: users.roleCode, status: users.status, plan: effectivePlanCode, createdAt: users.createdAt,
  }).from(users).leftJoin(subscriptions, effectiveSubscriptionJoin)
    .where(and(
      search ? or(ilike(users.email, search), ilike(users.fullName, search)) : undefined,
      page.plan ? eq(effectivePlanCode, page.plan) : undefined,
    ))
    .orderBy(desc(users.createdAt), desc(users.id)).limit(page.limit + 1).offset(page.offset);
  return rows;
}

export async function listAdminSubscriptions(db: Database, page: PageWindow & { userId?: string }) {
  const rows = await db.select({
    id: subscriptions.id, userId: subscriptions.userId, user: accountContact, plan: subscriptions.planCode,
    startsAt: subscriptions.startsAt, endsAt: subscriptions.endsAt, scheduledEndsAt: subscriptions.scheduledEndsAt,
    terminationReason: subscriptions.terminationReason, createdAt: subscriptions.createdAt,
  }).from(subscriptions).innerJoin(users, eq(subscriptions.userId, users.id))
    .where(page.userId ? eq(subscriptions.userId, page.userId) : undefined)
    .orderBy(desc(subscriptions.createdAt), desc(subscriptions.id))
    .limit(page.limit + 1).offset(page.offset);
  return rows;
}

type ActivityRow = {
  id: string;
  kind: string;
  actorUserId: string | null;
  actor: AccountIdentity | null;
  databaseActor: string | null;
  subjectUserId: string | null;
  subject: AccountContact | null;
  subscriptionId: string | null;
  occurredAt: Date | string;
  details: Record<string, string>;
};

export async function listAdminActivity(db: Database, page: PageWindow & { userId?: string }) {
  const cutoff = activityCutoff(new Date());
  const { rows } = await db.execute<ActivityRow>(sql`
    with activity_page as (
      select ${activityEvents.id} as id, ${activityEvents.kind}::text as kind,
        ${activityEvents.actorUserId} as "actorUserId", ${activityEvents.databaseActor} as "databaseActor",
        ${activityEvents.subjectUserId} as "subjectUserId", ${activityEvents.subscriptionId} as "subscriptionId",
        ${activityEvents.occurredAt} as "occurredAt", ${activityEvents.details} as details
      from ${activityEvents}
      where ${activityEvents.occurredAt} > ${cutoff.toISOString()}::timestamptz
        ${page.userId ? sql`and ${activityEvents.subjectUserId} = ${page.userId}` : sql``}
      union all
      select ${subscriptions.id}, 'PAID_PLAN_EXPIRED', null, null,
        ${subscriptions.userId}, ${subscriptions.id}, ${subscriptions.endsAt},
        jsonb_build_object('plan', ${subscriptions.planCode})
      from ${subscriptions}
      where ${subscriptions.planCode} <> 'FREE' and ${subscriptions.endsAt} = ${subscriptions.scheduledEndsAt}
        ${page.userId ? sql`and ${subscriptions.userId} = ${page.userId}` : sql``}
        and ${subscriptions.endsAt} > ${cutoff.toISOString()}::timestamptz
        and ${subscriptions.endsAt} <= statement_timestamp()
      order by "occurredAt" desc, id desc, kind
      limit ${page.limit + 1} offset ${page.offset}
    )
    select activity_page.*,
      case when subject.id is not null then jsonb_build_object(
        'fullName', subject.full_name, 'email', subject.email, 'phone', subject.phone
      ) end as subject,
      case when actor.id is not null then jsonb_build_object(
        'fullName', actor.full_name, 'email', actor.email
      ) end as actor
    from activity_page
    left join ${users} as subject on subject.id = activity_page."subjectUserId"
    left join ${users} as actor on actor.id = activity_page."actorUserId"
    order by activity_page."occurredAt" desc, activity_page.id desc, activity_page.kind
  `);
  return rows;
}
