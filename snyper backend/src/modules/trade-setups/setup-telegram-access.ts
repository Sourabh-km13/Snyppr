import type { Database, Transaction } from '../../db/client.ts';
import { findFeatureAccess } from '../entitlements/entitlement.repository.ts';

export const telegramFeature = 'telegram_setup_alerts';

export async function canUseTelegram(db: Database | Transaction, userId: string) {
  return !!await findFeatureAccess(db, userId, telegramFeature, false);
}
