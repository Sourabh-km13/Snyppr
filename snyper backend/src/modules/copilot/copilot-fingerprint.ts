import { z } from 'zod';
import { sections, type Answers } from './copilot-onboarding.bank.ts';
import type { ConversationIntent } from './copilot-conversation.ts';
import type { SavedPreference } from './copilot-reply.ts';

const experience = z.enum(['beginner', 'intermediate', 'advanced']);
const onboardingExperience = { new: 'beginner', under1: 'intermediate', '1to3': 'intermediate', over3: 'advanced' } as const;
const allowed = ['coachStyle', 'language', 'instruments', 'timeframe', 'goal', 'challenges',
  'familiarity', 'learningStyle', 'riskProcess', 'reviewFocus', 'analysisApproach', 'executionFocus'] as const;

export function coachingFingerprint(answers: Answers, preferences: SavedPreference[], intents: ConversationIntent[], useMarketPreferences = false) {
  const selected = new Set<string>(['coachStyle', 'language']);
  const has = (...kinds: ConversationIntent[]) => kinds.some(kind => intents.includes(kind));
  if (has('psychology', 'trade_review', 'coaching', 'strategy')) {
    selected.add('goal');
    selected.add('challenges');
  }
  if (useMarketPreferences && has('strategy', 'coaching') && !has('market', 'open_position', 'chart')) {
    selected.add('instruments');
    selected.add('timeframe');
  }
  if (has('coaching')) for (const field of ['familiarity', 'learningStyle']) selected.add(field);
  if (has('open_position', 'strategy', 'trade_review')) {
    for (const field of ['riskProcess', 'reviewFocus', 'analysisApproach', 'executionFocus']) selected.add(field);
  }
  const confirmedExperience = preferences.find(preference => preference.field === 'experience')?.value;
  const level = experience.safeParse(confirmedExperience ?? onboardingExperience[answers.experience as keyof typeof onboardingExperience]);
  const questions = sections.flatMap(section => section.questions);
  const confirmed: Answers = {};
  for (const field of allowed) {
    if (!selected.has(field)) continue;
    const question = questions.find(item => item.id === field);
    if (!question || question.kind === 'text') continue;
    const valid = new Set(question.options.map(option => option.value));
    const answer = answers[field];
    if (Array.isArray(answer)) {
      const values = [...new Set(answer)].filter(value => valid.has(value) && value !== 'unsure').slice(0, 4);
      if (values.length) confirmed[field] = values;
    } else if (typeof answer === 'string' && valid.has(answer) && answer !== 'unsure') {
      confirmed[field === 'language' ? 'terminology' : field] = answer;
    }
  }
  const markets = preferences.find(preference => preference.field === 'markets');
  if (selected.has('instruments') && markets) confirmed.instruments = markets.value;
  return { version: 1 as const, experience: level.success ? level.data : undefined, confirmed };
}
