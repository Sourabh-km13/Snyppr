import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { contactRequests } from '../../db/schemas/contact-requests.schema.ts';

const historyFields = {
  id: contactRequests.id,
  category: contactRequests.category,
  subject: contactRequests.subject,
  message: contactRequests.message,
  createdAt: contactRequests.createdAt,
  sentAt: contactRequests.sentAt,
};

export function saveContactRequest(db: Database, input: Pick<typeof contactRequests.$inferInsert,
  'id' | 'userId' | 'category' | 'subject' | 'message'>) {
  return db.insert(contactRequests).values(input);
}

export async function listContactRequests(db: Database, userId: string, page: number) {
  const pageSize = 25;
  const items = await db.select(historyFields).from(contactRequests)
    .where(eq(contactRequests.userId, userId))
    .orderBy(desc(contactRequests.createdAt), desc(contactRequests.id))
    .offset((page - 1) * pageSize).limit(pageSize + 1);
  return { items: items.slice(0, pageSize), hasMore: items.length > pageSize };
}

export function markContactRequestSent(db: Database, userId: string, id: string) {
  return db.update(contactRequests).set({ sentAt: new Date() })
    .where(and(eq(contactRequests.userId, userId), eq(contactRequests.id, id)));
}
