import type { Database } from '../../db/client.ts';
import { recordActivity } from '../activity/activity.repository.ts';
import { AuthError, forbidden, invalidSession } from '../auth/auth.errors.ts';
import { lockAccount } from '../auth/repositories/credential.repository.ts';
import { findLiveSession } from '../auth/repositories/session.repository.ts';
import type { SessionIdentity } from '../auth/utils/access-token.util.ts';
import { closeCurrentPaidSubscription, lockSubscription } from '../subscriptions/subscription.repository.ts';

export async function revokePaidSubscription(db: Database, actor: SessionIdentity, id: string, reason: string) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, actor.userId, 'share');
    const session = await findLiveSession(tx, actor, new Date());
    if (!session) throw invalidSession();
    if (session.role !== 'ADMIN') throw forbidden();

    const existing = await lockSubscription(tx, id);
    if (!existing) throw new AuthError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');

    const revoked = await closeCurrentPaidSubscription(tx, id, reason);
    if (!revoked?.endsAt) throw new AuthError(409, 'SUBSCRIPTION_NOT_ACTIVE', 'Only a current paid subscription can be revoked.');

    await recordActivity(tx, {
      kind: 'PAID_PLAN_REVOKED', actorUserId: actor.userId, subjectUserId: revoked.userId,
      subscriptionId: id, occurredAt: revoked.endsAt, details: { plan: revoked.plan, reason },
    });
  });
}
