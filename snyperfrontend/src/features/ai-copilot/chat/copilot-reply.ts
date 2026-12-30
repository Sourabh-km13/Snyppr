import { z } from 'zod';
import { markets } from '../../charts/market-domain.ts';

const title = z.string().trim().min(1).max(100);
const detail = z.string().trim().min(1).max(360);
const metric = z.strictObject({ label: title, value: title, movement: z.enum(['up', 'down']).optional() });
const choice = z.strictObject({ label: title, prompt: detail });
const point = z.strictObject({ label: title, value: z.number().finite() });
const price = z.number().finite().positive().max(1e12);
const expectancyInputs = z.strictObject({ winPct: z.number().min(0).max(100), averageWin: price, averageLoss: price,
  roundTripCost: z.number().min(0).max(1e12) });
export const calculatorIds = ['reward_risk', 'drawdown', 'size', 'expectancy', 'partial_exit', 'break_even', 'fee_pnl', 'exposure'] as const;
export type InteractiveCalculator = typeof calculatorIds[number];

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
  z.strictObject({ kind: z.literal('calculator'), title, calculator: z.enum(calculatorIds), expectancyInputs: expectancyInputs.optional() })
    .refine(block => block.calculator === 'expectancy' || block.expectancyInputs === undefined),
  z.strictObject({ kind: z.literal('price_history'), title, timeframe: title, currency: z.literal('USDT'), source: title,
    language: z.enum(['en', 'hi', 'hinglish']).optional(),
    points: z.array(z.strictObject({ at: z.iso.datetime(), price })).min(3).max(20)
      .refine(points => points.every((point, index) => index === 0 || Date.parse(point.at) > Date.parse(points[index - 1]!.at))) }),
  z.strictObject({ kind: z.literal('price_comparison'), title, currency: z.literal('USDT'), entry: price, reference: price,
    asOf: z.iso.datetime(), source: title, language: z.enum(['en', 'hi', 'hinglish']).optional() }),
  z.strictObject({ kind: z.literal('sequence'), purpose: z.enum(['review', 'practice', 'exposure']), title, description: detail.optional(),
    items: z.array(z.strictObject({ label: title, value: title.optional(), detail })).min(2).max(4) }),
  z.strictObject({ kind: z.literal('chart_navigation'), title, symbol: z.enum(markets.map(market => market.symbol)),
    language: z.enum(['en', 'hi', 'hinglish']) }),
  z.strictObject({ kind: z.literal('comparison'), title, columns: z.array(title).min(2).max(5), rows: z.array(z.array(title).min(2).max(5)).min(1).max(8) }),
  z.strictObject({ kind: z.literal('steps'), purpose: z.enum(['checklist', 'action_plan', 'learning', 'psychology']), title,
    steps: z.array(detail).min(1).max(6) }),
  z.strictObject({ kind: z.literal('choices'), purpose: z.enum(['follow_up', 'quiz', 'scenario']), title, options: z.array(choice).min(2).max(3) }),
  z.strictObject({ kind: z.literal('series'), purpose: z.enum(['performance', 'drawdown', 'habits']), title,
    unit: z.enum(['count', 'R', '%']), points: z.array(point).min(2).max(14) }),
  z.strictObject({ kind: z.literal('source'), title, source: title, asOf: z.iso.datetime().optional(), detail: detail.optional(),
    event: z.strictObject({ status: z.enum(['scheduled', 'provisional']), date: z.iso.date(), time: z.iso.datetime().optional(),
      timeZone: z.enum(['UTC', 'Asia/Kolkata']).optional() }).optional() }),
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

export function displayedReplyBlocks(presentation: unknown): ReplyBlock[] {
  const envelope = z.strictObject({ version: z.literal(1), blocks: z.array(z.unknown()).max(4) }).safeParse(presentation);
  if (!envelope.success) return [];
  return envelope.data.blocks.flatMap(value => {
    const block = replyBlockSchema.safeParse(value);
    return block.success ? [block.data] : [];
  });
}
