import type { Database } from '../../db/client.ts';
import { recordActivity } from '../activity/activity.repository.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { lockAccount } from '../auth/repositories/credential.repository.ts';
import type { SessionService } from '../auth/services/session.service.ts';
import type { SessionIdentity } from '../auth/utils/access-token.util.ts';
import { closeCurrentPaidSubscription, findSubscriptionOwner } from '../subscriptions/subscription.repository.ts';

export async function revokePaidSubscription(db: Database, sessions: SessionService, actor: SessionIdentity, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const existing = await findSubscriptionOwner(tx, id);
    if (!existing) throw new AuthError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');
    for (const userId of [...new Set([actor.userId, existing.userId])].sort()) await lockAccount(tx, userId, 'update');
    await sessions.guard(tx, actor, true);

    const revoked = await closeCurrentPaidSubscription(tx, id, reason);
    if (!revoked?.endsAt) throw new AuthError(409, 'SUBSCRIPTION_NOT_ACTIVE', 'Only a current paid subscription can be revoked.');
    await sessions.reconcileAccount(tx, revoked.userId, revoked.endsAt);

    await recordActivity(tx, {
      kind: 'PAID_PLAN_REVOKED', actorUserId: actor.userId, subjectUserId: revoked.userId,
      subscriptionId: id, occurredAt: revoked.endsAt, details: { plan: revoked.plan, reason },
    });
  });
}
