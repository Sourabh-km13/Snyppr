import { z } from 'zod';
import { allQuestions, type Answers } from './copilot-onboarding.bank.ts';
import type { ConversationIntent } from './copilot-conversation.ts';
import type { SavedPreference } from './copilot-reply.ts';

const experienceSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type ExperienceLevel = z.infer<typeof experienceSchema>;
export type PreferredLanguage = 'en' | 'hi' | 'hinglish';

const onboardingExperience: Record<string, ExperienceLevel> = {
  new: 'beginner',
  under1: 'intermediate',
  '1to3': 'intermediate',
  over3: 'advanced',
};

const onboardingToReplyLanguage: Record<string, PreferredLanguage> = {
  english: 'en',
  hindi: 'hi',
  hinglish: 'hinglish',
};

const replyToOnboardingLanguage: Record<PreferredLanguage, string> = {
  en: 'english',
  hi: 'hindi',
  hinglish: 'hinglish',
};

const allowedFields = [
  'coachStyle', 'language', 'chatLanguage', 'instruments', 'timeframe', 'goal', 'challenges',
  'familiarity', 'learningStyle', 'riskProcess', 'reviewFocus', 'analysisApproach', 'executionFocus',
] as const;
type AllowedField = typeof allowedFields[number];

const validOptionsByField: ReadonlyMap<AllowedField, ReadonlySet<string>> = new Map(
  allowedFields.map(field => [
    field,
    new Set(allQuestions.flatMap(question => (question.id === field && question.kind !== 'text'
      ? question.options.map(option => option.value)
      : []))),
  ]),
);

const profileGoalCue = /\b(?:my (?:saved|usual|confirmed) (?:focus|goal|challenge)|based on my profile|tailor (?:this|it) to me|mere? profile ke hisa+b se|mere (?:saved |usual )?(?:goal|focus|challenge))\b/iu;
const marketPreferenceCue = /\b(?:(?:use|based on|tailor(?: this)? to)\s+my\s+(?:usual|preferred)\s+(?:market|timeframe|trading style)|mere (?:usual|preferred) (?:market|timeframe|trading style))\b/iu;

const depthIntents: ReadonlySet<ConversationIntent> = new Set([
  'coaching', 'strategy', 'open_position', 'trade_review', 'psychology',
]);

const depthInstructions: Record<ExperienceLevel, string> = {
  beginner: 'Start with one plain-language distinction. Define unfamiliar terms and use one familiar example only when it helps.',
  intermediate: 'Explain how the mechanics affect a decision. Compare one practical trade-off or check the trader could apply.',
  advanced: 'Use precise trading vocabulary and explain where the measure or rule breaks down. Mention only assumptions necessary for an explicitly hypothetical example.',
};

export type FingerprintOptions = {
  useMarketPreferences?: boolean;
  includeGoals?: boolean;
};

export type CoachingFingerprint = {
  version: 1;
  experience: ExperienceLevel | undefined;
  confirmed: Answers;
};

export function wantsProfileGoals(text: string): boolean {
  return profileGoalCue.test(text);
}

export function wantsMarketPreferences(text: string): boolean {
  return marketPreferenceCue.test(text);
}

export function resolvePreferredLanguage(answers: Answers, preferences: readonly SavedPreference[] = []): PreferredLanguage | undefined {
  const confirmed = preferences.find(preference => preference.field === 'language')?.value;
  if (confirmed) return confirmed;
  const onboarding = answers.chatLanguage;
  if (typeof onboarding !== 'string') return undefined;
  const valid = validOptionsByField.get('chatLanguage');
  if (!valid?.has(onboarding) || onboarding === 'unsure') return undefined;
  return onboardingToReplyLanguage[onboarding];
}

export function teachingDepthFor(experience: ExperienceLevel | undefined, intents: readonly ConversationIntent[]): string | undefined {
  if (!experience || !intents.some(intent => depthIntents.has(intent))) return undefined;
  return depthInstructions[experience];
}

export function coachingFingerprint(
  answers: Answers,
  preferences: readonly SavedPreference[],
  intents: readonly ConversationIntent[],
  options: boolean | FingerprintOptions = false,
): CoachingFingerprint {
  const useMarketPreferences = typeof options === 'boolean' ? options : Boolean(options.useMarketPreferences);
  const includeGoals = typeof options === 'boolean' ? true : options.includeGoals !== false;

  const selected = new Set<AllowedField>(['coachStyle', 'language', 'chatLanguage']);
  const has = (...kinds: ConversationIntent[]) => kinds.some(kind => intents.includes(kind));

  if (includeGoals && has('psychology', 'trade_review', 'coaching', 'strategy')) {
    selected.add('goal');
    selected.add('challenges');
  }
  if (useMarketPreferences && has('strategy', 'coaching') && !has('market', 'open_position', 'chart')) {
    selected.add('instruments');
    selected.add('timeframe');
  }
  if (has('coaching')) {
    selected.add('familiarity');
    selected.add('learningStyle');
  }
  if (has('open_position', 'strategy', 'trade_review')) {
    selected.add('riskProcess');
    selected.add('reviewFocus');
    selected.add('analysisApproach');
    selected.add('executionFocus');
  }

  const confirmedExperience = preferences.find(preference => preference.field === 'experience')?.value;
  const rawExperience = typeof answers.experience === 'string' ? onboardingExperience[answers.experience] : undefined;
  const level = experienceSchema.safeParse(confirmedExperience ?? rawExperience);

  const confirmed: Answers = {};
  for (const field of allowedFields) {
    if (!selected.has(field)) continue;
    const valid = validOptionsByField.get(field);
    if (!valid) continue;
    const answer = answers[field];
    if (Array.isArray(answer)) {
      const values = [...new Set(answer)].filter(value => typeof value === 'string' && valid.has(value) && value !== 'unsure').slice(0, 4);
      if (values.length) confirmed[field] = values;
    } else if (typeof answer === 'string' && valid.has(answer) && answer !== 'unsure') {
      confirmed[field === 'language' ? 'terminology' : field] = answer;
    }
  }

  const confirmedLanguage = preferences.find(preference => preference.field === 'language')?.value;
  if (confirmedLanguage) confirmed.chatLanguage = replyToOnboardingLanguage[confirmedLanguage];

  const confirmedMarkets = preferences.find(preference => preference.field === 'markets')?.value;
  if (selected.has('instruments') && confirmedMarkets) confirmed.instruments = confirmedMarkets;

  return { version: 1 as const, experience: level.success ? level.data : undefined, confirmed };
}
