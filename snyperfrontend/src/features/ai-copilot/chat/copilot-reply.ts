import { z } from 'zod';

const title = z.string().trim().min(1).max(100);
const detail = z.string().trim().min(1).max(360);
const metric = z.strictObject({ label: title, value: title });
const choice = z.strictObject({ label: title, prompt: detail });
const point = z.strictObject({ label: title, value: z.number().finite() });

export const preferenceField = z.enum(['markets', 'language', 'experience', 'focus']);
export const memoryChange = z.discriminatedUnion('field', [
  z.strictObject({ field: z.literal('markets'), value: z.array(z.enum(['spot', 'futures', 'options'])).min(1).max(3) }),
  z.strictObject({ field: z.literal('language'), value: z.enum(['en', 'hi', 'hinglish']) }),
  z.strictObject({ field: z.literal('experience'), value: z.enum(['beginner', 'intermediate', 'advanced']) }),
  z.strictObject({ field: z.literal('focus'), value: z.enum(['risk', 'discipline', 'journaling', 'strategy']) }),
]);

export const replyBlockSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('metrics'), purpose: z.enum(['market', 'risk', 'performance', 'trade_review']), title,
    metrics: z.array(metric).min(1).max(8), description: detail.optional() }),
  z.strictObject({ kind: z.literal('calculator'), title, calculator: z.literal('reward_risk') }),
  z.strictObject({ kind: z.literal('comparison'), title, columns: z.array(title).min(2).max(5), rows: z.array(z.array(title).min(2).max(5)).min(1).max(8) }),
  z.strictObject({ kind: z.literal('steps'), purpose: z.enum(['checklist', 'action_plan', 'learning', 'psychology']), title,
    steps: z.array(detail).min(1).max(6) }),
  z.strictObject({ kind: z.literal('choices'), purpose: z.enum(['follow_up', 'quiz', 'scenario']), title, options: z.array(choice).min(2).max(3) }),
  z.strictObject({ kind: z.literal('series'), purpose: z.enum(['performance', 'drawdown', 'habits']), title,
    unit: z.enum(['count', 'R', '%']), points: z.array(point).min(2).max(14) }),
  z.strictObject({ kind: z.literal('source'), title, source: title, asOf: z.iso.datetime().optional(), detail: detail.optional(),
    event: z.strictObject({ status: z.enum(['scheduled', 'provisional']), date: z.iso.date(), time: z.iso.datetime().optional() }).optional() }),
  z.strictObject({ kind: z.literal('journal'), title, habit: z.enum(['followed_plan', 'moved_stop', 'chased_loss', 'unplanned_add', 'skipped_review', 'paused']) }),
  z.strictObject({ kind: z.literal('memory'), title, change: memoryChange }),
  z.strictObject({ kind: z.literal('memory_settings'), title }),
]);

export const replyPresentationSchema = z.strictObject({ version: z.literal(1), blocks: z.array(replyBlockSchema).min(1).max(4) });
export type ReplyBlock = z.infer<typeof replyBlockSchema>;
export type ReplyPresentation = z.infer<typeof replyPresentationSchema>;
export type MemoryChange = z.infer<typeof memoryChange>;
export type PreferenceField = z.infer<typeof preferenceField>;
export type SavedPreference = MemoryChange & { updatedAt: string; provenance: 'user_confirmed' };

export function replyPresentation(blocks: ReplyBlock[]) {
  const valid = replyPresentationSchema.safeParse({ version: 1, blocks });
  return valid.success ? valid.data : undefined;
}
