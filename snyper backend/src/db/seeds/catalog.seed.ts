import type { Database } from '../client.ts';
import { features } from '../schemas/features.schema.ts';
import { planFeatures } from '../schemas/plan-features.schema.ts';
import { plans } from '../schemas/plans.schema.ts';
import { roles } from '../schemas/roles.schema.ts';
import { consultationFeature } from '../../modules/consultations/consultation.constants.ts';
import { copilotFeature } from '../../modules/copilot/copilot.config.ts';
import { telegramFeature } from '../../modules/trade-setups/setup-telegram-access.ts';

export async function seedCatalogs(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(roles).values([
      { code: 'USER', name: 'User' },
      { code: 'ADMIN', name: 'Administrator' },
    ]).onConflictDoNothing({ target: roles.code });

    await tx.insert(plans).values([
      { code: 'FREE', name: 'Free' },
      { code: 'STANDARD', name: 'Standard' },
      { code: 'PREMIUM', name: 'Premium' },
    ]).onConflictDoNothing({ target: plans.code });

    await tx.insert(features).values([{ key: 'economic_calendar' }, { key: 'market_news' }, { key: consultationFeature },
      { key: copilotFeature }, { key: telegramFeature }]).onConflictDoNothing();
    await tx.insert(planFeatures).values(['FREE', 'STANDARD', 'PREMIUM'].flatMap(planCode => [
      { planCode, featureKey: 'economic_calendar', enabled: true },
      { planCode, featureKey: 'market_news', enabled: true },
      { planCode, featureKey: consultationFeature, enabled: planCode === 'PREMIUM' },
      { planCode, featureKey: copilotFeature, enabled: true },
      { planCode, featureKey: telegramFeature, enabled: planCode === 'PREMIUM' },
    ])).onConflictDoNothing();
  });
}
