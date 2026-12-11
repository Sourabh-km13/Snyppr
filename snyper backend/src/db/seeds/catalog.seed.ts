import type { Database } from '../client.ts';
import { plans } from '../schemas/plans.schema.ts';
import { roles } from '../schemas/roles.schema.ts';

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
  });
}
