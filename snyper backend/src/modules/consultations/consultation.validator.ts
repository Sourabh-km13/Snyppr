import { z } from 'zod';
import { readPage } from '../admin/admin.validator.ts';
import { AuthError } from '../auth/auth.errors.ts';
import { consultationDurations, consultationSections, consultationStatuses } from './consultation.constants.ts';

const id = z.uuid('Enter a valid consultation ID.');
const instant = z.iso.datetime({ offset: true, error: 'Use a date and time with a timezone offset.' })
  .transform(value => new Date(value))
  .refine(value => value.getUTCFullYear() >= 1 && value.getUTCFullYear() <= 9999, 'Enter a valid date and time.');
const freeText = (limit: number) => z.string().trim().max(limit, `Use ${limit.toLocaleString('en-US')} characters or fewer.`)
  .refine(value => !value.includes('\0'), 'Remove invalid characters.');
const reason = freeText(500).refine(value => value.length > 0, 'Enter a reason.');
const duration = z.literal(consultationDurations, 'Select a supported meeting duration.');
const googleMeet = z.string().trim().max(512).transform((value, context) => {
  const url = URL.parse(value);
  if (!url || url.origin !== 'https://meet.google.com' || url.username || url.password
    || !/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(url.pathname)) {
    context.addIssue({ code: 'custom', message: 'Enter an HTTPS Google Meet link with a meeting code.' });
    return z.NEVER;
  }
  return url.origin + url.pathname.replace(/\/$/, '');
});

export const requestBody = z.strictObject({ userNote: freeText(1000).optional() });
export const scheduleBody = z.strictObject({ startAt: instant, durationMinutes: duration, meetingUrl: googleMeet });
export const reasonBody = z.strictObject({ reason });
export const emptyBody = z.strictObject({});

const range = z.strictObject({ from: instant, to: instant }).refine(
  ({ from, to }) => to > from && +to - +from <= 42 * 86_400_000,
  'Select a calendar range of up to 42 days.',
);
const sort = z.enum(['newest', 'oldest']).optional();
const userList = z.strictObject({ sort });
const list = z.strictObject({
  section: z.enum(consultationSections).optional(), status: z.enum(consultationStatuses).optional(),
  sort, from: instant.optional(), to: instant.optional(),
  search: freeText(120).optional(),
}).refine(({ from, to }) => !from || !to || to > from, 'End date must follow start date.');

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AuthError(400, 'INVALID_INPUT', result.error.issues[0]?.message ?? 'Check your input.');
  return result.data;
}

export const readConsultationId = (input: unknown) => parse(id, input);
export const readCalendarRange = (input: unknown) => parse(range, input);

export function readConsultationList(query: unknown, admin: boolean) {
  const { page, limit, ...filters } = parse(z.record(z.string(), z.unknown()), query);
  const filter = parse(admin ? list : userList, filters);
  return { ...readPage({ page, limit }), ...filter } as ReturnType<typeof readPage> & z.infer<typeof list>;
}

export type ConsultationList = ReturnType<typeof readConsultationList>;
export type ScheduleInput = z.infer<typeof scheduleBody>;
