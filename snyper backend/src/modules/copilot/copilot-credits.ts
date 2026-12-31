import type { Database, Transaction } from '../../db/client.ts';
import {
  grantCredits,
  lockCreditAccount,
  readCredits as readGlobalCredits,
  reserveCredit as reserveGlobalCredit,
  resolveCredit,
} from '../credits/credit.service.ts';
import type { EnabledCopilotConfig } from './copilot.config.ts';

export { grantCredits, lockCreditAccount, resolveCredit };

export function readCredits(db: Database, _config: EnabledCopilotConfig, userId: string) {
  return readGlobalCredits(db, userId);
}

export function reserveCredit(tx: Transaction, config: EnabledCopilotConfig, userId: string, turnId: string) {
  return reserveGlobalCredit(tx, userId, turnId, config.dailyTurns);
}
