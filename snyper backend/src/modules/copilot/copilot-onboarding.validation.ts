import { z } from 'zod';
import { AuthError } from '../auth/auth.errors.ts';
import { bankVersion, consentVersion, mentorSections, reachableSections, sections, type Answers } from './copilot-onboarding.bank.ts';

const answers = z.record(z.string().max(40), z.union([z.string().max(300), z.array(z.string().max(40)).max(12)]));
const revision = z.uuid();
const flow = z.literal('mentor').optional();
const safeGoal = /^[\p{L}\p{N}][\p{L}\p{N} ’'.,!?–-]*$/u;

export const draftInput = z.strictObject({
  revision: revision.nullable(), bankVersion: z.literal(bankVersion), consentVersion: z.literal(consentVersion),
  consentAccepted: z.literal(true), step: z.string().max(40), answers, flow,
});
export const profileInput = z.strictObject({
  revision, bankVersion: z.literal(bankVersion), answers, noteConsent: z.boolean(), flow,
});
export const revisionInput = z.strictObject({ revision });

export const invalidProfile = (message = 'Check your answers and try again.') => new AuthError(422, 'COPILOT_INVALID_ANSWERS', message);

export function validatedAnswers(answers: Answers, complete: boolean, bank = sections, editing = false) {
  const questionIds = new Set(bank.flatMap(section => section.questions.map(question => question.id)));
  if (Object.keys(answers).some(key => !questionIds.has(key))) throw invalidProfile();
  const clean: Answers = {};
  for (const { questions } of reachableSections(answers, bank)) {
    for (const question of questions) {
      const value = answers[question.id];
      if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
        const newPreference = bank === mentorSections && ['chatLanguage', 'riskProcess', 'learningStyle'].includes(question.id);
        if (complete && !question.optional && !(editing && newPreference)) throw invalidProfile(`Please answer “${question.label}”`);
        continue;
      }
      if (question.kind === 'text') {
        if (typeof value !== 'string') throw invalidProfile();
        const trimmed = value.trim().normalize('NFKC');
        if (!trimmed) continue;
        if (trimmed.length > question.maxLength || trimmed.split(/\s+/).length > 10 || !safeGoal.test(trimmed)
          || /[\p{L}\p{N}]{20,}|\d{6,}|\b(?:seed phrase|private key|password|api key|https?)\b/iu.test(trimmed)) {
          throw invalidProfile('Use a short answer without contact details, links, recovery phrases or credentials.');
        }
        clean[question.id] = trimmed;
      } else {
        const options = new Set(question.options.map(option => option.value));
        if (question.kind === 'multiple') {
          if (!Array.isArray(value) || !value.every(option => options.has(option))) throw invalidProfile();
          clean[question.id] = question.options.map(option => option.value).filter(option => value.includes(option)
            && !(bank === mentorSections && option === 'unsure' && value.some(item => item !== 'unsure')));
        } else {
          if (typeof value !== 'string' || !options.has(value)) throw invalidProfile();
          clean[question.id] = value;
        }
      }
    }
  }
  if (clean.residence !== 'IN' || clean.adult !== 'yes') {
    throw new AuthError(422, 'COPILOT_INELIGIBLE', 'The Co-pilot pilot is open to adults who live in India.');
  }
  return clean;
}
