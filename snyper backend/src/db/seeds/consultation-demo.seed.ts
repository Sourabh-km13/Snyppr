import { inArray } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { consultations } from '../schemas/consultations.schema.ts';
import { users } from '../schemas/users.schema.ts';

const accounts = ['admin@snyper.test', 'demo.premium@snyper.test', 'demo.standard@snyper.test', 'demo.expired@snyper.test'] as const;
const day = 86_400_000;
const minute = 60_000;

export async function seedConsultationDemo(db: Database) {
  return db.transaction(async tx => {
    const rows = await tx.select({ id: users.id, email: users.email, role: users.roleCode, status: users.status, phone: users.phone })
      .from(users).where(inArray(users.email, accounts));
    const [operator, premium, standard, expired] = accounts.map(email => rows.find(row => row.email === email));
    if (operator?.role !== 'ADMIN' || operator.status !== 'ACTIVE' || operator.phone !== '+919000000000'
      || premium?.phone !== '+919000000003' || standard?.phone !== '+919000000002' || expired?.phone !== '+919000000004'
      || [premium, standard, expired].some(account => account.role !== 'USER' || account.status !== 'ACTIVE')) {
      throw new Error('Run the local development account seed before seeding consultation examples.');
    }

    const now = Date.now();
    const requestedAt = new Date(now - 7 * day);
    const scheduledAt = new Date(now - 5 * day);
    const slot = (offset: number) => new Date(Math.floor(now / (30 * minute)) * 30 * minute + offset * day);
    const meeting = (offset: number) => ({
      adminId: operator.id, createdAt: requestedAt, scheduledAt,
      startAt: slot(offset), endAt: new Date(+slot(offset) + 30 * minute), durationMinutes: 30,
      meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc', updatedAt: scheduledAt,
    });
    const sample = await tx.insert(consultations).values([
      { id: '2c8474e1-edc1-43a2-97dc-e4c47d3c2031', userId: premium.id, status: 'REQUESTED', createdAt: new Date(now - 6 * 60 * minute),
        userNote: 'Demo request · Review a chart research routine.' },
      { id: '2c8474e1-edc1-43a2-97dc-e4c47d3c2032', userId: standard.id, status: 'SCHEDULED', ...meeting(2),
        userNote: 'Demo meeting · Walk through saved alerts and watchlists.' },
      { id: '2c8474e1-edc1-43a2-97dc-e4c47d3c2033', userId: expired.id, status: 'AWAITING_OUTCOME', ...meeting(-1),
        userNote: 'Demo meeting · Review notification preferences and account settings.' },
      { id: '2c8474e1-edc1-43a2-97dc-e4c47d3c2034', userId: premium.id, status: 'COMPLETED', ...meeting(-3),
        completedAt: new Date(now - 2 * day), updatedAt: new Date(now - 2 * day), userNote: 'Demo history · Initial platform walkthrough.' },
    ]).onConflictDoNothing().returning({ id: consultations.id });
    return sample.length;
  });
}
